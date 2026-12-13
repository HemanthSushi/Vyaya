# Vyaya — QA & Code Quality Audit Report

**Audit Date:** 2026-12-13  
**Scope:** Full-stack QA & static/security/performance review of `/backend` (FastAPI) and `/frontend` (React + TypeScript PWA)  
**Test Environment:** Isolated WSL2 local PostgreSQL 16 (`vyaya_qa`, `vyaya_qa_pytest`), local Redis 7 (`127.0.0.1:6379`), `OTP_PROVIDER=console` (`.env` remote Supabase/Upstash/Brevo services were never touched).  
**Verdict:** **Needs Work** — Core architecture, UI polish, and read performance are strong, but a critical regression in transaction mutations (`selectinload` `NameError` returning HTTP `500`), a currency-mixing bug in account balances, session/cache invalidation gaps, and failing lint/type checks block production release until remediated.  
**Overall Health Score:** **6.6 / 10**

---

## 1. Codebase Map (Verified Against Source)

### Backend Endpoints (`/api/v1` + Health)
- **Health (`backend/app/main.py`):** `GET /health` (`:61`), `GET /health/ready` (`:65`)
- **Auth (`backend/app/api/v1/auth.py`):** `POST /auth/signup`, `POST /auth/verify-otp`, `POST /auth/resend-otp`, `POST /auth/signin`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/forgot-password`, `POST /auth/reset-password`
- **Users (`backend/app/api/v1/users.py`):** `PATCH /users/me`, `POST /users/me/password/send-otp`, `POST /users/me/password`, `POST /users/me/delete`
- **Accounts (`backend/app/api/v1/accounts.py`):** `GET /accounts`, `POST /accounts`, `PATCH /accounts/{account_id}`, `DELETE /accounts/{account_id}` (soft archive)
- **Categories (`backend/app/api/v1/categories.py`):** `GET /categories`, `POST /categories`, `PATCH /categories/{category_id}`, `DELETE /categories/{category_id}` (soft archive)
- **Currencies (`backend/app/api/v1/currencies.py`):** `GET /currencies`, `GET /currencies/rate?from=...&to=...`
- **Transactions (`backend/app/api/v1/transactions.py`):** `GET /transactions`, `POST /transactions`, `PATCH /transactions/{transaction_id}`, `DELETE /transactions/{transaction_id}`
- **Analytics (`backend/app/api/v1/analytics.py`):** `GET /analytics`, `GET /analytics/export-pdf`

### Frontend Screens & User Flows (`frontend/src/`)
1. **Authentication (`AuthScreen.tsx`):** Sign In (`username`/`email`/`mobile`), Create Account (single-screen form + international dial code), 6-digit `OtpVerifyView` (auto-submit + 60s resend), `ForgotPasswordView` (email -> OTP + new password).
2. **Home Feed (`HomePage.tsx`):** Weekly total hero (`NumberTicker`), `+` button -> `TransactionSheet` (Expense/Income toggle, dual-currency preview + swap, custom `NumericKeypad`, `AccountCategoryPicker`), chronological day-grouped ledger.
3. **Analytics (`AnalyticsPage.tsx`, `SpendingChart.tsx`):** `Week`/`Month`/`Year` segmented filter, `<`/`>` past-period navigation, Recharts vertical bars + dashed average line, category breakdown, `...` drawer -> Monthly PDF download & display currency toggle.
4. **Settings (`SettingsPage.tsx`):** `AnimatedThemeToggler` (Light/Dark), profile banner, `ProfileDetailsSheet` (name update + OTP-gated password change), `CurrencySheet`, `AccountsSheet`, `CategoriesSheet`, Sign Out, `DeleteAccountSheet` (password-confirmed).

---

## 2. Phase 1 Baseline & Static Analysis Summary

| Check | Result | Notes / Details |
| :--- | :--- | :--- |
| **Alembic Migrations (`alembic upgrade head`)** | **Passed** | `0001_initial_schema` → `0002_add_account_balance` → `0003_add_last_login` cleanly applied on local `vyaya_qa` & `vyaya_qa_pytest`. |
| **Demo Seeder (`python -m scripts.seed_demo`)** | **Passed** | Seeded `vyaya_demo` (`160` UTC/IST days, `1,385` transactions, `4` accounts, `13` categories). |
| **Baseline `pytest`** | **12 passed** | `58%` line coverage across `1,970` statements prior to adding integration suite. |
| **`ruff check app tests scripts`** | **Failed (91 errors)** | Includes **3 critical `F821 Undefined name 'selectinload'`** errors in `transaction_service.py`, `B008` FastAPI `Depends`/`Query` style alerts, `I001` import sorting, `FURB157`, `B017`. |
| **`mypy app --ignore-missing-imports`** | **Failed (23 errors in 4 files)** | `transaction_service.py` (3), `deps.py` (1), `analytics_service.py` (7), `auth.py` (12 cookie kwargs typing). |
| **`bandit -r app`** | **0 High / 0 Medium** | `7` Low findings (`B105` default dev secret constant, `B106` `"access"`/`"refresh"`, `B110` `try/except/pass` in `main.py`, `B406` `xml.sax.saxutils.escape` in `pdf_service.py`, `B101` `assert` in `transaction_service.py`). |
| **`vulture app --min-confidence 80`** | **19 items (false positives)** | All 19 are Pydantic `@field_validator` `cls` arguments (`unused variable 'cls'`). |
| **`pip-audit`** | **0 App CVEs** | `12` known CVEs in `pip 25.1.1` build tool itself (`vyaya-backend` local editable skipped). |
| **`tsc --noEmit`** | **Passed (0 errors)** | Strict TypeScript compilation clean. |
| **`npm run build`** | **Passed** | `dist/` built cleanly with Workbox SW (`10` precached entries, `991.58 kB` single JS chunk). |
| **`npm run lint` (ESLint)** | **Failed (9 errors)** | `7` `react-hooks/set-state-in-effect` errors (`CurrencySheet`, `DeleteAccountSheet`, `ProfileDetailsSheet`, `TransactionSheet`, `AnalyticsPage`, `particles.tsx`), `2` `no-useless-assignment` errors (`api.ts:100,134`). |
| **`npm audit`** | **4 vulnerabilities** | `1` High (`zod <4.6.6` memory exhaustion), `3` Moderate (`glob`, `minimatch` via `workbox-build`). |
| **`jscpd` Duplication Scan** | **28 clones (2.95%)** | `314` duplicated lines across `75` files (notably repeated currency/amount resolution helpers and `api.ts` JSON error parsing). |
| **Frontend Dead-File Scan** | **1 unused file** | `frontend/src/components/ui/floating-dock.tsx` is unreferenced anywhere in `src/`. |
| **Secret Scan (Tracked + Full Git Log)** | **Clean (4 template hits only)** | Scanned `110` tracked files + all git commits (`ed6cbb5`, `eec8333`, `f68a675`). Only placeholder `postgresql+asyncpg://postgres:postgres@localhost:5432/vyaya` in `.env.example` and `config.py:24`. `.env` is untracked and gitignored. |

