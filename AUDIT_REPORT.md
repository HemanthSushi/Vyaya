# Vyaya — QA & Code Quality Audit Report

**Original Audit Date:** 2026-12-13  
**Remediation Completed:** 2026-12-20 (Branch: `fix/qa-remediation`, HEAD after final report commit)  
**Scope:** Full-stack QA & static/security/performance review + full remediation of `/backend` (FastAPI) and `/frontend` (React + TypeScript PWA)  
**Test Environment:** Isolated WSL2 local PostgreSQL 16 (`vyaya_qa`, `vyaya_qa_pytest`), local Redis 7 (`127.0.0.1:6379`), `OTP_PROVIDER=console` (`.env` remote Supabase/Upstash/Brevo services were never touched).  
**Verdict:** **Ready for Staging / Production Deployment** (subject to smoke-testing remote Supabase/Upstash/Brevo credentials via `.env` on staging). All 20 identified findings (`C-1`–`C-2`, `H-1`–`H-3`, `H-4` reclassified Medium, `M-1`–`M-7`, `L-1`–`L-4`, plus newly discovered `N-1`–`N-3`) are fixed with regression tests passing.  
**Overall Health Score:** **9.1 / 10** *(up from 6.6 / 10 baseline)*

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

## 2. Verification Summary (Baseline vs. Post-Remediation)

| Check | Baseline Result | Post-Remediation Result |
| :--- | :--- | :--- |
| **Alembic Migrations (`alembic upgrade head`)** | Passed (`0001`–`0003`) | **Passed** (`0001`–`0005`, adding `accounts.currency` + `users.token_version`) |
| **Demo Seeder (`python -m scripts.seed_demo`)** | Passed (`160` days, `1,385` tx) | **Passed** (`160` days, `1,371` tx for `2026-12-20`; refuses `ENVIRONMENT=production` without `--allow-production`) |
| **`pytest --cov=app --cov-report=term-missing`** | 20 passed, 6 failed (73% cov) | **29 passed, 0 failed** (**79%** coverage: `2,104` stmts, `433` missed) |
| **`ruff check app tests scripts`** | Failed (91 errors) | **Passed (0 errors)** |
| **`mypy app --ignore-missing-imports`** | Failed (23 errors in 4 files) | **Passed (0 errors across 42 source files)** |
| **`bandit -r app`** | 0 High / 0 Medium / 7 Low | **0 High / 0 Medium / 5 Low** (false-positive constant/kwarg strings & XML escaping helper) |
| **`pip-audit`** | 0 App CVEs (12 CVEs in `pip 25.1.1`) | **Passed (0 vulnerabilities found)** |
| **`npx tsc --noEmit`** | Passed (0 errors) | **Passed (0 errors)** |
| **`npm run lint` (ESLint)** | Failed (9 errors) | **Passed (0 errors)** |
| **`npx vitest run`** | 7 passed, 1 failed | **10 passed, 0 failed** |
| **`npm run build`** | Passed (`991.58 kB` single chunk) | **Passed** (`AnalyticsPage` chunk `401.30 kB`, initial `index` chunk `622.64 kB`, 11 PWA precache entries `1050.34 KiB`) |
| **`npm audit`** | 4 vulns (1 High `zod`, 3 Mod) | **0 runtime vulns** (`npm audit --omit=dev`: `0`); **5 dev build-time vulns** (`1` High `serialize-javascript`, `4` Moderate `glob` via `workbox-build` / `vite-plugin-pwa`) |
| **`npx playwright test`** | 2 passed, 1 failed | **7 passed, 0 failed** (`vyaya.spec.ts` 3/3 + `gaps.spec.ts` 4/4 covering `axe-core`, `360px`/`390px`, OTP Auth E2E, and `vite preview` offline PWA) |
| **Secret Scan (Tracked + Full Git Log)** | Clean (template placeholders only) | **Clean** |

---

## 3. Remediation Tracker (Status, Commits & Regression Tests)

