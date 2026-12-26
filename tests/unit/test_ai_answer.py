"""
Unit tests for ai_answer_service: the refusal rule, the backpressure cap and
citation selection (design doc 4.2.4 and 4.1.5).

No Docker stack required.

Run with:
    cd tests/unit && pytest test_ai_answer.py -v
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest

from app.services import ai_answer_service
from app.services.ai_answer_service import answers_busy, citations_for, is_refusal
from app.services.rag_pipeline import PipelineResult


@pytest.mark.parametrize(
    "answer",
    [
        "The context does not contain enough information to answer this.",
        "I don’t know. The syllabus doesn't say.",
        "Sorry, I cannot answer that from the provided context.",
        "There is no information about parking in the context!",
        # A decimal or an abbreviation doesn't end the first sentence early.
        "In section 2.1 there is no information about parking.",
        "The context, e.g. the syllabus, has no information about parking.",
        # How the OpenAI models refuse (collected on 2026-12-25).
        "The provided information doesn’t say when the campus gym opens.",
        "The provided context does not state how many students are in the course.",
        "The provided syllabus excerpts do not contain information about certificates.",
        "I can’t tell without a city and current weather data.",
    ],
)
def test_short_refusals(answer):
    assert is_refusal(answer)


@pytest.mark.parametrize(
    "answer",
    [
        "Each student has three slip days for the semester.",
        # The phrase is not in the first sentence.
        "Late work loses 10% per day. Not enough information on extensions.",
        "You get 3 slip days. There is no information about extensions.",
        "You get 3.5 slip days. There is no information about extensions.",
        "Slip days: 3\nno information about extensions.",
        # The source says something; it doesn't lack the answer.
        "No. The syllabus doesn't allow late work after three days.",
        "The schedule does not have a lab in week 8.",
        # 40 words or more: treated as a real answer.
        "Not enough information on extensions, but " + "the policy says more. " * 10,
    ],
)
def test_real_answers(answer):
    assert not is_refusal(answer)


def test_answers_busy_at_four_tasks(monkeypatch):
    monkeypatch.setattr(ai_answer_service, "ANSWERS_IN_FLIGHT", {1, 2, 3})
    assert not answers_busy()
    ai_answer_service.ANSWERS_IN_FLIGHT.add(4)
    assert answers_busy()


def chunk(url: str, score: float) -> dict:
    return {
        "metadata": {
            "resource_type": "syllabus",
            "origin": "UPLOAD",
            "source_url": url,
            "heading_path": "",
        },
        "similarity_score": score,
    }


def test_citations_one_per_url_at_most_three_in_score_order():
    chunks = [
        chunk("https://a", 0.91234567),
        chunk("https://a", 0.9),
        chunk("https://b", 0.8),
        chunk("https://c", 0.7),
        chunk("https://d", 0.6),
    ]

    citations = citations_for(chunks)

    assert [c["url"] for c in citations] == ["https://a", "https://b", "https://c"]
    assert citations[0] == {
        "resource_type": "syllabus",
        "label": "Syllabus",
        "url": "https://a",
        "similarity_score": 0.9123,
    }


@pytest.mark.parametrize(
    "answer, refused, posted",
    [
        ("Three slip days.", False, True),
        ("I'm sorry, I can't help with that.", True, False),
        ("", False, False),
        ("The context does not contain enough information.", False, False),
    ],
)
async def test_task_posts_only_real_answers(monkeypatch, answer, refused, posted):
    row = SimpleNamespace(title="Slip days?", body="How many?")
    rag_settings = SimpleNamespace(
        enabled=True,
        active_profile_id=1,
        similarity_threshold=0.3,
        system_prompt="s",
        generation_model="gpt-6-luna",
    )

    class Db:
        async def get(self, model, key):
            if model is ai_answer_service.CourseRagSettings:
                return rag_settings
            return SimpleNamespace(name="p")

        async def execute(self, statement):
            return SimpleNamespace(one_or_none=lambda: row)

        async def commit(self):
            pass

    @asynccontextmanager
    async def session():
        yield Db()

    async def run_pipeline(*args):
        return PipelineResult(
            matched=True,
            chunks=[chunk("https://a", 0.9)],
            answer=answer,
            refused=refused,
            top_score=0.9,
        )

    posts = []

    async def create_ai_post(db, course_id, question_id, body, citations):
        posts.append(body)
        return SimpleNamespace(id=1)

    monkeypatch.setattr(ai_answer_service, "AsyncSessionLocal", session)
    monkeypatch.setattr(ai_answer_service, "run_pipeline", run_pipeline)
    monkeypatch.setattr(ai_answer_service.qa_service, "create_ai_post", create_ai_post)

    await ai_answer_service.answer_question_task(1, 2)

    assert posts == ([answer] if posted else [])


@pytest.mark.parametrize("answer", [
    "The average ping latency isn't given.",
    "That price isn't in the supplied material.",
    "The setup guide is silent on that.",
    "The instructor's laptop is not specified.",
    "The fee is not stated in these documents.",
    "The lecture notes do not mention sports.",
])
def test_missing_detail_stays_off_board(answer):
    assert is_refusal(answer)


@pytest.mark.parametrize("answer", [
    "The code is not specified by the client, because the server assigns it.",
    "The team guide doesn't permit force pushes.",
    "The deadline is Friday. The syllabus does not mention exceptions.",
    "A field that isn't provided defaults to zero.",
    "The policy is silent on weekends, but the deadline is Monday.",
])
def test_preserve_substantive_answers(answer):
    assert not is_refusal(answer)
