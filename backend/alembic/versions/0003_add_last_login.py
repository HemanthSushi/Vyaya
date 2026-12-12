"""add last_login_at to users

Revision ID: 0003_add_last_login
Revises: 0002_add_account_balance
Create Date: 2026-12-12 23:52:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0003_add_last_login"
down_revision: Union[str, None] = "0002_add_account_balance"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        "UPDATE users SET last_login_at = COALESCE(updated_at, created_at, now()) WHERE is_verified = true"
    )


def downgrade() -> None:
    op.drop_column("users", "last_login_at")
