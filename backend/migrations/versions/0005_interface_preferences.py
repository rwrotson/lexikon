from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_interface_preferences"
down_revision: str | None = "0004_word_user_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add interface preferences with defaults for existing accounts."""
    op.add_column(
        "users",
        sa.Column(
            "show_dictionary_sources", sa.Boolean(), nullable=False, server_default=sa.true()
        ),
    )
    op.add_column(
        "users", sa.Column("theme", sa.String(6), nullable=False, server_default="system")
    )
    op.add_column("users", sa.Column("default_word_language", sa.String(16), nullable=True))
    op.add_column(
        "users",
        sa.Column(
            "show_review_context_before_answer",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )


def downgrade() -> None:
    """Drop the interface preferences."""
    op.drop_column("users", "show_review_context_before_answer")
    op.drop_column("users", "default_word_language")
    op.drop_column("users", "theme")
    op.drop_column("users", "show_dictionary_sources")