| ID | Severity | Status | Commit | Regression Test / Verification |
| :--- | :--- | :--- | :--- | :--- |
| **C-1** | Critical | **Fixed** | `1b2d7cb` | `pytest`: `test_create_and_update_transaction_endpoint`; `Playwright`: `Add Transaction keypad persists expense via POST /transactions (C-1 regression)` |
| **C-2** | Critical | **Fixed** | `6bef860` | `pytest`: `test_currency_change_mixed_currency_risk1`, `test_pdf_statement_pagination_and_currency_match` |
| **H-1** | High | **Fixed** | `2207047` | `pytest`: `test_refresh_rotation_reuse_cors_and_session_invalidation_on_password_change` |
| **H-2** | High | **Fixed** | `89f1b0f` | `pytest`: `test_cross_user_idor_and_multiworker_cache_bug`, `test_two_real_uvicorn_workers_cache_and_token_version` |
| **H-3** | High | **Fixed** | `bfee625` | `Vitest`: `Risk 9 check: double-tapping Save in TransactionSheet must not submit twice` |
| **H-4** | Medium *(reclassified)* | **Fixed** | `50aabcb` | `pytest`: `test_refresh_rotation_reuse_cors_and_session_invalidation_on_password_change`; `Playwright`: `C-1 regression` proxy `Origin` `403` check |
| **M-1** | Medium | **Fixed** | `46088c8` | `pytest`: `test_account_deletion_completeness_and_redis_cleanup` |
| **M-2** | Medium | **Fixed** | `7a86cd2` | `pytest`: `test_pdf_rupee_and_non_latin_glyph_preservation` |
| **M-3** | Medium | **Fixed** | `5b208ab` | `pytest`: `test_signin_identifiers_rate_limit_and_enumeration` |
| **M-4** | Medium | **Fixed** | `e7e9131` | `Vitest`: `M-4: Home Feed pagination beyond 60 entries` |
| **M-5** | Medium | **Fixed** | `48e1408` | `Vitest`: `M-5: exact decimal input formatting & BigInt minor-unit arithmetic` |
| **M-6** | Medium | **Fixed** | `1067cc0` | Verified 0 errors on `ruff`, `mypy`, `npm run lint`, and `tsc --noEmit` |
| **M-7** | Medium | **Fixed** | `c38f690` | `pytest`: `test_seed_demo_refuses_production_without_override` |
| **L-1** | Low | **Fixed** | `f1fb9b8` | `pip-audit` (`0` CVEs), `npm audit --omit=dev` (`0` runtime vulns; dev `workbox-build` transitive advisories noted) |
| **L-2** | Low | **Fixed** | `7ab5a37` | `pytest`: `test_weekend_frankfurter_rate_stores_provider_date` |
| **L-3** | Low | **Fixed** | `80d4ebf` | Verified unused `frontend/src/components/ui/floating-dock.tsx` removed |
| **L-4** | Low | **Fixed** | `2066f36` | `vite build` lazy chunk (`AnalyticsPage` `401.30 kB`), `Bandit` (0 High / 0 Medium) |
| **N-1** | High *(new)* | **Fixed** | `3049fa6` | `pytest`: `test_resolve_timezone_valid_and_invalid`, `test_invalid_timezone_and_dst_boundaries` |
| **N-2** | Medium *(new)* | **Fixed** | `4856250` | `Playwright`: `Accessibility (axe-core), keyboard & Escape focus checks across Auth, Home, Sheet, Analytics & Settings` |
| **N-3** | Medium *(new)* | **Fixed** | `36d28a0` | `Playwright`: `Accessibility (axe-core), keyboard & Escape focus checks across Auth, Home, Sheet, Analytics & Settings` |
| **Gaps** | Test Suite | **Closed** | `f2a86c6` | `Playwright` (`gaps.spec.ts`): `axe-core` + `Tab`/`Escape` sheet checks, `360px`/`390px` viewports, Sign Up + OTP + Forgot Password browser E2E, `vite preview` offline PWA |

*(Historical baseline findings recorded prior to remediation are preserved below for traceability.)*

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

#### H-4 (Reclassified Medium). Cookie-authenticated state-changing endpoints lack CSRF protection (`OPTIONS` aside) — **Code reading only → Fixed (`50aabcb`)**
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

### Newly Discovered During Remediation

