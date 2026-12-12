# Architecture — TalentFlow AI-Native ATS (multi-tenant, shared core)

## 1. Monorepo layout

```
pragmati-ai-ats/
├─ apps/web/                     Next.js 16 (App Router): signed-in UI, server actions, route handlers
│  ├─ app/api/*                  REST/NDJSON services (see docs/api/openapi.yaml)
│  ├─ app/(app)/{dashboard,requisitions,candidates,imports,approvals,offers,admin,…}, login, review/[token]
│  ├─ components/                Shared UI kit: Shell, Workbench, EvidenceCard, Inspector, GuestReview, ImpactView
│  └─ lib/                       server context (tenant/actor), views (masking), hand-off, impact
├─ packages/core/                SHARED CORE (tenant-agnostic)
│  └─ src/ engine · scoring · pii · injection · rubric · bands · finops · circuit · rbac
│          telemetry · crypto (tokens/HMAC) · ports · config · manifest · impact
├─ packages/tenants/             TENANT CONFIG (values only): carbon-bank.ts, silico.ts
├─ packages/adapters/            TENANT ADAPTERS behind ports: hcm · approval · handoff · llm
├─ packages/db/                  Document DB port (MongoDB | in-memory via mingo), repositories, seed + staff accounts
├─ docs/                         SRS, architecture, ADRs, OpenAPI, demo script, deployment
└─ vitest.config.ts              61 tests incl. 21 golden-eval cases
```

## 2. Request flow — the "Aha!" path

```mermaid
sequenceDiagram
  participant UI as Workbench (browser)
  participant API as POST /api/screenings
  participant Core as packages/core engine
  participant Cache as score_cache (Mongo)
  participant LLM as LlmPort (mock | Anthropic)
  participant DB as MongoDB
  UI->>API: {requisitionId} + session cookie
  API-->>UI: 202 ack (NDJSON line 1, <250ms)
  API->>Core: screenCandidates(actor, req, CVs)
  Core->>Core: RBAC pre-filter (tenant · tier · pod)
  Core->>Core: full extraction → PII redaction → injection sandbox
  Core->>Core: Tier-1 deterministic score (all CVs, $0)
  loop top-K only
    Core->>Cache: get(sha256(jd+cv+prompt))
    alt miss & AI enabled & circuit closed & budget ok
      Core->>LLM: rerank(sanitised CV, timeout 2.5s, 0 retries)
      LLM-->>Core: raw JSON
      Core->>Core: rubric validate + ground + ±0.15 anchor
      Core->>Cache: set
    else fallback
      Core->>Core: deterministic + HITL badge
    end
  end
  Core-->>API: evaluation (streamed per CV)
  API-->>UI: NDJSON evaluation lines
  API->>DB: evaluations, events, audit
  API-->>UI: summary line
```

## 3. Ports and adapters

| Port | Carbon Bank adapter | Silico adapter | Selected by |
|---|---|---|---|
| `LlmPort` | MockLlm / AnthropicLlm (shared) | MockLlm / AnthropicLlm (shared) | env `ANTHROPIC_API_KEY` |
| `HcmPort` | `PeopleCoreHcm` (position, cost centre) | `NoHcm` (client_pod_id workspace) | `config.adapters.hcm` |
| `ApprovalPort` | `MatrixQuorumApproval` (Branch ∥ Risk, 48h SLA) | `GuestClientApproval` (client via token) | `config.adapters.approval` |
| `HandoffPort` | `VnPaySyncHandoff` (48h lock → defer) | `BenchErpWebhookHandoff` (HMAC, idempotent, <500ms) | `config.adapters.handoff` |
| Store | `MongoStore` (prod) / `MemoryStore` (zero-config & degradation) | same | env `MONGODB_URI` |

**Rule:** `packages/core` never imports adapters or tenant files and never checks `tenantId === …`. `resolveAdapters()` in `packages/adapters/src/index.ts` is the single switch.

## 4. Shared-core proof (60–75%)
`packages/core/src/manifest.ts` lists 40 capabilities with layer, effort points and code location:

| Scope | Shared | Config | Adapters | Shared % |
|---|---|---|---|---|
| Whole feature | 64 | 13 | 19 | **66.7%** |
| Carbon Bank | 64 | 13 | 10 | **73.6%** |
| Silico | 64 | 13 | 9 | **74.4%** |

The unit test `60–75% shared core mandate` fails the build if any scope drifts out of band. Above 75% would mean the clients' real needs are being forced into the core; below 60% would mean a fork is forming.

## 5. Security model
1. **Tenant boundary:** every repository method takes `tenantId`; Mongo queries always include it.
2. **Authentication:** email + password (scrypt), HMAC-signed HttpOnly session cookie with a per-user session version (revocable), lockout after 5 failures. Role, claims and pod come from the user record — never from the client. OIDC/SAML can replace the password step without changing the `Actor` shape (ADR-005).
3. **Pre-retrieval RBAC:** `canSeeCandidate` / `candidateScopeFilter` (tier + pod) run before any scoring or prompt.
4. **Egress:** `redactPII` (names, CCCD, phone, email, address, DOB, bank, MST, compensation, demographics, PHI) → `scanAndSanitize` → delimiter wrap.
5. **Output trust:** zod rubric + skill grounding + ±0.15 anchor; 0 retries.
6. **External access:** HMAC tokens (`signGuestToken`), time-boxed and pod-scoped; masked views; no seat.
7. **Webhooks:** `sha256=HMAC(body)` + idempotency key; receiver verifies with constant-time compare.
8. **Audit:** hash-chained append-only log per tenant.
9. **Headers:** `nosniff`, `no-referrer`, `SAMEORIGIN`.

## 6. Reliability and FinOps
- The async NDJSON stream means the client never waits on an LLM to get a response; ack ≤ 250 ms.
- A per-tenant circuit breaker (5% / 60 s, min 3 calls, 30 s cooldown) routes to the deterministic scorer.
- Per-tenant kill-switch and daily budget; top-K is configurable live from the Inspector.
- Content-hash cache (30-day TTL) plus negative cache for rejected outputs.

## 7. Deployment topology
- **Demo:** Vercel (root dir `apps/web`) + MongoDB Atlas (M0 or higher). Without `MONGODB_URI` it runs on the seeded in-memory store.
- **Production (pilot):** the same container on Pragmati's `vn-hcm-1` cluster (Decree 13 residency), Atlas or self-managed Mongo in-region, queue workers for >250-CV batches, and the breaker state in Redis.

## 8. Known limitations
- The in-memory database is for local dev and tests only; production requires MongoDB (Vercel runs each route as a separate function).
- The circuit breaker state is per serverless instance (fallback is safe either way); move it to Redis/Mongo in Phase 2.
- Email/password only; SSO federation is planned (ADR-005). No email delivery: temporary passwords are shown to the admin once.
- The OCR pipeline is out of scope (scanned pages → Band D manual review).
- The mock LLM is deterministic by design; the real-model adapter exists but is gated on the eval suite.
