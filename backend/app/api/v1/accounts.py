import uuid
from decimal import Decimal

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import asc, desc, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db, run_parallel_reads
from app.core.redis import get_redis
from app.models.account import Account
from app.models.enums import TransactionType
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.account import (
    AccountCreateRequest,
    AccountResponse,
    AccountUpdateRequest,
)
from app.services.currency_service import get_exchange_rate, quantize_amount

router = APIRouter(prefix="/accounts", tags=["accounts"])


async def _rate_cached(
    db: AsyncSession,
    redis: aioredis.Redis,
    src: str,
    dst: str,
    rate_cache: dict[tuple[str, str], Decimal],
) -> Decimal:
    pair = (src, dst)
    if pair not in rate_cache:
        rate_cache[pair] = (await get_exchange_rate(db, redis, src, dst)).rate
    return rate_cache[pair]


async def _amount_in_primary(
    db: AsyncSession,
    redis: aioredis.Redis,
    base_amount: Decimal,
    base_currency: str,
    converted_amount: Decimal,
    secondary_currency: str,
    primary_currency: str,
    rate_cache: dict[tuple[str, str], Decimal],
) -> Decimal:
    if base_currency == primary_currency:
        return quantize_amount(Decimal(base_amount), 2)
    if secondary_currency == primary_currency:
        return quantize_amount(Decimal(converted_amount), 2)
    rate = await _rate_cached(db, redis, base_currency, primary_currency, rate_cache)
    return quantize_amount(Decimal(base_amount) * rate, 2)


async def _account_deltas(
    db: AsyncSession,
    redis: aioredis.Redis,
    user: User,
    rate_cache: dict[tuple[str, str], Decimal],
    account_id: uuid.UUID | None = None,
) -> dict[uuid.UUID, Decimal]:
    """Compute net (income + incoming transfers - expense - outgoing transfers) per account."""
    out_filters = [
        Transaction.user_id == user.id,
        Transaction.account_id.is_not(None),
    ]
    in_filters = [
        Transaction.user_id == user.id,
        Transaction.type == TransactionType.TRANSFER,
        Transaction.to_account_id.is_not(None),
    ]
    if account_id is not None:
        out_filters.append(Transaction.account_id == account_id)
        in_filters.append(Transaction.to_account_id == account_id)

    out_stmt = (
        select(
            Transaction.account_id,
            Transaction.type,
            Transaction.base_currency,
            Transaction.secondary_currency,
            func.coalesce(func.sum(Transaction.base_amount), Decimal("0.00")),
            func.coalesce(func.sum(Transaction.converted_amount), Decimal("0.00")),
        )
        .where(*out_filters)
        .group_by(
            Transaction.account_id,
            Transaction.type,
            Transaction.base_currency,
            Transaction.secondary_currency,
        )
    )
    in_stmt = (
        select(
            Transaction.to_account_id,
            Transaction.base_currency,
            Transaction.secondary_currency,
            func.coalesce(func.sum(Transaction.base_amount), Decimal("0.00")),
            func.coalesce(func.sum(Transaction.converted_amount), Decimal("0.00")),
        )
        .where(*in_filters)
        .group_by(
            Transaction.to_account_id,
            Transaction.base_currency,
            Transaction.secondary_currency,
        )
    )
    out_res, in_res = await run_parallel_reads(
        lambda s: s.execute(out_stmt),
        lambda s: s.execute(in_stmt),
    )
    deltas: dict[uuid.UUID, Decimal] = {}
    for acc_id, tx_type, base_curr, sec_curr, sum_base, sum_conv in out_res.all():
        if acc_id is None:
            continue
        amt = await _amount_in_primary(
            db,
            redis,
            sum_base,
            base_curr,
            sum_conv,
            sec_curr,
            user.primary_currency,
            rate_cache,
        )
        signed = amt if tx_type == TransactionType.INCOME else -amt
        deltas[acc_id] = deltas.get(acc_id, Decimal("0.00")) + signed

    for to_acc_id, base_curr, sec_curr, sum_base, sum_conv in in_res.all():
        if to_acc_id is None:
            continue
        amt = await _amount_in_primary(
            db,
            redis,
            sum_base,
            base_curr,
            sum_conv,
            sec_curr,
            user.primary_currency,
            rate_cache,
        )
        deltas[to_acc_id] = deltas.get(to_acc_id, Decimal("0.00")) + amt
    return deltas