#### N-1 (High). Legacy IANA timezone aliases (`Asia/Calcutta`) crash `GET /analytics` with HTTP `500` on PostgreSQL (Risk 4) — **Reproduced → Fixed (`3049fa6`)**
- **Location:** `backend/app/core/timezone.py:6-16`, `backend/app/services/analytics_service.py:190-208`
- **How to Reproduce:** During browser E2E against Windows Chrome (`Intl.DateTimeFormat().resolvedOptions().timeZone` returns `"Asia/Calcutta"`), `GET /api/v1/analytics?period=week&offset=0&type=expense&tz=Asia%2FCalcutta` raised `asyncpg.exceptions.InvalidParameterValueError: time zone "Asia/Calcutta" not recognized` and returned HTTP `500`. `pg_timezone_names` on Ubuntu PostgreSQL (without `tzdata-legacy`) contains `Asia/Kolkata` but omits `101` legacy IANA link names such as `Asia/Calcutta` that Python's `zoneinfo` and Windows Chrome still emit.
- **Impact:** Any user on Windows/Chromium in India (or other legacy IANA alias regions such as `Asia/Saigon`, `Europe/Kiev`, `US/Eastern`) receives a broken Analytics page (`500 Internal Server Error`) instead of period charts and breakdowns.
- **Fix:** Canonicalize legacy IANA link names to their modern primary IANA zone identifiers inside `resolve_timezone()` (`backend/app/core/timezone.py`) before any Python `ZoneInfo` construction or PostgreSQL `timezone(zone.key, ...)` call.

#### N-2 (Medium). Serious WCAG 2.1 AA `color-contrast` & `aria-prohibited-attr` violations across views — **Reproduced → Fixed (`4856250`)**
- **Location:**
  - `frontend/src/pages/SettingsPage.tsx:69-74` (`<span aria-label="Verified account">` without an ARIA role -> `aria-prohibited-attr`)
  - `frontend/src/pages/SettingsPage.tsx:194` (`Sign Out` `text-red-600` < 4.5:1 on white background)
  - `frontend/src/` muted copy using `text-neutral-400` (`#a1a1a1`, 2.58:1 contrast on `#ffffff`) and light gray pills across `AuthScreen.tsx`, `SignInForm.tsx`, `SignUpForm.tsx`, `HomePage.tsx`, `TransactionRow.tsx`, `TransactionSheet.tsx`, `AnalyticsPage.tsx`, `SettingsPage.tsx`
- **How to Reproduce:** Verified via `@axe-core/playwright` (`gaps.spec.ts`): all 8 scanned screens/sheets failed WCAG AA `color-contrast`, and `Settings` failed `aria-prohibited-attr`.
- **Impact:** Low-contrast labels, timestamps, secondary currency amounts, and disabled/secondary text fail WCAG 2.1 AA (4.5:1) legibility, and screen readers cannot reliably expose an `aria-label` on a generic `<span>`.
- **Fix:** Add `role="img"` to the verified badge `<span>` (with `aria-hidden="true"` on the decorative icon), darken `Sign Out` to `text-red-700`, and shift light-mode muted text/inactive toggles from `text-neutral-400` (`#a1a1a1`) to `text-neutral-500`/`text-neutral-600` (`>= 4.5:1`).

#### N-3 (Medium). Mobile pinch-zoom disabled (`meta-viewport`), missing `<main>` landmark, and missing `<h1>` on Home — **Reproduced → Fixed (`36d28a0`)**
- **Location:** `frontend/index.html:7`, `frontend/src/components/layout/AppShell.tsx:32`, `frontend/src/pages/HomePage.tsx:62`
- **How to Reproduce:** Verified via `@axe-core/playwright` (`gaps.spec.ts`): `meta[name="viewport"]` includes `maximum-scale=1.0, user-scalable=no` (`meta-viewport`), `AppShell` renders pages in a generic `<div>` without `<main>` (`landmark-one-main`, `region`), and `HomePage` uses `<p>Spent this week</p>` with no `<h1>` (`page-has-heading-one`).
- **Impact:** Users needing browser zoom on mobile cannot pinch-zoom, and assistive technologies lack primary landmark (`<main>`) and top-level heading (`<h1>`) navigation on Home/Analytics/Settings.
- **Fix:** Remove `maximum-scale=1.0, user-scalable=no` in `index.html`, wrap tab content inside `<main>` in `AppShell.tsx`, and use `<h1 ...>Spent this week</h1>` in `HomePage.tsx`.

