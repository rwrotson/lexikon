from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_oidc_subject"
down_revision: str | None = "0006_review_snapshots"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Link users to their Keycloak accounts."""
    op.add_column("users", sa.Column("oidc_subject", sa.String(length=255), nullable=True))
    op.create_unique_constraint("users_oidc_subject_key", "users", ["oidc_subject"])


def downgrade() -> None:
    """Drop the links; the next login restores them by verified email."""
    op.drop_constraint("users_oidc_subject_key", "users", type_="unique")
    op.drop_column("users", "oidc_subject")
