import json
import uuid
from dataclasses import dataclass

import pytest

from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_otp,
    hash_otp,
    hash_password,
    normalize_mobile_number,
    verify_otp_hash,
    verify_password,
)
from app.services.otp_service import _parse_sender, issue_and_send_otp, verify_user_otp


@dataclass
class _Entry:
    value: str
    ttl: int


class FakeRedis:
    """Minimal async Redis stub for testing OTP and rate-limit flows."""

    def __init__(self) -> None:
        self.store: dict[str, _Entry] = {}

    async def get(self, key: str) -> str | None:
        entry = self.store.get(key)
        return entry.value if entry else None

    async def set(self, key: str, value: str, ex: int = 0) -> None:
        self.store[key] = _Entry(value=value, ttl=ex)

    async def delete(self, *keys: str) -> None:
        for key in keys:
            self.store.pop(key, None)

    async def ttl(self, key: str) -> int:
        entry = self.store.get(key)
        return entry.ttl if entry else -2

    async def eval(self, script: str, numkeys: int, key: str, window_seconds: int) -> int:
        entry = self.store.get(key)
        count = int(entry.value) + 1 if entry else 1
        self.store[key] = _Entry(value=str(count), ttl=int(window_seconds))
        return count


def test_argon2id_password_hashing() -> None:
    hashed = hash_password("SuperSecret123!")
    assert hashed.startswith("$argon2id$")
    assert verify_password("SuperSecret123!", hashed) is True
    assert verify_password("WrongPassword", hashed) is False


def test_mobile_number_normalization() -> None:
    assert normalize_mobile_number("9876543210") == "+919876543210"
    assert normalize_mobile_number("+1 (415) 555-0199") == "+14155550199"
    with pytest.raises(ValueError):
        normalize_mobile_number("12345")


def test_otp_hmac_and_jwt_roundtrip() -> None:
    user_id = uuid.uuid4()
    otp = generate_otp()
    assert len(otp) == 6 and otp.isdigit()
    digest = hash_otp(user_id, otp)
    assert verify_otp_hash(user_id, otp, digest) is True
    assert verify_otp_hash(user_id, "000000", digest) is False

    access, _ = create_access_token(user_id, token_version=3)
    refresh, _ = create_refresh_token(user_id, token_version=3)
    assert decode_token(access, "access")["sub"] == str(user_id)
    assert decode_token(access, "access")["ver"] == 3
    assert decode_token(refresh, "refresh")["sub"] == str(user_id)
    assert decode_token(refresh, "refresh")["ver"] == 3


def test_parse_brevo_sender() -> None:
    assert _parse_sender("Vyaya <noreply@vyaya.app>") == {
        "name": "Vyaya",
        "email": "noreply@vyaya.app",
    }
    assert _parse_sender("noreply@vyaya.app") == {"email": "noreply@vyaya.app"}


@pytest.mark.asyncio
async def test_otp_issue_and_verify_with_max_attempts(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core import config

    monkeypatch.setattr(config.settings, "OTP_PROVIDER", "console")
    redis = FakeRedis()
    user_id = uuid.uuid4()

    captured: list[str] = []
    from app.services import otp_service

    orig_generate = otp_service.generate_otp

    def fake_generate() -> str:
        code = orig_generate()
        captured.append(code)
        return code

    monkeypatch.setattr(otp_service, "generate_otp", fake_generate)

    await issue_and_send_otp(redis, user_id, "user@example.com", "Test User")
    assert len(captured) == 1
    raw = await redis.get(f"vyaya:otp:{user_id}")
    assert raw is not None
    assert json.loads(raw)["attempts"] == 0

    await verify_user_otp(redis, user_id, captured[0])
    assert await redis.get(f"vyaya:otp:{user_id}") is None


@pytest.mark.asyncio
async def test_delete_me_verifies_password_and_clears_data() -> None:
    from types import SimpleNamespace

    from fastapi import HTTPException, Response

    from app.api.v1.users import delete_me
    from app.schemas.user import DeleteAccountRequest

    user_id = uuid.uuid4()
    user = SimpleNamespace(
        id=user_id,
        password_hash=hash_password("CorrectPass123!"),
    )

    class FakeDB:
        def __init__(self) -> None:
            self.executed_tables: list[str] = []
            self.committed = False

        async def get(self, model, key):
            return user if key == user_id else None

        async def execute(self, stmt) -> None:
            self.executed_tables.append(str(stmt.table.name))

        async def commit(self) -> None:
            self.committed = True

    redis = FakeRedis()
    await redis.set(f"vyaya:pwd_reset:{user_id}", "stub", ex=60)
    await redis.set(f"vyaya:pwd_reset_cooldown:{user_id}", "1", ex=60)
    await redis.set(f"vyaya:pwd_reset_hourly:{user_id}", "1", ex=60)
    request = SimpleNamespace(cookies={})

    db_wrong = FakeDB()
    with pytest.raises(HTTPException) as exc_info:
        await delete_me(
            payload=DeleteAccountRequest(current_password="WrongPassword"),
            request=request,  # type: ignore[arg-type]
            response=Response(),
            db=db_wrong,  # type: ignore[arg-type]
            redis=redis,  # type: ignore[arg-type]
            current_user=user,  # type: ignore[arg-type]
        )
    assert exc_info.value.status_code == 400
    assert db_wrong.committed is False
    assert db_wrong.executed_tables == []

    db_ok = FakeDB()
    resp = Response()
    result = await delete_me(
        payload=DeleteAccountRequest(current_password="CorrectPass123!"),
        request=request,  # type: ignore[arg-type]
        response=resp,
        db=db_ok,  # type: ignore[arg-type]
        redis=redis,  # type: ignore[arg-type]
        current_user=user,  # type: ignore[arg-type]
    )
    assert result.message == "Account deleted successfully."
    assert db_ok.committed is True
    assert db_ok.executed_tables == ["transactions", "accounts", "categories", "users"]
    assert await redis.get(f"vyaya:pwd_reset:{user_id}") is None
    assert await redis.get(f"vyaya:pwd_reset_cooldown:{user_id}") is None
    assert await redis.get(f"vyaya:pwd_reset_hourly:{user_id}") is None
    set_cookie_headers = resp.headers.getlist("set-cookie")
    assert any("vyaya_access" in h for h in set_cookie_headers)
    assert any("vyaya_refresh" in h for h in set_cookie_headers)
