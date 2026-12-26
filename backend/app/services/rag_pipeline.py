"""The RAG pipeline (design doc 4.5.2): embed the question, retrieve chunks,
filter by threshold, build the prompt, generate the answer.

Auto-answer and staff comparisons use the same retrieval and generation logic.
Only variants of one comparison request can share candidates.
It touches no database: the caller passes the profile in.
"""

from __future__ import annotations

import asyncio
import html
import time
from dataclasses import dataclass, field

import psutil

from ..common.exceptions import ConflictError, ModelNotAvailableError
from ..config import settings
from ..models.rag import IngestionProfile
from ..schemas.rag import CompareVariant
from . import rag_clients
from .rag_defaults import EMBEDDING_MODELS, GENERATION_MODELS


@dataclass
class PipelineResult:
    matched: bool
    # Kept chunks, best first: {"id", "text", "metadata", "similarity_score"}.
    chunks: list[dict] = field(default_factory=list)
    answer: str | None = None
    # The model itself declined to answer. /rag/compare doesn't return this field.
    refused: bool = False
    metrics: dict = field(default_factory=dict)
    # Best score before the threshold filter; None if nothing was retrieved.
    top_score: float | None = None


def _busy_and_total(times) -> tuple[float, float]:
    total = sum(times)
    idle = times.idle + getattr(times, "iowait", 0.0)
    return total - idle, total


def cpu_percent_between(t0, t1) -> float:
    """Host-wide average CPU between two psutil.cpu_times() snapshots.

    Snapshots keep no shared state, unlike psutil.cpu_percent(interval=None),
    whose module-wide baseline overlapping calls would reset.
    """
    busy0, total0 = _busy_and_total(t0)
    busy1, total1 = _busy_and_total(t1)
    if total1 == total0:
        return 0.0
    return round(100.0 * (busy1 - busy0) / (total1 - total0), 1)


def _escape(value: object) -> str:
    # Retrieved text must not be able to close a context tag early.
    return str(value).replace("</", "<\\/")


def _attr(value: object) -> str:
    # html.escape also turns `<` into `&lt;`, so `</` can't survive either.
    return html.escape(str(value), quote=True)


def _context_tag(chunk: dict) -> str:
    meta = chunk["metadata"]
    resource_type = meta["resource_type"]
    if resource_type in ("syllabus", "schedule"):
        attrs = f'source="{_attr(meta["source_url"])}" section="{_attr(meta["heading_path"])}"'
    elif resource_type == "repo_markdown":
        attrs = f'file="{_attr(meta["file_path"])}" lines="{meta["line_start"]}-{meta["line_end"]}"'
    elif resource_type == "repo_pdf":
        attrs = f'file="{_attr(meta["file_path"])}" page="{meta["page"]}"'
    elif resource_type == "historical_qa":
        resource_type = "qa_thread"
        attrs = f'title="{_attr(meta["title"])}"'
    else:
        raise ValueError(f"Unknown resource_type {resource_type!r}")
    return f"<{resource_type} {attrs}>{_escape(chunk['text'])}</{resource_type}>"


def build_user_message(question: str, chunks: list[dict]) -> str:
    """The user message of design doc 4.5.3. `chunks` must be in score order."""
    tags = "\n".join(_context_tag(c) for c in chunks)
    return f"<context>\n{tags}\n</context>\n\nQuestion: {_escape(question)}"


# The models accept far more. The budget limits the cost of one answer.
MAX_PROMPT_TOKENS = 7000


def _estimated_tokens(system_prompt: str, user_message: str) -> float:
    return (len(system_prompt) + len(user_message)) / 3


def fit_context_budget(
    system_prompt: str, question: str, chunks: list[dict]
) -> tuple[list[dict], str]:
    """Drop the lowest-scored chunks until the prompt fits (design doc 4.3.2).

    Returns the chunks that were sent and the user message. At least one chunk
    always stays: the system prompt and the question are capped well below the
    budget, so `matched` never changes.
    """
    chunks = list(chunks)
    user_message = build_user_message(question, chunks)
    while (
        len(chunks) > 1
        and _estimated_tokens(system_prompt, user_message) > MAX_PROMPT_TOKENS
    ):
        chunks.pop()
        user_message = build_user_message(question, chunks)
    return chunks, user_message


