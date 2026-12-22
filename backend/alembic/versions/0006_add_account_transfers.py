"""add between-account transfers support to transactions

Revision ID: 0006_add_account_transfers
Revises: 0005_add_user_token_version
Create Date: 2026-12-22 11:45:00

"""
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0006_add_account_transfers"
down_revision: str | None = "0005_add_user_token_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # PostgreSQL requires committing ALTER TYPE ... ADD VALUE before referencing the new value.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE transaction_type ADD VALUE IF NOT EXISTS 'transfer'")

    op.add_column(
        "transactions",
        sa.Column(
            "to_account_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("accounts.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_transactions_to_account_id", "transactions", ["to_account_id"])
    op.alter_column(
        "transactions",
        "category_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
    )
    op.create_check_constraint(
        "ck_transactions_transfer_accounts",
        "transactions",
        "type <> 'transfer' OR (account_id IS NOT NULL AND to_account_id IS NOT NULL AND account_id <> to_account_id)",
    )


def downgrade() -> None:
    # Note: PostgreSQL does not support dropping an individual enum value without recreating the type.
    op.drop_constraint("ck_transactions_transfer_accounts", "transactions", type_="check")
    op.execute("DELETE FROM transactions WHERE type = 'transfer'")
    op.alter_column(
        "transactions",
        "category_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
    )
    op.drop_index("ix_transactions_to_account_id", table_name="transactions")
    op.drop_column("transactions", "to_account_id")
