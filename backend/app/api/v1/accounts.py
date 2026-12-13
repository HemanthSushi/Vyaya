import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import asc, case, desc, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.account import Account
from app.models.enums import TransactionType
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.account import (
    AccountCreateRequest,
    AccountResponse,
    AccountUpdateRequest,
)
from app.services.currency_service import quantize_amount

router = APIRouter(prefix="/accounts", tags=["accounts"])


def _amount_in_primary(
    base_amount: Decimal,
    base_currency: str,
    converted_amount: Decimal,
    secondary_currency: str,
    primary_currency: str,
) -> Decimal:
    if base_currency == primary_currency:
        return Decimal(base_amount)
    if secondary_currency == primary_currency:
        return Decimal(converted_amount)
    return Decimal(base_amount)


async def _account_deltas(
    db: AsyncSession,
    user: User,
    account_id: uuid.UUID | None = None,
) -> dict[uuid.UUID, Decimal]:
    """Compute net (income - expense) per account via SQL aggregation."""
    filters = [
        Transaction.user_id == user.id,
        Transaction.account_id.is_not(None),
    ]
    if account_id is not None:
        filters.append(Transaction.account_id == account_id)

    stmt = (
        select(
            Transaction.account_id,
            Transaction.type,
            Transaction.base_currency,
            Transaction.secondary_currency,
            func.coalesce(func.sum(Transaction.base_amount), Decimal("0.00")),
            func.coalesce(func.sum(Transaction.converted_amount), Decimal("0.00")),
        )
        .where(*filters)
        .group_by(
            Transaction.account_id,
            Transaction.type,
            Transaction.base_currency,
            Transaction.secondary_currency,
        )
    )
    rows = (await db.execute(stmt)).all()
    deltas: dict[uuid.UUID, Decimal] = {}
    for acc_id, tx_type, base_curr, sec_curr, sum_base, sum_conv in rows:
        if acc_id is None:
            continue
        amt = _amount_in_primary(
            sum_base, base_curr, sum_conv, sec_curr, user.primary_currency
        )
        signed = amt if tx_type == TransactionType.INCOME else -amt
        deltas[acc_id] = deltas.get(acc_id, Decimal("0.00")) + signed
    return deltas


def _to_account_response(
    account: Account, delta: Decimal = Decimal("0.00")
) -> AccountResponse:
    current = quantize_amount(Decimal(account.initial_balance) + delta, 2)
    return AccountResponse(
        id=account.id,
        name=account.name,
        type=account.type,
        icon=account.icon,
        initial_balance=quantize_amount(Decimal(account.initial_balance), 2),
        current_balance=current,
        is_default=account.is_default,
        created_at=account.created_at,
    )


@router.get("", response_model=list[AccountResponse])
async def list_accounts(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[AccountResponse]:
    """List active (non-archived) payment accounts with live computed balances in one query."""
    primary = current_user.primary_currency
    resolved_amt = case(
        (Transaction.base_currency == primary, Transaction.base_amount),
        (Transaction.secondary_currency == primary, Transaction.converted_amount),
        else_=Transaction.base_amount,
    )
    signed_amt = case(
        (Transaction.type == TransactionType.INCOME, resolved_amt),
        else_=-resolved_amt,
    )
    delta_subq = (
        select(
            Transaction.account_id.label("acc_id"),
            func.coalesce(func.sum(signed_amt), Decimal("0.00")).label("delta"),
        )
        .where(
            Transaction.user_id == current_user.id,
            Transaction.account_id.is_not(None),
        )
        .group_by(Transaction.account_id)
        .subquery()
    )
    stmt = (
        select(
            Account,
            func.coalesce(delta_subq.c.delta, Decimal("0.00")).label("delta"),
        )
        .outerjoin(delta_subq, Account.id == delta_subq.c.acc_id)
        .where(Account.user_id == current_user.id, Account.is_archived.is_(False))
        .order_by(desc(Account.is_default), asc(Account.created_at))
    )
    rows = (await db.execute(stmt)).all()
    return [
        _to_account_response(acc, Decimal(delta))
        for acc, delta in rows
    ]


@router.post("", response_model=AccountResponse, status_code=status.HTTP_201_CREATED)
async def create_account(
    payload: AccountCreateRequest,
    db: AsyncSession = Depends(get_db),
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
    return _to_account_response(account, Decimal("0.00"))


@router.patch("/{account_id}", response_model=AccountResponse)
async def update_account(
    account_id: uuid.UUID,
    payload: AccountUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AccountResponse:
    """Update an active account's details, initial balance, or default flag."""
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
    deltas = await _account_deltas(db, current_user, account_id=account.id)
    return _to_account_response(account, deltas.get(account.id, Decimal("0.00")))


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
