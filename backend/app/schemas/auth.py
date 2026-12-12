import re
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.security import normalize_mobile_number

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9_]{3,30}$")
_OTP_RE = re.compile(r"^\d{6}$")


class SignUpRequest(BaseModel):
    username: str = Field(min_length=3, max_length=30)
    fullname: str = Field(min_length=2, max_length=120)
    email: EmailStr
    mobile_number: str = Field(min_length=10, max_length=20)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if not _USERNAME_RE.fullmatch(cleaned):
            raise ValueError(
                "Username must be 3–30 characters using letters, numbers, or underscores."
            )
        return cleaned

    @field_validator("fullname")
    @classmethod
    def validate_fullname(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Full name must be at least 2 characters.")
        return cleaned

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile(cls, value: str) -> str:
        return normalize_mobile_number(value)


class VerifyOtpRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)

    @field_validator("otp")
    @classmethod
    def validate_otp(cls, value: str) -> str:
        cleaned = value.strip()
        if not _OTP_RE.fullmatch(cleaned):
            raise ValueError("OTP must be a 6-digit numeric code.")
        return cleaned


class ResendOtpRequest(BaseModel):
    email: EmailStr


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("otp")
    @classmethod
    def validate_otp(cls, value: str) -> str:
        cleaned = value.strip()
        if not _OTP_RE.fullmatch(cleaned):
            raise ValueError("OTP must be a 6-digit numeric code.")
        return cleaned


class SignInRequest(BaseModel):
    identifier: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    fullname: str
    email: EmailStr
    mobile_number: str
    is_verified: bool
    primary_currency: str
    secondary_currency: str
    last_login_at: datetime | None = None
    created_at: datetime


class SignUpResponse(BaseModel):
    message: str
    email: EmailStr
    requires_verification: bool = True
    otp_expires_in_seconds: int


class MessageResponse(BaseModel):
    message: str


class AuthResponse(BaseModel):
    message: str
    user: UserResponse
