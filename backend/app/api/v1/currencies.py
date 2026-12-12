import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.redis import get_redis
from app.models.user import User
from app.schemas.currency import CurrenciesResponse, CurrencyItem, ExchangeRateResponse
from app.services.currency_service import get_exchange_rate, get_supported_currencies

router = APIRouter(prefix="/currencies", tags=["currencies"])


@router.get("", response_model=CurrenciesResponse)
async def list_currencies(
    redis: aioredis.Redis = Depends(get_redis),
    _: User = Depends(get_current_user),
) -> CurrenciesResponse:
    """List supported ISO currencies."""
    mapping = await get_supported_currencies(redis)
    return CurrenciesResponse(
        currencies=[CurrencyItem(code=code, name=name) for code, name in mapping.items()]
    )


@router.get("/rate", response_model=ExchangeRateResponse)
async def fetch_rate(
    from_currency: str = Query(alias="from", min_length=3, max_length=3),
    to_currency: str = Query(alias="to", min_length=3, max_length=3),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    _: User = Depends(get_current_user),
) -> ExchangeRateResponse:
    """Return the cached daily exchange rate between two currencies."""
    quote = await get_exchange_rate(
        db=db,
        redis=redis,
        base_currency=from_currency,
        target_currency=to_currency,
    )
    return ExchangeRateResponse(
        from_currency=quote.from_currency,
        to_currency=quote.to_currency,
        rate=quote.rate,
        rate_date=quote.rate_date,
        is_fallback=quote.is_fallback,
    )