---

## 3. Phase 2 Test Suite Results

| Suite | Passed | Failed | Coverage / Scope |
| :--- | :---: | :---: | :--- |
| **`pytest` (`tests/test_auth.py`, `test_core_apis.py`, `test_api_integration.py`)** | **20** | **6** | **73%** statement coverage (`1,970` stmts, `523` missed). All 6 failures directly reproduce real bugs below. |
| **`vitest` (`frontend/tests/components.test.tsx`)** | **7** | **1** | Component, hook rollback, validation, logout cache cleanup, and double-tap tests. The 1 failure reproduces double-tap Save submitting twice. |
| **`playwright` (`frontend/e2e/vyaya.spec.ts`)** | **2** | **1** | Live Chromium E2E against `127.0.0.1:5173` + `127.0.0.1:8000` (`vyaya_qa`). The 1 failure reproduces `POST /transactions` HTTP `500` in browser. |

---

## 4. Findings (Ranked by Severity)

### Critical

#### C-1. `POST /api/v1/transactions` and `PATCH /api/v1/transactions/{id}` crash with `NameError: selectinload` — **Reproduced**
- **Location:** `backend/app/services/transaction_service.py:11, 341, 358, 410`
- **How to Reproduce:** Run `POST /api/v1/transactions` (or `PATCH /api/v1/transactions/{id}`). Verified in `pytest` (`test_create_and_update_transaction_endpoint`) and Playwright E2E (`POST /api/v1/transactions` → HTTP `500`).
- **Impact:** Users **cannot create or edit any transaction** in the app. Optimistic UI inserts the row and silently rolls back with a generic 500 error.
- **Fix:** Replace `selectinload` with `joinedload` (already imported at line `11`) on lines `341`, `358`, and `410` (or re-import `selectinload`).

