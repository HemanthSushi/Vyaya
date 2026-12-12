from typing import Literal

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.redis import get_redis
from app.models.enums import TransactionType
from app.models.user import User
from app.schemas.analytics import AnalyticsResponse
from app.services.analytics_service import get_analytics_summary

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("", response_model=AnalyticsResponse)
async def fetch_analytics(
    period: Literal["week", "month", "year"] = Query(default="week"),
    type: TransactionType = Query(default=TransactionType.EXPENSE),
    tz: str = Query(default="UTC"),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> AnalyticsResponse:
    """Return period bar chart series, average line, trend percentage, and category breakdown."""
    return await get_analytics_summary(
        db=db,
        redis=redis,
        user=current_user,
        period=period,
        tx_type=type,
        tz=tz,
    )
