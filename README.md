# Vyaya — Minimalist Mobile Expense Tracker PWA

**The rhythm of your money.**  
Crafted by **Studio HS**, Vyaya is a mobile-first Progressive Web App (PWA) for personal expense and income tracking with dual-currency support (`INR ↔ USD` by default), immutable exchange-rate snapshots, iOS/Android-inspired bottom sheets, and editorial PDF statements.

---

## Tech Stack

- **Frontend:** React 18, Vite 6, TypeScript, Tailwind CSS v4, Framer Motion, Vaul (bottom sheets), Recharts, Lucide React, React Hook Form + Zod, `input-otp`, TanStack Query v5, `vite-plugin-pwa`
- **Backend:** Python 3.13, FastAPI, Pydantic v2, SQLAlchemy 2.0 (async + `asyncpg`), Alembic, `pwdlib` (Argon2id), `PyJWT`, `httpx`, ReportLab + Pillow (PDF generation)
- **Database & Cache:** PostgreSQL (Supabase PgBouncer transaction pooler) + Redis (Upstash TLS)
- **Exchange Rates:** Frankfurter API v1 (`https://api.frankfurter.dev/v1`), cached daily in Redis and persisted in PostgreSQL
- **Deployment Targets:** Vercel (Frontend + `/api/*` first-party rewrite) + Render (Backend)

---

## Monorepo Layout

```text
Vyaya/
├── backend/
│   ├── alembic/versions/          # 0001_initial_schema .. 0005_add_user_token_version
│   ├── app/
│   │   ├── api/
│   │   │   ├── deps.py            # JWT extraction, token_version check & Redis user profile cache
│   │   │   └── v1/                # auth, users, accounts, categories, currencies, transactions, analytics
│   │   ├── assets/
│   │   │   ├── fonts/             # Bundled DejaVuSans & DejaVuSans-Bold TTF fonts for Unicode PDFs
│   │   │   └── vyaya-logo.png     # Brand mark embedded in monthly PDF statements
│   │   ├── core/                  # config, constants, database, redis, security, timezone
│   │   ├── models/                # User, Account, Category, Transaction, ExchangeRate, enums
│   │   ├── schemas/               # Pydantic v2 request/response schemas
│   │   └── services/              # auth, otp, currency, transaction, analytics, pdf generation
│   ├── scripts/seed_demo.py       # Idempotent demo user & 160-day dataset seeder (dev-guarded)
│   └── tests/                     # pytest unit, integration, & two-worker uvicorn tests
├── frontend/
│   ├── e2e/                       # Playwright E2E, axe-core accessibility, viewports & PWA preview tests
│   ├── public/                    # Vyaya logo, PWA icons (192/512/apple-touch/favicon)
│   ├── tests/                     # Vitest component, optimistic rollback & minor-unit math tests
│   └── src/
│       ├── components/
│       │   ├── analytics/         # SpendingChart (Recharts rounded bar chart + average line)
│       │   ├── auth/              # AuthScreen, SignInForm, SignUpForm, OtpVerifyView, ForgotPasswordView
│       │   ├── layout/            # AppShell (lazy AnalyticsPage), BottomNav (3-tab safe-area bar)
│       │   ├── settings/          # ProfileDetailsSheet, CurrencySheet, AccountsSheet, CategoriesSheet, DeleteAccountSheet
│       │   ├── transactions/      # TransactionSheet, NumericKeypad, AccountCategoryPicker, TransactionRow
│       │   └── ui/                # Loader (3-bar pulse)
│       ├── hooks/                 # useAuth, useTheme, useTransactions, useAnalytics, useMetaQueries, useSettingsMutations
│       ├── lib/                   # api.ts (401 refresh lock), currency.ts (BigInt money math), queryClient.ts
│       ├── pages/                 # HomePage, AnalyticsPage (lazy-loaded), SettingsPage
│       └── registry/magicui/      # AnimatedThemeToggler, NumberTicker, Particles, ShimmerButton
├── AUDIT_REPORT.md                # Full QA audit findings, remediation log & verification scores
├── render.yaml
└── README.md
```

