from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_word_user_fields"
down_revision: str | None = "0003_web_sessions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the user's notes, tags, own examples and the manual-edit flag of the entry."""
    op.add_column("words", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column(
        "words",
        sa.Column(
            "tags", sa.ARRAY(sa.Text()), nullable=False, server_default=sa.text("'{}'::text[]")
        ),
    )
    op.add_column(
        "words",
        sa.Column(
            "own_examples",
            sa.ARRAY(sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::text[]"),
        ),
    )
    op.add_column(
        "words",
        sa.Column("entry_edited", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    """Drop the user fields."""
    op.drop_column("words", "entry_edited")
    op.drop_column("words", "own_examples")
    op.drop_column("words", "tags")
    op.drop_column("words", "notes")
