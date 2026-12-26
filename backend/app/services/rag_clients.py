"""Thin clients for the RAG services: the OpenAI API (embeddings and generation)
and ChromaDB (vector store).

The OpenAI calls use `httpx.AsyncClient`. The ChromaDB client is synchronous, so
every call to it runs in the threadpool (design doc 4.3.3).

A failed service raises `ServiceUnavailableError` (503). A model that OpenAI doesn't
have raises `ModelNotAvailableError` (422). OpenAI's own error text never goes into
an exception, because the text of a 401 can contain part of the key.
"""

from __future__ import annotations

import asyncio
import threading
import time
from dataclasses import dataclass
from typing import Any

import chromadb
import httpx
import structlog
from chromadb.api import ClientAPI
from chromadb.api.models.Collection import Collection
from chromadb.config import Settings as ChromaSettings
from chromadb.errors import NotFoundError as ChromaNotFoundError
from starlette.concurrency import run_in_threadpool

from ..common.exceptions import ModelNotAvailableError, ServiceUnavailableError
from ..config import settings

logger = structlog.get_logger()

DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
EMBED_BATCH_SIZE = 64
# The API accepts 8,192 tokens per text. Chunks are far shorter; the cut protects
# against text without spaces, which the chunkers count as one word.
MAX_EMBED_CHARS = 8000
MAX_ANSWER_TOKENS = 512
# Each limit covers one request with all its retries and waits (design doc 4.3.2).
INGEST_EMBED_TIMEOUT = 60.0
QUERY_EMBED_TIMEOUT = 15.0
CHAT_TIMEOUT = 60.0
RETRY_WAITS = (1.0, 2.0)

# --- OpenAI -----------------------------------------------------------------


@dataclass(frozen=True)
class ChatReply:
    text: str
    # The model declined to answer; `text` is its refusal.
    refused: bool = False


def require_openai_key() -> None:
    if not settings.OPENAI_API_KEY:
        raise ServiceUnavailableError("OPENAI_API_KEY is not set")


def _client(timeout: float) -> httpx.AsyncClient:
    # One client per call. Tests replace this function to inject a mock transport.
    return httpx.AsyncClient(
        base_url=settings.OPENAI_BASE_URL or DEFAULT_OPENAI_BASE_URL,
        headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
        timeout=timeout,
    )


def _error_fields(response: httpx.Response) -> tuple[str, str]:
    """`error.type` and `error.code` of an OpenAI error body; "" if missing."""
    try:
        error = response.json()["error"]
        return str(error.get("type") or ""), str(error.get("code") or "")
    except (ValueError, KeyError, TypeError, AttributeError):
        return "", ""


def _is_spend_limit(error_type: str, code: str) -> bool:
    """Credit or spend limits need the account owner, so a retry can't help."""
    return (
        "insufficient_quota" in (error_type, code)
        or code == "credit_balance_exhausted"
        or code.endswith(("_spend_limit_exceeded", "_usage_limit_exceeded"))
    )


def _retry_after(response: httpx.Response, default: float) -> float:
    try:
        return max(0.0, float(response.headers["Retry-After"]))
    except (KeyError, ValueError):
        return default


async def _openai(path: str, body: dict, timeout: float) -> dict:
    """POST to the OpenAI API and return the JSON reply (error table: doc 4.3.2)."""
    require_openai_key()
    try:
        async with asyncio.timeout(timeout), _client(timeout) as client:
            return await _openai_attempts(
                client, path, body, time.monotonic() + timeout
            )
    except (TimeoutError, httpx.TimeoutException) as exc:
        logger.warning("openai_timeout", path=path, timeout=timeout)
        raise ServiceUnavailableError("OpenAI did not answer in time") from exc


async def _openai_attempts(
    client: httpx.AsyncClient, path: str, body: dict, deadline: float
) -> dict:
    for attempt in range(len(RETRY_WAITS) + 1):
        wait = RETRY_WAITS[attempt] if attempt < len(RETRY_WAITS) else None
        try:
            response = await client.post(path, json=body)
        except httpx.TimeoutException:
            raise
        except httpx.TransportError as exc:
            logger.warning("openai_unreachable", path=path, error=type(exc).__name__)
            failure = ServiceUnavailableError("OpenAI is not reachable")
        else:
            if response.status_code == 200:
                return _json_object(response, path)
            failure, retry = _failure(response, path, body.get("model"))
            if not retry:
                raise failure
            if wait is not None:
                wait = _retry_after(response, wait)
        if wait is None or time.monotonic() + wait >= deadline:
            raise failure
        await asyncio.sleep(wait)
    raise AssertionError("unreachable")


