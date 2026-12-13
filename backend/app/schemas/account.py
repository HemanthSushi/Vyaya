import re
import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import AccountType

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


class AccountCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    type: AccountType = AccountType.CARD
    icon: str = Field(default="💳", min_length=1, max_length=16)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    initial_balance: Decimal = Field(
        default=Decimal("0.00"), max_digits=14, decimal_places=2
    )
    is_default: bool = False

    @field_validator("name", "icon")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if not cleaned:
            raise ValueError("Value cannot be blank.")
        return cleaned

    @field_validator("currency")
    @classmethod
    def clean_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        upper = value.strip().upper()
        if not _CURRENCY_RE.fullmatch(upper):
            raise ValueError("Currency must be a 3-letter ISO code (e.g. INR, USD).")
        return upper


class AccountUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    type: AccountType | None = None
    icon: str | None = Field(default=None, min_length=1, max_length=16)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    initial_balance: Decimal | None = Field(
        default=None, max_digits=14, decimal_places=2
    )
    is_default: bool | None = None

    @field_validator("name", "icon")
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.strip().split())
        if not cleaned:
            raise ValueError("Value cannot be blank.")
        return cleaned

    @field_validator("currency")
    @classmethod
    def clean_optional_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        upper = value.strip().upper()
        if not _CURRENCY_RE.fullmatch(upper):
            raise ValueError("Currency must be a 3-letter ISO code (e.g. INR, USD).")
        return upper


class AccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    type: AccountType
    icon: str
    currency: str
    initial_balance: Decimal
    initial_balance_primary: Decimal = Decimal("0.00")
    current_balance: Decimal = Decimal("0.00")
    is_default: bool
    created_at: datetime
