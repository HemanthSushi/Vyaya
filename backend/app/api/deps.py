import json
import uuid
from datetime import datetime

import jwt
import redis.asyncio as aioredis
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.redis import get_redis
from app.core.security import decode_token
from app.models.user import User

_USER_CACHE_TTL_SECONDS = 30
_DELETED_USER_SENTINEL = "__DELETED__"


def _user_cache_key(user_id: uuid.UUID) -> str:
    return f"vyaya:user_cache:{user_id}"


def _serialize_user(user: User) -> str:
    return json.dumps(
        {
            "id": str(user.id),
            "username": user.username,
            "fullname": user.fullname,
            "email": user.email,
            "mobile_number": user.mobile_number,
            "is_verified": bool(user.is_verified),
            "primary_currency": user.primary_currency,
            "secondary_currency": user.secondary_currency,
            "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
            "token_version": int(user.token_version or 1),
            "created_at": user.created_at.isoformat(),
            "updated_at": user.updated_at.isoformat(),
        }
    )


def _deserialize_user(raw: str | bytes) -> User:
    raw_text = raw.decode("utf-8") if isinstance(raw, bytes) else raw
    data = json.loads(raw_text)
    return User(
        id=uuid.UUID(data["id"]),
        username=data["username"],
        fullname=data["fullname"],
        email=data["email"],
        mobile_number=data["mobile_number"],
        password_hash="",
        is_verified=bool(data["is_verified"]),
        primary_currency=data["primary_currency"],
        secondary_currency=data["secondary_currency"],
        last_login_at=(
            datetime.fromisoformat(data["last_login_at"])
            if data.get("last_login_at")
            else None
        ),
        token_version=int(data["token_version"]),
        created_at=datetime.fromisoformat(data["created_at"]),
        updated_at=datetime.fromisoformat(data["updated_at"]),
    )


async def invalidate_user_cache(
    redis: aioredis.Redis,
    user_id: uuid.UUID,
    *,
    deleted: bool = False,
) -> None:
    """Evict or tombstone a user's shared Redis auth cache across all worker processes."""
    key = _user_cache_key(user_id)
    if deleted:
        await redis.set(key, _DELETED_USER_SENTINEL, ex=60)
    else:
        await redis.delete(key)


async def prime_user_cache(redis: aioredis.Redis, user: User) -> None:
    """Warm/update the shared Redis auth cache across all worker processes."""
    await redis.set(_user_cache_key(user.id), _serialize_user(user), ex=_USER_CACHE_TTL_SECONDS)


def _extract_access_token(request: Request) -> str | None:
    token = request.cookies.get(settings.ACCESS_COOKIE_NAME)
    if token:
        return token
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        return auth_header.removeprefix("Bearer ").strip()
    return None


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> User:
    """Resolve and verify the currently authenticated user across shared Redis auth cache."""
    token = _extract_access_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )

    try:
        payload = decode_token(token, expected_type="access")
        user_id = uuid.UUID(str(payload["sub"]))
    except (jwt.PyJWTError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token.",
        ) from exc

    cached_raw = await redis.get(_user_cache_key(user_id))
    if cached_raw == _DELETED_USER_SENTINEL:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
        )
    if cached_raw:
        user = _deserialize_user(cached_raw)
    else:
        db_user = await db.get(User, user_id)
        if db_user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found.",
            )
        user = db_user
        await prime_user_cache(redis, user)

    if not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is not verified.",
        )

    token_version = payload.get("ver")
    expected_version = user.token_version if user.token_version is not None else 1
    if not isinstance(token_version, int) or token_version != expected_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer valid. Please sign in again.",
        )
    return user
