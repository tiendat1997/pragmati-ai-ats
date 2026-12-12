# Deployment — Vercel + MongoDB Atlas

## 1. MongoDB Atlas (required on Vercel)
1. Create a free **M0** cluster (region: Singapore `ap-southeast-1`, the closest to HCMC; production must run in Pragmati's `vn-hcm-1`).
2. **Database Access →** add a user with readWrite on `pragmati_ats`.
3. **Network Access →** allow `0.0.0.0/0` (Vercel uses dynamic egress IPs) or use the Atlas–Vercel integration.
4. Copy the SRV string: `mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/?retryWrites=true&w=majority`.

The app seeds itself (pilot data + staff accounts) on first request when the database is empty or was seeded by an older version. To re-seed: sign in as `fde@pragmati.example.vn` → *AI & controls* → *Reset pilot data*, or `npm run seed`, or `POST /api/admin/reset` with `x-admin-token`.

The easiest path on Vercel is **Storage → Create Database → MongoDB Atlas** (Marketplace integration): it provisions a free M0 cluster and injects `MONGODB_URI` automatically.

## 2. Vercel
1. **Add New → Project → Import** the GitHub repo.
2. **Root Directory:** `apps/web` (Vercel detects the npm workspace and installs from the repo root).
3. **Framework preset:** Next.js (auto). Build command: default (`next build`).
4. **Environment variables:**
   | Name | Value |
   |---|---|
   | `MONGODB_URI` | Atlas SRV string (**required** — Vercel runs each route as a separate function, so in-memory state is not shared) |
   | `MONGODB_DB` | `pragmati_ats` |
   | `AUTH_SECRET` / `APP_SIGNING_SECRET` | optional, `openssl rand -hex 32` each (derived from `MONGODB_URI` if unset) |
   | `SEED_PASSWORD` | optional; password for seeded staff accounts (default `Pragmati@2026`) |
   | `SHOW_DEMO_ACCOUNTS` | `false` to hide the pilot account list on the login page |
   | `ADMIN_TOKEN` | optional; enables `POST /api/admin/reset` for ops/CI |
   | `ANTHROPIC_API_KEY` | optional; enables the real LLM adapter for top-K re-rank |
5. Deploy. Verify `https://<app>.vercel.app/api/health` → `{"ok":true,"store":"mongodb"}`, then sign in as any pilot account.
6. Note: commits that don't touch `apps/web` or its workspace packages are skipped by Vercel's monorepo build filter.

## 3. CLI alternative
```bash
npm i -g vercel
cd pragmati-ai-ats && vercel link            # choose root dir apps/web
vercel env add MONGODB_URI production
vercel env add APP_SIGNING_SECRET production
vercel --prod
```

## 4. Local
```bash
npm install
npm run dev          # http://localhost:3000  (in-memory database, auto-seeded)
MONGODB_URI=... npm run dev   # Mongo-backed
npm test             # 61 tests, including the golden-eval suite
npm run eval         # golden-eval suite, verbose
```

## 5. Demo-day checklist
- `/api/health` is green; `store` is `mongodb`.
- Sign in as the FDE → AI & controls → Reset pilot data, then a dry run of both flows (docs/DEMO_SCRIPT.md).
- Turn off Vercel **Deployment Protection** for the production URL so guests (and the ERP webhook simulator) are not blocked.
- Keep the backup screen recording in the appendix slide.