#### C-2. Mixed-currency 1:1 addition in `GET /accounts` after primary currency switch (Risk 1) — **Reproduced**
- **Location:** `backend/app/api/v1/accounts.py:42-48, 104-116`
- **How to Reproduce:** Log an `INR 1000.00` expense (`INR → USD`), switch user's `primary_currency` to a 3rd currency (`EUR`), then call `GET /api/v1/accounts`. Verified in `pytest` (`test_currency_change_mixed_currency_risk1`): account balance returned `-1000.00 EUR` instead of `~-11.00 EUR`.
- **Impact:** Account balances silently treat historical transactions in foreign currencies as 1:1 with the new primary currency, corrupting balance totals. (`pdf_service.py:169-174` also sums `s_amt` directly into `total_income_sec`/`total_spent_sec` without checking whether `s_curr == user.secondary_currency` — **Code reading only**).
- **Fix:** When neither `base_currency` nor `secondary_currency` matches `user.primary_currency`, convert aggregated `(base_currency, secondary_currency)` groups via `get_exchange_rate(db, redis, base_curr, user.primary_currency)` (mirroring `analytics_service.py` / `transaction_service.py`), and apply the same secondary-currency check in `pdf_service.py`. Also decide/document whether `Account.initial_balance` converts on currency switch or warns users.

---

### High

#### H-1. Existing refresh/access sessions survive password change and forgot-password reset (Risk 7) — **Reproduced**
- **Location:** `backend/app/api/v1/users.py:101-125`, `backend/app/services/auth_service.py:322-346`, `backend/app/core/security.py:63-111`
- **How to Reproduce:** Sign in on Session A, capture refresh token, change password via `POST /users/me/password` (or `POST /auth/reset-password`), then call `POST /auth/refresh` with Session A's refresh token. Verified in `pytest` (`test_refresh_rotation_reuse_cors_and_session_invalidation_on_password_change`): returns HTTP `200` and issues fresh cookies.
- **Impact:** Compromised sessions remain valid up to 30 days (refresh) and 15 minutes (access) even after the victim resets or changes their password.
- **Fix:** Add `token_version: int` on `User` (embedded in JWT claims and checked on refresh/access validation) or maintain a Redis per-user refresh JTI set (`vyaya:user_sessions:{user_id}`) cleared on password change/reset.

