import uuid

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import asc, desc, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.account import Account
from app.models.user import User
from app.schemas.account import (
    AccountCreateRequest,
    AccountResponse,
    AccountUpdateRequest,
)

router = APIRouter(prefix="/accounts", tags=["accounts"])


@router.get("", response_model=list[AccountResponse])
async def list_accounts(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[AccountResponse]:
    """List active (non-archived) payment accounts for the current user."""
    stmt = (
        select(Account)
        .where(Account.user_id == current_user.id, Account.is_archived.is_(False))
        .order_by(desc(Account.is_default), asc(Account.created_at))
    )
    accounts = list((await db.scalars(stmt)).all())
    return [AccountResponse.model_validate(acc) for acc in accounts]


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
    return AccountResponse.model_validate(account)


@router.patch("/{account_id}", response_model=AccountResponse)
async def update_account(
    account_id: uuid.UUID,
    payload: AccountUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AccountResponse:
    """Update an active account or promote it to default."""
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
    return AccountResponse.model_validate(account)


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
