"""add currency column to accounts

Revision ID: 0004_add_account_currency
Revises: 0003_add_last_login
Create Date: 2026-12-13 16:05:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0004_add_account_currency"
down_revision: Union[str, None] = "0003_add_last_login"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "accounts",
        sa.Column("currency", sa.String(length=3), nullable=False, server_default="INR"),
    )
    # Backfill existing accounts with their dominant transaction base_currency so accounts
    # belonging to users who already switched primary_currency keep their original starting currency.
    op.execute(
        """
        UPDATE accounts AS a
        SET currency = COALESCE(
            (
                SELECT t.base_currency
                FROM transactions AS t
                WHERE t.account_id = a.id
                GROUP BY t.base_currency
                ORDER BY COUNT(*) DESC, MAX(t.transacted_at) DESC
                LIMIT 1
            ),
            (
                SELECT u.primary_currency
                FROM users AS u
                WHERE u.id = a.user_id
            ),
            'INR'
        )
        """
    )


def downgrade() -> None:
    op.drop_column("accounts", "currency")