---

## Frontend Architecture & Logic

### 1. Authentication Experience (`frontend/src/components/auth/`)
- **Centered Frosted Auth Shell (`AuthScreen.tsx`):** Displays the cropped `/vyaya-logo.png` crest, `"The rhythm of your money."` tagline, top-right `AnimatedThemeToggler`, `STUDIO HS` footer, and an animated Framer Motion segmented pill switching between **Sign In** and **Create Account**.
- **Sign Up (`SignUpForm.tsx`):** Compact single-screen layout (no vertical scroll on mobile) collecting `fullname`, `username`, `email`, editable international `countryCode + mobileLocal`, and `password`.
- **Sign In (`SignInForm.tsx`):** Accepts `username`, `email`, or `mobile_number` + `password`; unverified accounts automatically route to OTP verification (`ACCOUNT_NOT_VERIFIED`).
- **6-Digit OTP Verification (`OtpVerifyView.tsx` & `ForgotPasswordView.tsx`):** Built with `input-otp` (`inputMode="numeric"`, `autoComplete="one-time-code"`), auto-submitting on the 6th digit, clearing and resetting on failed attempts, and enforcing a 60-second resend cooldown.

### 2. Core Screens & Bottom Navigation (`AppShell.tsx`, `BottomNav.tsx`)
Three-tab navigation (`Home`, `Analytics`, `Settings`) synced via URL hash (`#home`, `#analytics`, `#settings`) with custom monochrome SVG icons and `env(safe-area-inset-bottom)` iOS safe-area padding (`pb-safe`).

- **Home Feed (`HomePage.tsx`):**
  - High-whitespace hero header showing **Spent this week** (`<h1>`) with animated `NumberTicker` totals and a compact `+` action button.
  - Chronological day-grouped feed (`Today`, `Yesterday`, weekday/date labels) displaying daily expense/income subtotals, dual-currency transaction rows (`TransactionRow.tsx` — category emoji, name, account + time or note, primary amount in green for income / black-white for expense, converted secondary amount underneath), and `"Show earlier entries"` offset pagination beyond the initial 60 items.
- **Add / Edit Transaction Sheet (`TransactionSheet.tsx`):**
  - Vaul bottom sheet with `Expense` / `Income` toggle, live dual-currency preview with one-tap currency swap button, and date/time + note inputs.
  - **Custom Numeric Keypad (`NumericKeypad.tsx`):** Built with native `<button>` tiles (`0–9`, `.`, backspace) so the mobile OS keyboard stays closed while entering amounts.
  - **Account → Category Picker (`AccountCategoryPicker.tsx`):** Inline selector pill opening a nested drawer to pick or quick-create accounts/categories.
  - **Save CTA (`ShimmerButton`):** Protected with a synchronous `submitLockRef` + `!isPending` guard against double-tap duplicates, triggering TanStack Query optimistic mutations.
- **Analytics (`AnalyticsPage.tsx`, `SpendingChart.tsx`):**
  - `Week` / `Month` / `Year` segmented control with `<` / `>` past-period browsing (`offset <= 0`).
  - Recharts vertical bar chart with light/dark rounded background tracks and a horizontal dashed average reference line.
  - Trend delta indicator vs. the prior matching elapsed period, dual-currency hero toggle, category breakdown list (entries count, primary & secondary totals), and top-right `...` sheet for downloading a **Monthly PDF Statement**.
