import json
import logging
import re
import uuid
from typing import Literal

import httpx
import redis.asyncio as aioredis
from fastapi import HTTPException, status

from app.core.config import settings
from app.core.redis import enforce_rate_limit
from app.core.security import generate_otp, hash_otp, verify_otp_hash

logger = logging.getLogger(__name__)

_EMAIL_FROM_RE = re.compile(r"^\s*(?P<name>.+?)\s*<(?P<email>[^>]+)>\s*$")
_BREVO_EMAIL_URL = "https://api.brevo.com/v3/smtp/email"

OtpPurpose = Literal["signup", "reset"]


def _otp_key(user_id: uuid.UUID | str, purpose: OtpPurpose = "signup") -> str:
    prefix = "vyaya:otp" if purpose == "signup" else "vyaya:pwd_reset"
    return f"{prefix}:{user_id}"


def _otp_cooldown_key(user_id: uuid.UUID | str, purpose: OtpPurpose = "signup") -> str:
    prefix = "vyaya:otp_cooldown" if purpose == "signup" else "vyaya:pwd_reset_cooldown"
    return f"{prefix}:{user_id}"


def _otp_hourly_key(user_id: uuid.UUID | str, purpose: OtpPurpose = "signup") -> str:
    prefix = "vyaya:otp_resend_hourly" if purpose == "signup" else "vyaya:pwd_reset_hourly"
    return f"{prefix}:{user_id}"


def _parse_sender(raw_from: str) -> dict[str, str]:
    match = _EMAIL_FROM_RE.match(raw_from)
    if match:
        return {"name": match.group("name").strip(), "email": match.group("email").strip()}
    return {"email": raw_from.strip()}


async def _send_via_brevo(
    email: str,
    fullname: str,
    otp: str,
    purpose: OtpPurpose = "signup",
) -> None:
    if not settings.BREVO_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Email OTP service is not configured (missing BREVO_API_KEY).",
        )

    expiry_minutes = max(1, settings.OTP_EXPIRE_SECONDS // 60)
    is_reset = purpose == "reset"
    subject = (
        f"{otp} is your Vyaya password reset code"
        if is_reset
        else f"{otp} is your Vyaya verification code"
    )
    heading = "Reset your Vyaya password" if is_reset else "Verify your Vyaya account"
    prompt = (
        f"Hi {fullname}, enter this 6-digit code to reset your password:"
        if is_reset
        else f"Hi {fullname}, enter this 6-digit code to finish setting up your account:"
    )

    payload = {
        "sender": _parse_sender(settings.EMAIL_FROM),
        "to": [{"email": email, "name": fullname}],
        "subject": subject,
        "textContent": (
            f"Hi {fullname},\n\n"
            f"Your Vyaya {'password reset' if is_reset else 'verification'} code is: {otp}\n\n"
            f"This code expires in {expiry_minutes} minutes.\n"
            "If you did not request this, you can safely ignore this email."
        ),
        "htmlContent": (
            "<div style='font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;"
            "max-width:440px;margin:0 auto;padding:24px;color:#0a0a0a;'>"
            f"<h2 style='margin:0 0 12px;font-size:20px;font-weight:700;'>{heading}</h2>"
            f"<p style='margin:0 0 20px;color:#525252;font-size:14px;'>{prompt}</p>"
            f"<div style='font-size:32px;font-weight:700;letter-spacing:8px;padding:16px 20px;"
            f"background:#f5f5f5;border-radius:12px;text-align:center;margin-bottom:20px;'>{otp}</div>"
            f"<p style='margin:0;color:#737373;font-size:12px;'>This code expires in {expiry_minutes} minutes.</p>"
            "</div>"
        ),
    }

    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.post(
            _BREVO_EMAIL_URL,
            headers={
                "api-key": settings.BREVO_API_KEY,
                "accept": "application/json",
                "content-type": "application/json",
            },
            json=payload,
        )

    if response.status_code >= 400:
        logger.error("Brevo API error %s: %s", response.status_code, response.text)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to send verification email right now. Please try again.",
        )


async def issue_and_send_otp(
    redis: aioredis.Redis,
    user_id: uuid.UUID,
    email: str,
    fullname: str,
    *,
    enforce_cooldown: bool = True,
    purpose: OtpPurpose = "signup",
) -> None:
    """Generate a 6-digit OTP, store its HMAC hash in Redis, and send via Brevo."""
    cooldown_key = _otp_cooldown_key(user_id, purpose)
    if enforce_cooldown:
        remaining = await redis.ttl(cooldown_key)
        if remaining and remaining > 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining}s before requesting another verification code.",
            )

    await enforce_rate_limit(
        redis,
        key=_otp_hourly_key(user_id, purpose),
        limit=5,
        window_seconds=3600,
        detail="Too many verification code requests. Please try again in an hour.",
    )

    otp = generate_otp()
    otp_record = json.dumps({"hash": hash_otp(user_id, otp), "attempts": 0})

    await redis.set(_otp_key(user_id, purpose), otp_record, ex=settings.OTP_EXPIRE_SECONDS)
    await redis.set(cooldown_key, "1", ex=settings.OTP_RESEND_COOLDOWN_SECONDS)

    try:
        if settings.OTP_PROVIDER == "console":
            logger.info("Vyaya %s OTP for %s (%s): %s", purpose, email, user_id, otp)
        else:
            await _send_via_brevo(
                email=email, fullname=fullname, otp=otp, purpose=purpose
            )
    except Exception:
        await redis.delete(cooldown_key)
        raise


async def verify_user_otp(
    redis: aioredis.Redis,
    user_id: uuid.UUID,
    otp: str,
    *,
    purpose: OtpPurpose = "signup",
) -> None:
    """Verify a submitted OTP against Redis, enforcing max attempts."""
    key = _otp_key(user_id, purpose)
    raw_record = await redis.get(key)
    if not raw_record:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code expired or not found. Please request a new code.",
        )

    record = json.loads(raw_record)
    expected_hash = record["hash"]
    attempts = int(record.get("attempts", 0))

    if not verify_otp_hash(user_id, otp, expected_hash):
        attempts += 1
        if attempts >= settings.OTP_MAX_ATTEMPTS:
            await redis.delete(key)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Too many invalid attempts. Please request a new verification code.",
            )

        ttl = await redis.ttl(key)
        ttl_seconds = ttl if ttl and ttl > 0 else settings.OTP_EXPIRE_SECONDS
        await redis.set(
            key,
            json.dumps({"hash": expected_hash, "attempts": attempts}),
            ex=ttl_seconds,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid verification code.",
        )

    await redis.delete(key, _otp_cooldown_key(user_id, purpose))


async def clear_user_otp_keys(
    redis: aioredis.Redis,
    user_id: uuid.UUID | str,
) -> None:
    """Delete all signup/reset OTP, cooldown, and hourly counter keys for a user."""
    await redis.delete(
        _otp_key(user_id, "signup"),
        _otp_key(user_id, "reset"),
        _otp_cooldown_key(user_id, "signup"),
        _otp_cooldown_key(user_id, "reset"),
        _otp_hourly_key(user_id, "signup"),
        _otp_hourly_key(user_id, "reset"),
    )
