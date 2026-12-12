from collections.abc import AsyncGenerator

import redis.asyncio as aioredis
from fastapi import HTTPException, status

from app.core.config import settings

_redis_client: aioredis.Redis | None = None

_RATE_LIMIT_LUA = """
local current = redis.call("INCR", KEYS[1])
if current == 1 then
    redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return current
"""


def get_redis_client() -> aioredis.Redis:
    """Return the singleton async Redis client."""
    global _redis_client
    if _redis_client is None:
        _redis_client = aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
        )
    return _redis_client


async def close_redis_client() -> None:
    """Close the singleton Redis client on shutdown."""
    global _redis_client
    if _redis_client is not None:
        await _redis_client.aclose()
        _redis_client = None


async def get_redis() -> AsyncGenerator[aioredis.Redis, None]:
    """FastAPI dependency yielding the async Redis client."""
    yield get_redis_client()


async def enforce_rate_limit(
    redis: aioredis.Redis,
    key: str,
    limit: int,
    window_seconds: int,
    detail: str = "Too many requests. Please try again later.",
) -> None:
    """Increment a fixed-window counter in Redis and raise 429 if limit is exceeded."""
    current = await redis.eval(_RATE_LIMIT_LUA, 1, key, window_seconds)
    if int(current) > limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=detail,
        )