- **Settings (`SettingsPage.tsx`):**
  - Top-right `AnimatedThemeToggler` (Light ↔ Dark with view-transition reveal).
  - Profile summary card showing initials, verified badge, and **Last Login** date.
  - Dedicated Vaul management sheets:
    - **Profile details (`ProfileDetailsSheet.tsx`):** Update full name or change password (requires current password + a 6-digit email OTP before saving).
    - **Currencies (`CurrencySheet.tsx`):** Configure distinct primary and secondary ISO currencies.
    - **Accounts (`AccountsSheet.tsx`):** Create/edit/archive accounts with mandatory preset icon, name, and starting balance, displaying live computed `current_balance`.
    - **Categories (`CategoriesSheet.tsx`):** Manage custom expense/income categories (user-chosen emoji without presets) and soft-archive unused ones.
    - **Account Exit Actions:** **Sign Out**, password-confirmed **Delete Account (`DeleteAccountSheet.tsx`)**, and app version footer (`Vyaya v0.1.0` injected via Vite `__APP_VERSION__`).

### 3. Frontend Performance & Client State Logic
- **Zero-Waterfall Boot (`hooks/useAuth.tsx`):** Persists a non-sensitive `vyaya_user_hint` display snapshot in `localStorage` (`initialDataUpdatedAt: 0`). Returning users render `AppShell` immediately while `/auth/me`, `/transactions`, `/accounts`, and `/categories` execute in parallel at `t = 0`. Expired sessions automatically clear the hint and return to `AuthScreen`.
- **Optimistic UI & Token Refresh (`hooks/useTransactions.ts`, `lib/api.ts`):**
  - Create/update/delete transactions optimistically update `["transactions", "feed", tz]`, weekly spent totals, and day subtotals before the server responds, rolling back on error.
  - `apiRequest` shares a single in-flight `refreshPromise` mutex when retrying `401` responses via `/auth/refresh`.
- **Cache & Canvas Tuning (`lib/queryClient.ts`, `Particles.tsx`):** React Query uses a 2-minute `staleTime` and 10-minute `gcTime`; `Particles` caps DPR at `1.5`, uses lower particle count on mobile (`45` vs `75`), and pauses `requestAnimationFrame` when the tab is hidden or `prefers-reduced-motion` is enabled.
- **Exact Money Math, Bundle Splitting & Accessibility (`lib/currency.ts`, `AppShell.tsx`, `index.html`):**
  - `lib/currency.ts` uses `BigInt` minor-unit (`0.01`) arithmetic (`addDecimals`, `subtractDecimals`, `sumDecimals`, `clampNonNegativeDecimal`, `multiplyDecimalRate`) and exact decimal-string formatting so optimistic totals and balances never accumulate IEEE-754 float drift.
  - `AnalyticsPage` (`Recharts`) is lazy-loaded in `AppShell.tsx` to shrink the initial JS chunk, `<main>` landmarks and WCAG 2.1 AA contrast ratios (`>= 4.5:1`) are enforced across views, and mobile pinch-zoom remains enabled (`viewport-fit=cover`).

---

## Backend Architecture & Logic

### 1. Authentication, OTP & Account Lifecycle (`api/v1/auth.py`, `api/v1/users.py`, `services/auth_service.py`, `services/otp_service.py`)
- **Password Security (`core/security.py`):** Passwords are hashed using **Argon2id** (`pwdlib`).
- **Sign-Up Enumeration & Rate Limiting (`api/v1/auth.py`, `services/auth_service.py`):** Enforces IP-based signup rate limiting (`10 / 900s`) and returns a uniform `409 Conflict` message across email/username/mobile collisions.
- **6-Digit Email OTPs (`services/otp_service.py`):**
  - Generated with `secrets`, stored in Redis as HMAC-SHA256 digests (`vyaya:otp:{user_id}` for signup and `vyaya:pwd_reset:{user_id}` for reset) with 5-minute TTL, max 5 verification attempts, and 60-second resend cooldown.
  - Supports **Brevo Transactional Email API** (`OTP_PROVIDER=brevo`) or **console** terminal logging (`OTP_PROVIDER=console`) for local dev.
  - Used for **Sign Up verification** (`purpose="signup"`), **Forgot/Reset password** (`purpose="reset"`), and **Authenticated Password Change** (`POST /api/v1/users/me/password/send-otp` + `POST /api/v1/users/me/password`).
