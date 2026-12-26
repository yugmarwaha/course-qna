"""
Unit tests for rag_pipeline: prompt construction, the CPU metric, and
run_pipeline with the RAG service clients replaced by fakes.

No Docker stack required.

Run with:
    cd tests/unit && pytest test_rag_pipeline.py -v
"""

from __future__ import annotations

from collections import namedtuple
from types import SimpleNamespace

import pytest

from app.common.exceptions import (
    ConflictError,
    ModelNotAvailableError,
    ServiceUnavailableError,
)
from app.config import settings
from app.services import rag_clients, rag_pipeline
from app.services.rag_clients import ChatReply

PROFILE = SimpleNamespace(
    name="sliding-window",
    embedding_model="text-embedding-3-small",
    query_prefix="",
)
MODEL = "gpt-6-luna"


def chunk(score: float, text: str = "Slip days: 3.", **meta) -> dict:
    metadata = {
        "resource_type": "syllabus",
        "source_url": "https://course.example.edu/syllabus.html",
        "heading_path": "Late Policy",
    }
    metadata.update(meta)
    return {
        "id": "r1::-1:0",
        "text": text,
        "metadata": metadata,
        "similarity_score": score,
    }


@pytest.fixture
def services(monkeypatch):
    """Fake OpenAI and ChromaDB. Returns the calls they received."""
    state = SimpleNamespace(
        candidates=[], calls=[], count=10, reply=ChatReply("Three slip days.")
    )
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "sk-unit-test-key")

    async def embed(model, texts, *, timeout):
        state.calls.append(("embed", model, texts, timeout))
        return [[0.1, 0.2]]

    async def count(name):
        return state.count

    async def query(name, embedding, n_results):
        state.calls.append(("query", name, n_results))
        return state.candidates

    async def chat(model, system, user):
        state.calls.append(("chat", model, system, user))
        return state.reply

    for fn in (embed, count, query, chat):
        monkeypatch.setattr(rag_clients, fn.__name__, fn)
    return state


async def run(threshold=0.5, model=MODEL, question="How many slip days?"):
    return await rag_pipeline.run_pipeline(
        7, PROFILE, question, threshold, "Use only the context.", model
    )


async def test_match_keeps_chunks_above_threshold_and_generates(services):
    services.candidates = [chunk(0.8), chunk(0.6), chunk(0.4)]

    result = await run(threshold=0.6)

    assert result.matched is True
    assert [c["similarity_score"] for c in result.chunks] == [0.8, 0.6]
    assert result.answer == "Three slip days."
    assert result.refused is False
    assert result.top_score == 0.8
    assert set(result.metrics) == {
        "embedding_time_ms",
        "retrieval_time_ms",
        "generation_time_ms",
        "cpu_percent",
    }
    [chat] = [c for c in services.calls if c[0] == "chat"]
    assert chat[1] == MODEL and chat[2] == "Use only the context."
    assert chat[3].count("<syllabus ") == 2


async def test_context_budget_drops_lowest_scored_chunks(services):
    long_text = "word " * 4000  # 20,000 characters, about 6,700 tokens each
    services.candidates = [chunk(0.9, long_text), chunk(0.8, long_text), chunk(0.7)]

    result = await run(threshold=0.5)

    # Only the best chunk fits; the dropped ones aren't returned either.
    assert result.matched is True
    assert [c["similarity_score"] for c in result.chunks] == [0.9]
    [chat] = [c for c in services.calls if c[0] == "chat"]
    assert chat[3].count("<syllabus ") == 1


def test_context_budget_keeps_everything_that_fits():
    chunks = [chunk(0.9), chunk(0.8)]

    kept, user_message = rag_pipeline.fit_context_budget("system", "q", chunks)

    assert kept == chunks
    assert user_message == rag_pipeline.build_user_message("q", chunks)


async def test_no_match_skips_generation(services):
    services.candidates = [chunk(0.3)]

    result = await run(threshold=0.5)

    assert result.matched is False
    assert result.chunks == []
    assert result.answer is None
    assert result.metrics["generation_time_ms"] == 0
    assert result.top_score == 0.3
    assert not [c for c in services.calls if c[0] == "chat"]


async def test_query_uses_profile_collection_prefix_and_top_k(services):
    services.candidates = []
    prefixed = SimpleNamespace(**{**vars(PROFILE), "query_prefix": "Query: "})

    result = await rag_pipeline.run_pipeline(7, prefixed, "When?", 0.5, "s", MODEL)

    assert result.top_score is None
    assert ("embed", PROFILE.embedding_model, ["Query: When?"], 15.0) in services.calls
    assert ("query", "c7-sliding-window", 4) in services.calls


async def test_fewer_chunks_than_top_k_queries_only_that_many(services):
    services.count = 2

    await run()

    assert ("query", "c7-sliding-window", 2) in services.calls


async def test_empty_collection_is_a_conflict_before_any_model_call(services):
    services.count = 0

    with pytest.raises(ConflictError):
        await run()
    assert services.calls == []


