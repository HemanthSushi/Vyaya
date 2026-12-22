import uuid
from collections import OrderedDict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import redis.asyncio as aioredis
from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.database import run_parallel_reads
from app.core.timezone import resolve_timezone
from app.models.account import Account
from app.models.category import Category
from app.models.enums import TransactionType
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.transaction import (
    TransactionCreateRequest,
    TransactionDayGroup,
    TransactionFeedResponse,
    TransactionResponse,
    TransactionUpdateRequest,
)
from app.services.currency_service import get_exchange_rate, quantize_amount


async def resolve_primary_secondary_amounts(
    db: AsyncSession,
    redis: aioredis.Redis,
    tx: Transaction,
    user: User,
    rate_cache: dict[tuple[str, str], Decimal] | None = None,
) -> tuple[Decimal, str, Decimal, str]:
    """Return (primary_amount, primary_curr, secondary_amount, secondary_curr) respecting snapshot."""
    if tx.base_currency == user.primary_currency:
        return (
            quantize_amount(tx.base_amount, 2),
            tx.base_currency,
            quantize_amount(tx.converted_amount, 2),
            tx.secondary_currency,
        )
    if tx.secondary_currency == user.primary_currency:
        return (
            quantize_amount(tx.converted_amount, 2),
            user.primary_currency,
            quantize_amount(tx.base_amount, 2),
            tx.base_currency,
        )

    # Edge case: user later changed primary_currency to a third currency.
    pair = (tx.base_currency, user.primary_currency)
    if rate_cache is not None and pair in rate_cache:
        rate = rate_cache[pair]
    else:
        rate = (await get_exchange_rate(db, redis, pair[0], pair[1])).rate
        if rate_cache is not None:
            rate_cache[pair] = rate
    primary_val = quantize_amount(tx.base_amount * rate, 2)
    return (
        primary_val,
        user.primary_currency,
        quantize_amount(tx.converted_amount, 2),
        tx.secondary_currency,
    )


def _format_day_label(local_date: date, today_local: date) -> str:
    if local_date == today_local:
        return "Today"
    if local_date == today_local - timedelta(days=1):
        return "Yesterday"
    if local_date.year == today_local.year:
        return local_date.strftime("%a, %b %d").replace(" 0", " ")
    return local_date.strftime("%a, %b %d, %Y").replace(" 0", " ")


async def _to_transaction_response(
    db: AsyncSession,
    redis: aioredis.Redis,
    tx: Transaction,
    user: User,
    rate_cache: dict[tuple[str, str], Decimal] | None = None,
) -> TransactionResponse:
    disp_amt, disp_curr, disp_sec_amt, disp_sec_curr = await resolve_primary_secondary_amounts(
        db, redis, tx, user, rate_cache=rate_cache
    )
    if tx.type == TransactionType.TRANSFER:
        src_name = tx.account.name if tx.account else "Account"
        dst_name = tx.to_account.name if tx.to_account else "Account"
        category_name = f"{src_name} → {dst_name}"
        category_emoji = "⇄"
    else:
        category_name = tx.category.name if tx.category else "Category"
        category_emoji = tx.category.emoji if tx.category else "🏷️"

    return TransactionResponse(
        id=tx.id,
        type=tx.type,
        account_id=tx.account_id,
        account_name=tx.account.name if tx.account else None,
        account_icon=tx.account.icon if tx.account else None,
        to_account_id=tx.to_account_id,
        to_account_name=tx.to_account.name if tx.to_account else None,
        to_account_icon=tx.to_account.icon if tx.to_account else None,
        category_id=tx.category_id,
        category_name=category_name,
        category_emoji=category_emoji,
        base_amount=tx.base_amount,
        base_currency=tx.base_currency,
        converted_amount=tx.converted_amount,
        secondary_currency=tx.secondary_currency,
        exchange_rate_used=tx.exchange_rate_used,
        display_amount=disp_amt,
        display_currency=disp_curr,
        display_secondary_amount=disp_sec_amt,
        display_secondary_currency=disp_sec_curr,
        note=tx.note,
        transacted_at=tx.transacted_at,
        created_at=tx.created_at,
    )