- **Sessions, `token_version` & CSRF (`api/v1/auth.py`, `api/deps.py`, `main.py`):**
  - Short-lived JWT access cookies (`path=/`) + rotating Redis-backed refresh JWT cookies (`path=/api/v1/auth`), marked `HttpOnly`, environment-aware `Secure`, and `SameSite`.
  - Both access and refresh tokens embed `User.token_version`, which increments on password change/reset so previously issued sessions are revoked immediately across all workers.
  - State-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) enforce `Origin` / `Referer` validation against normalized `CORS_ORIGINS` (covering both direct API calls and Vite/Vercel `/api/*` proxies).
- **Account Deletion (`POST /api/v1/users/me/delete`):** Verifies `current_password` against the DB Argon2id hash, calls `clear_user_otp_keys` alongside refresh-token removal and Redis deleted-user tombstones (`vyaya:user_cache:{user_id}`), deletes owned records in FK-safe order (`Transaction` → `Account` → `Category` → `User` since `transactions.category_id` uses `ON DELETE RESTRICT`), and clears auth cookies.

### 2. Currency Snapshots, Account Balances & Analytics (`services/currency_service.py`, `services/transaction_service.py`, `services/analytics_service.py`)
- **Dual-Currency Integrity & Account Currency:** Each transaction stores `base_amount`, `base_currency`, `converted_amount`, `secondary_currency`, and `exchange_rate_used` at creation/edit time so historical records never drift. Each account stores its own `Account.currency`, converting `initial_balance` and foreign-currency transaction deltas dynamically at the current exchange rate whenever the user changes their primary currency.
- **Rate Caching:** Fetches rates from Frankfurter v1 (`https://api.frankfurter.dev/v1`), caches in Redis (`24h` TTL) and persists records in `exchange_rates` under the provider's `rate_date` (handling weekend responses cleanly), falling back to the latest stored DB rate if the external API is unavailable.
- **Timezone-Aware Period Windows (`core/timezone.py`):** Resolves `ZoneInfo` zones for Mon–Sun local weeks, calendar months, and years while canonicalizing `101` legacy IANA aliases (e.g., `Asia/Calcutta` → `Asia/Kolkata`) so Python `ZoneInfo` and PostgreSQL `timezone()` agree, and computes trend deltas against the equivalent elapsed window in the prior period.

