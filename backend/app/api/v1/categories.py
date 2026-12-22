import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import asc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.category import Category
from app.models.enums import TransactionType
from app.models.user import User
from app.schemas.category import (
    CategoryCreateRequest,
    CategoryResponse,
    CategoryUpdateRequest,
)

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[CategoryResponse])
async def list_categories(
    type: TransactionType | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[CategoryResponse]:
    """List active (non-archived) categories for the current user."""
    stmt = select(Category).where(
        Category.user_id == current_user.id,
        Category.is_archived.is_(False),
    )
    if type is not None:
        stmt = stmt.where(Category.type == type)
    stmt = stmt.order_by(asc(Category.type), asc(Category.created_at), asc(Category.name))

    categories = list((await db.scalars(stmt)).all())
    return [CategoryResponse.model_validate(cat) for cat in categories]


@router.post("", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> CategoryResponse:
    """Create a custom category with native emoji."""
    if payload.type == TransactionType.TRANSFER:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Categories can only be created for expense or income.",
        )
    category = Category(
        user_id=current_user.id,
        name=payload.name,
        emoji=payload.emoji,
        type=payload.type,
    )
    db.add(category)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An active {payload.type.value} category named '{payload.name}' already exists.",
        ) from exc

    await db.refresh(category)
    return CategoryResponse.model_validate(category)


@router.patch("/{category_id}", response_model=CategoryResponse)
async def update_category(
    category_id: uuid.UUID,
    payload: CategoryUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> CategoryResponse:
    """Update an active category's name or emoji."""
    category = await db.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.user_id == current_user.id,
            Category.is_archived.is_(False),
        )
    )
    if category is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found.")

    if payload.name is not None:
        category.name = payload.name
    if payload.emoji is not None:
        category.emoji = payload.emoji

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An active {category.type.value} category named '{category.name}' already exists.",
        ) from exc

    await db.refresh(category)
    return CategoryResponse.model_validate(category)


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_category(
    category_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    """Soft-archive a category while keeping historical transactions intact."""
    category = await db.scalar(
        select(Category).where(
            Category.id == category_id,
            Category.user_id == current_user.id,
            Category.is_archived.is_(False),
        )
    )
    if category is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found.")

    category.is_archived = True
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
