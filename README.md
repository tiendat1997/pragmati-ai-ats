# Pragmati TalentFlow AI-Native ATS — FDE dual-pilot prototype

One AI-ATS core, two very different clients:

- **Carbon Bank:** a regulated bank, HCM-coupled, with a $285K renewal at stake.
- **Silico:** an offshore engineering hub, standalone, with $135K of new ACV.

They run on a **63.8% shared core** (69.8% for Carbon Bank, 72.1% for Silico). Built with Next.js 16, MongoDB and TypeScript as an npm-workspaces monorepo.

> **Live "Aha!" flow:** 40 CVs ranked with page-cited evidence in about 0.5 s. The HTTP 202 ack arrives in under 10 ms. Only the top-K reach the LLM, at $0.009 per run versus $4.12 at baseline. Re-runs are $0 cache hits. Guardrails fire visibly in the UI. A seat-less client review link leads to a signed ERP webhook in under 500 ms.

| | |
|---|---|
| 🌐 Live demo | https://pragmati-ai-ats.vercel.app — start at `/workbench?tenant=silico` |
| 📄 Software Requirements Spec | [`docs/SRS.md`](docs/SRS.md) |
| 🏗 Architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · ADRs in [`docs/adr/`](docs/adr) |
| 🔌 API contract | [`docs/api/openapi.yaml`](docs/api/openapi.yaml) |
| 🎤 15-min demo script + Q&A cheat sheet | [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) |
| 🚀 Deploy (Vercel + Atlas) | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |

## Quick start

```bash
npm install
npm run dev            # http://localhost:3000 — zero config (seeded in-memory store)
npm test               # 43 tests: guardrails, engine, 21 golden-eval cases, shared-core mandate
npm run eval           # golden-eval suite (verbose)
npm run report:shared-core
```

With MongoDB: `MONGODB_URI="mongodb+srv://…" npm run dev` (it auto-seeds on first request; `npm run seed` re-seeds).

## Monorepo

```
apps/web            Next.js app: UI + backend services (route handlers under app/api)
packages/core       SHARED CORE: screening engine, guardrails, bands, FinOps, circuit breaker,
                    RBAC, telemetry, HMAC tokens, ports, capability manifest, impact model
packages/tenants    Tenant CONFIG only (Carbon Bank, Silico): theme tokens, thresholds, policy
packages/adapters   Tenant ADAPTERS behind ports: PeopleCore / NoHcm, MatrixQuorum / GuestClient,
                    VN-PaySync (48h lock) / Bench ERP webhook, Mock / Anthropic LLM
packages/db         Store port: MongoStore | MemoryStore + deterministic data-room seed
docs/               SRS, architecture, ADRs, OpenAPI, demo script, deployment
```

## What to click (demo)

1. `/workbench?tenant=silico`, then **Run AI screening on 40 CVs**. Watch the results stream in.
2. Open the top card: *Parsed 6/6 pages*, with evidence cited on **page 5** (the old 4,096-char slice cut this off).
3. Check the guardrail chips: *PII redacted*, *Prompt injection neutralised* (Lý Hải Nam), *LLM output rejected* (Tạ Quang Vinh).
4. Open **⚙ FDE Inspector**: live JSON telemetry; per-tenant **kill-switch**, **LLM-outage** chaos toggle, payroll lock, top-K, budget; hash-chained audit log.
5. Confirm a shortlist, then **Share anonymised shortlist** and open the link in a private window. Approve there, and the signed Bench ERP webhook fires.
6. Switch to **Carbon Bank**: parallel Branch + Risk Committee quorum, then the VN-PaySync hand-off. It is *deferred* during the 48h lock.
7. `/architecture` shows the shared-core proof. `/impact` shows live leading metrics and margin (19.4% → ~70%).

## Personas (prototype identity stub, see ADR-005)

| Tenant | Persona | Sees |
|---|---|---|
| Carbon Bank | Khanh Bui (SH-6), recruiter | 3 requisitions (exec_band_L9 hidden) |
| Carbon Bank | Thao Vu (SH-5), HR exec + `hr_exec_comp_authorized` | 4 requisitions incl. VP Treasury |
| Silico | Pod US Core / EU InsurTech / US SaaS recruiters | Only their pod's demand; EU-exclusive CVs hidden from other pods |

Roles and claims are resolved **server-side** from tenant config. The header only names the persona. Replace it with OIDC/SAML in production.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness, store mode, LLM mode |
| GET | `/api/requisitions`, `/api/requisitions/:id` | Scoped requisitions, candidates, evaluations, approvals |
| POST | `/api/screenings` | **202 + NDJSON stream** of evaluations |
| POST | `/api/evaluations/:id/decision` | HITL (reasons required for rejects and C/D overrides) |
| POST | `/api/shortlists/share` | Seat-less HMAC guest link |
| GET/POST | `/api/guest/:token[/decision]` | External review and approval |
| POST | `/api/approvals` | Parallel matrix vote |
| POST | `/api/handoff` | VN-PaySync / Bench ERP via adapter |
| GET/PATCH | `/api/flags` | Per-tenant kill-switch and chaos toggles |
| GET/POST | `/api/telemetry` | JSON events |
| GET | `/api/impact`, `/api/audit` | Live metrics, audit chain |

## Environment

See [`.env.example`](.env.example). Every variable is optional for a demo:

- `MONGODB_URI`: without it, the app runs on the seeded in-memory store.
- `APP_SIGNING_SECRET`: signs guest tokens and webhooks.
- `ANTHROPIC_API_KEY`: switches top-K re-ranking to a real model.
- `ADMIN_TOKEN`: protects the reset endpoint.

## Data

All people in the seed are fictional. Scenarios, IDs and baselines come from the Pragmati Clean Data Room:

- `sample_tables.json`, `schema_and_seed.sql`
- `golden_eval_dataset.jsonl`
- stakeholder directory, telemetry and FinOps tables
