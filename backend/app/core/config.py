import json
from typing import Annotated, Literal

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_INSECURE_DEFAULT_SECRET = "dev-insecure-secret-change-in-production"


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    ENVIRONMENT: Literal["development", "staging", "production"] = "development"
    PROJECT_NAME: str = "Vyaya API"
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/vyaya"
    REDIS_URL: str = "redis://localhost:6379/0"

    JWT_SECRET_KEY: str = _INSECURE_DEFAULT_SECRET
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    COOKIE_DOMAIN: str | None = None
    COOKIE_SAMESITE: Literal["lax", "none"] | None = None

    OTP_EXPIRE_SECONDS: int = 300
    OTP_RESEND_COOLDOWN_SECONDS: int = 60
    OTP_MAX_ATTEMPTS: int = 5
    OTP_PROVIDER: Literal["console", "brevo"] = "brevo"
    BREVO_API_KEY: str = ""
    EMAIL_FROM: str = "Vyaya <noreply@vyaya.app>"

    ACCESS_COOKIE_NAME: str = "vyaya_access_token"
    REFRESH_COOKIE_NAME: str = "vyaya_refresh_token"

    DEFAULT_PRIMARY_CURRENCY: str = "INR"
    DEFAULT_SECONDARY_CURRENCY: str = "USD"
    EXCHANGE_RATE_API_URL: str = "https://api.frankfurter.dev/v1"

    CORS_ORIGINS: Annotated[list[str], NoDecode] = ["http://localhost:5173"]

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def normalize_async_database_url(cls, value: str) -> str:
        """Ensure postgres:// or postgresql:// URLs use the asyncpg driver."""
        if value.startswith("postgres://"):
            return value.replace("postgres://", "postgresql+asyncpg://", 1)
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+asyncpg://", 1)
        return value

    @field_validator("REDIS_URL", mode="before")
    @classmethod
    def normalize_upstash_redis_url(cls, value: str) -> str:
        """Ensure Upstash Redis URLs use TLS (rediss://)."""
        cleaned = value.strip()
        if cleaned.startswith("redis://") and ".upstash.io" in cleaned:
            return cleaned.replace("redis://", "rediss://", 1)
        return cleaned

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: str | list[str]) -> list[str]:
        """Allow either JSON array or comma-separated origins in env vars."""
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                return json.loads(stripped)
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        return value

    @field_validator("COOKIE_DOMAIN", "COOKIE_SAMESITE", mode="before")
    @classmethod
    def empty_str_to_none(cls, value: str | None) -> str | None:
        if value is not None and value.strip() == "":
            return None
        return value

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if self.ENVIRONMENT == "production":
            if (
                self.JWT_SECRET_KEY == _INSECURE_DEFAULT_SECRET
                or len(self.JWT_SECRET_KEY) < 32
            ):
                raise ValueError(
                    "JWT_SECRET_KEY must be at least 32 characters and non-default in production."
                )
        return self

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT == "production"

    @property
    def cookie_secure(self) -> bool:
        return self.is_production

    @property
    def cookie_samesite(self) -> Literal["lax", "none"]:
        # Default to Lax so Vercel /api/* rewrites keep HttpOnly cookies first-party (Safari ITP safe).
        # Set COOKIE_SAMESITE=none only if frontend calls Render directly cross-origin.
        if self.COOKIE_SAMESITE is not None:
            return self.COOKIE_SAMESITE
        return "lax"


settings = Settings()
