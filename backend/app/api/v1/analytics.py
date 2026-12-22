from typing import Literal

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.redis import get_redis
from app.models.enums import TransactionType
from app.models.user import User
from app.schemas.analytics import AnalyticsResponse
from app.services.analytics_service import get_analytics_summary
from app.services.pdf_service import build_monthly_pdf_statement

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("", response_model=AnalyticsResponse)
async def fetch_analytics(
    period: Literal["week", "month", "year"] = Query(default="week"),
    offset: int = Query(default=0, ge=-120, le=0),
    type: Literal["expense", "income"] = Query(default="expense"),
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
        tx_type=TransactionType(type),
        tz=tz,
        offset=offset,
    )


@router.get("/export-pdf")
async def export_monthly_pdf(
    year: int = Query(ge=2000, le=2100),
    month: int = Query(ge=1, le=12),
    tz: str = Query(default="UTC"),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> Response:
    """Download a monthly PDF statement of all expenses and income."""
    pdf_bytes, filename = await build_monthly_pdf_statement(
        db=db,
        redis=redis,
        user=current_user,
        year=year,
        month=month,
        tz=tz,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )
