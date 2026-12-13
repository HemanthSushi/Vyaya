import time
import uuid

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.security import decode_token
from app.models.user import User

_USER_CACHE_TTL_SECONDS = 30.0
_USER_CACHE_MAX_SIZE = 512
_user_cache: dict[uuid.UUID, tuple[float, dict[str, object]]] = {}


def invalidate_user_cache(user_id: uuid.UUID) -> None:
    """Evict a user's cached profile after profile, password, login, or delete mutations."""
    _user_cache.pop(user_id, None)


def prime_user_cache(user: User) -> None:
    """Warm the in-process cache right after login, OTP verify, refresh, or reset."""
    if len(_user_cache) >= _USER_CACHE_MAX_SIZE:
        _user_cache.clear()
    _user_cache[user.id] = (time.monotonic() + _USER_CACHE_TTL_SECONDS, _snapshot_user(user))


def _snapshot_user(user: User) -> dict[str, object]:
    return {
        "id": user.id,
        "username": user.username,
        "fullname": user.fullname,
        "email": user.email,
        "mobile_number": user.mobile_number,
        "password_hash": user.password_hash,
        "is_verified": user.is_verified,
        "primary_currency": user.primary_currency,
        "secondary_currency": user.secondary_currency,
        "last_login_at": user.last_login_at,
        "token_version": user.token_version,
        "created_at": user.created_at,
        "updated_at": user.updated_at,
    }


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
) -> User:
    """Resolve and verify the currently authenticated user from the access JWT."""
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

    now = time.monotonic()
    cached = _user_cache.get(user_id)
    if cached is not None and cached[0] > now:
        user = User(**cached[1])
    else:
        user = await db.get(User, user_id)
        if user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User not found.",
            )
        if len(_user_cache) >= _USER_CACHE_MAX_SIZE:
            _user_cache.clear()
        _user_cache[user_id] = (now + _USER_CACHE_TTL_SECONDS, _snapshot_user(user))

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
