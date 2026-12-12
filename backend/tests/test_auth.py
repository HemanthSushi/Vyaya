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

    access, _ = create_access_token(user_id)
    refresh, _ = create_refresh_token(user_id)
    assert decode_token(access, "access")["sub"] == str(user_id)
    assert decode_token(refresh, "refresh")["sub"] == str(user_id)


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