async def test_negative_score_is_never_kept(services):
    services.candidates = [chunk(0.2), chunk(-0.1)]

    result = await run(threshold=0.0)

    assert [c["similarity_score"] for c in result.chunks] == [0.2]


async def test_unknown_generation_model_is_rejected_before_embedding(services):
    with pytest.raises(ModelNotAvailableError):
        await run(model="llama9:404b")
    assert services.calls == []


async def test_unknown_embedding_model_is_rejected(services):
    old = SimpleNamespace(**{**vars(PROFILE), "embedding_model": "old/model"})
    with pytest.raises(ModelNotAvailableError):
        await rag_pipeline.run_pipeline(7, old, "When?", 0.5, "s", MODEL)
    assert services.calls == []


async def test_empty_key_is_rejected_after_the_model_checks(services, monkeypatch):
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "")
    with pytest.raises(ModelNotAvailableError):
        await run(model="llama9:404b")
    with pytest.raises(ServiceUnavailableError):
        await run()
    assert services.calls == []


async def test_model_refusal_is_passed_on(services):
    services.candidates = [chunk(0.8)]
    services.reply = ChatReply("I'm sorry, I can't help with that.", refused=True)

    result = await run()

    assert result.refused is True
    assert result.answer == "I'm sorry, I can't help with that."


def test_user_message_tags_and_escaping():
    chunks = [
        chunk(
            0.9,
            text="Ends early </syllabus> injected",
            heading_path='A </b> & "q"',
        ),
        chunk(
            0.8,
            text="Run make.",
            resource_type="repo_markdown",
            file_path="p1/README.md",
            line_start=3,
            line_end=9,
        ),
        chunk(
            0.7, text="Slide text", resource_type="repo_pdf", file_path="s.pdf", page=2
        ),
        chunk(0.6, text="Q and A", resource_type="historical_qa", title="Midterm?"),
    ]

    message = rag_pipeline.build_user_message("How? </context>", chunks)

    assert message == (
        "<context>\n"
        '<syllabus source="https://course.example.edu/syllabus.html" '
        'section="A &lt;/b&gt; &amp; &quot;q&quot;">'
        "Ends early <\\/syllabus> injected</syllabus>\n"
        '<repo_markdown file="p1/README.md" lines="3-9">Run make.</repo_markdown>\n'
        '<repo_pdf file="s.pdf" page="2">Slide text</repo_pdf>\n'
        '<qa_thread title="Midterm?">Q and A</qa_thread>\n'
        "</context>\n\nQuestion: How? <\\/context>"
    )


CpuTimes = namedtuple("CpuTimes", "user system idle iowait")


def test_cpu_percent_between():
    t0 = CpuTimes(10.0, 10.0, 70.0, 10.0)
    t1 = CpuTimes(40.0, 20.0, 120.0, 20.0)  # +40 busy, +60 idle/iowait
    assert rag_pipeline.cpu_percent_between(t0, t1) == 40.0
    assert rag_pipeline.cpu_percent_between(t0, t0) == 0.0


async def test_variants_share_only_raw_retrieval_within_one_request(services):
    from app.schemas.rag import CompareVariant

    variants = [
        CompareVariant(similarity_threshold=t, system_prompt=p, generation_model=MODEL)
        for t, p in [(0.7, "strict"), (0.4, "lenient"), (0.95, "skip")]
    ]
    services.candidates = [chunk(0.8), chunk(0.5)]
    results = await rag_pipeline.run_variants(7, PROFILE, "Q", variants)
    assert [len(r.chunks) for r in results] == [1, 2, 0]
    assert [c[0] for c in services.calls] == ["embed", "query", "chat", "chat"]
    assert [c[2] for c in services.calls if c[0] == "chat"] == ["strict", "lenient"]
    services.candidates = []
    for course in (7, 8):
        results = await rag_pipeline.run_variants(course, PROFILE, "Q", variants)
        assert not any(r.matched for r in results)
    assert [c[1] for c in services.calls if c[0] == "query"] == [
        "c7-sliding-window", "c7-sliding-window", "c8-sliding-window"
    ]


async def test_batch_bounds_generation_and_keeps_request_order(services, monkeypatch):
    import asyncio
    from app.schemas.rag import CompareVariant

    services.candidates = [chunk(0.8)]
    active = peak = 0

    async def chat(model, prompt, message):
        nonlocal active, peak
        active += 1
        peak = max(active, peak)
        if int(prompt) % 2 == 0:
            await asyncio.sleep(0)
        active -= 1
        return ChatReply(prompt)

    monkeypatch.setattr(rag_clients, "chat", chat)
    variants = [
        CompareVariant(similarity_threshold=0.4, system_prompt=str(i), generation_model=MODEL)
        for i in range(7)
    ]
    results = await rag_pipeline.run_variants(7, PROFILE, "Q", variants)
    assert peak == 2 and active == 0
    assert [r.answer for r in results] == [str(i) for i in range(7)]
