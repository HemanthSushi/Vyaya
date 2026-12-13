import os

# Force disposable local PostgreSQL, Redis, and console OTP BEFORE importing app.*
os.environ["ENVIRONMENT"] = "development"
os.environ["DATABASE_URL"] = "postgresql+asyncpg://vyaya_qa:vyaya_qa_local@127.0.0.1:5432/vyaya_qa_pytest"
os.environ["REDIS_URL"] = "redis://127.0.0.1:6379/1"
os.environ["OTP_PROVIDER"] = "console"
os.environ["BREVO_API_KEY"] = ""
os.environ["JWT_SECRET_KEY"] = "qa-local-disposable-jwt-secret-key-32-chars"
os.environ["EMAIL_FROM"] = "Vyaya QA <qa@localhost.local>"
os.environ["CORS_ORIGINS"] = '["http://localhost:5173","http://127.0.0.1:5173"]'

from app.core.config import settings  # noqa: E402

assert "supabase" not in settings.DATABASE_URL.lower(), "Refusing remote DB in tests"
assert "upstash" not in settings.REDIS_URL.lower(), "Refusing remote Redis in tests"
assert settings.OTP_PROVIDER == "console", "Refusing live email OTP provider in tests"
