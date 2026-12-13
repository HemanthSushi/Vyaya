import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

import jwt
import redis.asyncio as aioredis
from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.constants import STANDARD_CATEGORIES
from app.core.redis import enforce_rate_limit
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    normalize_mobile_number,
    verify_password,
)
from app.models.category import Category
from app.models.enums import TransactionType
from app.models.user import User
from app.schemas.auth import SignInRequest, SignUpRequest
from app.services.otp_service import issue_and_send_otp, verify_user_otp


@dataclass(slots=True)
class TokenPair:
    access_token: str
    refresh_token: str


def _refresh_key(jti: str) -> str:
    return f"vyaya:refresh:{jti}"


async def _issue_token_pair(
    redis: aioredis.Redis,
    user_id: uuid.UUID,
    token_version: int = 1,
) -> TokenPair:
    access_token, _ = create_access_token(user_id, token_version=token_version)
    refresh_token, refresh_jti = create_refresh_token(user_id, token_version=token_version)
    await redis.set(
        _refresh_key(refresh_jti),
        str(user_id),
        ex=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )
    return TokenPair(access_token=access_token, refresh_token=refresh_token)


def _seed_standard_categories(db: AsyncSession, user_id: uuid.UUID) -> None:
    categories = [
        Category(
            user_id=user_id,
            name=item["name"],
            emoji=item["emoji"],
            type=TransactionType(item["type"]),
        )
        for item in STANDARD_CATEGORIES
    ]
    db.add_all(categories)


async def register_user(
    db: AsyncSession,
    redis: aioredis.Redis,
    payload: SignUpRequest,
) -> User:
    """Create a pending unverified user (or refresh an unverified one) and email an OTP."""
    username = payload.username.strip().lower()
    email = payload.email.strip().lower()
    mobile_number = normalize_mobile_number(payload.mobile_number)

    existing_stmt = select(User).where(
        or_(
            User.username == username,
            User.email == email,
            User.mobile_number == mobile_number,
        )
    )
    existing_users = list((await db.scalars(existing_stmt)).all())

    pending_same_email: User | None = None
    for existing in existing_users:
        if existing.is_verified:
            if existing.email == email:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered.")
            if existing.username == username:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username is already taken.")
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Mobile number is already registered.")

        if existing.email == email:
            pending_same_email = existing

    if pending_same_email is not None:
        for existing in existing_users:
            if existing.id != pending_same_email.id:
                if existing.username == username:
                    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username is already taken.")
                if existing.mobile_number == mobile_number:
                    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Mobile number is already registered.")

        pending_same_email.username = username
        pending_same_email.fullname = payload.fullname.strip()
        pending_same_email.mobile_number = mobile_number
        pending_same_email.password_hash = hash_password(payload.password)
        user = pending_same_email
    else:
        if existing_users:
            existing = existing_users[0]
            if existing.username == username:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username is already taken.")
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Mobile number is already registered.")

        user = User(
            username=username,
            fullname=payload.fullname.strip(),
            email=email,
            mobile_number=mobile_number,
            password_hash=hash_password(payload.password),
            is_verified=False,
        )
        db.add(user)

    await db.commit()
    await db.refresh(user)

    await issue_and_send_otp(
        redis=redis,
        user_id=user.id,
        email=user.email,
        fullname=user.fullname,
        enforce_cooldown=True,
    )
    return user


async def verify_signup_otp(
    db: AsyncSession,
    redis: aioredis.Redis,
    email: str,
    otp: str,
) -> tuple[User, TokenPair]:
    """Verify OTP, mark user verified, seed standard categories, and return session tokens."""
    normalized_email = email.strip().lower()
    user = await db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    if user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account is already verified. Please sign in.",
        )

    await verify_user_otp(redis=redis, user_id=user.id, otp=otp)

    user.is_verified = True
    user.last_login_at = datetime.now(UTC)
    _seed_standard_categories(db, user.id)
    await db.commit()
    await db.refresh(user)

    tokens = await _issue_token_pair(redis, user.id, user.token_version)
    return user, tokens


async def resend_signup_otp(
    db: AsyncSession,
    redis: aioredis.Redis,
    email: str,
) -> None:
    """Resend an email OTP for an unverified user account."""
    normalized_email = email.strip().lower()
    user = await db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        # Avoid leaking whether an email exists.
        return
    if user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account is already verified. Please sign in.",
        )

    await issue_and_send_otp(
        redis=redis,
        user_id=user.id,
        email=user.email,
        fullname=user.fullname,
        enforce_cooldown=True,
    )


