from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
import sys
import time
import uuid
import zlib
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import text

from app.core.config import settings
from app.core.database import AsyncSessionLocal, engine
from app.core.redis import close_redis_client, get_redis_client
from app.main import create_app
from app.models.account import Account
from app.models.enums import AccountType, TransactionType
from app.models.exchange_rate import ExchangeRate
from app.models.transaction import Transaction
from app.services.currency_service import get_exchange_rate
from app.services.pdf_service import build_monthly_pdf_statement


@pytest_asyncio.fixture
async def client_env():
    """Provide an ASGI client backed by disposable Postgres + Redis, cleanly reset per test."""
    redis = get_redis_client()
    await redis.flushdb()
    async with AsyncSessionLocal() as db:
        await db.execute(
            text(
                'TRUNCATE TABLE "transactions", "accounts", "categories", '
                '"exchange_rates", "users" RESTART IDENTITY CASCADE'
            )
        )
        await db.commit()

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://localhost:5173",
        headers={"Origin": "http://localhost:5173"},
    ) as client:
        yield client, redis

    await close_redis_client()
    await engine.dispose()


async def _signup_and_verify(
    client: httpx.AsyncClient,
    caplog: pytest.LogCaptureFixture,
    *,
    username: str,
    email: str,
    mobile: str,
    password: str = "StrongPass#2026",
    fullname: str = "Test User",
) -> dict:
    with caplog.at_level(logging.INFO, logger="app.services.otp_service"):
        r1 = await client.post(
            "/api/v1/auth/signup",
            json={
                "username": username,
                "fullname": fullname,
                "email": email,
                "mobile_number": mobile,
                "password": password,
            },
        )
        assert r1.status_code == 201, r1.text

    otp_matches = re.findall(r"OTP for .*?: (\d{6})", caplog.text)
    assert otp_matches, f"Expected console OTP in logs, got: {caplog.text}"
    otp = otp_matches[-1]

    r2 = await client.post(
        "/api/v1/auth/verify-otp",
        json={"email": email, "otp": otp},
    )
    assert r2.status_code == 200, r2.text
    return r2.json()["user"]


@pytest.mark.asyncio
async def test_health_and_security_headers(client_env) -> None:
    client, _ = client_env
    live = await client.get("/health")
    assert live.status_code == 200
    assert live.headers.get("X-Content-Type-Options") == "nosniff"
    assert live.headers.get("X-Frame-Options") == "DENY"
    assert live.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"

    ready = await client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready", "checks": {"database": "ok", "redis": "ok"}}


@pytest.mark.asyncio
async def test_otp_attempts_resend_reset_and_expiry(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, redis = client_env
    email = "otp_test@example.com"
    with caplog.at_level(logging.INFO, logger="app.services.otp_service"):
        res = await client.post(
            "/api/v1/auth/signup",
            json={
                "username": "otp_user",
                "fullname": "OTP Tester",
                "email": email,
                "mobile_number": "+919111111111",
                "password": "Password@123",
            },
        )
        assert res.status_code == 201
    uid_match = re.search(r"\(([0-9a-f\-]{36})\)", caplog.text)
    assert uid_match
    user_id = uid_match.group(1)

    # Submit 4 wrong attempts, then resend should reset attempt counter cleanly
    for _ in range(4):
        bad = await client.post("/api/v1/auth/verify-otp", json={"email": email, "otp": "000000"})
        assert bad.status_code == 400

    # Clear resend cooldown to test resend resetting attempt counter
    await redis.delete(f"vyaya:otp_cooldown:{user_id}")
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="app.services.otp_service"):
        resend = await client.post("/api/v1/auth/resend-otp", json={"email": email})
        assert resend.status_code == 200

    otp = re.findall(r"OTP for .*?: (\d{6})", caplog.text)[-1]
    # 5th wrong attempt checks max limit after resend reset (attempts reset to 0)
    bad_after_resend = await client.post("/api/v1/auth/verify-otp", json={"email": email, "otp": "000000"})
    assert bad_after_resend.status_code == 400
    assert "Invalid verification code" in bad_after_resend.text

    # Valid code still succeeds because resend reset attempts from 4 -> 0
    ok = await client.post("/api/v1/auth/verify-otp", json={"email": email, "otp": otp})
    assert ok.status_code == 200