def _ms_since(start: float) -> float:
    return round((time.perf_counter() - start) * 1000, 1)


async def run_pipeline(
    course_id: int,
    profile: IngestionProfile,
    question: str,
    threshold: float,
    system_prompt: str,
    generation_model: str,
) -> PipelineResult:
    variant = CompareVariant(
        similarity_threshold=threshold, system_prompt=system_prompt,
        generation_model=generation_model,
    )
    return (await run_variants(course_id, profile, question, [variant]))[0]


async def run_variants(
    course_id: int, profile: IngestionProfile, question: str, variants: list[CompareVariant]
) -> list[PipelineResult]:
    """One retrieval snapshot per request. Each variant gets its own context budget."""
    t0 = psutil.cpu_times()

    name = rag_clients.collection_name(course_id, profile.name)
    chunk_count = await rag_clients.count(name)
    if chunk_count == 0:
        raise ConflictError(f"Profile '{profile.name}' has no ingested content")

    # These checks need no network, so nothing reaches OpenAI for a bad request.
    for variant in variants:
        if variant.generation_model not in GENERATION_MODELS:
            raise ModelNotAvailableError(
                f"Generation model '{variant.generation_model}' is not available"
            )
    if profile.embedding_model not in EMBEDDING_MODELS:
        raise ModelNotAvailableError(
            f"Embedding model '{profile.embedding_model}' is not available"
        )
    rag_clients.require_openai_key()

    start = time.perf_counter()
    [embedding] = await rag_clients.embed(
        profile.embedding_model,
        [profile.query_prefix + question],
        timeout=rag_clients.QUERY_EMBED_TIMEOUT,
    )
    embedding_time_ms = _ms_since(start)

    start = time.perf_counter()
    candidates = await rag_clients.query(
        name, embedding, min(settings.RAG_TOP_K, chunk_count)
    )
    retrieval_time_ms = _ms_since(start)

    # Seven serial chat timeouts could exceed the proxy's 300-second limit.
    # Keep at most two calls in flight and finish each pair before starting more.
    results = []
    for start in range(0, len(variants), 2):
        pair = variants[start:start + 2]
        replies = await asyncio.gather(
            *(_generate(question, candidates, variant) for variant in pair),
            return_exceptions=True,
        )
        for reply in replies:
            if isinstance(reply, BaseException):
                raise reply
            results.append(reply)

    cpu = cpu_percent_between(t0, psutil.cpu_times())
    for result in results:
        result.metrics.update(
            embedding_time_ms=embedding_time_ms,
            retrieval_time_ms=retrieval_time_ms,
            cpu_percent=cpu,
        )
    return results


async def _generate(
    question: str, candidates: list[dict], variant: CompareVariant
) -> PipelineResult:
    threshold = variant.similarity_threshold
    system_prompt = variant.system_prompt
    generation_model = variant.generation_model
    # A negative score is never kept, even at threshold 0.
    kept = [c for c in candidates if c["similarity_score"] >= max(threshold, 0.0)]
    answer = None
    refused = False
    generation_time_ms = 0.0
    if kept:
        # A dropped chunk also leaves `chunks`, so retrieved_chunks and the
        # citations list only what the model saw.
        kept, user_message = fit_context_budget(system_prompt, question, kept)
        start = time.perf_counter()
        reply = await rag_clients.chat(generation_model, system_prompt, user_message)
        generation_time_ms = _ms_since(start)
        answer, refused = reply.text, reply.refused

    return PipelineResult(
        matched=bool(kept),
        chunks=kept,
        answer=answer,
        refused=refused,
        metrics={"generation_time_ms": generation_time_ms},
        top_score=candidates[0]["similarity_score"] if candidates else None,
    )
