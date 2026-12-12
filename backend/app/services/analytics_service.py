import calendar
import uuid
from collections import OrderedDict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

import redis.asyncio as aioredis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.timezone import resolve_timezone
from app.models.enums import TransactionType
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.analytics import (
    AnalyticsBucket,
    AnalyticsResponse,
    CategoryBreakdownItem,
)
from app.services.currency_service import get_exchange_rate, quantize_amount
from app.services.transaction_service import resolve_primary_secondary_amounts

_WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
_MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _shift_month(year: int, month: int, delta: int) -> tuple[int, int]:
    total = year * 12 + (month - 1) + delta
    shifted_year, shifted_month_zero = divmod(total, 12)
    return shifted_year, shifted_month_zero + 1


def _period_windows(
    period: Literal["week", "month", "year"],
    zone: ZoneInfo,
    offset: int = 0,
) -> tuple[
    datetime,
    datetime,
    datetime,
    datetime,
    int,
    OrderedDict[str, str],
    str,
    int,
    int,
]:
    """Return period bounds, comparison bounds, buckets, label, and active (year, month)."""
    now_local = datetime.now(zone)
    today_local = now_local.date()

    if period == "week":
        base_monday = today_local - timedelta(days=today_local.weekday())
        monday = base_monday + timedelta(weeks=offset)
        sunday = monday + timedelta(days=6)
        curr_start = datetime.combine(monday, time.min, tzinfo=zone)
        curr_end = curr_start + timedelta(days=7)
        prev_start = curr_start - timedelta(days=7)

        if offset == 0:
            elapsed = now_local - curr_start
            prev_compare_end = min(curr_start, prev_start + elapsed)
            elapsed_buckets = today_local.weekday() + 1
            label = "This week"
            active_year, active_month = today_local.year, today_local.month
        else:
            prev_compare_end = curr_start
            elapsed_buckets = 7
            label = f"{monday.strftime('%b')} {monday.day} – {sunday.strftime('%b')} {sunday.day}"
            active_year, active_month = monday.year, monday.month

        buckets = OrderedDict()
        for day_offset in range(7):
            day = monday + timedelta(days=day_offset)
            buckets[day.isoformat()] = _WEEKDAY_LABELS[day_offset]
        return (
            curr_start,
            curr_end,
            prev_start,
            prev_compare_end,
            elapsed_buckets,
            buckets,
            label,
            active_year,
            active_month,
        )

    if period == "month":
        target_year, target_month = _shift_month(
            today_local.year, today_local.month, offset
        )
        first_of_month = date(target_year, target_month, 1)
        days_in_month = calendar.monthrange(target_year, target_month)[1]
        curr_start = datetime.combine(first_of_month, time.min, tzinfo=zone)
        curr_end = curr_start + timedelta(days=days_in_month)

        prev_year, prev_month = _shift_month(target_year, target_month, -1)
        prev_first = date(prev_year, prev_month, 1)
        prev_start = datetime.combine(prev_first, time.min, tzinfo=zone)

        if offset == 0:
            elapsed = now_local - curr_start
            prev_compare_end = min(curr_start, prev_start + elapsed)
            elapsed_buckets = today_local.day
            label = "This month"
        else:
            prev_compare_end = curr_start
            elapsed_buckets = days_in_month
            label = first_of_month.strftime("%B %Y")

        buckets = OrderedDict()
        for day_num in range(1, days_in_month + 1):
            day = first_of_month.replace(day=day_num)
            buckets[day.isoformat()] = str(day_num)
        return (
            curr_start,
            curr_end,
            prev_start,
            prev_compare_end,
            elapsed_buckets,
            buckets,
            label,
            target_year,
            target_month,
        )

    # period == "year"
    target_year = today_local.year + offset
    curr_year_start = date(target_year, 1, 1)
    next_year_start = date(target_year + 1, 1, 1)
    prev_year_start = date(target_year - 1, 1, 1)

    curr_start = datetime.combine(curr_year_start, time.min, tzinfo=zone)
    curr_end = datetime.combine(next_year_start, time.min, tzinfo=zone)
    prev_start = datetime.combine(prev_year_start, time.min, tzinfo=zone)

    if offset == 0:
        elapsed = now_local - curr_start
        prev_compare_end = min(curr_start, prev_start + elapsed)
        elapsed_buckets = today_local.month
        label = "This year"
        active_month = today_local.month
    else:
        prev_compare_end = curr_start
        elapsed_buckets = 12
        label = str(target_year)
        active_month = 12

    buckets = OrderedDict()
    for month_num in range(1, 13):
        key = f"{target_year}-{month_num:02d}"
        buckets[key] = _MONTH_LABELS[month_num - 1]
    return (
        curr_start,
        curr_end,
        prev_start,
        prev_compare_end,
        elapsed_buckets,
        buckets,
        label,
        target_year,
        active_month,
    )


def _bucket_key_for_dt(
    dt: datetime,
    zone: ZoneInfo,
    period: Literal["week", "month", "year"],
) -> str:
    local_dt = dt.astimezone(zone)
    if period == "year":
        return f"{local_dt.year}-{local_dt.month:02d}"
    return local_dt.date().isoformat()