def _current_week_utc_bounds(zone: ZoneInfo) -> tuple[datetime, datetime, date]:
    now_local = datetime.now(zone)
    today_local = now_local.date()
    week_start_local = datetime.combine(
        today_local - timedelta(days=today_local.weekday()),
        time.min,
        tzinfo=zone,
    )
    week_end_local = week_start_local + timedelta(days=7)
    return week_start_local.astimezone(UTC), week_end_local.astimezone(UTC), today_local


async def get_transaction_feed(
    db: AsyncSession,
    redis: aioredis.Redis,
    user: User,
    tz: str,
    limit: int,
    offset: int,
    tx_type: TransactionType | None = None,
) -> TransactionFeedResponse:
    """Return weekly spent summary and chronologically day-grouped transactions."""
    zone = resolve_timezone(tz)
    week_start_utc, week_end_utc, today_local = _current_week_utc_bounds(zone)

    # Weekly spent & income totals aggregated in SQL for the current Mon-Sun local week
    weekly_stmt = (
        select(
            Transaction.type,
            Transaction.base_currency,
            Transaction.secondary_currency,
            func.coalesce(func.sum(Transaction.base_amount), Decimal("0.00")),
            func.coalesce(func.sum(Transaction.converted_amount), Decimal("0.00")),
        )
        .where(
            Transaction.user_id == user.id,
            Transaction.type != TransactionType.TRANSFER,
            Transaction.transacted_at >= week_start_utc,
            Transaction.transacted_at < week_end_utc,
        )
        .group_by(
            Transaction.type,
            Transaction.base_currency,
            Transaction.secondary_currency,
        )
    )
    base_filter = [Transaction.user_id == user.id]
    if tx_type is not None:
        base_filter.append(Transaction.type == tx_type)

    feed_stmt = (
        select(Transaction, func.count().over().label("_total_count"))
        .options(
            joinedload(Transaction.category),
            joinedload(Transaction.account),
            joinedload(Transaction.to_account),
        )
        .where(*base_filter)
        .order_by(desc(Transaction.transacted_at), desc(Transaction.created_at))
        .offset(offset)
        .limit(limit)
    )

    weekly_res, feed_res = await run_parallel_reads(
        lambda s: s.execute(weekly_stmt),
        lambda s: s.execute(feed_stmt),
    )
    weekly_groups = weekly_res.all()
    result_rows = feed_res.all()

    weekly_spent = Decimal("0.00")
    weekly_spent_secondary = Decimal("0.00")
    weekly_income = Decimal("0.00")
    rate_cache: dict[tuple[str, str], Decimal] = {}

    async def _rate(src: str, dst: str) -> Decimal:
        pair = (src, dst)
        if pair not in rate_cache:
            rate_cache[pair] = (await get_exchange_rate(db, redis, src, dst)).rate
        return rate_cache[pair]

    for row_type, base_curr, sec_curr, sum_base, sum_conv in weekly_groups:
        sum_base_d = Decimal(sum_base)
        sum_conv_d = Decimal(sum_conv)
        if base_curr == user.primary_currency:
            p_amt = quantize_amount(sum_base_d, 2)
            s_amt = quantize_amount(sum_conv_d, 2)
            s_curr = sec_curr
        elif sec_curr == user.primary_currency:
            p_amt = quantize_amount(sum_conv_d, 2)
            s_amt = quantize_amount(sum_base_d, 2)
            s_curr = base_curr
        else:
            p_amt = quantize_amount(sum_base_d * await _rate(base_curr, user.primary_currency), 2)
            s_amt = quantize_amount(sum_conv_d, 2)
            s_curr = sec_curr

        if row_type == TransactionType.INCOME:
            weekly_income += p_amt
            continue
        weekly_spent += p_amt
        if s_curr == user.secondary_currency:
            weekly_spent_secondary += s_amt
        else:
            weekly_spent_secondary += quantize_amount(
                p_amt * await _rate(user.primary_currency, user.secondary_currency),
                2,
            )

    rows = [item[0] for item in result_rows]
    if result_rows:
        total_count = int(result_rows[0][1])
    elif offset == 0:
        total_count = 0
    else:
        total_count = int(
            (await db.scalar(select(func.count()).select_from(Transaction).where(*base_filter))) or 0
        )

    grouped: OrderedDict[date, list[TransactionResponse]] = OrderedDict()
    for row in rows:
        local_dt = row.transacted_at.astimezone(zone)
        day_key = local_dt.date()
        dto = await _to_transaction_response(db, redis, row, user, rate_cache=rate_cache)
        grouped.setdefault(day_key, []).append(dto)

    days: list[TransactionDayGroup] = []
    for day_key, items in grouped.items():
        expense_sum = sum(
            (item.display_amount for item in items if item.type == TransactionType.EXPENSE),
            Decimal("0.00"),
        )
        income_sum = sum(
            (item.display_amount for item in items if item.type == TransactionType.INCOME),
            Decimal("0.00"),
        )
        days.append(
            TransactionDayGroup(
                date=day_key.isoformat(),
                label=_format_day_label(day_key, today_local),
                expense_total_primary=quantize_amount(expense_sum, 2),
                income_total_primary=quantize_amount(income_sum, 2),
                transactions=items,
            )
        )

    return TransactionFeedResponse(
        primary_currency=user.primary_currency,
        secondary_currency=user.secondary_currency,
        weekly_spent=quantize_amount(weekly_spent, 2),
        weekly_spent_secondary=quantize_amount(weekly_spent_secondary, 2),
        weekly_income=quantize_amount(weekly_income, 2),
        total_count=total_count,
        has_more=(offset + len(rows)) < total_count,
        days=days,
    )