### 3. Monthly PDF Statements (`services/pdf_service.py`)
- `GET /api/v1/analytics/export-pdf?year=YYYY&month=M&tz=...` builds an A4 ReportLab PDF using bundled Unicode TTF fonts (`DejaVuSans` / `DejaVuSans-Bold`) so `₹` and non-Latin names/notes render faithfully, featuring the Vyaya logo, account holder header, 4-card executive summary (with secondary totals filtered strictly to the user's active secondary currency), category breakdown table, paginated chronological ledger, and a `Vyaya by Studio HS` footer.

### 4. Backend Performance & SQL Optimizations
- **Connection Pool & Startup Warming (`core/database.py`, `main.py`):** Disables `pool_pre_ping` and noisy `echo` logging; configures `pool_size=10`, `max_overflow=10`, `pool_recycle=240`, `statement_cache_size=0` (for Supabase PgBouncer transaction pooling), and pre-warms PostgreSQL + Redis connections in `lifespan` (logging transient warm-up failures cleanly).
- **User Session Cache (`api/deps.py`):** Caches verified user snapshots in shared Redis (`vyaya:user_cache:{user_id}`, 30s TTL) with `token_version` enforcement and deletion tombstones across all worker processes.
- **SQL-Side Aggregations:**
  - `GET /accounts`: Computes current balances across `initial_balance` and currency-grouped transaction deltas cleanly without mixing currencies 1:1.
  - `GET /transactions`: Aggregates weekly totals via `GROUP BY`, loads `category` + `account` via `joinedload`, and computes `total_count` via `func.count().over()`.
  - `GET /analytics`: Aggregates chart buckets, category totals, and previous-period totals in PostgreSQL `GROUP BY` queries using canonicalized `timezone(tz, transacted_at)`.

---

## API Reference (`/api/v1`)

| Domain | Endpoints |
| :--- | :--- |
| **Health** | `GET /health`, `GET /health/ready` |
| **Auth** | `POST /auth/signup`, `POST /auth/verify-otp`, `POST /auth/resend-otp`, `POST /auth/signin`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/forgot-password`, `POST /auth/reset-password` |
| **Users** | `PATCH /users/me`, `POST /users/me/password/send-otp`, `POST /users/me/password`, `POST /users/me/delete` |
| **Accounts** | `GET /accounts`, `POST /accounts`, `PATCH /accounts/{account_id}`, `DELETE /accounts/{account_id}` |
| **Categories** | `GET /categories`, `POST /categories`, `PATCH /categories/{category_id}`, `DELETE /categories/{category_id}` |
| **Currencies** | `GET /currencies`, `GET /currencies/rate?from=INR&to=USD` |
| **Transactions** | `GET /transactions?tz=...&limit=60&offset=0`, `POST /transactions`, `PATCH /transactions/{tx_id}`, `DELETE /transactions/{tx_id}` |
| **Analytics** | `GET /analytics?period=week|month|year&offset=0&type=expense|income&tz=...`, `GET /analytics/export-pdf?year=YYYY&month=M&tz=...` |

---

## Local Setup

### 1. Backend
```bash
cd backend
python -m venv .venv
# Windows (PowerShell): .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
# Set OTP_PROVIDER=console in .env for terminal OTP logs if not using a Brevo API key
alembic upgrade head
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### 2. Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev -- --host 0.0.0.0 --port 5173
```

### 3. Demo Account Seeder (Development Only)
Populate a local/dev demo account with 160 days of history (7–10 transactions every day across 4 accounts and all standard categories). Refuses to run when `ENVIRONMENT=production` unless explicitly overridden with `--allow-production`:
```bash
cd backend
.venv/Scripts/python.exe -m scripts.seed_demo
```
- **Username:** `vyaya_demo` (or `demo@vyaya.app` / `+919876543210`)
- **Password:** `VyayaDemo@2026` *(development seed only — remove or rotate before public production use)*

### 4. Tests, Lint & Build
```bash
# Backend tests + coverage, Ruff, Mypy, and Bandit
cd backend
.venv/Scripts/pytest.exe --cov=app
.venv/Scripts/ruff.exe check app tests scripts
.venv/Scripts/mypy.exe app --ignore-missing-imports
.venv/Scripts/bandit.exe -r app

# Frontend type-check, ESLint, Vitest unit tests, PWA production build & Playwright E2E
cd frontend
npx tsc --noEmit
npm run lint
npx vitest run
npm run build
npx playwright test
```

---

## Production Deployment (Render + Vercel)

1. **Backend on Render:**
   - Connect the repository using `render.yaml` (`alembic upgrade head` runs in `preDeployCommand` and probes `/health/ready`).
   - Set environment variables: `DATABASE_URL` (`postgresql+asyncpg://...`, port `6543` for Supabase transaction pooler), `REDIS_URL` (`rediss://...`), `JWT_SECRET_KEY`, `OTP_PROVIDER=brevo`, `BREVO_API_KEY`, `EMAIL_FROM`, and `CORS_ORIGINS`.
2. **Frontend on Vercel:**
   - Set **Root Directory** to `frontend`.
   - Update `frontend/vercel.json` destination (`https://vyaya-api.onrender.com/api/:path*`) to match your Render backend URL.
   - Set `VITE_API_BASE_URL=/api/v1` so API requests and `HttpOnly` JWT cookies stay first-party across mobile browsers.