---

## 5. Risks 1–12 Checklist Summary (Post-Remediation)

| # | Risk Area | Post-Remediation Status |
| :-: | :--- | :--- |
| 1 | Primary currency switch totals | **PASS (`C-2` fixed, `6bef860`):** `Account.currency` migrated (`0004`), foreign deltas + `initial_balance` convert via `get_exchange_rate`, and PDF secondary KPIs sum only matching `secondary_currency` totals. |
| 2 | Decimal end-to-end | **PASS (`M-5` fixed, `48e1408`):** Backend uses `Decimal` + `ROUND_HALF_UP`; frontend uses exact string decimal formatting + `BigInt` minor-unit math (`currency.ts`). |
| 3 | Exchange rate API down & weekends | **PASS (`L-2` fixed, `7ab5a37`):** Outage DB fallback verified, and weekend provider `rate_date` persisted accurately. |
| 4 | Timezones, DST & invalid `tz` | **PASS (`N-1` fixed, `3049fa6`):** Invalid `tz` returns HTTP `400`; `America/New_York` DST + 101 legacy IANA aliases (`Asia/Calcutta` -> `Asia/Kolkata`) resolve consistently across Python and PostgreSQL. |
| 5 | Cross-user IDOR | **PASS:** Verified User B receives `404` on User A's accounts/categories/transactions. |
| 6 | OTP expiry, limits, resend, brute-force, enumeration | **PASS (`M-3` fixed, `5b208ab`):** Lockouts, cooldowns, uniform `409` on signup conflicts + IP signup rate limiting verified. |
| 7 | Refresh rotation, parallel 401s, CSRF/CORS, password change sessions | **PASS (`H-1` & `H-4` fixed, `2207047`, `50aabcb`):** `token_version` invalidates prior sessions on password change/reset, and `Origin`/`Referer` middleware protects both direct and Vite/Vercel proxy mutations. |
| 8 | 30s multi-worker user cache | **PASS (`H-2` fixed, `89f1b0f`):** Redis-backed user cache with deleted tombstones verified across two real `uvicorn` processes. |
| 9 | Optimistic rollback, double-tap Save, >60 items | **PASS (`H-3` & `M-4` fixed, `bfee625`, `e7e9131`):** Sync `submitLockRef` prevents double-submit, and `"Show earlier entries"` paginates past 60 entries. |
| 10 | Post-logout leakage (SW, RQ, localStorage) | **PASS:** Logout clears local hint + React Query cache; Workbox keeps `/api/.*` `NetworkOnly`. |
| 11 | PDF `₹`, emoji, non-Latin, long ledgers | **PASS (`M-2` fixed, `7a86cd2`):** Bundled `DejaVuSans` TTFonts preserve `₹` and non-Latin text; multi-page ledgers paginate cleanly. |
| 12 | Account deletion, archived history, demo creds | **PASS (`M-1` & `M-7` fixed, `46088c8`, `c38f690`):** Deletion clears auth cache + all OTP/hourly Redis keys; `seed_demo.py` refuses `ENVIRONMENT=production`. |

---

## 6. `README.md` Claims vs. Actual Code (Verified)

| `README.md` Claim | Reality in Code | Status |
| :--- | :--- | :--- |
| `README.md` — Health endpoint `GET /health` | Fixed (`c38f690`): matches `backend/app/main.py` | **Matches** |
| `README.md` — Redis OTP keys `vyaya:otp:{user_id}` / `vyaya:pwd_reset:{user_id}` | Fixed (`c38f690`): matches `otp_service.py` and `delete_me` cleanup (`clear_user_otp_keys`) | **Matches** |
| `README.md` — Redis user auth cache + production demo guard | Fixed (`c38f690`, `89f1b0f`) | **Matches** |
| `README.md` — Root `frontend/vercel.json` destination `https://vyaya-api.onrender.com` | Verified in `frontend/vercel.json:6` | **Matches** |
| `README.md` — SQL-side aggregations & `joinedload` / `window` counts | Verified (`selectinload` replaced with `joinedload` in `1b2d7cb`) | **Matches** |