async def _validate_category(
    db: AsyncSession,
    user_id: uuid.UUID,
    category_id: uuid.UUID,
    expected_type: TransactionType,
) -> Category:
    category = await db.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.user_id == user_id,
            Category.is_archived.is_(False),
        )
    )
    if category is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found.")
    if category.type != expected_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Category '{category.name}' is for {category.type.value}, not {expected_type.value}.",
        )
    return category


async def _validate_account(
    db: AsyncSession,
    user_id: uuid.UUID,
    account_id: uuid.UUID | None,
) -> Account | None:
    if account_id is None:
        return None
    account = await db.scalar(
        select(Account).where(
            Account.id == account_id,
            Account.user_id == user_id,
            Account.is_archived.is_(False),
        )
    )
    if account is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    return account


def _infer_target_currency(
    base_currency: str,
    explicit_secondary: str | None,
    user: User,
) -> str:
    if explicit_secondary:
        return explicit_secondary
    if base_currency == user.primary_currency:
        return user.secondary_currency
    return user.primary_currency


async def _validate_transfer_accounts(
    db: AsyncSession,
    user_id: uuid.UUID,
    from_account_id: uuid.UUID | None,
    to_account_id: uuid.UUID | None,
) -> tuple[Account, Account]:
    if from_account_id is None or to_account_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Both source and destination accounts are required for a transfer.",
        )
    if from_account_id == to_account_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Source and destination accounts must be different.",
        )
    from_acc = await _validate_account(db, user_id, from_account_id)
    to_acc = await _validate_account(db, user_id, to_account_id)
    if from_acc is None or to_acc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")
    return from_acc, to_acc


async def create_transaction(
    db: AsyncSession,
    redis: aioredis.Redis,
    user: User,
    payload: TransactionCreateRequest,
) -> TransactionResponse:
    """Create an expense, income, or between-account transfer with a locked rate snapshot."""
    if payload.type == TransactionType.TRANSFER:
        from_acc, to_acc = await _validate_transfer_accounts(
            db, user.id, payload.account_id, payload.to_account_id
        )
        account_id_val: uuid.UUID | None = from_acc.id
        to_account_id_val: uuid.UUID | None = to_acc.id
        category_id_val: uuid.UUID | None = None
    else:
        if payload.category_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Category is required for expense and income entries.",
            )
        category = await _validate_category(db, user.id, payload.category_id, payload.type)
        account = await _validate_account(db, user.id, payload.account_id)
        account_id_val = account.id if account else None
        to_account_id_val = None
        category_id_val = category.id

    base_curr = payload.base_currency or user.primary_currency
    sec_curr = _infer_target_currency(base_curr, payload.secondary_currency, user)

    quote = await get_exchange_rate(db, redis, base_curr, sec_curr)
    converted_amount = quantize_amount(payload.base_amount * quote.rate, 4)

    tx = Transaction(
        user_id=user.id,
        account_id=account_id_val,
        to_account_id=to_account_id_val,
        category_id=category_id_val,
        type=payload.type,
        base_amount=quantize_amount(payload.base_amount, 2),
        base_currency=base_curr,
        converted_amount=converted_amount,
        secondary_currency=sec_curr,
        exchange_rate_used=quote.rate,
        note=payload.note,
        transacted_at=payload.transacted_at or datetime.now(UTC),
    )
    db.add(tx)
    await db.commit()

    refreshed = await db.scalar(
        select(Transaction)
        .options(
            joinedload(Transaction.category),
            joinedload(Transaction.account),
            joinedload(Transaction.to_account),
        )
        .where(Transaction.id == tx.id)
    )
    if refreshed is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Created transaction could not be loaded.",
        )
    return await _to_transaction_response(db, redis, refreshed, user)


