from datetime import datetime
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app.database import Base
from app.models import Category, Course, Post, Question, QuestionCategory, User
from app.services.qa_service import list_questions


@pytest.fixture
def board():
    engine = create_engine("sqlite://")
    tables = (User, Course, Category, Question, Post, QuestionCategory)
    Base.metadata.create_all(engine, tables=[m.__table__ for m in tables])
    with Session(engine) as session:
        session.add(User(id="u", username="reader"))
        for i in (1, 2):
            session.add(Course(id=i, name=str(i), semester="Fall"))
            session.add(Category(id=i, name=str(i), course_id=1))
        for i in (1, 2, 3):
            session.add(Question(
                id=i, course_id=2 if i == 3 else 1, author_user_id="u",
                title=str(i), body="needle" if i == 1 else "other",
                status="CLOSED" if i == 1 else "OPEN", created_at=datetime(2026, 1, 1),
            ))
        for i in (1, 2):
            session.add(QuestionCategory(question_id=1, category_id=i))
            session.add(Post(question_id=1, author_user_id="u", author_role="STAFF",
                             body="reply", kind="ANSWER", is_accepted=i == 2))
        session.commit()
        yield session


async def test_board_aggregates_without_loading_replies(board):
    statements = []
    event.listen(board.bind, "before_cursor_execute", lambda *args: statements.append(args[2]))
    db = AsyncMock()
    db.execute.side_effect = board.execute
    rows = await list_questions(db, 1)
    assert len(statements) == 4
    assert all("posts.body" not in sql for sql in statements)
    assert [(r["id"], r["post_count"], r["has_accepted_answer"]) for r in rows] == [
        (2, 0, False), (1, 2, True)
    ]
    filtered = await list_questions(db, 1, 2, "CLOSED", "needle")
    assert filtered == rows[1:]
    assert {c.id for c in filtered[0]["categories"]} == {1, 2}
    assert not await list_questions(db, 1, 2, "OPEN")


async def test_retries_are_scoped_to_submission_author_and_course(board):
    from types import SimpleNamespace
    from uuid import uuid4

    from app.common.exceptions import ConflictError
    from app.schemas.qa import QuestionCreate
    from app.services.qa_service import create_question

    db = AsyncMock()
    db.add = board.add
    for name in ("execute", "scalar", "flush", "rollback"):
        getattr(db, name).side_effect = getattr(board, name)
    board.add(User(id="v", username="other"))
    board.add(Category(id=3, name="topic", course_id=2))
    board.commit()
    data = QuestionCreate(title="question", body="body", category_ids=[1, 2], submission_id=uuid4())

    async def submit(body, author="u", course=1):
        thread, created = await create_question(db, course, SimpleNamespace(id=author), body)
        result = thread.id, created
        board.commit()
        return result

    first, created = await submit(data)
    assert created
    assert await submit(data.model_copy(update={"category_ids": [2, 1]})) == (first, False)
    with pytest.raises(ConflictError):
        await submit(data.model_copy(update={"body": "different"}))
    assert (await submit(data, author="v"))[1]
    assert (await submit(data.model_copy(update={"category_ids": [3]}), course=2))[1]
    assert (await submit(data.model_copy(update={"submission_id": uuid4()})))[1]
    legacy = data.model_copy(update={"submission_id": None})
    assert await submit(legacy) != await submit(legacy)