async def get_analytics_summary(
    db: AsyncSession,
    redis: aioredis.Redis,
    user: User,
    period: Literal["week", "month", "year"],
    tx_type: TransactionType,
    tz: str,
    offset: int = 0,
) -> AnalyticsResponse:
    """Compute bar chart buckets, trend percentage, average line, and category breakdown."""
    zone = resolve_timezone(tz)
    (
        curr_start,
        curr_end,
        prev_start,
        prev_compare_end,
        elapsed_buckets,
        bucket_labels,
        period_label,
        active_year,
        active_month,
    ) = _period_windows(period, zone, offset=offset)

    curr_stmt = (
        select(Transaction)
        .options(selectinload(Transaction.category))
        .where(
            Transaction.user_id == user.id,
            Transaction.type == tx_type,
            Transaction.transacted_at >= curr_start.astimezone(UTC),
            Transaction.transacted_at < curr_end.astimezone(UTC),
        )
    )
    prev_stmt = select(Transaction).where(
        Transaction.user_id == user.id,
        Transaction.type == tx_type,
        Transaction.transacted_at >= prev_start.astimezone(UTC),
        Transaction.transacted_at < prev_compare_end.astimezone(UTC),
    )

    curr_rows = list((await db.scalars(curr_stmt)).all())
    prev_rows = list((await db.scalars(prev_stmt)).all())

    bucket_primary: dict[str, Decimal] = {key: Decimal("0.00") for key in bucket_labels}
    bucket_secondary: dict[str, Decimal] = {key: Decimal("0.00") for key in bucket_labels}
    category_acc: dict[uuid.UUID, dict[str, object]] = {}

    total_primary = Decimal("0.00")
    total_secondary = Decimal("0.00")
    fallback_rate_cache: Decimal | None = None

    for row in curr_rows:
        p_amt, _, s_amt, s_curr = await resolve_primary_secondary_amounts(db, redis, row, user)
        if s_curr != user.secondary_currency:
            if fallback_rate_cache is None:
                quote = await get_exchange_rate(
                    db, redis, user.primary_currency, user.secondary_currency
                )
                fallback_rate_cache = quote.rate
            s_amt = quantize_amount(p_amt * fallback_rate_cache, 2)

        total_primary += p_amt
        total_secondary += s_amt

        b_key = _bucket_key_for_dt(row.transacted_at, zone, period)
        if b_key in bucket_primary:
            bucket_primary[b_key] += p_amt
            bucket_secondary[b_key] += s_amt

        cat_id = row.category_id
        if cat_id not in category_acc:
            category_acc[cat_id] = {
                "category_id": cat_id,
                "name": row.category.name,
                "emoji": row.category.emoji,
                "entry_count": 0,
                "total_primary": Decimal("0.00"),
                "total_secondary": Decimal("0.00"),
            }
        entry = category_acc[cat_id]
        entry["entry_count"] = int(entry["entry_count"]) + 1
        entry["total_primary"] = Decimal(entry["total_primary"]) + p_amt
        entry["total_secondary"] = Decimal(entry["total_secondary"]) + s_amt

    prev_total_primary = Decimal("0.00")
    for row in prev_rows:
        p_amt, _, _, _ = await resolve_primary_secondary_amounts(db, redis, row, user)
        prev_total_primary += p_amt

    trend_percent: float | None = None
    if prev_total_primary > 0:
        raw_trend = ((total_primary - prev_total_primary) / prev_total_primary) * Decimal("100")
        trend_percent = float(round(raw_trend, 1))

    average_primary = quantize_amount(
        total_primary / Decimal(max(1, elapsed_buckets)),
        2,
    )

    buckets = [
        AnalyticsBucket(
            key=key,
            label=label,
            amount_primary=quantize_amount(bucket_primary[key], 2),
            amount_secondary=quantize_amount(bucket_secondary[key], 2),
        )
        for key, label in bucket_labels.items()
    ]

    categories: list[CategoryBreakdownItem] = []
    for item in sorted(
        category_acc.values(),
        key=lambda val: Decimal(val["total_primary"]),
        reverse=True,
    ):
        cat_total = quantize_amount(Decimal(item["total_primary"]), 2)
        pct = (
            float(round((cat_total / total_primary) * Decimal("100"), 1))
            if total_primary > 0
            else 0.0
        )
        categories.append(
            CategoryBreakdownItem(
                category_id=item["category_id"],  # type: ignore[arg-type]
                name=str(item["name"]),
                emoji=str(item["emoji"]),
                entry_count=int(item["entry_count"]),
                total_primary=cat_total,
                total_secondary=quantize_amount(Decimal(item["total_secondary"]), 2),
                percentage=pct,
            )
        )

    return AnalyticsResponse(
        period=period,
        offset=offset,
        period_label=period_label,
        can_go_next=offset < 0,
        active_year=active_year,
        active_month=active_month,
        type=tx_type,
        primary_currency=user.primary_currency,
        secondary_currency=user.secondary_currency,
        total_primary=quantize_amount(total_primary, 2),
        total_secondary=quantize_amount(total_secondary, 2),
        previous_total_primary=quantize_amount(prev_total_primary, 2),
        trend_percent=trend_percent,
        average_primary=average_primary,
        buckets=buckets,
        categories=categories,
    )