def _json_object(response: httpx.Response, path: str) -> dict:
    try:
        data = response.json()
    except ValueError:
        data = None
    if not isinstance(data, dict):
        logger.warning("openai_bad_reply", path=path)
        raise ServiceUnavailableError("OpenAI sent an invalid reply")
    return data


def _failure(
    response: httpx.Response, path: str, model: object
) -> tuple[Exception, bool]:
    """The exception for an error reply, and whether a retry can help."""
    status = response.status_code
    error_type, code = _error_fields(response)
    logger.warning(
        "openai_error",
        path=path,
        status=status,
        error_type=error_type,
        code=code,
        request_id=response.headers.get("x-request-id"),
    )
    if status == 429:
        if _is_spend_limit(error_type, code):
            return ServiceUnavailableError(
                "OpenAI credit or spend limit reached"
            ), False
        return ServiceUnavailableError("OpenAI rate limit reached"), True
    if status in (401, 403):
        return ServiceUnavailableError("OpenAI rejected the API key"), False
    if status == 404:
        return ModelNotAvailableError(f"OpenAI has no model '{model}'"), False
    return ServiceUnavailableError(f"OpenAI returned {status}"), status >= 500


async def embed(
    model: str, texts: list[str], *, timeout: float = INGEST_EMBED_TIMEOUT
) -> list[list[float]]:
    """Embed `texts` with `model`, in batches of EMBED_BATCH_SIZE, in input order.

    `timeout` is the total time for each batch. Use `timeout=QUERY_EMBED_TIMEOUT` for
    a single query text.
    """
    vectors: list[list[float]] = []
    for start in range(0, len(texts), EMBED_BATCH_SIZE):
        batch = [t[:MAX_EMBED_CHARS] for t in texts[start : start + EMBED_BATCH_SIZE]]
        reply = await _openai(
            "/embeddings",
            {"model": model, "input": batch, "encoding_format": "float"},
            timeout,
        )
        try:
            data = sorted(reply["data"], key=lambda d: d["index"])
            batch_vectors = [d["embedding"] for d in data]
        except (KeyError, TypeError) as exc:
            raise ServiceUnavailableError("OpenAI sent an invalid reply") from exc
        if len(batch_vectors) != len(batch):
            raise ServiceUnavailableError("OpenAI sent an invalid reply")
        vectors.extend(batch_vectors)
    return vectors


async def chat(model: str, system: str, user: str) -> ChatReply:
    """One non-streaming chat turn. Returns the reply text, trimmed."""
    reply = await _openai(
        "/chat/completions",
        {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            # Reasoning tokens count toward max_completion_tokens, so the default
            # effort could use them all and return an empty answer.
            "reasoning_effort": "none",
            "max_completion_tokens": MAX_ANSWER_TOKENS,
            # More repeatable answers. Both allowed models accept it without reasoning.
            "temperature": 0,
            "store": False,
        },
        CHAT_TIMEOUT,
    )
    try:
        message = reply["choices"][0]["message"]
        refusal = message.get("refusal")
        text = refusal if refusal is not None else message.get("content") or ""
        return ChatReply(text=text.strip(), refused=refusal is not None)
    except (KeyError, IndexError, TypeError, AttributeError) as exc:
        raise ServiceUnavailableError("OpenAI sent an invalid reply") from exc


# --- ChromaDB ---------------------------------------------------------------

_chroma: ClientAPI | None = None
_chroma_lock = threading.Lock()


def collection_name(course_id: int, profile_name: str) -> str:
    return f"c{course_id}-{profile_name}"


def _get_chroma() -> ClientAPI:
    # HttpClient connects when it is created, so build it on first use and
    # retry on the next call if ChromaDB was down.
    global _chroma
    with _chroma_lock:
        if _chroma is None:
            try:
                _chroma = chromadb.HttpClient(
                    host=settings.CHROMA_HOST,
                    port=settings.CHROMA_PORT,
                    settings=ChromaSettings(anonymized_telemetry=False),
                )
            except ValueError as exc:
                logger.warning("rag_service_unreachable", service="ChromaDB")
                raise ServiceUnavailableError("ChromaDB is not reachable") from exc
        return _chroma


def _call_chroma(fn, *args, **kwargs) -> Any:
    """Run fn(client, ...) and map connection failures to ServiceUnavailableError."""
    global _chroma
    client = _get_chroma()
    try:
        return fn(client, *args, **kwargs)
    except httpx.TransportError as exc:
        with _chroma_lock:
            _chroma = None
        logger.warning("rag_service_unreachable", service="ChromaDB", error=repr(exc))
        raise ServiceUnavailableError("ChromaDB is not reachable") from exc


def _get_collection(client: ClientAPI, name: str) -> Collection | None:
    try:
        return client.get_collection(name)
    except ChromaNotFoundError:
        return None


