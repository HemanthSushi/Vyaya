# Vyaya — Minimalist Mobile Expense Tracker PWA

Mobile-first personal expense and income tracker with dual-currency support (`INR` ↔ `USD` by default), immutable exchange-rate snapshots, and an iOS/Android-inspired PWA experience.

## Monorepo Layout

- `/backend` — FastAPI, SQLAlchemy 2.0 (async), Alembic, PostgreSQL (Supabase), Redis (Upstash), Argon2id (`pwdlib`), `PyJWT`
- `/frontend` — React + Vite, TypeScript, Tailwind CSS v4, TanStack Query (optimistic UI), Vaul, Recharts, `input-otp`, `vite-plugin-pwa`
- `render.yaml` — Render Blueprint for deploying `/backend`
- `frontend/vercel.json` — Vercel SPA routing, security headers, and `/api/*` first-party proxy rewrite

## Local Setup

### Backend
```bash
cd backend
python -m venv .venv
# Windows (PowerShell): .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
# Set OTP_PROVIDER=console in .env for local terminal OTP logs without a Brevo API key
alembic upgrade head
uvicorn app.main:app --reload
```

### Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

## Production Deployment (Render + Vercel)

1. **Backend on Render:**
   - Connect this repository to Render using `render.yaml`.
   - Configure secrets in the Render dashboard:
     - `DATABASE_URL` — Supabase PostgreSQL pooler URL (`postgresql+asyncpg://...`, port `6543`)
     - `REDIS_URL` — Upstash Redis TLS URL (`rediss://...`)
     - `BREVO_API_KEY` & `EMAIL_FROM`
     - `CORS_ORIGINS` — your Vercel app URL (e.g. `https://vyaya.vercel.app`)
   - Note: `render.yaml` runs `alembic upgrade head` via `preDeployCommand` and probes `/health/ready`.

2. **Frontend on Vercel:**
   - Set **Root Directory** to `frontend`.
   - Update `frontend/vercel.json` destination `https://vyaya-api.onrender.com/api/:path*` to match your actual Render service hostname.
   - Set Vercel environment variable `VITE_API_BASE_URL=/api/v1` so all API requests and `HttpOnly` JWT cookies remain first-party (iOS Safari ITP compatible).