async def _to_account_response(
    db: AsyncSession,
    redis: aioredis.Redis,
    account: Account,
    user: User,
    delta: Decimal,
    rate_cache: dict[tuple[str, str], Decimal],
) -> AccountResponse:
    initial_native = quantize_amount(Decimal(account.initial_balance), 2)
    if account.currency == user.primary_currency:
        initial_primary = initial_native
    else:
        rate = await _rate_cached(
            db, redis, account.currency, user.primary_currency, rate_cache
        )
        initial_primary = quantize_amount(initial_native * rate, 2)
    current = quantize_amount(initial_primary + delta, 2)
    return AccountResponse(
        id=account.id,
        name=account.name,
        type=account.type,
        icon=account.icon,
        currency=account.currency,
        initial_balance=initial_native,
        initial_balance_primary=initial_primary,
        current_balance=current,
        is_default=account.is_default,
        created_at=account.created_at,
    )


@router.get("", response_model=list[AccountResponse])
async def list_accounts(
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> list[AccountResponse]:
    """List active (non-archived) payment accounts with live computed balances in primary currency."""
    accounts = list(
        (
            await db.scalars(
                select(Account)
                .where(Account.user_id == current_user.id, Account.is_archived.is_(False))
                .order_by(desc(Account.is_default), asc(Account.created_at))
            )
        ).all()
    )
    rate_cache: dict[tuple[str, str], Decimal] = {}
    deltas = await _account_deltas(db, redis, current_user, rate_cache)
    return [
        await _to_account_response(
            db,
            redis,
            acc,
            current_user,
            deltas.get(acc.id, Decimal("0.00")),
            rate_cache,
        )
        for acc in accounts
    ]


@router.post("", response_model=AccountResponse, status_code=status.HTTP_201_CREATED)
async def create_account(
    payload: AccountCreateRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> AccountResponse:
    """Create a new payment account for the current user."""
    if payload.is_default:
        await db.execute(
            update(Account)
            .where(Account.user_id == current_user.id, Account.is_archived.is_(False))
            .values(is_default=False)
        )

    account = Account(
        user_id=current_user.id,
        name=payload.name,
        type=payload.type,
        icon=payload.icon,
        currency=payload.currency or current_user.primary_currency,
        initial_balance=quantize_amount(payload.initial_balance, 2),
        is_default=payload.is_default,
    )
    db.add(account)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An active account named '{payload.name}' already exists.",
        ) from exc

    await db.refresh(account)
    return await _to_account_response(
        db, redis, account, current_user, Decimal("0.00"), {}
    )


@router.patch("/{account_id}", response_model=AccountResponse)
async def update_account(
    account_id: uuid.UUID,
    payload: AccountUpdateRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> AccountResponse:
    """Update an active account's details, currency, initial balance, or default flag."""
    account = await db.scalar(
        select(Account).where(
            Account.id == account_id,
            Account.user_id == current_user.id,
            Account.is_archived.is_(False),
        )
    )
    if account is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")

    if payload.is_default is True:
        await db.execute(
            update(Account)
            .where(
                Account.user_id == current_user.id,
                Account.id != account.id,
                Account.is_archived.is_(False),
            )
            .values(is_default=False)
        )

    if payload.name is not None:
        account.name = payload.name
    if payload.type is not None:
        account.type = payload.type
    if payload.icon is not None:
        account.icon = payload.icon
    if payload.currency is not None:
        account.currency = payload.currency
    if payload.initial_balance is not None:
        account.initial_balance = quantize_amount(payload.initial_balance, 2)
    if payload.is_default is not None:
        account.is_default = payload.is_default

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An active account named '{account.name}' already exists.",
        ) from exc

    await db.refresh(account)
    rate_cache: dict[tuple[str, str], Decimal] = {}
    deltas = await _account_deltas(
        db, redis, current_user, rate_cache, account_id=account.id
    )
    return await _to_account_response(
        db,
        redis,
        account,
        current_user,
        deltas.get(account.id, Decimal("0.00")),
        rate_cache,
    )


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_account(
    account_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    """Soft-archive an account while preserving historical transaction references."""
    account = await db.scalar(
        select(Account).where(
            Account.id == account_id,
            Account.user_id == current_user.id,
            Account.is_archived.is_(False),
        )
    )
    if account is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account not found.")

    account.is_archived = True
    account.is_default = False
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
