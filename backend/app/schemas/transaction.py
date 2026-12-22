import re
import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, Field, field_validator

from app.models.enums import TransactionType

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


class TransactionCreateRequest(BaseModel):
    type: TransactionType
    category_id: uuid.UUID | None = None
    account_id: uuid.UUID | None = None
    to_account_id: uuid.UUID | None = None
    base_amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    base_currency: str | None = Field(default=None, min_length=3, max_length=3)
    secondary_currency: str | None = Field(default=None, min_length=3, max_length=3)
    note: str | None = Field(default=None, max_length=280)
    transacted_at: datetime | None = None

    @field_validator("base_currency", "secondary_currency")
    @classmethod
    def clean_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        upper = value.strip().upper()
        if not _CURRENCY_RE.fullmatch(upper):
            raise ValueError("Currency must be a 3-letter ISO code.")
        return upper

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class TransactionUpdateRequest(BaseModel):
    type: TransactionType | None = None
    category_id: uuid.UUID | None = None
    account_id: uuid.UUID | None = None
    to_account_id: uuid.UUID | None = None
    clear_account: bool = False
    base_amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    base_currency: str | None = Field(default=None, min_length=3, max_length=3)
    secondary_currency: str | None = Field(default=None, min_length=3, max_length=3)
    note: str | None = Field(default=None, max_length=280)
    transacted_at: datetime | None = None

    @field_validator("base_currency", "secondary_currency")
    @classmethod
    def clean_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        upper = value.strip().upper()
        if not _CURRENCY_RE.fullmatch(upper):
            raise ValueError("Currency must be a 3-letter ISO code.")
        return upper

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class TransactionResponse(BaseModel):
    id: uuid.UUID
    type: TransactionType
    account_id: uuid.UUID | None
    account_name: str | None
    account_icon: str | None
    to_account_id: uuid.UUID | None = None
    to_account_name: str | None = None
    to_account_icon: str | None = None
    category_id: uuid.UUID | None
    category_name: str
    category_emoji: str
    base_amount: Decimal
    base_currency: str
    converted_amount: Decimal
    secondary_currency: str
    exchange_rate_used: Decimal
    display_amount: Decimal
    display_currency: str
    display_secondary_amount: Decimal
    display_secondary_currency: str
    note: str | None
    transacted_at: datetime
    created_at: datetime


class TransactionDayGroup(BaseModel):
    date: str
    label: str
    expense_total_primary: Decimal
    income_total_primary: Decimal
    transactions: list[TransactionResponse]


class TransactionFeedResponse(BaseModel):
    primary_currency: str
    secondary_currency: str
    weekly_spent: Decimal
    weekly_spent_secondary: Decimal
    weekly_income: Decimal = Decimal("0.00")
    total_count: int
    has_more: bool
    days: list[TransactionDayGroup]
