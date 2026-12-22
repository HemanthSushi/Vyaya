import asyncio
import logging
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.api.v1 import api_router
from app.core.config import settings
from app.core.database import AsyncSessionLocal, engine
from app.core.redis import close_redis_client, get_redis_client

logger = logging.getLogger(__name__)
_UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _normalize_origin(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip().rstrip("/").lower()
    if not cleaned or cleaned == "null":
        return None
    parts = urlsplit(cleaned)
    if not parts.scheme or not parts.netloc:
        return None
    return f"{parts.scheme}://{parts.netloc}".lower()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage startup and shutdown resources."""
    try:
        async def _warm_db() -> None:
            async with AsyncSessionLocal() as session:
                await session.execute(text("SELECT 1"))

        await asyncio.gather(_warm_db(), _warm_db(), get_redis_client().ping())
    except (SQLAlchemyError, RedisError, OSError) as exc:
        logger.warning("Startup resource warmup failed cleanly: %s", exc)
    yield
    await close_redis_client()
    await engine.dispose()


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    app = FastAPI(
        title=settings.PROJECT_NAME,
        version="0.2.0",
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.add_middleware(GZipMiddleware, minimum_size=500)

    allowed_origins = {
        norm for origin in settings.CORS_ORIGINS if (norm := _normalize_origin(origin))
    }

    @app.middleware("http")
    async def add_security_and_csrf_headers(request: Request, call_next) -> Response:
        if request.method in _UNSAFE_METHODS:
            raw_origin = request.headers.get("origin")
            has_auth_cookie = bool(
                request.cookies.get(settings.ACCESS_COOKIE_NAME)
                or request.cookies.get(settings.REFRESH_COOKIE_NAME)
            )
            rejected_detail: str | None = None
            if raw_origin is not None:
                origin = _normalize_origin(raw_origin)
                if origin is None or origin not in allowed_origins:
                    rejected_detail = "Untrusted request origin."
            elif has_auth_cookie:
                referer_origin = _normalize_origin(request.headers.get("referer"))
                if referer_origin is None or referer_origin not in allowed_origins:
                    rejected_detail = "Missing or untrusted request origin."

            if rejected_detail is not None:
                resp = JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={"detail": rejected_detail},
                )
                resp.headers.setdefault("X-Content-Type-Options", "nosniff")
                resp.headers.setdefault("X-Frame-Options", "DENY")
                resp.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
                return resp

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault(
            "Referrer-Policy", "strict-origin-when-cross-origin"
        )
        return response

    app.include_router(api_router, prefix=settings.API_V1_PREFIX)

    @app.get("/health", tags=["health"])
    async def health_check() -> dict[str, str]:
        return {"status": "ok", "environment": settings.ENVIRONMENT}

    @app.get("/health/ready", tags=["health"])
    async def readiness_check() -> JSONResponse:
        """Verify PostgreSQL and Redis connectivity for Render readiness probes."""
        checks: dict[str, str] = {}
        try:
            async with AsyncSessionLocal() as session:
                await session.execute(text("SELECT 1"))
            checks["database"] = "ok"
        except (SQLAlchemyError, OSError):
            checks["database"] = "error"

        try:
            redis = get_redis_client()
            await redis.ping()
            checks["redis"] = "ok"
        except (RedisError, OSError):
            checks["redis"] = "error"

        healthy = all(val == "ok" for val in checks.values())
        return JSONResponse(
            status_code=(
                status.HTTP_200_OK
                if healthy
                else status.HTTP_503_SERVICE_UNAVAILABLE
            ),
            content={
                "status": "ready" if healthy else "degraded",
                "checks": checks,
            },
        )

    return app


app = create_app()
