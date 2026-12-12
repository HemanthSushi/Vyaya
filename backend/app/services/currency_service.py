import json
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal, ROUND_HALF_UP

import httpx
import redis.asyncio as aioredis
from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.exchange_rate import ExchangeRate

logger = logging.getLogger(__name__)

_RATE_CACHE_TTL_SECONDS = 86400
_CURRENCIES_CACHE_KEY = "vyaya:currencies:supported"
_CURRENCIES_CACHE_TTL_SECONDS = 7 * 86400

FALLBACK_CURRENCIES: dict[str, str] = {
    "AUD": "Australian Dollar",
    "CAD": "Canadian Dollar",
    "CHF": "Swiss Franc",
    "CNY": "Chinese Renminbi Yuan",
    "EUR": "Euro",
    "GBP": "British Pound",
    "HKD": "Hong Kong Dollar",
    "IDR": "Indonesian Rupiah",
    "INR": "Indian Rupee",
    "JPY": "Japanese Yen",
    "KRW": "South Korean Won",
    "MXN": "Mexican Peso",
    "MYR": "Malaysian Ringgit",
    "NZD": "New Zealand Dollar",
    "PHP": "Philippine Peso",
    "SEK": "Swedish Krona",
    "SGD": "Singapore Dollar",
    "THB": "Thai Baht",
    "TRY": "Turkish Lira",
    "USD": "United States Dollar",
    "ZAR": "South African Rand",
}


@dataclass(slots=True)
class RateQuote:
    from_currency: str
    to_currency: str
    rate: Decimal
    rate_date: date
    is_fallback: bool = False


def _rate_cache_key(base: str, target: str, rate_date: date) -> str:
    return f"vyaya:rate:{base}:{target}:{rate_date.isoformat()}"


def quantize_amount(value: Decimal, places: int = 2) -> Decimal:
    """Round a Decimal amount cleanly using ROUND_HALF_UP."""
    quantum = Decimal(10) ** -places
    return value.quantize(quantum, rounding=ROUND_HALF_UP)


async def get_supported_currencies(redis: aioredis.Redis) -> dict[str, str]:
    """Return supported ISO currency codes mapped to full names."""
    cached = await redis.get(_CURRENCIES_CACHE_KEY)
    if cached:
        return json.loads(cached)

    url = f"{settings.EXCHANGE_RATE_API_URL.rstrip('/')}/currencies"
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            response = await client.get(url)
            response.raise_for_status()
            data = response.json()
        if isinstance(data, dict) and data:
            normalized = {str(k).upper(): str(v) for k, v in sorted(data.items())}
            await redis.set(
                _CURRENCIES_CACHE_KEY,
                json.dumps(normalized),
                ex=_CURRENCIES_CACHE_TTL_SECONDS,
            )
            return normalized
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Failed to fetch Frankfurter currencies list, using fallback: %s", exc)

    return FALLBACK_CURRENCIES


async def _upsert_rate_in_db(
    db: AsyncSession,
    base_currency: str,
    target_currency: str,
    rate: Decimal,
    rate_date: date,
) -> None:
    stmt = (
        pg_insert(ExchangeRate)
        .values(
            base_currency=base_currency,
            target_currency=target_currency,
            rate=rate,
            rate_date=rate_date,
            fetched_at=datetime.now(UTC),
        )
        .on_conflict_do_update(
            index_elements=["base_currency", "target_currency", "rate_date"],
            set_={"rate": rate, "fetched_at": datetime.now(UTC)},
        )
    )
    await db.execute(stmt)
    await db.commit()


async def _get_latest_db_rate(
    db: AsyncSession,
    base_currency: str,
    target_currency: str,
    exact_date: date | None = None,
) -> ExchangeRate | None:
    stmt = select(ExchangeRate).where(
        ExchangeRate.base_currency == base_currency,
        ExchangeRate.target_currency == target_currency,
    )
    if exact_date is not None:
        stmt = stmt.where(ExchangeRate.rate_date == exact_date)
    else:
        stmt = stmt.order_by(desc(ExchangeRate.rate_date), desc(ExchangeRate.fetched_at)).limit(1)
    return await db.scalar(stmt)


