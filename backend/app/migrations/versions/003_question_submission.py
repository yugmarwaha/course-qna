"""Scope optional client submission IDs to one author and course."""

import sqlalchemy as sa
from alembic import op

revision = "003"
down_revision = "002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("questions", sa.Column("submission_id", sa.String(32), nullable=True))
    op.create_unique_constraint(
        "uq_question_submission", "questions", ["course_id", "author_user_id", "submission_id"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_question_submission", "questions", type_="unique")
    op.drop_column("questions", "submission_id")
