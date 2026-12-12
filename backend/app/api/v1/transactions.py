import uuid

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.redis import get_redis
from app.models.enums import TransactionType
from app.models.user import User
from app.schemas.transaction import (
    TransactionCreateRequest,
    TransactionFeedResponse,
    TransactionResponse,
    TransactionUpdateRequest,
)
from app.services.transaction_service import (
    create_transaction,
    delete_transaction,
    get_transaction_feed,
    update_transaction,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])


@router.get("", response_model=TransactionFeedResponse)
async def list_transactions(
    tz: str = Query(default="UTC"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    type: TransactionType | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> TransactionFeedResponse:
    """Return weekly spending summary and day-grouped transaction feed."""
    return await get_transaction_feed(
        db=db,
        redis=redis,
        user=current_user,
        tz=tz,
        limit=limit,
        offset=offset,
        tx_type=type,
    )


@router.post("", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED)
async def add_transaction(
    payload: TransactionCreateRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> TransactionResponse:
    """Create an expense or income entry with a locked exchange-rate snapshot."""
    return await create_transaction(db=db, redis=redis, user=current_user, payload=payload)


@router.patch("/{transaction_id}", response_model=TransactionResponse)
async def edit_transaction(
    transaction_id: uuid.UUID,
    payload: TransactionUpdateRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
    current_user: User = Depends(get_current_user),
) -> TransactionResponse:
    """Update an existing transaction."""
    return await update_transaction(
        db=db,
        redis=redis,
        user=current_user,
        transaction_id=transaction_id,
        payload=payload,
    )


@router.delete("/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_transaction(
    transaction_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    """Delete a transaction permanently."""
    await delete_transaction(db=db, user=current_user, transaction_id=transaction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