#### H-2. 30-second in-process `_user_cache` causes stale auth state across workers after account deletion or password change (Risk 8) — **Reproduced**
- **Location:** `backend/app/api/deps.py:13-98`
- **How to Reproduce:** Simulate Worker 1 caching `user_a` in `_user_cache` while Worker 2 deletes `user_a` from PostgreSQL (without sharing Worker 1's memory). Verified in `pytest` (`test_cross_user_idor_and_multiworker_cache_bug`): Worker 1 still returns HTTP `200` on `GET /auth/me` for the deleted user.
- **Impact:** In multi-worker production deployments, deleted/revoked users or currency/profile changes remain stale on sibling workers for up to 30 seconds.
- **Fix:** Store cached user profile JSON in **Redis** (`vyaya:user_cache:{user_id}`, short TTL) rather than process-local memory so `invalidate_user_cache` applies globally across all workers.

#### H-3. Double-tapping Save submits duplicate `POST /transactions` requests (Risk 9) — **Reproduced**
- **Location:** `frontend/src/components/transactions/TransactionSheet.tsx:178-251, 263, 410-420`
- **How to Reproduce:** Open `TransactionSheet`, enter `5`, trigger two rapid clicks on `Save` before Vaul finishes unmounting. Verified in `Vitest` (`Risk 9 check: double-tapping Save in TransactionSheet must not submit twice`): `apiRequest("/transactions")` was called **2 times**.
- **Impact:** Slow mobile devices or rapid taps can insert duplicate expense/income entries.
- **Fix:** Guard `handleSave` with a synchronous `useRef` lock (`isSubmittingRef.current`) reset when `open` changes, and include `!createTx.isPending && !updateTx.isPending` in `canSave`.

#### H-4. Cookie-authenticated state-changing endpoints lack CSRF protection (`OPTIONS` aside) — **Code reading only**
- **Location:** `backend/app/api/v1/auth.py:37-57`, `backend/app/core/config.py:108-114`, `backend/app/main.py:32-47`
- **Evidence:** Authentication relies solely on `HttpOnly` cookies, `SameSite` defaults to `"lax"` (`"none"` configurable via `COOKIE_SAMESITE`), and there is no CSRF double-submit token or `Origin`/`Referer` enforcement middleware on `POST`/`PATCH`/`DELETE`. If `COOKIE_SAMESITE=none` is enabled for cross-origin Vercel→Render setups, every mutation endpoint becomes CSRF-vulnerable from third-party sites.
- **Fix:** Enforce a strict `Origin`/`Referer` check against `CORS_ORIGINS` on state-changing cookie requests (or use `X-CSRF-Token` custom header validation).

---

### Medium

#### M-1. Account deletion deletes wrong Redis OTP keys, leaving reset codes behind (Risk 12) — **Reproduced**
- **Location:** `backend/app/api/v1/users.py:134-139` vs. `backend/app/services/otp_service.py:23-35`
- **How to Reproduce:** Call `POST /users/me/password/send-otp` (writes `vyaya:pwd_reset:{uid}`), then call `POST /users/me/delete`. Verified in `pytest` (`test_account_deletion_completeness_and_redis_cleanup`): `vyaya:pwd_reset:{uid}` still exists in Redis after user deletion.
- **Impact:** Orphaned HMAC OTP records and hourly counters (`vyaya:otp_resend_hourly:{uid}`, `vyaya:pwd_reset_hourly:{uid}`) remain in Redis until TTL expiry.
- **Fix:** Export a cleanup helper from `otp_service.py` (`clear_user_otp_keys`) so `delete_me` deletes the exact keys generated by `_otp_key`, `_otp_cooldown_key`, and `_otp_hourly_key`.

#### M-2. Monthly PDF silently strips `₹` symbol and non-Latin user/note characters (Risk 11) — **Reproduced**
- **Location:** `backend/app/services/pdf_service.py:46-52`
- **How to Reproduce:** Call `_pdf_safe_text("హేమంత్ ₹500")`. Verified in `pytest` (`test_pdf_rupee_and_non_latin_glyph_preservation`): returns `'500'`, completely erasing both the non-Latin name and `₹`.
- **Impact:** Non-Latin user names, Indian Rupee symbols (`₹`), and emojis in category names/notes vanish silently from exported PDF statements (causing empty strings like `""` fallback `"Category"` / `"—"`).
- **Fix:** Bundle a compact Unicode TTF font (e.g., DejaVu Sans / Noto Sans) registered with `reportlab.pdfbase.ttfonts` instead of Latin-1 stripping with built-in Helvetica.

#### M-3. Sign Up `409 Conflict` discloses which exact identifier (`email`, `username`, `mobile`) is taken (Risk 6) — **Reproduced**
- **Location:** `backend/app/services/auth_service.py:84-89`
- **How to Reproduce:** Verified in `pytest` (`test_signin_identifiers_rate_limit_and_enumeration`): signup returns distinct `409` messages (`Email is already registered`, `Username is already taken`, `Mobile number is already registered`). (Note: `forgot-password` and `resend-otp` properly avoid enumeration.)
- **Impact:** Enables targeted account/phone/email enumeration via the unauthenticated signup endpoint without rate limiting on `/signup`.
- **Fix:** Add IP rate limiting on `/api/v1/auth/signup` and consider generic registration conflict messaging (or email notification flow).

#### M-4. Home Feed lacks pagination beyond the first 60 items (Risk 9) — **Code reading only**
- **Location:** `frontend/src/hooks/useTransactions.ts:144-152`, `frontend/src/pages/HomePage.tsx:124-140`
- **Evidence:** `useTransactionFeed()` hardcodes `limit=60` and never consumes `feed.has_more` (`backend/app/services/transaction_service.py:248`). Note: `weekly_spent` **is** computed accurately across all transactions of the week in SQL (`weekly_stmt`), so weekly totals are not truncated—only older feed items (#61+) are unreachable from Home.
- **Fix:** Switch `useTransactionFeed` to `useInfiniteQuery` (or add a `"Show earlier entries"` pagination control using `offset`).

#### M-5. Duplicate-account `initial_balance` and monetary amounts converted via JS `Number()` on Frontend (Risk 2) — **Code reading only**
- **Location:** `frontend/src/components/transactions/TransactionSheet.tsx:62,200,228`, `frontend/src/hooks/useTransactions.ts:90-137`, `frontend/src/pages/SettingsPage.tsx:41-44`, `backend/app/services/analytics_service.py:346-374`
- **Evidence:** Backend stores and calculates money with `Decimal` + `ROUND_HALF_UP` (`Numeric(14,2)`, `Numeric(14,4)`, `Numeric(18,8)`). However, the frontend converts strings into IEEE-754 `Number` before `toFixed(2)`, and `analytics_service.py` casts trend/category percentages to Python `float`.
- **Fix:** Keep user-entered strings exact in `TransactionSheet` (`amountStr` normalized as decimal string rather than `Number(amountStr).toFixed(2)`) and use integer minor-unit (paise/cents) arithmetic for optimistic frontend totals.

#### M-6. ESLint errors (`react-hooks/set-state-in-effect` & unused assignments), `ruff` (`91` findings), and `mypy` (`23` errors) — **Reproduced**
- **Location:**
  - Frontend ESLint (`frontend/src/`): `CurrencySheet.tsx:34`, `DeleteAccountSheet.tsx:22`, `ProfileDetailsSheet.tsx:59`, `TransactionSheet.tsx:103,141`, `AnalyticsPage.tsx:61`, `particles.tsx:64`, `api.ts:100,134`.
  - Backend `mypy`: `deps.py:83` (`User | None` assigned to `User`), `analytics_service.py:336-384` (`dict[str, object]` untyped values), `auth.py:49,56,67,71` (`**common_kwargs`), `transaction_service.py:341,358,410`.
- **Fix:** Fix ESLint effect state patterns (e.g., key-based drawer state reset / derived state), resolve `mypy` types with TypedDicts / explicit cookie helper parameters, and run `ruff check --fix` after adopting standard FastAPI `# noqa: B008` config or `Annotated[..., Depends(...)]`.

#### M-7. Demo credentials published in repository & `seed_demo.py` runnable against production if misconfigured (Risk 12) — **Code reading only**
- **Location:** `README.md:170-171`, `backend/scripts/seed_demo.py:21-25, 92`
- **Evidence:** `vyaya_demo` / `VyayaDemo@2026` is documented in `README.md` and `seed_demo.py` has no `if settings.is_production` guard refusing to run against a production database.
- **Fix:** Guard `seed_demo.py` with `if settings.is_production: raise RuntimeError(...)` unless an explicit `--allow-production` flag is passed, and never run it on prod databases.

---

### Low

#### L-1. Dependency vulnerabilities (`zod <4.6.6`, `glob`/`minimatch` in `workbox-build`, `pip 25.1.1`) — **Reproduced**
- **Location:** `frontend/package.json:23` (`npm audit`: 1 High in `zod`, 3 Moderate in `workbox-build` transitive deps); `backend/.venv` (`pip-audit`: 12 CVEs in `pip 25.1.1`).
- **Fix:** Upgrade `pip` inside `.venv`, and review upgrading `zod` cleanly alongside `@hookform/resolvers`.

#### L-2. Weekend Frankfurter rates cached in DB under `today_utc` instead of provider `rate_date` (Risk 3) — **Code reading only**
- **Location:** `backend/app/services/currency_service.py:197-199`
- **Evidence:** Frankfurter returns Friday's date (`data["date"]`) on Saturday/Sunday, yet `_upsert_rate_in_db` saves the row with `today_utc` as `rate_date`, causing minor date mismatch between Redis (`rate_date` = Friday) and DB (`rate_date` = Saturday/Sunday).

#### L-3. Dead frontend component `floating-dock.tsx` & missing `eslint` in `frontend/package.json` — **Reproduced**
- **Location:** `frontend/src/components/ui/floating-dock.tsx`, `frontend/package.json:9,25-35`
- **Evidence:** `floating-dock.tsx` is unreferenced anywhere in `frontend/src/`. `npm run lint` originally failed because `eslint` wasn't declared in `devDependencies` (now installed as dev tool during QA).

#### L-4. Single `991.58 kB` JS bundle chunk & `Bandit` Low warnings (`B110`, `B101`) — **Reproduced**
- **Location:** `vite build` output (`dist/assets/index-BWufJbd7.js: 991.58 kB`); `backend/app/main.py:24` (`try/except/pass` silently swallowing startup warm errors without logging); `transaction_service.py:344,413` (`assert refreshed is not None`).
- **Fix:** Lazy-load `AnalyticsPage` (`Recharts`) via `React.lazy`, log startup warm failures via `logger.warning`, and raise HTTP `500`/explicit check instead of `assert`.

---

## 5. Risks 1–12 Checklist Summary

| # | Risk Area | Result / Finding |
| :-: | :--- | :--- |
| 1 | Primary currency switch totals | **FAIL (Critical C-2):** `/accounts` adds unconverted historical transactions 1:1 (`-1000 INR` became `-1000 EUR`); `pdf_service.py` adds mismatched `secondary_currency` totals (`Code reading only`). `/transactions` & `/analytics` convert via `get_exchange_rate`. |
| 2 | Decimal end-to-end | **Partial (Medium M-5):** Backend uses `Decimal` (`Numeric(14,2/4)` + `ROUND_HALF_UP`). Frontend parses inputs & sums via IEEE-754 `Number()`. |
| 3 | Exchange rate API down & weekends | **PASS / Minor (Low L-2):** Outage fallback (direct DB → inverted DB → `503`) verified by `pytest`. Weekend `rate_date` stored under `today_utc`. |
| 4 | Timezones, DST & invalid `tz` | **PASS:** Verified `Invalid/Timezone_Name` returns HTTP `400` on `/transactions` and `/analytics`, and `America/New_York` DST succeeds. |
| 5 | Cross-user IDOR | **PASS:** Verified User B receives `404` on User A's accounts/categories (`pytest`); `transactions` also filter by `Transaction.user_id == user.id`. |
| 6 | OTP expiry, limits, resend, brute-force, enumeration | **Partial (Medium M-3):** 5-attempt lockout, resend counter reset, uniform forgot-password `200`, and login `429` lockout all passed. Signup `409` leaks existing email/username/mobile without IP rate limit. |
| 7 | Refresh rotation, parallel 401s, CSRF/CORS, password change sessions | **FAIL (High H-1, High H-4):** Rotation + reuse rejection + untrusted CORS rejection passed; parallel 401 refresh lock (`api.ts:19-38`) verified by reading. **Old sessions survive password change/reset**, and no CSRF defense exists if `COOKIE_SAMESITE=none`. |
| 8 | 30s multi-worker user cache | **FAIL (High H-2):** Verified another worker with populated `_user_cache` returns `200` for a deleted user. |
| 9 | Optimistic rollback, double-tap Save, >60 items | **FAIL (High H-3, Medium M-4):** Optimistic rollback passed (`Vitest`). **Double-tap Save sends 2 `POST` calls**. Home Feed lacks pagination beyond 60 items (`weekly_spent` backend sum IS full-week). |
| 10 | Post-logout leakage (SW, RQ, localStorage) | **PASS:** Verified `logout` clears `vyaya_user_hint` and React Query cache (`Vitest` & `Playwright`); Workbox `sw.js` uses `NetworkOnly` for `GET /api/.*` and excludes `/api` from navigation fallback. |
| 11 | PDF `₹`, emoji, non-Latin, long ledgers | **FAIL (Medium M-2):** Multi-page `150`-row PDF renders cleanly (`>=2` pages), but `_pdf_safe_text` strips `₹` and non-Latin user names completely. |
| 12 | Account deletion, archived history, demo creds | **Partial (Medium M-1, M-7):** Deleting user with transactions (`ON DELETE RESTRICT`) succeeds and archived accounts/categories remain visible in history; however `delete_me` leaves `vyaya:pwd_reset:*` Redis keys behind and `seed_demo.py` lacks a prod guard. |

---

## 6. `README.md` Claims vs. Actual Code

| `README.md` Claim | Reality in Code | Status |
| :--- | :--- | :--- |
| `README.md:130` — Health endpoint `GET /health/live` | Implemented as `GET /health` in `backend/app/main.py:61` (`/health/live` returns `404`!) | **Mismatch** |
| `README.md:102` — Redis OTP key `vyaya:otp:{purpose}:{user_id}` | `otp_service.py:23-25` actually uses `vyaya:otp:{user_id}` (`signup`) and `vyaya:pwd_reset:{user_id}` (`reset`) | **Mismatch** |
| `README.md:106` — Revokes refresh/OTP Redis keys on `delete_me` | `users.py:134-139` tries `vyaya:otp:reset:{id}`, failing to delete `vyaya:pwd_reset:{id}` and hourly rate keys | **Mismatch** |
| `README.md:9` — Root `frontend/vercel.json` destination `https://vyaya-api.onrender.com` | Verified in `frontend/vercel.json:6` | **Matches** |
| `README.md:119-122` — SQL-side aggregations & `joinedload` / `window` counts | Verified in `accounts.py`, `transaction_service.py`, `analytics_service.py` (though `selectinload` remains unimported on lines `341,358,410`) | **Mostly matches** |

---

## 7. Code Quality Audit Scorecard

| Dimension | Score | Evidence |
| :--- | :---: | :--- |
| **Architecture** | **8 / 10** | Clean router → schema → service → model separation on backend and hooks → components → pages on frontend; modular auth/OTP/currency/PDF services. |
| **Readability** | **8 / 10** | Concise functions, consistent Tailwind styling, helpful docstrings; minor copy-paste duplication (`2.95%` via `jscpd`). |
| **Type Safety** | **6 / 10** | Frontend `tsc --noEmit` passes (`0` errors); backend `mypy` fails with `23` errors in 4 files (`selectinload`, untyped dicts, cookie kwargs). |
| **Error Handling** | **6 / 10** | Good structured HTTP errors and `ApiClientError` parsing, but missing `selectinload` causes 500s, `main.py` swallows warm errors silently, and `assert` is used in runtime paths. |
| **Security** | **6 / 10** | Strong Argon2id, HMAC-SHA256 OTPs, HttpOnly JWT rotation + reuse rejection, IDOR scoping, and clean git secret scan. Held back by session survival after password reset, cross-worker cache staleness, signup enumeration, and missing CSRF guard for `SameSite=none`. |
| **Database & Query Design** | **7.5 / 10** | Well-indexed Alembic schema (`0001`–`0003`), PgBouncer compatibility (`statement_cache_size=0`), SQL `GROUP BY` aggregations. Deductions for `/accounts` 1:1 mixed-currency fallback bug. |
| **Performance** | **8 / 10** | Strong SQL aggregation queries, 2-min React Query `staleTime`, DPR-capped `Particles`, and parallel boot hint (`GET /auth/me` 3ms, `/accounts` 315ms warm). Large `991 kB` single JS chunk. |
| **Frontend State Management** | **7 / 10** | Clean TanStack Query optimistic updates + rollback and `refreshInFlight` mutex; penalized by double-tap Save vulnerability, `Number()` money math, missing >60 feed pagination, and 7 `set-state-in-effect` ESLint errors. |
| **Testing** | **5 / 10** | Existing suite only had `12` unit tests (`58%` coverage), no `vitest`, no `playwright`, and missed the `selectinload` regression on `POST/PATCH /transactions`. |
| **Documentation Accuracy** | **6.5 / 10** | Thorough `README.md`, but mismatches on `/health/live` vs `/health` and Redis OTP key schemas/cleanup claims. |
| **Deployment Readiness** | **5.5 / 10** | `render.yaml`, `vercel.json`, Alembic `preDeployCommand`, and prod secret validator exist, but critical `POST /transactions` 500 crash and multi-worker `_user_cache` bug make it **not ready** today. |
| **Overall Health Score** | **6.6 / 10** | **Verdict: Needs Work** |

---

## 8. What Was Not Tested / Blocked

- **Live Brevo email delivery, Supabase PgBouncer, Upstash Redis TLS, and Render/Vercel production deployments:** **Blocked / Intentionally Excluded** per audit safety rule (`.env` points to remote services; testing used local WSL2 Postgres + Redis and `OTP_PROVIDER=console`).
- **Live Browser Service Worker Offline Interception (`vite preview`):** **Not Executed in Playwright** (`dist/manifest.webmanifest` and `dist/sw.js` generated by `vite build` were inspected directly on disk).
- **Authenticated OTP Sign-Up / Reset Browser E2E:** Covered thoroughly in backend `pytest` integration tests (`console` OTP provider); Playwright focused on mobile layout, demo account Sign In → Home → Analytics PDF → Settings → Theme → Delete modal → Logout, and transaction creation bug reproduction.

---

## 9. Cleanup & Remediation Plan

### Top 5 Fixes First (Priority Order)
1. **Fix `selectinload` `NameError` in `backend/app/services/transaction_service.py:341, 358, 410`** (Critical C-1): Switch to `joinedload` and eliminate `assert refreshed is not None`.
2. **Fix mixed-currency conversion in `backend/app/api/v1/accounts.py:104-116` & `pdf_service.py:169-174`** (Critical C-2): Convert foreign-currency transaction sums using `get_exchange_rate` instead of 1:1 addition.
3. **Move `_user_cache` from in-process memory (`deps.py`) to Redis and revoke sessions on password change/reset** (High H-1, H-2): Add `token_version` to `User` (plus Alembic migration) or per-user Redis session tracking, and use Redis for shared user caching across workers.
4. **Prevent double-tap Save in `frontend/src/components/transactions/TransactionSheet.tsx:178-251, 263`** (High H-3): Add synchronous `useRef` submit guard and disable Save while mutation is pending.
5. **Add `Origin` check CSRF middleware & fix `delete_me` Redis OTP key cleanup** (High H-4, Medium M-1): Enforce trusted `Origin`/`Referer` on cookie-auth mutations and clean `vyaya:pwd_reset*` + hourly keys in `delete_me`.

### Remaining Remediation Backlog
6. Bundle a Unicode TTF font (e.g., DejaVu Sans) in `pdf_service.py` so `₹` and non-Latin names render cleanly (Medium M-2).
7. Add IP rate limiting & generic conflict handling on `/auth/signup` (Medium M-3).
8. Add `"Load earlier transactions"` pagination on `HomePage.tsx` (`useInfiniteQuery`) (Medium M-4).
9. Replace JS `Number()` currency rounding/math in `TransactionSheet.tsx` & `useTransactions.ts` with decimal-string/minor-unit math (Medium M-5).
10. Resolve `eslint` (`9` errors), `mypy` (`23` errors), and `ruff` (`F821`, `I001`, `B017`, `FURB157`) findings, remove unused `floating-dock.tsx`, code-split `AnalyticsPage`, guard `seed_demo.py` against production, update `README.md` (`/health` & OTP keys), and upgrade vulnerable dependencies (`zod`, `pip`).

---

*Awaiting your approval before applying fixes one by one with regression tests.*
