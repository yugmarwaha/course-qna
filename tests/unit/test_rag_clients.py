"""
Unit tests for the OpenAI client in rag_clients (design doc 4.3.2).

OpenAI is replaced by an httpx.MockTransport. No Docker stack and no key required.

Run with:
    cd tests/unit && pytest test_rag_clients.py -v
"""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest
import structlog

from app.common.exceptions import (
    ModelNotAvailableError,
    QnaError,
    ServiceUnavailableError,
)
from app.config import settings
from app.services import rag_clients

KEY = "sk-unit-test-key"
real_client = rag_clients._client


@pytest.fixture(autouse=True)
def openai_settings(monkeypatch):
    monkeypatch.setattr(settings, "OPENAI_API_KEY", KEY)
    monkeypatch.setattr(settings, "OPENAI_BASE_URL", "https://api.openai.test/v1")


@pytest.fixture
def waits(monkeypatch):
    """Record the retry waits instead of sleeping."""
    recorded: list[float] = []

    async def sleep(seconds):
        recorded.append(seconds)

    monkeypatch.setattr(rag_clients.asyncio, "sleep", sleep)
    return recorded


@pytest.fixture
def mock_openai(monkeypatch, waits):
    """Answer every request with `handler`; return the list of requests seen."""
    seen: list[httpx.Request] = []

    def install(handler):
        def record(request: httpx.Request) -> httpx.Response:
            seen.append(request)
            return handler(request)

        def client(timeout: float) -> httpx.AsyncClient:
            real = real_client(timeout)
            return httpx.AsyncClient(
                base_url=real.base_url,
                headers=real.headers,
                timeout=timeout,
                transport=httpx.MockTransport(record),
            )

        monkeypatch.setattr(rag_clients, "_client", client)
        return seen

    return install


def error(status: int, code: str = "", type_: str = "", **headers) -> httpx.Response:
    return httpx.Response(
        status,
        json={"error": {"message": f"bad key {KEY}", "type": type_, "code": code}},
        headers=headers,
    )


def completion(finish_reason="stop", **message) -> httpx.Response:
    choice = {"message": message, "finish_reason": finish_reason}
    return httpx.Response(200, json={"choices": [choice]})


# --- Embeddings -------------------------------------------------------------


async def test_embed_batches_and_keeps_input_order(mock_openai):
    def handler(request):
        texts = json.loads(request.content)["input"]
        # Return the items in reverse order: the client must sort them by index.
        data = [{"index": i, "embedding": [float(len(t))]} for i, t in enumerate(texts)]
        return httpx.Response(200, json={"data": list(reversed(data))})

    seen = mock_openai(handler)
    texts = ["x" * n for n in range(1, 71)]

    vectors = await rag_clients.embed("m", texts)

    assert vectors == [[float(n)] for n in range(1, 71)]
    assert [len(json.loads(r.content)["input"]) for r in seen] == [64, 6]


async def test_embed_request(mock_openai):
    seen = mock_openai(
        lambda r: httpx.Response(200, json={"data": [{"index": 0, "embedding": [1.0]}]})
    )

    await rag_clients.embed("text-embedding-3-small", ["x" * 9000])

    assert str(seen[0].url) == "https://api.openai.test/v1/embeddings"
    assert seen[0].headers["Authorization"] == f"Bearer {KEY}"
    assert json.loads(seen[0].content) == {
        "model": "text-embedding-3-small",
        "input": ["x" * 8000],
        "encoding_format": "float",
    }


async def test_embed_nothing_sends_no_request(mock_openai):
    seen = mock_openai(lambda r: httpx.Response(500))
    assert await rag_clients.embed("m", []) == []
    assert seen == []


@pytest.mark.parametrize("body", [{}, {"data": []}, {"data": [{"index": 0}]}])
async def test_embed_invalid_reply(mock_openai, body):
    mock_openai(lambda r: httpx.Response(200, json=body))
    with pytest.raises(ServiceUnavailableError):
        await rag_clients.embed("m", ["hi"])


# --- Chat -------------------------------------------------------------------


async def test_chat_request_and_trimmed_reply(mock_openai):
    seen = mock_openai(lambda r: completion(content="  Answer.\n", refusal=None))

    reply = await rag_clients.chat("gpt-6-luna", "be careful", "question")

    assert reply == rag_clients.ChatReply("Answer.", refused=False)
    assert str(seen[0].url) == "https://api.openai.test/v1/chat/completions"
    assert json.loads(seen[0].content) == {
        "model": "gpt-6-luna",
        "messages": [
            {"role": "system", "content": "be careful"},
            {"role": "user", "content": "question"},
        ],
        "reasoning_effort": "none",
        "max_completion_tokens": 512,
        "temperature": 0,
        "store": False,
    }


async def test_chat_refusal_is_flagged(mock_openai):
    mock_openai(lambda r: completion(content=None, refusal="I can't help with that."))
    reply = await rag_clients.chat("m", "s", "u")
    assert reply == rag_clients.ChatReply("I can't help with that.", refused=True)


