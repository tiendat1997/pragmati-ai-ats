# Deployment — Vercel + MongoDB Atlas

## 1. MongoDB Atlas (optional but recommended)
1. Create a free **M0** cluster (region: Singapore `ap-southeast-1`, the closest to HCMC; production must run in Pragmati's `vn-hcm-1`).
2. **Database Access →** add a user with readWrite on `pragmati_ats`.
3. **Network Access →** allow `0.0.0.0/0` (Vercel uses dynamic egress IPs) or use the Atlas–Vercel integration.
4. Copy the SRV string: `mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/?retryWrites=true&w=majority`.

The app seeds itself on first request when the `requisitions` collection is empty. To re-seed, `POST /api/admin/reset`.

## 2. Vercel
1. **Add New → Project → Import** the GitHub repo.
2. **Root Directory:** `apps/web` (Vercel detects the npm workspace and installs from the repo root).
3. **Framework preset:** Next.js (auto). Build command: default (`next build`).
4. **Environment variables:**
   | Name | Value |
   |---|---|
   | `MONGODB_URI` | Atlas SRV string (omit to run on the in-memory seed) |
   | `MONGODB_DB` | `pragmati_ats` |
   | `APP_SIGNING_SECRET` | `openssl rand -hex 32` |
   | `ADMIN_TOKEN` | optional; protects `/api/admin/reset` (the Inspector reset button then needs it — leave empty for demos) |
   | `ANTHROPIC_API_KEY` | optional; enables the real LLM adapter for top-K re-rank |
5. Deploy. Verify `https://<app>.vercel.app/api/health` → `{"ok":true,"store":"mongodb"}`.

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
npm run dev          # http://localhost:3000  (memory store)
MONGODB_URI=... npm run dev   # Mongo-backed
npm test             # 43 tests, including the golden-eval suite
npm run eval         # golden-eval suite, verbose
```

## 5. Demo-day checklist
- `/api/health` is green; `store` is `mongodb`.
- Inspector → Reset demo data, then a dry run of the Silico flow.
- Turn off Vercel **Deployment Protection** for the production URL so guests (and the ERP webhook simulator) are not blocked.
- Keep the backup screen recording in the appendix slide.