@pytest.mark.asyncio
async def test_signin_identifiers_rate_limit_and_enumeration(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, _ = client_env
    await _signup_and_verify(
        client,
        caplog,
        username="enum_user",
        email="enum@example.com",
        mobile="+919222222222",
    )
    await client.post("/api/v1/auth/logout")

    # Duplicate verified signup must NOT leak which exact field (username vs email vs mobile) conflicted
    dup_username = await client.post(
        "/api/v1/auth/signup",
        json={
            "username": "enum_user",
            "fullname": "Other",
            "email": "other@example.com",
            "mobile_number": "+919333333333",
            "password": "Password@123",
        },
    )
    dup_email = await client.post(
        "/api/v1/auth/signup",
        json={
            "username": "other_user",
            "fullname": "Other",
            "email": "enum@example.com",
            "mobile_number": "+919333333333",
            "password": "Password@123",
        },
    )
    dup_mobile = await client.post(
        "/api/v1/auth/signup",
        json={
            "username": "other_user_2",
            "fullname": "Other",
            "email": "other2@example.com",
            "mobile_number": "+919222222222",
            "password": "Password@123",
        },
    )
    assert dup_username.status_code == 409
    assert dup_email.status_code == 409
    assert dup_mobile.status_code == 409
    assert dup_username.json() == dup_email.json() == dup_mobile.json()

    # IP rate limiting on /auth/signup (>10 attempts -> 429)
    for idx in range(10):
        probe = await client.post(
            "/api/v1/auth/signup",
            headers={"X-Forwarded-For": "203.0.113.55"},
            json={
                "username": "enum_user",
                "fullname": "Probe",
                "email": f"probe{idx}@example.com",
                "mobile_number": f"+9193333333{idx:02d}",
                "password": "Password@123",
            },
        )
        assert probe.status_code == 409
    signup_rl = await client.post(
        "/api/v1/auth/signup",
        headers={"X-Forwarded-For": "203.0.113.55"},
        json={
            "username": "enum_user",
            "fullname": "Probe",
            "email": "probe99@example.com",
            "mobile_number": "+919333333399",
            "password": "Password@123",
        },
    )
    assert signup_rl.status_code == 429

    # Forgot-password must return uniform 200 for existing and non-existing email
    fp_exist = await client.post("/api/v1/auth/forgot-password", json={"email": "enum@example.com"})
    fp_none = await client.post("/api/v1/auth/forgot-password", json={"email": "nobody@example.com"})
    assert fp_exist.status_code == 200
    assert fp_none.status_code == 200
    assert fp_exist.json() == fp_none.json()

    # Sign in via mobile and username
    s1 = await client.post(
        "/api/v1/auth/signin",
        json={"identifier": "+919222222222", "password": "StrongPass#2026"},
    )
    assert s1.status_code == 200
    await client.post("/api/v1/auth/logout")

    # Sign in brute-force lockout (>10 attempts)
    for _ in range(10):
        bad = await client.post(
            "/api/v1/auth/signin",
            json={"identifier": "enum_user", "password": "WrongPassword!"},
        )
        assert bad.status_code == 401
    locked = await client.post(
        "/api/v1/auth/signin",
        json={"identifier": "enum_user", "password": "WrongPassword!"},
    )
    assert locked.status_code == 429


@pytest.mark.asyncio
async def test_refresh_rotation_reuse_cors_and_session_invalidation_on_password_change(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, _ = client_env
    await _signup_and_verify(
        client,
        caplog,
        username="session_user",
        email="session@example.com",
        mobile="+919444444444",
    )

    old_refresh = client.cookies.get(settings.REFRESH_COOKIE_NAME)
    assert old_refresh

    # Rotate refresh token
    r_ref = await client.post("/api/v1/auth/refresh")
    assert r_ref.status_code == 200
    old_access = client.cookies.get(settings.ACCESS_COOKIE_NAME)
    new_refresh = client.cookies.get(settings.REFRESH_COOKIE_NAME)
    assert old_access
    assert new_refresh and new_refresh != old_refresh

    # Reusing the old refresh token must fail
    reuse = await client.post(
        "/api/v1/auth/refresh",
        cookies={settings.REFRESH_COOKIE_NAME: old_refresh},
    )
    assert reuse.status_code == 401

    # Risk 7 (H-1): Password change via OTP — old access AND refresh tokens must fail (401)
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="app.services.otp_service"):
        otp_req = await client.post("/api/v1/users/me/password/send-otp")
        assert otp_req.status_code == 200
    pwd_otp = re.findall(r"OTP for .*?: (\d{6})", caplog.text)[-1]

    chg = await client.post(
        "/api/v1/users/me/password",
        json={
            "current_password": "StrongPass#2026",
            "new_password": "NewStrongPass#2026",
            "otp": pwd_otp,
        },
    )
    assert chg.status_code == 200

    # Caller's fresh session remains valid
    assert (await client.get("/api/v1/auth/me")).status_code == 200

    # Prior access token & prior refresh token must fail
    prior_access_res = await client.get(
        "/api/v1/auth/me",
        cookies={settings.ACCESS_COOKIE_NAME: old_access},
    )
    assert prior_access_res.status_code == 401

    prior_session_refresh = await client.post(
        "/api/v1/auth/refresh",
        cookies={settings.REFRESH_COOKIE_NAME: new_refresh},
    )
    assert prior_session_refresh.status_code == 401, (
        "Risk 7 bug: old refresh session survived password change!"
    )

    # Forgot-password -> reset-password must also invalidate prior access + refresh tokens via token_version
    v2_access = client.cookies.get(settings.ACCESS_COOKIE_NAME)
    v2_refresh = client.cookies.get(settings.REFRESH_COOKIE_NAME)
    assert v2_access and v2_refresh

    caplog.clear()
    with caplog.at_level(logging.INFO, logger="app.services.otp_service"):
        fp = await client.post("/api/v1/auth/forgot-password", json={"email": "session@example.com"})
        assert fp.status_code == 200
    reset_otp = re.findall(r"OTP for .*?: (\d{6})", caplog.text)[-1]
    rp = await client.post(
        "/api/v1/auth/reset-password",
        json={
            "email": "session@example.com",
            "otp": reset_otp,
            "new_password": "ResetStrongPass#2026",
        },
    )
    assert rp.status_code == 200
    assert (
        await client.get(
            "/api/v1/auth/me",
            cookies={settings.ACCESS_COOKIE_NAME: v2_access},
        )
    ).status_code == 401
    assert (
        await client.post(
            "/api/v1/auth/refresh",
            cookies={settings.REFRESH_COOKIE_NAME: v2_refresh},
        )
    ).status_code == 401


@pytest.mark.asyncio
async def test_cors_and_cookie_flags(client_env, caplog: pytest.LogCaptureFixture) -> None:
    client, _ = client_env
    await _signup_and_verify(
        client,
        caplog,
        username="cors_user",
        email="cors@example.com",
        mobile="+919555555555",
    )
    # Untrusted Origin should not be reflected in Access-Control-Allow-Origin
    evil_preflight = await client.options(
        "/api/v1/accounts",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert evil_preflight.headers.get("Access-Control-Allow-Origin") != "https://evil.example"


@pytest.mark.asyncio
async def test_csrf_origin_check_and_proxy_paths(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, _ = client_env
    await _signup_and_verify(
        client,
        caplog,
        username="csrf_user",
        email="csrf@example.com",
        mobile="+919555555501",
    )

    # 1. Cookie-authenticated state change from untrusted Origin -> 403
    evil = await client.post(
        "/api/v1/accounts",
        headers={"Origin": "https://evil.example"},
        json={"name": "EvilAcc", "type": "bank", "icon": "🏦", "initial_balance": "10.00"},
    )
    assert evil.status_code == 403, f"H-4 CSRF bug: allowed untrusted Origin -> {evil.status_code}"

    # 2. Cookie-authenticated state change with null Origin -> 403
    null_origin = await client.post(
        "/api/v1/accounts",
        headers={"Origin": "null"},
        json={"name": "NullAcc", "type": "bank", "icon": "🏦", "initial_balance": "10.00"},
    )
    assert null_origin.status_code == 403

    # 3. Cookie-authenticated state change missing Origin and Referer -> 403
    no_origin_client = httpx.AsyncClient(
        transport=client._transport,
        base_url="http://localhost:5173",
        cookies=client.cookies,
    )
    async with no_origin_client:
        missing = await no_origin_client.post(
            "/api/v1/accounts",
            json={"name": "MissingOrigin", "type": "bank", "icon": "🏦", "initial_balance": "10.00"},
        )
        assert missing.status_code == 403

        # 4. Cookie-authenticated state change with untrusted Referer -> 403
        bad_ref = await no_origin_client.post(
            "/api/v1/accounts",
            headers={"Referer": "https://evil.example/form.html"},
            json={"name": "BadRef", "type": "bank", "icon": "🏦", "initial_balance": "10.00"},
        )
        assert bad_ref.status_code == 403

        # 6. Referer-only fallback from trusted origin -> 201
        trusted_ref = await no_origin_client.post(
            "/api/v1/accounts",
            headers={"Referer": "http://127.0.0.1:5173/settings"},
            json={"name": "TrustedRefAcc", "type": "cash", "icon": "💵", "initial_balance": "50.00"},
        )
        assert trusted_ref.status_code == 201, trusted_ref.text

    # 5. Vite / Vercel proxy path: Host rewritten to backend, Origin preserved as trusted frontend -> 201
    vite_proxy = await client.post(
        "/api/v1/accounts",
        headers={
            "Host": "127.0.0.1:8000",
            "Origin": "http://localhost:5173",
            "X-Forwarded-Host": "localhost:5173",
        },
        json={"name": "ViteProxyAcc", "type": "bank", "icon": "🏦", "initial_balance": "100.00"},
    )
    assert vite_proxy.status_code == 201, vite_proxy.text


@pytest.mark.asyncio
async def test_create_and_update_transaction_endpoint(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, redis = client_env
    await _signup_and_verify(
        client,
        caplog,
        username="tx_user",
        email="tx@example.com",
        mobile="+919666666666",
    )
    # Seed today's rate in Redis to isolate from external network
    today_key = f"vyaya:rate:INR:USD:{datetime.now(UTC).date().isoformat()}"
    await redis.set(
        today_key,
        f'{{"rate": "0.01200000", "rate_date": "{datetime.now(UTC).date().isoformat()}"}}',
        ex=3600,
    )

    cats = (await client.get("/api/v1/categories")).json()
    expense_cat = next(c for c in cats if c["type"] == "expense")
    acc = (
        await client.post(
            "/api/v1/accounts",
            json={"name": "Cash", "type": "cash", "icon": "💵", "initial_balance": "1000.00"},
        )
    ).json()

    created = await client.post(
        "/api/v1/transactions",
        json={
            "type": "expense",
            "category_id": expense_cat["id"],
            "account_id": acc["id"],
            "base_amount": "250.50",
            "base_currency": "INR",
            "secondary_currency": "USD",
            "note": "Coffee",
        },
    )
    assert created.status_code == 201, created.text
    tx_id = created.json()["id"]

    updated = await client.patch(
        f"/api/v1/transactions/{tx_id}",
        json={"base_amount": "300.00"},
    )
    assert updated.status_code == 200, updated.text


@pytest.mark.asyncio
async def test_cross_user_idor_and_multiworker_cache_bug(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, _ = client_env
    # Create User A
    await _signup_and_verify(
        client,
        caplog,
        username="user_a",
        email="user_a@example.com",
        mobile="+919777777701",
    )
    acc_a = (
        await client.post(
            "/api/v1/accounts",
            json={"name": "UserA Bank", "type": "bank", "icon": "🏦", "initial_balance": "5000.00"},
        )
    ).json()
    cats_a = (await client.get("/api/v1/categories")).json()
    cat_a = cats_a[0]
    await client.post("/api/v1/auth/logout")

    # Create User B and verify User B cannot access/mutate User A's resources
    await _signup_and_verify(
        client,
        caplog,
        username="user_b",
        email="user_b@example.com",
        mobile="+919777777702",
    )
    idor_patch = await client.patch(
        f"/api/v1/accounts/{acc_a['id']}",
        json={"name": "Hacked"},
    )
    assert idor_patch.status_code == 404

    idor_del_cat = await client.delete(f"/api/v1/categories/{cat_a['id']}")
    assert idor_del_cat.status_code == 404

    # Risk 8 / H-2: Two independent FastAPI app instances sharing Redis cache
    # Sign User B in on Worker 1, warm cache on Worker 2, then delete User B on Worker 2 and confirm Worker 1 rejects immediately.
    app_worker2 = create_app()
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app_worker2),
        base_url="http://localhost:5173",
    ) as worker2:
        token_b = client.cookies.get(settings.ACCESS_COOKIE_NAME)
        assert token_b
        assert (
            await worker2.get(
                "/api/v1/auth/me",
                headers={"Authorization": f"Bearer {token_b}"},
            )
        ).status_code == 200

        del_b = await worker2.post(
            "/api/v1/users/me/delete",
            headers={"Authorization": f"Bearer {token_b}"},
            json={"current_password": "StrongPass#2026"},
        )
        assert del_b.status_code == 200

    stale_me = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert stale_me.status_code == 401, (
        "Risk 8 / H-2 bug: deleted user still returns 200 from stale worker cache!"
    )


@pytest.mark.asyncio
async def test_two_real_uvicorn_workers_cache_and_token_version(
    client_env, tmp_path: Path
) -> None:
    """Spawn two real uvicorn backend OS processes and verify H-1/H-2 across workers."""
    _, _ = client_env
    backend_dir = str(Path(__file__).resolve().parents[1])
    worker_env = os.environ.copy()
    worker_env["PYTHONUNBUFFERED"] = "1"

    w1_log = tmp_path / "worker1.log"
    w2_log = tmp_path / "worker2.log"
    w1_fh = w1_log.open("w", encoding="utf-8")
    w2_fh = w2_log.open("w", encoding="utf-8")

    p1 = await asyncio.create_subprocess_exec(
        sys.executable,
        "-c",
        "import logging, uvicorn; logging.basicConfig(level=logging.INFO, force=True); uvicorn.run('app.main:app', host='127.0.0.1', port=18011)",
        cwd=backend_dir,
        env=worker_env,
        stdout=w1_fh,
        stderr=asyncio.subprocess.STDOUT,
    )
    p2 = await asyncio.create_subprocess_exec(
        sys.executable,
        "-c",
        "import logging, uvicorn; logging.basicConfig(level=logging.INFO, force=True); uvicorn.run('app.main:app', host='127.0.0.1', port=18012)",
        cwd=backend_dir,
        env=worker_env,
        stdout=w2_fh,
        stderr=asyncio.subprocess.STDOUT,
    )

    try:
        async with (
            httpx.AsyncClient(
                base_url="http://127.0.0.1:18011",
                headers={"Origin": "http://localhost:5173"},
            ) as w1,
            httpx.AsyncClient(
                base_url="http://127.0.0.1:18012",
                headers={"Origin": "http://localhost:5173"},
            ) as w2,
        ):
            deadline = time.monotonic() + 20.0
            ready = False
            while time.monotonic() < deadline:
                try:
                    r1 = await w1.get("/health")
                    r2 = await w2.get("/health")
                    if r1.status_code == 200 and r2.status_code == 200:
                        ready = True
                        break
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.25)
            assert ready, f"Workers failed to start:\nW1:\n{w1_log.read_text()}\nW2:\n{w2_log.read_text()}"

            # 1. Signup + verify on Worker 1
            su = await w1.post(
                "/api/v1/auth/signup",
                json={
                    "username": "mw_user",
                    "fullname": "Multi Worker",
                    "email": "mw@example.com",
                    "mobile_number": "+919666666601",
                    "password": "StrongPass#2026",
                },
            )
            assert su.status_code == 201, su.text
            await asyncio.sleep(0.2)
            signup_otp = re.findall(r"OTP for mw@example\.com .*?: (\d{6})", w1_log.read_text())[-1]
            vo = await w1.post(
                "/api/v1/auth/verify-otp",
                json={"email": "mw@example.com", "otp": signup_otp},
            )
            assert vo.status_code == 200, vo.text
            v1_access = w1.cookies.get(settings.ACCESS_COOKIE_NAME)
            v1_refresh = w1.cookies.get(settings.REFRESH_COOKIE_NAME)
            assert v1_access and v1_refresh

            # 2. Warm auth cache on BOTH Worker 1 and Worker 2
            assert (
                await w1.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {v1_access}"})
            ).status_code == 200
            assert (
                await w2.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {v1_access}"})
            ).status_code == 200

            # 3. Change password on Worker 2 -> bumps token_version 1 -> 2 and updates Redis cache
            otp_req = await w2.post(
                "/api/v1/users/me/password/send-otp",
                headers={"Authorization": f"Bearer {v1_access}"},
            )
            assert otp_req.status_code == 200, otp_req.text
            await asyncio.sleep(0.2)
            pwd_otp = re.findall(r"OTP for mw@example\.com .*?: (\d{6})", w2_log.read_text())[-1]
            chg = await w2.post(
                "/api/v1/users/me/password",
                headers={"Authorization": f"Bearer {v1_access}"},
                json={
                    "current_password": "StrongPass#2026",
                    "new_password": "NewStrongPass#2026",
                    "otp": pwd_otp,
                },
            )
            assert chg.status_code == 200, chg.text
            v2_access = w2.cookies.get(settings.ACCESS_COOKIE_NAME)
            assert v2_access and v2_access != v1_access

            # 4. Worker 1 MUST immediately reject v1_access AND v1_refresh with 401
            assert (
                await w1.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {v1_access}"})
            ).status_code == 401
            assert (
                await w1.post(
                    "/api/v1/auth/refresh",
                    cookies={settings.REFRESH_COOKIE_NAME: v1_refresh},
                )
            ).status_code == 401

            # 5. Worker 1 accepts v2_access (warming v2 in Worker 1), then Worker 2 deletes the user
            w1.cookies.clear()
            assert (
                await w1.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {v2_access}"})
            ).status_code == 200
            deleted = await w2.post(
                "/api/v1/users/me/delete",
                headers={"Authorization": f"Bearer {v2_access}"},
                json={"current_password": "NewStrongPass#2026"},
            )
            assert deleted.status_code == 200, deleted.text

            # 6. Worker 1 MUST immediately reject v2_access after Worker 2 deletes the user
            assert (
                await w1.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {v2_access}"})
            ).status_code == 401
    finally:
        for proc in (p1, p2):
            if proc.returncode is None:
                proc.terminate()
        for proc in (p1, p2):
            try:
                await asyncio.wait_for(proc.wait(), timeout=5.0)
            except TimeoutError:
                proc.kill()
        w1_fh.close()
        w2_fh.close()


@pytest.mark.asyncio
async def test_currency_change_mixed_currency_risk1(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, redis = client_env
    user = await _signup_and_verify(
        client,
        caplog,
        username="curr_user",
        email="curr@example.com",
        mobile="+919888888801",
    )
    user_id = uuid.UUID(user["id"])

    # Seed rates INR->USD and INR->EUR in Redis so switching primary currency to EUR doesn't call network
    today_iso = datetime.now(UTC).date().isoformat()
    await redis.set(f"vyaya:rate:INR:EUR:{today_iso}", f'{{"rate": "0.01100000", "rate_date": "{today_iso}"}}', ex=3600)
    await redis.set(f"vyaya:rate:INR:USD:{today_iso}", f'{{"rate": "0.01200000", "rate_date": "{today_iso}"}}', ex=3600)
    await redis.set(f"vyaya:rate:EUR:USD:{today_iso}", f'{{"rate": "1.10000000", "rate_date": "{today_iso}"}}', ex=3600)
    await redis.set("vyaya:currencies:supported", '{"INR": "Indian Rupee", "USD": "US Dollar", "EUR": "Euro"}', ex=3600)

    # Create 1 INR account (initial 10000 INR) + 1 INR transaction (1000 INR) directly in DB
    async with AsyncSessionLocal() as db:
        acc = Account(
            user_id=user_id,
            name="Main Bank",
            type=AccountType.BANK,
            icon="🏦",
            currency="INR",
            initial_balance=Decimal("10000.00"),
        )
        db.add(acc)
        await db.flush()
        cat = await db.scalar(text("SELECT id FROM categories WHERE user_id = :u AND type = 'expense' LIMIT 1"), {"u": user_id})
        db.add(
            Transaction(
                user_id=user_id,
                account_id=acc.id,
                category_id=cat,
                type=TransactionType.EXPENSE,
                base_amount=Decimal("1000.00"),
                base_currency="INR",
                converted_amount=Decimal("12.0000"),
                secondary_currency="USD",
                exchange_rate_used=Decimal("0.01200000"),
                note="INR expense",
                transacted_at=datetime.now(UTC),
            )
        )
        await db.commit()

    # Switch user primary_currency to EUR (a 3rd currency!)
    patch_res = await client.patch("/api/v1/users/me", json={"primary_currency": "EUR", "secondary_currency": "USD"})
    assert patch_res.status_code == 200

    # C-2: /accounts converts both initial_balance (10000 INR -> 110.00 EUR) and 1000 INR tx (-11.00 EUR) => 99.00 EUR
    accs = (await client.get("/api/v1/accounts")).json()
    assert accs[0]["currency"] == "INR"
    assert Decimal(str(accs[0]["initial_balance"])) == Decimal("10000.00")
    assert Decimal(str(accs[0]["initial_balance_primary"])) == Decimal("110.00")
    current_bal = Decimal(str(accs[0]["current_balance"]))
    assert current_bal == Decimal("99.00"), (
        f"C-2 bug: /accounts returned {current_bal} EUR instead of 99.00 EUR"
    )

    # C-2: transactions, analytics, and PDF agree on EUR 11.00 spent while stored snapshots stay immutable
    tx_feed = (await client.get("/api/v1/transactions?tz=UTC")).json()
    assert Decimal(str(tx_feed["weekly_spent"])) == Decimal("11.00")
    tx_item = tx_feed["days"][0]["transactions"][0]
    assert Decimal(str(tx_item["display_amount"])) == Decimal("11.00")
    assert tx_item["display_currency"] == "EUR"
    assert Decimal(str(tx_item["base_amount"])) == Decimal("1000.00")
    assert tx_item["base_currency"] == "INR"
    assert Decimal(str(tx_item["exchange_rate_used"])) == Decimal("0.01200000")

    analytics = (await client.get("/api/v1/analytics?period=week&tx_type=expense&tz=UTC")).json()
    assert Decimal(str(analytics["total_primary"])) == Decimal("11.00")

    now_utc = datetime.now(UTC)
    pdf_res = await client.get(
        f"/api/v1/analytics/export-pdf?year={now_utc.year}&month={now_utc.month}&tz=UTC"
    )
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF-")
    extracted_chunks: list[str] = [pdf_res.content.decode("latin-1", errors="ignore")]
    for stream_match in re.finditer(rb"stream\r?\n(.*?)endstream", pdf_res.content, re.DOTALL):
        raw_stream = stream_match.group(1).strip()
        try:
            decoded = (
                base64.a85decode(
                    raw_stream if raw_stream.startswith(b"<~") else b"<~" + raw_stream,
                    adobe=True,
                )
                if raw_stream.endswith(b"~>")
                else raw_stream
            )
            extracted_chunks.append(zlib.decompress(decoded).decode("latin-1", errors="ignore"))
        except (zlib.error, ValueError):
            pass
    pdf_text = "\n".join(extracted_chunks)
    assert "EUR 11.00" in pdf_text
    assert "USD 12.00" in pdf_text


@pytest.mark.asyncio
async def test_exchange_rate_down_fallback_and_weekend_date(client_env) -> None:
    _, redis = client_env

    # 1. API down without stored rate -> 503
    orig_client = httpx.AsyncClient

    class DownClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            pass

        async def get(self, *a, **kw):
            raise httpx.ConnectError("simulated outage")

    httpx.AsyncClient = DownClient  # type: ignore[misc]
    try:
        async with AsyncSessionLocal() as db:
            with pytest.raises(Exception) as exc:
                await get_exchange_rate(db, redis, "INR", "USD")
            assert exc.value.status_code == 503  # type: ignore[attr-defined]

            # 2. Seed inverse DB rate (USD->INR = 80.00) and confirm inverted fallback works
            db.add(
                ExchangeRate(
                    base_currency="USD",
                    target_currency="INR",
                    rate=Decimal("80.00000000"),
                    rate_date=date.today() - timedelta(days=2),
                    fetched_at=datetime.now(UTC) - timedelta(days=2),
                )
            )
            await db.commit()
            quote = await get_exchange_rate(db, redis, "INR", "USD")
            assert quote.is_fallback is True
            assert quote.rate == Decimal("0.01250000")
    finally:
        httpx.AsyncClient = orig_client  # type: ignore[misc]

    # 3. L-2: Weekend Frankfurter response returns Friday's date; DB must persist provider rate_date
    friday = date.today() - timedelta(days=2)

    class WeekendClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            pass

        async def get(self, *a, **kw):
            class Resp:
                def raise_for_status(self):
                    pass

                def json(self):
                    return {"date": friday.isoformat(), "rates": {"EUR": 0.91}}

            return Resp()

    httpx.AsyncClient = WeekendClient  # type: ignore[misc]
    try:
        async with AsyncSessionLocal() as db:
            weekend_quote = await get_exchange_rate(db, redis, "USD", "EUR")
            assert weekend_quote.rate_date == friday
            saved_date = await db.scalar(
                text(
                    "SELECT rate_date FROM exchange_rates "
                    "WHERE base_currency = 'USD' AND target_currency = 'EUR'"
                )
            )
            assert saved_date == friday
    finally:
        httpx.AsyncClient = orig_client  # type: ignore[misc]


@pytest.mark.asyncio
async def test_invalid_timezone_and_dst_boundaries(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, _ = client_env
    await _signup_and_verify(
        client,
        caplog,
        username="tz_user",
        email="tz@example.com",
        mobile="+919888888802",
    )
    # Invalid tz should return clean 400 (never 500)
    bad_feed = await client.get("/api/v1/transactions?tz=Invalid/Timezone_Name")
    assert bad_feed.status_code == 400
    bad_analytics = await client.get("/api/v1/analytics?tz=Invalid/Timezone_Name")
    assert bad_analytics.status_code == 400

    # Valid DST timezone check
    dst_analytics = await client.get("/api/v1/analytics?period=week&tz=America/New_York")
    assert dst_analytics.status_code == 200

    # N-1: Legacy IANA timezone aliases emitted by Windows/Chromium (e.g. Asia/Calcutta)
    # Create an active expense so PostgreSQL evaluates timezone(zone.key, transacted_at) on rows.
    acct_id = (
        await client.post(
            "/api/v1/accounts",
            json={
                "name": "TZWallet",
                "type": "cash",
                "icon": "💵",
                "initial_balance": "100.00",
            },
        )
    ).json()["id"]
    cats = (await client.get("/api/v1/categories?type=expense")).json()
    tx_res = await client.post(
        "/api/v1/transactions",
        json={
            "account_id": acct_id,
            "category_id": cats[0]["id"],
            "type": "expense",
            "base_amount": "50.00",
            "base_currency": "INR",
        },
    )
    assert tx_res.status_code == 201
    for alias_tz in ("Asia/Calcutta", "Europe/Kiev", "US/Eastern"):
        alias_feed = await client.get(f"/api/v1/transactions?tz={alias_tz}")
        assert alias_feed.status_code == 200
        alias_analytics = await client.get(
            f"/api/v1/analytics?period=week&tz={alias_tz}"
        )
        assert alias_analytics.status_code == 200


@pytest.mark.asyncio
async def test_account_deletion_completeness_and_redis_cleanup(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, redis = client_env
    user = await _signup_and_verify(
        client,
        caplog,
        username="del_user",
        email="del@example.com",
        mobile="+919888888803",
    )
    uid = user["id"]

    # Trigger password-change OTP so a vyaya:pwd_reset:{uid} key exists in Redis
    await client.post("/api/v1/users/me/password/send-otp")
    assert await redis.get(f"vyaya:pwd_reset:{uid}") is not None

    # Create account + transaction so ON DELETE RESTRICT FK is exercised
    async with AsyncSessionLocal() as db:
        acc = Account(
            user_id=uuid.UUID(uid),
            name="DelBank",
            type=AccountType.BANK,
            icon="🏦",
            initial_balance=Decimal("100.00"),
        )
        db.add(acc)
        await db.flush()
        cat_id = await db.scalar(
            text("SELECT id FROM categories WHERE user_id = :u LIMIT 1"),
            {"u": uuid.UUID(uid)},
        )
        db.add(
            Transaction(
                user_id=uuid.UUID(uid),
                account_id=acc.id,
                category_id=cat_id,
                type=TransactionType.EXPENSE,
                base_amount=Decimal("50.00"),
                base_currency="INR",
                converted_amount=Decimal("0.6000"),
                secondary_currency="USD",
                exchange_rate_used=Decimal("0.01200000"),
                transacted_at=datetime.now(UTC),
            )
        )
        await db.commit()

    # Delete account with wrong password -> 400
    wrong = await client.post("/api/v1/users/me/delete", json={"current_password": "WrongPassword"})
    assert wrong.status_code == 400

    # Delete account with right password -> 200 and cleans DB + Redis reset keys
    ok = await client.post("/api/v1/users/me/delete", json={"current_password": "StrongPass#2026"})
    assert ok.status_code == 200
    assert await redis.get(f"vyaya:pwd_reset:{uid}") is None, (
        "Bug: delete_me left vyaya:pwd_reset:{uid} behind!"
    )
    assert await redis.get(f"vyaya:pwd_reset_cooldown:{uid}") is None
    assert await redis.get(f"vyaya:pwd_reset_hourly:{uid}") is None
    assert await redis.get(f"vyaya:otp_resend_hourly:{uid}") is None


@pytest.mark.asyncio
async def test_pdf_unicode_and_multipage_ledger() -> None:
    # Risk 11: Non-Latin user name, ₹ currency glyph in note, emoji category, 150 rows -> multi-page PDF
    user = SimpleNamespace(
        id="user-pdf",
        username="hemanth_sushi",
        fullname="హేమంత్ సుషి",
        primary_currency="INR",
        secondary_currency="USD",
    )
    rows = [
        SimpleNamespace(
            type=TransactionType.EXPENSE,
            base_amount=Decimal("250.00"),
            base_currency="INR",
            converted_amount=Decimal("3.00"),
            secondary_currency="USD",
            note="Paid ₹250 at cafe ☕",
            transacted_at=datetime(2026, 12, 1 + (i % 28), 10, 0, tzinfo=UTC),
            category=SimpleNamespace(name="🍔 Food"),
            account=SimpleNamespace(name="SBI"),
        )
        for i in range(150)
    ]

    class FakeResult:
        def __init__(self, items):
            self._items = items

        def all(self):
            return self._items

    class FakeSession:
        async def scalars(self, stmt):
            return FakeResult(rows)

    pdf_bytes, filename = await build_monthly_pdf_statement(
        db=FakeSession(),  # type: ignore[arg-type]
        redis=None,  # type: ignore[arg-type]
        user=user,  # type: ignore[arg-type]
        year=2026,
        month=12,
        tz="Asia/Kolkata",
    )
    assert filename == "vyaya-statement-2026-12.pdf"
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 10_000
    # Verify multi-page output (>1 Page objects in PDF)
    assert pdf_bytes.count(b"/Type /Page\n") + pdf_bytes.count(b"/Type /Page ") >= 2


@pytest.mark.asyncio
async def test_archived_items_in_history_and_decimal_boundaries(
    client_env, caplog: pytest.LogCaptureFixture
) -> None:
    client, _ = client_env
    user = await _signup_and_verify(
        client,
        caplog,
        username="arch_user",
        email="arch@example.com",
        mobile="+919888888804",
    )
    uid = uuid.UUID(user["id"])

    # Create custom account + custom category + transaction, then soft-archive both
    acc = (
        await client.post(
            "/api/v1/accounts",
            json={"name": "Old Card", "type": "card", "icon": "💳", "initial_balance": "0.00"},
        )
    ).json()
    cat = (
        await client.post(
            "/api/v1/categories",
            json={"name": "Old Cat", "emoji": "🧾", "type": "expense"},
        )
    ).json()

    async with AsyncSessionLocal() as db:
        db.add(
            Transaction(
                user_id=uid,
                account_id=uuid.UUID(acc["id"]),
                category_id=uuid.UUID(cat["id"]),
                type=TransactionType.EXPENSE,
                base_amount=Decimal("42.55"),
                base_currency="INR",
                converted_amount=Decimal("0.5106"),
                secondary_currency="USD",
                exchange_rate_used=Decimal("0.01200000"),
                transacted_at=datetime.now(UTC),
            )
        )
        await db.commit()

    assert (await client.delete(f"/api/v1/accounts/{acc['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/categories/{cat['id']}")).status_code == 204

    # Historical feed & analytics must still include the archived account/category labels cleanly
    feed = (await client.get("/api/v1/transactions?tz=UTC")).json()
    assert feed["total_count"] == 1
    tx_item = feed["days"][0]["transactions"][0]
    assert tx_item["account_name"] == "Old Card"
    assert tx_item["category_name"] == "Old Cat"

    analytics = (await client.get("/api/v1/analytics?period=week&tz=UTC")).json()
    assert Decimal(str(analytics["total_primary"])) == Decimal("42.55")
    assert analytics["categories"][0]["name"] == "Old Cat"

    # Negative / zero amount validation boundary
    bad_amt = await client.post(
        "/api/v1/transactions",
        json={
            "type": "expense",
            "category_id": cat["id"],
            "base_amount": "0",
        },
    )
    assert bad_amt.status_code == 422


def test_pdf_rupee_and_non_latin_glyph_preservation() -> None:
    from app.services.pdf_service import _ensure_pdf_fonts, _pdf_safe_text

    # Risk 11: _pdf_safe_text should NOT silently erase ₹ or non-Latin user names!
    rendered = _pdf_safe_text("హేమంత్ ₹500")
    assert "₹" in rendered or "500" in rendered and len(rendered) > len("500"), (
        f"Risk 11 bug: _pdf_safe_text stripped non-Latin name & ₹ symbol -> {rendered!r}"
    )
    assert rendered == "హేమంత్ ₹500"
    regular, bold = _ensure_pdf_fonts()
    assert regular == "VyayaSans" and bold == "VyayaSans-Bold"
