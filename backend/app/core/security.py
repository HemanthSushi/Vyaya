import hashlib
import hmac
import re
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher

from app.core.config import settings

password_hasher = PasswordHash((Argon2Hasher(),))

_E164_RE = re.compile(r"^\+[1-9]\d{7,14}$")


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return password_hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plaintext password against an Argon2id hash."""
    return password_hasher.verify(plain_password, password_hash)


def normalize_mobile_number(raw: str) -> str:
    """Normalize a mobile number to E.164 format (+countrycode + number).

    10-digit local numbers without a '+' prefix default to +91 (India).
    """
    cleaned = re.sub(r"[\s\-().]", "", raw.strip())
    if not cleaned.startswith("+") and re.fullmatch(r"\d{10}", cleaned):
        cleaned = f"+91{cleaned}"
    if not _E164_RE.fullmatch(cleaned):
        raise ValueError(
            "Mobile number must be in valid E.164 format (e.g. +919876543210)."
        )
    return cleaned


def generate_otp() -> str:
    """Generate a cryptographically random 6-digit OTP."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp(user_id: uuid.UUID | str, otp: str) -> str:
    """Create an HMAC-SHA256 digest of the OTP bound to the user ID."""
    message = f"{user_id}:{otp}".encode("utf-8")
    key = settings.JWT_SECRET_KEY.encode("utf-8")
    return hmac.new(key, message, hashlib.sha256).hexdigest()


def verify_otp_hash(user_id: uuid.UUID | str, otp: str, expected_hash: str) -> bool:
    """Constant-time verification of a 6-digit OTP against its stored HMAC hash."""
    candidate = hash_otp(user_id, otp)
    return hmac.compare_digest(candidate, expected_hash)


def create_token(
    user_id: uuid.UUID | str,
    token_type: Literal["access", "refresh"],
    expires_delta: timedelta,
    token_version: int = 1,
) -> tuple[str, str]:
    """Create a signed JWT and return (encoded_jwt, jti)."""
    now = datetime.now(UTC)
    jti = str(uuid.uuid4())
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "type": token_type,
        "jti": jti,
        "ver": int(token_version),
        "iat": now,
        "exp": now + expires_delta,
    }
    encoded = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return encoded, jti


def create_access_token(
    user_id: uuid.UUID | str,
    token_version: int = 1,
) -> tuple[str, str]:
    """Create a short-lived JWT access token."""
    return create_token(
        user_id=user_id,
        token_type="access",
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        token_version=token_version,
    )


def create_refresh_token(
    user_id: uuid.UUID | str,
    token_version: int = 1,
) -> tuple[str, str]:
    """Create a longer-lived JWT refresh token."""
    return create_token(
        user_id=user_id,
        token_type="refresh",
        expires_delta=timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        token_version=token_version,
    )


def decode_token(token: str, expected_type: Literal["access", "refresh"]) -> dict[str, Any]:
    """Decode and validate a JWT access or refresh token."""
    payload = jwt.decode(
        token,
        settings.JWT_SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
    )
    if payload.get("type") != expected_type:
        raise jwt.InvalidTokenError("Unexpected token type.")
    if not payload.get("sub") or not payload.get("jti"):
        raise jwt.InvalidTokenError("Missing required token claims.")
    return payload