async def test_chat_empty_and_cut_replies(mock_openai):
    mock_openai(lambda r: completion(content=None))
    assert await rag_clients.chat("m", "s", "u") == rag_clients.ChatReply("")
    mock_openai(lambda r: completion(finish_reason="length", content="Half a sen"))
    assert (await rag_clients.chat("m", "s", "u")).text == "Half a sen"


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text="<html>"),
        httpx.Response(200, json=[]),
        httpx.Response(200, json={"choices": []}),
    ],
)
async def test_chat_invalid_reply(mock_openai, response):
    mock_openai(lambda r: response)
    with pytest.raises(ServiceUnavailableError):
        await rag_clients.chat("m", "s", "u")


# --- Key, errors and retries ------------------------------------------------


async def test_empty_key_fails_before_any_request(mock_openai, monkeypatch):
    seen = mock_openai(lambda r: completion(content="x"))
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "")
    with pytest.raises(ServiceUnavailableError, match="OPENAI_API_KEY is not set"):
        await rag_clients.chat("m", "s", "u")
    assert seen == []


def test_empty_base_url_means_the_default(monkeypatch):
    monkeypatch.setattr(settings, "OPENAI_BASE_URL", "")
    assert str(real_client(1.0).base_url) == "https://api.openai.com/v1/"


@pytest.mark.parametrize(
    "response, exception, message",
    [
        (
            error(401, "invalid_api_key"),
            ServiceUnavailableError,
            "rejected the API key",
        ),
        (error(403), ServiceUnavailableError, "rejected the API key"),
        (error(404, "model_not_found"), ModelNotAvailableError, "no model 'm'"),
        (error(400, "unsupported_value"), ServiceUnavailableError, "returned 400"),
        (error(429, "", "insufficient_quota"), ServiceUnavailableError, "spend limit"),
        (error(429, "insufficient_quota"), ServiceUnavailableError, "spend limit"),
        (
            error(429, "credit_balance_exhausted"),
            ServiceUnavailableError,
            "spend limit",
        ),
        (
            error(429, "project_spend_limit_exceeded"),
            ServiceUnavailableError,
            "spend limit",
        ),
        (
            error(429, "organization_usage_limit_exceeded"),
            ServiceUnavailableError,
            "spend limit",
        ),
    ],
)
async def test_errors_without_retry(mock_openai, response, exception, message):
    seen = mock_openai(lambda r: response)
    with pytest.raises(exception, match=message):
        await rag_clients.chat("m", "s", "u")
    assert len(seen) == 1


@pytest.mark.parametrize(
    "response",
    [
        error(500),
        httpx.Response(503, text="overloaded"),
        error(429, "rate_limit_exceeded"),
        error(429, "slow_down", "rate_limit_error"),
    ],
)
async def test_two_retries_then_failure(mock_openai, waits, response):
    seen = mock_openai(lambda r: response)
    with pytest.raises(ServiceUnavailableError):
        await rag_clients.chat("m", "s", "u")
    assert len(seen) == 3
    assert waits == [1.0, 2.0]


async def test_connection_error_is_retried_and_can_recover(mock_openai, waits):
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) == 1:
            raise httpx.ConnectError("refused", request=request)
        return completion(content="ok")

    mock_openai(handler)
    assert (await rag_clients.chat("m", "s", "u")).text == "ok"
    assert waits == [1.0]


async def test_retry_after_is_respected(mock_openai, waits):
    replies = [error(429, "rate_limit_exceeded", **{"Retry-After": "7"})]
    mock_openai(lambda r: replies.pop() if replies else completion(content="ok"))
    assert (await rag_clients.chat("m", "s", "u")).text == "ok"
    assert waits == [7.0]


async def test_wait_longer_than_the_time_left_fails_at_once(mock_openai, waits):
    seen = mock_openai(
        lambda r: error(429, "rate_limit_exceeded", **{"Retry-After": "600"})
    )
    with pytest.raises(ServiceUnavailableError, match="rate limit"):
        await rag_clients.chat("m", "s", "u")
    assert len(seen) == 1 and waits == []


async def test_timeout_is_not_retried(mock_openai):
    def handler(request):
        raise httpx.ReadTimeout("slow", request=request)

    seen = mock_openai(handler)
    with pytest.raises(ServiceUnavailableError, match="in time"):
        await rag_clients.chat("m", "s", "u")
    assert len(seen) == 1


async def test_total_time_limit(monkeypatch):
    async def hang(request):
        await asyncio.Event().wait()

    monkeypatch.setattr(
        rag_clients,
        "_client",
        lambda timeout: httpx.AsyncClient(
            base_url="https://api.openai.test/v1", transport=httpx.MockTransport(hang)
        ),
    )
    with pytest.raises(ServiceUnavailableError, match="in time"):
        await rag_clients.embed("m", ["hi"], timeout=0.05)


@pytest.mark.parametrize("status", [400, 401, 404, 429, 500])
async def test_key_and_openai_text_never_leak(mock_openai, status):
    mock_openai(lambda r: error(status, "x"))
    with structlog.testing.capture_logs() as logs, pytest.raises(QnaError) as caught:
        await rag_clients.chat("m", "secret system prompt", "u")
    assert logs
    for text in (str(caught.value), repr(caught.value), json.dumps(logs)):
        assert KEY not in text
        assert "bad key" not in text
        assert "secret system prompt" not in text


def test_collection_name():
    assert rag_clients.collection_name(3, "sliding-window") == "c3-sliding-window"
