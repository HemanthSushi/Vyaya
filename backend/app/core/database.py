import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable
from typing import Any

from sqlalchemy import MetaData
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

POSTGRES_INDEXES_NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Base declarative class with consistent constraint naming."""

    metadata = MetaData(naming_convention=POSTGRES_INDEXES_NAMING_CONVENTION)


connect_args: dict[str, object] = {}
if settings.DATABASE_URL.startswith("postgresql+asyncpg://"):
    # Required for Supabase PgBouncer transaction-mode connection pooling.
    connect_args["statement_cache_size"] = 0

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    pool_pre_ping=False,
    pool_recycle=240,
    pool_size=10,
    max_overflow=10,
    connect_args=connect_args,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def run_parallel_reads(
    *readers: Callable[[AsyncSession], Awaitable[Any]],
) -> list[Any]:
    """Run independent read-only DB calls concurrently over pooled connections."""

    async def _invoke(fn: Callable[[AsyncSession], Awaitable[Any]]) -> Any:
        async with AsyncSessionLocal() as session:
            return await fn(session)

    return list(await asyncio.gather(*(_invoke(fn) for fn in readers)))


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session per request."""
    async with AsyncSessionLocal() as session:
        yield session