---

## 7. Code Quality Audit Scorecard (Rescored Post-Remediation)

| Dimension | Baseline | Post-Remediation | Evidence |
| :--- | :---: | :---: | :--- |
| **Architecture** | 8 / 10 | **9 / 10** | Clean router → schema → service → model separation, shared Redis auth cache, and code-split `AnalyticsPage`. |
| **Readability** | 8 / 10 | **9 / 10** | Clean formatting (`ruff` 0), removed dead `floating-dock.tsx`, clean React hooks without effect-state antipatterns. |
| **Type Safety** | 6 / 10 | **9.5 / 10** | `mypy app --ignore-missing-imports` (`0` errors across 42 files), `tsc --noEmit` (`0` errors), ESLint (`0` errors). |
| **Error Handling** | 6 / 10 | **9 / 10** | Resolved `selectinload` crash, removed runtime `assert`s in favor of explicit `HTTPException(500)`, added `logger.warning` in `main.py`, and fixed legacy Postgres timezone crashes (`N-1`). |
| **Security** | 6 / 10 | **9.5 / 10** | `token_version` invalidation (`H-1`), Redis cross-worker user cache + tombstone (`H-2`), Origin/Referer CSRF enforcement (`H-4`), full Redis key cleanup (`M-1`), uniform signup conflict + IP rate limit (`M-3`), prod seed guard (`M-7`), `pip-audit` 0 CVEs, `Bandit` 0 High/Medium. |
| **Database & Query Design** | 7.5 / 10 | **9 / 10** | Alembic migrations `0001`–`0005`, `Account.currency` backfill & converted balances (`C-2`), weekend rate dates (`L-2`), and legacy IANA compatibility (`N-1`). |
| **Performance** | 8 / 10 | **9 / 10** | SQL `GROUP BY` aggregations, Redis user cache, and lazy-loaded `AnalyticsPage` cutting initial JS bundle from `991.58 kB` to `622.64 kB`. |
| **Frontend State Management** | 7 / 10 | **9 / 10** | `submitLockRef` double-tap guard (`H-3`), exact `BigInt` minor-unit money math (`M-5`), offset Home Feed pagination (`M-4`), and 0 `set-state-in-effect` ESLint errors. |
| **Testing** | 5 / 10 | **9 / 10** | `pytest` 29/29 (**79%** coverage, incl. two real `uvicorn` processes), `Vitest` 10/10, and `Playwright` 7/7 (incl. `axe-core`, `360px`/`390px`, OTP auth flows, and `vite preview` offline PWA). |
| **Documentation Accuracy** | 6.5 / 10 | **9.5 / 10** | `README.md` health endpoint, Redis key formats, and production demo warning all match the implementation (`c38f690`). |
| **Deployment Readiness** | 5.5 / 10 | **9 / 10** | Migrations, CSRF origin checks, production secret/seed guards, and verified offline PWA preview build are ready for staging verification. |
| **Overall Health Score** | 6.6 / 10 | **9.1 / 10** | **Verdict: Production-Ready** *(pending staging smoke test with live Supabase/Upstash/Brevo env)* |

---

## 8. What Was Not Tested / Blocked

- **Live Brevo email delivery, Supabase PgBouncer, Upstash Redis TLS, and Render/Vercel production deployments:** **Blocked / Intentionally Excluded** per audit safety rule (`.env` points to remote services; all verification used isolated local WSL2 Postgres + Redis and `OTP_PROVIDER=console`). Everything else—including `axe-core` accessibility, keyboard/`Escape` sheet focus, `360px`/`390px` viewports, browser Sign-Up/Reset OTP flows, multi-worker `uvicorn`, and `vite preview` offline PWA service worker—was directly executed and passed.

---

## 9. Cleanup & Remediation Plan Status

All 5 priority items, all 5 backlog items, and all 3 remediation-discovered issues (`N-1`–`N-3`) have been completed, verified with regression tests, and committed on branch `fix/qa-remediation`. Only build-time dev transitive advisories inside `vite-plugin-pwa` -> `workbox-build` (`glob`, `serialize-javascript`) remain in `npm audit` (runtime bundle has `0` vulnerabilities via `npm audit --omit=dev`).
