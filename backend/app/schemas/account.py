import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.enums import AccountType


class AccountCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    type: AccountType = AccountType.CARD
    icon: str = Field(default="💳", min_length=1, max_length=16)
    is_default: bool = False

    @field_validator("name", "icon")
    @classmethod
    def strip_text(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if not cleaned:
            raise ValueError("Value cannot be blank.")
        return cleaned


class AccountUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    type: AccountType | None = None
    icon: str | None = Field(default=None, min_length=1, max_length=16)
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


class AccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    type: AccountType
    icon: str
    is_default: bool
    created_at: datetime
