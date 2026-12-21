from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_review_snapshots"
down_revision: str | None = "0005_interface_preferences"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the assigned interval and the schedule before the answer; older reviews have none."""
    op.add_column("reviews", sa.Column("interval_days", sa.Integer(), nullable=True))
    op.add_column(
        "reviews", sa.Column("previous_due_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("reviews", sa.Column("previous_interval_days", sa.Integer(), nullable=True))
    op.add_column("reviews", sa.Column("previous_ease", sa.Float(), nullable=True))
    op.add_column("reviews", sa.Column("previous_repetitions", sa.Integer(), nullable=True))


def downgrade() -> None:
    """Drop the schedule snapshots."""
    op.drop_column("reviews", "previous_repetitions")
    op.drop_column("reviews", "previous_ease")
    op.drop_column("reviews", "previous_interval_days")
    op.drop_column("reviews", "previous_due_at")
    op.drop_column("reviews", "interval_days")
