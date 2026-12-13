# Pragmati TalentFlow AI-Native ATS

A working, multi-tenant applicant tracking system for two very different customers on one shared core:

- **Carbon Bank:** a regulated bank, integrated with PeopleCore and VN-PaySync.
- **Silico:** a standalone offshore engineering hub with client pods and a Bench ERP.

Each customer's staff sign in with their own accounts and run the full hiring workflow. Data, pods and confidential roles are isolated.

**Live:** https://pragmati-ai-ats.vercel.app · Built with Next.js 16, MongoDB and TypeScript (npm-workspaces monorepo).

| | |
|---|---|
| 📄 Software Requirements Spec (v2) | [`docs/SRS.md`](docs/SRS.md) |
| 🏗 Architecture · ADRs | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/adr/`](docs/adr) |
| 🔌 API contract | [`docs/api/openapi.yaml`](docs/api/openapi.yaml) |
| 🎤 Showcase script + Q&A | [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) |
| 🚀 Deploy (Vercel + Atlas) | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |

## What staff can do

| Area | Workflow |
|---|---|
| **Sign-in & access** | Email + password (scrypt). Signed, revocable sessions. Lockout after 5 failed attempts. Role-based permissions. Talent admins invite users, change roles and pods, reset passwords and deactivate accounts. |
| **Requisitions** | Create, edit, hold and close requisitions. Carbon Bank opens them against PeopleCore positions and branches. Silico opens them per client pod, or the Bench ERP creates them through a signed API. |
| **Talent pool** | Search by text, skill or availability. Add a candidate with a PDF or TXT CV (every page is extracted). Duplicates are detected on email or phone. Profiles show a full CV viewer and pod-private notes. |
| **Board import** | Import ITviec JSON, TopDev CSV, LinkedIn CSV or a generic CSV:<br>• duplicates are merged on email or phone<br>• incomplete or ambiguous rows go to "needs review"<br>• re-uploading a file never duplicates it<br>• consent is never invented |
| **Pipeline** | A kanban board per requisition: Sourced → Screening → Shortlisted → Matrix approval / Client review → Offer → Hired / Placed. Guarded moves: rejecting needs a reason, and advancing a Band C/D candidate needs a justification. No lost updates. |
| **AI screening** | Async, streamed, evidence-cited screening. Only the top-K candidates go to the LLM. Built-in guardrails:<br>• PII redaction<br>• prompt-injection sandbox<br>• rubric grounding<br>• cache, cost cap, circuit breaker and per-tenant kill-switch |
| **Approvals** | An approvals inbox for branch managers and the risk committee: parallel quorum, masked identities, hash-stamped decisions. Seat-less, time-boxed review links for Silico's clients. |
| **Offers & hand-off** | PeopleCore validation (CCCD and branch codes). The VN-PaySync payroll lock holds the hand-off and releases it automatically. A signed Bench ERP placement webhook marks the candidate Placed and withdraws them from other pods. Retry and cancel are available. |
| **Design systems** | Pragmati DS v2.0 tokens (teal, slate, compact VDI, left rail) for Carbon Bank and the platform; the Silico DS v1.0 white-label layer (`data-tenant="silico"`: cobalt, zinc, comfortable density, 56px top-nav, zero Pragmati chrome) on the **same components**. |
| **Silico clinic asks (CDR v2.0)** | 1-click server-side blind CV with residual-PII scan · NDA-blind soft/hard multi-pod locks · bench roll-off sync (`/api/v1/erp/bench-rolloffs`) · agency 180-day ownership & duplicate block · Codility/English quality gate · ERP nightly-lock outbox & HTTP 409 reconcile · white-label guest portal (Request Interview / Hold / Pass) · no cost popups for recruiters. |
| **Carbon Bank clinic asks (CDR v2.0)** | Budget guardrail (+15%) · post-approval salary-edit auto-freeze → new matrix round · 48h pre-start Core Banking IT feed · scanned-CV coverage badge (OCR queue, never a silent 0%). |
| **Governance** | Hash-chained audit log, live JSON telemetry (FDE Inspector), and an impact dashboard. Pragmati platform staff manage controls but can't see candidates. |

## Sign in (pilot accounts)

The default password for every seeded account is **`Pragmati@2026`**. Set `SEED_PASSWORD` to change it, and change it per user under *Account*. The login page lists these accounts; set `SHOW_DEMO_ACCOUNTS=false` to hide them.

| Organisation | Person | Email | Role |
|---|---|---|---|
| Carbon Bank | Thao Vu (SH-5) | thao.vu@carbonbank.example.vn | Talent admin + confidential-exec access |
| Carbon Bank | Khanh Bui (SH-6) | khanh.bui@carbonbank.example.vn | Recruiter |
| Carbon Bank | Pham Quoc Dat | branch.d1@carbonbank.example.vn | Branch manager (approver) |
| Carbon Bank | Le Thu Trang | risk.committee@carbonbank.example.vn | Risk committee (approver) |
| Carbon Bank | Hoang Le (SH-4) | hoang.le@carbonbank.example.vn | HR executive / CISO (read-only + audit) |
| Silico | Mai Truong (SH-8) | mai.truong@silico.example.vn | Talent admin (all pods) |
| Silico | An Nguyen | an.nguyen@silico.example.vn | Recruiter · US FinTech Core pod |
| Silico | Binh Tran | binh.tran@silico.example.vn | Recruiter · EU InsurTech pod |
| Silico | Chi Le | chi.le@silico.example.vn | Recruiter · US SaaS pod |
| Silico | Jason Dang (SH-7) | jason.dang@silico.example.vn | CTO (read-only + audit) |
| Pragmati | FDE | fde@pragmati.example.vn | Platform admin (controls, no candidate data) |

All people and contacts are fictional (`example.vn`). Sample board exports are at `/samples/*.csv|json` (linked from *Board imports*).

## Quick start

```bash
npm install
npm run dev                 # http://localhost:3000 — in-memory database, seeded automatically
MONGODB_URI="mongodb+srv://…" npm run dev   # MongoDB (required on Vercel)
npm test                    # 61 unit/integration tests incl. 21 golden-eval cases + 60–75% shared-core mandate
npm run eval                # golden-eval suite (verbose)
npm run seed                # wipe & re-seed MongoDB (MONGODB_URI)
npm run report:shared-core
```

## Monorepo

```
apps/web            Next.js app: signed-in pages (app/(app)/…), server actions (app/actions.ts),
                    route handlers (screening stream, guest review, telemetry, ERP intake), workflow services (lib/)
packages/core       SHARED CORE — screening engine & guardrails, pipeline state machine, auth primitives,
                    permissions, board-import parsers & dedupe keys, telemetry, ports, capability manifest
packages/tenants    Tenant CONFIG only (Carbon Bank, Silico): theme tokens, thresholds, hiring rules, wording
packages/adapters   Tenant ADAPTERS behind ports: PeopleCore / NoHcm, MatrixQuorum / GuestClient,
                    VN-PaySync (48h lock) / Bench ERP webhook, Mock / Anthropic LLM
packages/db         Document DB port (MongoDB | in-memory via mingo), repositories, seed + staff accounts
docs/               SRS v2, architecture, ADRs, OpenAPI, showcase script, deployment
```

Shared core, measured over 40 capabilities weighted by effort (`packages/core/src/manifest.ts`, enforced by a test):

| Scope | Shared core |
|---|---|
| Platform | 66.7% |
| Carbon Bank | 73.6% |
| Silico | 74.4% |

## Environment

| Variable | Purpose |
|---|---|
| `MONGODB_URI`, `MONGODB_DB` | Database. Required in production; without it the app uses the in-memory database. |
| `AUTH_SECRET` | Session signing. Optional: if unset, it is derived from `MONGODB_URI`. |
| `APP_SIGNING_SECRET` | Guest links and webhooks. Optional: derived from `MONGODB_URI` if unset. |
| `ERP_API_SECRET` | Bench ERP inbound demand API HMAC. Optional: derived if unset. |
| `SEED_PASSWORD` | Password for seeded accounts. Default `Pragmati@2026`. |
| `SHOW_DEMO_ACCOUNTS` | `false` hides pilot accounts on the login page. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Real LLM for the top-K re-rank. Without them, a deterministic mock is used. |
| `ADMIN_TOKEN` | Enables `POST /api/admin/reset` for ops and CI. Platform admins can reset from *AI & controls*. |
