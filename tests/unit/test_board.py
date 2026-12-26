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