async def get_exchange_rate(
    db: AsyncSession,
    redis: aioredis.Redis,
    base_currency: str,
    target_currency: str,
) -> RateQuote:
    """Resolve daily exchange rate using Redis -> DB -> Frankfurter API -> latest DB fallback."""
    base = base_currency.strip().upper()
    target = target_currency.strip().upper()
    today_utc = datetime.now(UTC).date()

    if base == target:
        return RateQuote(
            from_currency=base,
            to_currency=target,
            rate=Decimal("1.00000000"),
            rate_date=today_utc,
            is_fallback=False,
        )

    # 1. Redis fast cache
    cache_key = _rate_cache_key(base, target, today_utc)
    cached_raw = await redis.get(cache_key)
    if cached_raw:
        payload = json.loads(cached_raw)
        return RateQuote(
            from_currency=base,
            to_currency=target,
            rate=Decimal(payload["rate"]),
            rate_date=date.fromisoformat(payload["rate_date"]),
            is_fallback=False,
        )

    # 2. PostgreSQL cache for today
    today_row = await _get_latest_db_rate(db, base, target, exact_date=today_utc)
    if today_row is not None:
        await redis.set(
            cache_key,
            json.dumps({"rate": str(today_row.rate), "rate_date": today_row.rate_date.isoformat()}),
            ex=_RATE_CACHE_TTL_SECONDS,
        )
        return RateQuote(
            from_currency=base,
            to_currency=target,
            rate=Decimal(today_row.rate),
            rate_date=today_row.rate_date,
            is_fallback=False,
        )

    # 3. Fetch live from Frankfurter API
    url = f"{settings.EXCHANGE_RATE_API_URL.rstrip('/')}/latest"
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            response = await client.get(url, params={"from": base, "to": target})
            response.raise_for_status()
            data = response.json()

        raw_rate = data.get("rates", {}).get(target)
        if raw_rate is None:
            raise ValueError(f"Missing target currency '{target}' in Frankfurter response.")

        rate = Decimal(str(raw_rate)).quantize(Decimal("0.00000001"), rounding=ROUND_HALF_UP)
        rate_date = date.fromisoformat(str(data.get("date", today_utc.isoformat())))

        await _upsert_rate_in_db(db, base, target, rate, today_utc)
        await redis.set(
            cache_key,
            json.dumps({"rate": str(rate), "rate_date": rate_date.isoformat()}),
            ex=_RATE_CACHE_TTL_SECONDS,
        )
        return RateQuote(
            from_currency=base,
            to_currency=target,
            rate=rate,
            rate_date=rate_date,
            is_fallback=False,
        )
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Frankfurter lookup failed for %s->%s: %s", base, target, exc)

    # 4. Outage fallback: latest cached rate in Postgres (direct or inverse)
    fallback_row = await _get_latest_db_rate(db, base, target)
    if fallback_row is not None:
        return RateQuote(
            from_currency=base,
            to_currency=target,
            rate=Decimal(fallback_row.rate),
            rate_date=fallback_row.rate_date,
            is_fallback=True,
        )

    inverse_row = await _get_latest_db_rate(db, target, base)
    if inverse_row is not None and inverse_row.rate > 0:
        inverted = (Decimal("1") / Decimal(inverse_row.rate)).quantize(
            Decimal("0.00000001"), rounding=ROUND_HALF_UP
        )
        return RateQuote(
            from_currency=base,
            to_currency=target,
            rate=inverted,
            rate_date=inverse_row.rate_date,
            is_fallback=True,
        )

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"Unable to retrieve exchange rate for {base} to {target}.",
    )
