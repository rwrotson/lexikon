from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_word_entry"
down_revision: str | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Store the dictionary entry shown when a word was captured."""
    op.add_column("words", sa.Column("entry", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    """Drop dictionary entries."""
    op.drop_column("words", "entry")
