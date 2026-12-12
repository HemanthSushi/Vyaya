import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.redis import get_redis
from app.models.user import User
from app.schemas.auth import UserResponse
from app.schemas.user import UpdateProfileRequest
from app.services.currency_service import get_supported_currencies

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

    if payload.fullname is not None:
        current_user.fullname = payload.fullname
    current_user.primary_currency = new_primary
    current_user.secondary_currency = new_secondary

    await db.commit()
    await db.refresh(current_user)
    return UserResponse.model_validate(current_user)