async def authenticate_user(
    db: AsyncSession,
    redis: aioredis.Redis,
    payload: SignInRequest,
    client_ip: str,
) -> tuple[User, TokenPair]:
    """Authenticate via username, email, or mobile_number and issue JWT cookies."""
    raw_identifier = payload.identifier.strip()
    lowered = raw_identifier.lower()

    await enforce_rate_limit(
        redis,
        key=f"vyaya:login_rl:{client_ip}:{lowered}",
        limit=10,
        window_seconds=900,
        detail="Too many sign-in attempts. Please try again in 15 minutes.",
    )

    filters = [User.username == lowered, User.email == lowered]
    try:
        normalized_phone = normalize_mobile_number(raw_identifier)
        filters.append(User.mobile_number == normalized_phone)
    except ValueError:
        pass

    user = await db.scalar(select(User).where(or_(*filters)))
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials.",
        )

    if not user.is_verified:
        try:
            await issue_and_send_otp(
                redis=redis,
                user_id=user.id,
                email=user.email,
                fullname=user.fullname,
                enforce_cooldown=True,
            )
        except HTTPException as exc:
            # Allow redirecting to OTP screen even if a recent OTP is still within cooldown.
            if exc.status_code != status.HTTP_429_TOO_MANY_REQUESTS:
                raise

        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "ACCOUNT_NOT_VERIFIED",
                "message": "Your email is not verified yet. Enter the verification code sent to your inbox.",
                "email": user.email,
            },
        )

    now = datetime.now(UTC)
    user.last_login_at = now
    user.updated_at = now
    await db.commit()
    tokens = await _issue_token_pair(redis, user.id, user.token_version)
    return user, tokens


async def rotate_refresh_session(
    db: AsyncSession,
    redis: aioredis.Redis,
    refresh_token: str | None,
) -> tuple[User, TokenPair]:
    """Validate and rotate a refresh token, returning fresh access & refresh tokens."""
    if not refresh_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing refresh token.")

    try:
        payload = decode_token(refresh_token, expected_type="refresh")
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired refresh token.") from exc

    jti = str(payload["jti"])
    sub = str(payload["sub"])
    stored_user_id = await redis.get(_refresh_key(jti))
    if stored_user_id != sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh session revoked or expired.")

    try:
        user_uuid = uuid.UUID(sub)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject.") from exc

    user = await db.get(User, user_uuid)
    token_version = payload.get("ver")
    if (
        user is None
        or not user.is_verified
        or not isinstance(token_version, int)
        or token_version != user.token_version
    ):
        await redis.delete(_refresh_key(jti))
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User session invalid.")

    await redis.delete(_refresh_key(jti))
    now = datetime.now(UTC)
    user.last_login_at = now
    user.updated_at = now
    await db.commit()
    tokens = await _issue_token_pair(redis, user.id, user.token_version)
    return user, tokens


async def revoke_refresh_session(redis: aioredis.Redis, refresh_token: str | None) -> None:
    """Revoke the active refresh token in Redis on logout."""
    if not refresh_token:
        return
    try:
        payload = decode_token(refresh_token, expected_type="refresh")
        await redis.delete(_refresh_key(str(payload["jti"])))
    except jwt.PyJWTError:
        return


async def request_password_reset(
    db: AsyncSession,
    redis: aioredis.Redis,
    email: str,
) -> None:
    """Send a password-reset OTP via Brevo for verified accounts without leaking existence."""
    normalized_email = email.strip().lower()
    user = await db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_verified:
        return

    await issue_and_send_otp(
        redis=redis,
        user_id=user.id,
        email=user.email,
        fullname=user.fullname,
        enforce_cooldown=True,
        purpose="reset",
    )


async def reset_password_with_otp(
    db: AsyncSession,
    redis: aioredis.Redis,
    email: str,
    otp: str,
    new_password: str,
) -> tuple[User, TokenPair]:
    """Verify reset OTP, update Argon2id password hash, and issue fresh session tokens."""
    normalized_email = email.strip().lower()
    user = await db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid reset request.",
        )

    await verify_user_otp(redis=redis, user_id=user.id, otp=otp, purpose="reset")

    user.password_hash = hash_password(new_password)
    user.token_version = (user.token_version or 1) + 1
    now = datetime.now(UTC)
    user.last_login_at = now
    user.updated_at = now
    await db.commit()
    await db.refresh(user)

    tokens = await _issue_token_pair(redis, user.id, user.token_version)
    return user, tokens