async def create_collection(name: str, embedding_model: str, profile_id: int) -> None:
    """Create the collection with cosine distance (similarity = 1 - distance)."""
    metadata = {
        "hnsw:space": "cosine",
        "embedding_model": embedding_model,
        "profile_id": profile_id,
    }

    def run(client: ClientAPI) -> None:
        client.get_or_create_collection(name, metadata=metadata)

    await run_in_threadpool(_call_chroma, run)


async def delete_collection(name: str) -> None:
    """Delete the collection. A missing collection is not an error."""

    def run(client: ClientAPI) -> None:
        try:
            client.delete_collection(name)
        except ChromaNotFoundError:
            pass

    await run_in_threadpool(_call_chroma, run)


async def count(name: str) -> int:
    """Number of chunks in the collection; 0 if it doesn't exist."""

    def run(client: ClientAPI) -> int:
        collection = _get_collection(client, name)
        return collection.count() if collection else 0

    return await run_in_threadpool(_call_chroma, run)


async def add_chunks(
    name: str,
    ids: list[str],
    embeddings: list[list[float]],
    documents: list[str],
    metadatas: list[dict],
) -> None:
    """Add chunks to an existing collection. A missing collection raises NotFoundError
    from ChromaDB: create it with create_collection first."""

    def run(client: ClientAPI) -> None:
        client.get_collection(name).add(
            ids=ids, embeddings=embeddings, documents=documents, metadatas=metadatas
        )

    await run_in_threadpool(_call_chroma, run)


async def resource_metadata(name: str, resource_id: int) -> dict[str, dict]:
    """Read fingerprints from the actual index, including partially written imports."""
    def run(client: ClientAPI) -> dict[str, dict]:
        rows = client.get_collection(name).get(
            where={"resource_id": resource_id}, include=["metadatas"]
        )
        return dict(zip(rows["ids"], rows["metadatas"], strict=True))

    return await run_in_threadpool(_call_chroma, run)


async def refresh_metadata(name: str, changes: dict[str, dict]) -> None:
    """Keep existing vectors when only citation or source metadata changed."""
    def run(client: ClientAPI) -> None:
        collection = client.get_collection(name)
        ids = list(changes)
        step = client.get_max_batch_size()
        for start in range(0, len(ids), step):
            batch = ids[start:start + step]
            collection.update(ids=batch, metadatas=[changes[key] for key in batch])

    await run_in_threadpool(_call_chroma, run)


async def upsert_chunks(
    name: str,
    ids: list[str],
    embeddings: list[list[float]],
    documents: list[str],
    metadatas: list[dict],
) -> None:
    """Upsert chunks into an existing collection, in batches that ChromaDB accepts.

    Unlike get_or_create_collection, this never recreates a collection that was deleted
    while a task ran: a missing collection raises ChromaDB's NotFoundError.
    """

    def run(client: ClientAPI) -> None:
        collection = client.get_collection(name)
        step = client.get_max_batch_size()
        for start in range(0, len(ids), step):
            end = start + step
            collection.upsert(
                ids=ids[start:end],
                embeddings=embeddings[start:end],
                documents=documents[start:end],
                metadatas=metadatas[start:end],
            )

    await run_in_threadpool(_call_chroma, run)


async def delete_ids(name: str, ids: list[str]) -> None:
    """Delete chunks by ID, in batches. A missing collection is a no-op."""

    def run(client: ClientAPI) -> None:
        collection = _get_collection(client, name)
        if collection is None:
            return
        step = client.get_max_batch_size()
        for start in range(0, len(ids), step):
            collection.delete(ids=ids[start : start + step])

    await run_in_threadpool(_call_chroma, run)


async def delete_where(name: str, where: dict) -> None:
    """Delete the chunks that match `where`. A missing collection is a no-op."""

    def run(client: ClientAPI) -> None:
        collection = _get_collection(client, name)
        if collection is not None:
            collection.delete(where=where)

    await run_in_threadpool(_call_chroma, run)


async def query(name: str, embedding: list[float], n_results: int) -> list[dict]:
    """Nearest chunks to `embedding`, best first.

    Returns `[{"id", "text", "metadata", "similarity_score"}]`, where
    similarity_score = 1 - cosine distance. A missing collection returns [].
    """

    def run(client: ClientAPI) -> list[dict]:
        collection = _get_collection(client, name)
        if collection is None:
            return []
        result = collection.query(
            query_embeddings=[embedding],
            n_results=n_results,
            include=["documents", "metadatas", "distances"],
        )
        return [
            {
                "id": chunk_id,
                "text": text,
                "metadata": metadata,
                "similarity_score": 1.0 - distance,
            }
            for chunk_id, text, metadata, distance in zip(
                result["ids"][0],
                result["documents"][0],
                result["metadatas"][0],
                result["distances"][0],
            )
        ]

    return await run_in_threadpool(_call_chroma, run)
