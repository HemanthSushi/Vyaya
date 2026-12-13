import re

from pydantic import BaseModel, Field, field_validator, model_validator

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_OTP_RE = re.compile(r"^\d{6}$")


class UpdateProfileRequest(BaseModel):
    fullname: str | None = Field(default=None, min_length=2, max_length=120)
    primary_currency: str | None = Field(default=None, min_length=3, max_length=3)
    secondary_currency: str | None = Field(default=None, min_length=3, max_length=3)

    @field_validator("fullname")
    @classmethod
    def clean_fullname(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("primary_currency", "secondary_currency")
    @classmethod
    def clean_currency(cls, value: str | None) -> str | None:
        if value is None:
            return None
        upper = value.strip().upper()
        if not _CURRENCY_RE.fullmatch(upper):
            raise ValueError("Currency must be a 3-letter ISO code (e.g. INR, USD).")
        return upper

    @model_validator(mode="after")
    def validate_distinct_currencies(self) -> "UpdateProfileRequest":
        if (
            self.primary_currency is not None
            and self.secondary_currency is not None
            and self.primary_currency == self.secondary_currency
        ):
            raise ValueError("Primary and secondary currencies must be different.")
        return self


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    otp: str = Field(min_length=6, max_length=6)

    @field_validator("otp")
    @classmethod
    def validate_otp(cls, value: str) -> str:
        cleaned = value.strip()
        if not _OTP_RE.fullmatch(cleaned):
            raise ValueError("OTP must be a 6-digit numeric code.")
        return cleaned


class DeleteAccountRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
