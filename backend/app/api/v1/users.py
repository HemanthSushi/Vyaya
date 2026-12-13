from datetime import UTC, datetime

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, invalidate_user_cache, prime_user_cache
from app.api.v1.auth import clear_auth_cookies, set_auth_cookies
from app.core.config import settings
from app.core.database import get_db
from app.core.redis import get_redis
from app.core.security import hash_password, verify_password
from app.models.account import Account
from app.models.category import Category
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.auth import MessageResponse, UserResponse
from app.schemas.user import (
    ChangePasswordRequest,
    DeleteAccountRequest,
    UpdateProfileRequest,
)
from app.services.auth_service import _issue_token_pair, revoke_refresh_session
from app.services.currency_service import get_supported_currencies
from app.services.otp_service import issue_and_send_otp, verify_user_otp

router = APIRouter(prefix="/users", tags=["users"])


@router.patch("/me", response_model=UserResponse)
async def update_me(
    payload: UpdateProfileRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> UserResponse:
    """Update profile fullname or primary/secondary currency preferences."""
    new_primary = payload.primary_currency or current_user.primary_currency
    new_secondary = payload.secondary_currency or current_user.secondary_currency

    if new_primary == new_secondary:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Primary and secondary currencies must be different.",
        )

    if payload.primary_currency is not None or payload.secondary_currency is not None:
        supported = await get_supported_currencies(redis)
        if new_primary not in supported:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported primary currency: {new_primary}.",
            )
        if new_secondary not in supported:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported secondary currency: {new_secondary}.",
            )

    db_user = await db.get(User, current_user.id)
    if db_user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")

    if payload.fullname is not None:
        db_user.fullname = payload.fullname
    db_user.primary_currency = new_primary
    db_user.secondary_currency = new_secondary

    await db.commit()
    await db.refresh(db_user)
    invalidate_user_cache(current_user.id)
    return UserResponse.model_validate(db_user)


@router.post("/me/password/send-otp", response_model=MessageResponse)
async def send_change_password_otp(
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Send a 6-digit email OTP before changing the signed-in user's password."""
    await issue_and_send_otp(
        redis=redis,
        user_id=current_user.id,
        email=current_user.email,
        fullname=current_user.fullname,
        enforce_cooldown=True,
        purpose="reset",
    )
    return MessageResponse(message="Verification code sent to your email.")


@router.post("/me/password", response_model=MessageResponse)
async def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Verify current password + email OTP, rotate token_version, and update password."""
    db_user = await db.get(User, current_user.id)
    if db_user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")

    if not verify_password(payload.current_password, db_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from your current password.",
        )

    await verify_user_otp(
        redis=redis,
        user_id=current_user.id,
        otp=payload.otp,
        purpose="reset",
    )

    db_user.password_hash = hash_password(payload.new_password)
    db_user.token_version = (db_user.token_version or 1) + 1
    db_user.updated_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(db_user)
    invalidate_user_cache(current_user.id)
    tokens = await _issue_token_pair(redis, db_user.id, db_user.token_version)
    set_auth_cookies(response, tokens)
    prime_user_cache(db_user)
    return MessageResponse(message="Password updated successfully.")


@router.post("/me/delete", response_model=MessageResponse)
async def delete_me(
    payload: DeleteAccountRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> MessageResponse:
    """Verify current password, permanently delete the user and all owned data, and clear session cookies."""
    db_user = await db.get(User, current_user.id)
    if db_user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")

    if not verify_password(payload.current_password, db_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    refresh_token = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    await revoke_refresh_session(redis=redis, refresh_token=refresh_token)
    await redis.delete(
        f"vyaya:otp:signup:{current_user.id}",
        f"vyaya:otp:reset:{current_user.id}",
        f"vyaya:otp_cooldown:signup:{current_user.id}",
        f"vyaya:otp_cooldown:reset:{current_user.id}",
    )

    # Delete transactions before categories to satisfy category_id RESTRICT FK
    await db.execute(delete(Transaction).where(Transaction.user_id == current_user.id))
    await db.execute(delete(Account).where(Account.user_id == current_user.id))
    await db.execute(delete(Category).where(Category.user_id == current_user.id))
    await db.execute(delete(User).where(User.id == current_user.id))
    await db.commit()

    invalidate_user_cache(current_user.id)
    clear_auth_cookies(response)
    return MessageResponse(message="Account deleted successfully.")