async def update_transaction(
    db: AsyncSession,
    redis: aioredis.Redis,
    user: User,
    transaction_id: uuid.UUID,
    payload: TransactionUpdateRequest,
) -> TransactionResponse:
    """Update a transaction, preserving its rate snapshot unless amount/currencies change."""
    tx = await db.scalar(
        select(Transaction)
        .options(
            joinedload(Transaction.category),
            joinedload(Transaction.account),
            joinedload(Transaction.to_account),
        )
        .where(Transaction.id == transaction_id, Transaction.user_id == user.id)
    )
    if tx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    target_type = payload.type or tx.type
    if target_type == TransactionType.TRANSFER:
        target_from = None if payload.clear_account else (payload.account_id or tx.account_id)
        target_to = payload.to_account_id or tx.to_account_id
        from_acc, to_acc = await _validate_transfer_accounts(
            db, user.id, target_from, target_to
        )
        tx.type = TransactionType.TRANSFER
        tx.account_id = from_acc.id
        tx.to_account_id = to_acc.id
        tx.category_id = None
    else:
        target_category_id = payload.category_id or tx.category_id
        if target_category_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Category is required for expense and income entries.",
            )
        if (
            payload.type is not None
            or payload.category_id is not None
            or tx.type == TransactionType.TRANSFER
        ):
            await _validate_category(db, user.id, target_category_id, target_type)
            tx.type = target_type
            tx.category_id = target_category_id
        tx.to_account_id = None

        if payload.clear_account:
            tx.account_id = None
        elif payload.account_id is not None:
            await _validate_account(db, user.id, payload.account_id)
            tx.account_id = payload.account_id

    if payload.note is not None:
        tx.note = payload.note
    if payload.transacted_at is not None:
        tx.transacted_at = payload.transacted_at

    currency_changed = (
        payload.base_currency is not None and payload.base_currency != tx.base_currency
    ) or (
        payload.secondary_currency is not None
        and payload.secondary_currency != tx.secondary_currency
    )
    amount_changed = payload.base_amount is not None and payload.base_amount != tx.base_amount

    if currency_changed:
        new_base_curr = payload.base_currency or tx.base_currency
        new_sec_curr = _infer_target_currency(
            new_base_curr, payload.secondary_currency, user
        )
        new_base_amt = quantize_amount(payload.base_amount or tx.base_amount, 2)
        quote = await get_exchange_rate(db, redis, new_base_curr, new_sec_curr)
        tx.base_currency = new_base_curr
        tx.secondary_currency = new_sec_curr
        tx.base_amount = new_base_amt
        tx.exchange_rate_used = quote.rate
        tx.converted_amount = quantize_amount(new_base_amt * quote.rate, 4)
    elif amount_changed and payload.base_amount is not None:
        # Keep the transaction's original locked exchange_rate_used when only editing amount.
        tx.base_amount = quantize_amount(payload.base_amount, 2)
        tx.converted_amount = quantize_amount(tx.base_amount * tx.exchange_rate_used, 4)

    await db.commit()
    refreshed = await db.scalar(
        select(Transaction)
        .options(
            joinedload(Transaction.category),
            joinedload(Transaction.account),
            joinedload(Transaction.to_account),
        )
        .where(Transaction.id == tx.id)
    )
    if refreshed is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Updated transaction could not be loaded.",
        )
    return await _to_transaction_response(db, redis, refreshed, user)


async def delete_transaction(
    db: AsyncSession,
    user: User,
    transaction_id: uuid.UUID,
) -> None:
    """Delete a user's transaction."""
    tx = await db.scalar(
        select(Transaction).where(Transaction.id == transaction_id, Transaction.user_id == user.id)
    )
    if tx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transaction not found.")

    await db.delete(tx)
    await db.commit()
