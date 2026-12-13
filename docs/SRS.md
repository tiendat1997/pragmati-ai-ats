# Software Requirements Specification — TalentFlow AI-Native ATS (FDE Dual-Pilot)

| | |
|---|---|
| **Document** | SRS-FDE-ATS-001 · v2.1 · 13 Dec 2026 (v2: real sign-in, roles and end-to-end workflows · v2.1: aligned to Clean Data Room v2.0, Pragmati DS v2.0 and Silico DS v1.0 — see §15) |
| **Product** | Pragmati TalentFlow AI-Native ATS (FEAT-06) + Hexagonal Integration Mesh (FEAT-07) |
| **Pilots** | Carbon Bank (hcm_coupled, $285K renewal) · Silico (standalone, $135K new ACV) |
| **Author role** | Forward Deployed Engineer, FDE Task Force Cohort 01 |
| **Approvers** | SH-1 Minh-Anh Nguyen (Product) · SH-2 Duc Tran (Platform) · SH-4 Hoang Le (CB CISO) · SH-7 Jason Dang (Silico CTO) |
| **Status** | Implemented as prototype in this repo; requirement IDs trace to code & tests (§14) |

---

## 0. Executive summary (Pyramid: answer first)

**Recommendation.** Deploy *one* async, evidence-cited, guard-railed AI screening core to **both** pilots in a single release train. Silico's first pod goes live in week 2 and Carbon Bank's first branch in week 4, so both are live well before Carbon Bank's day-60 renewal review.

**Why.** The data room shows that the pilots are blocked by the same five platform defects, not by two different products:

| # | Root cause (evidence) | Blocks |
|---|---|---|
| CLUE-1 | `ats_requisitions.hcm_position_id NOT NULL` FK → standalone tenants get HTTP 422; AMs injected 1,900 dummy HCM rows | Silico |
| CLUE-2 | Synchronous frontier LLM call in the request thread, no cache, 3 retries → **6,840 ms P99, HTTP 504, $4.12/run**, standalone margin **19.4%** | both |
| CLUE-3 | Vector metadata in unindexed JSONB, no RLS, "please don't mention salaries" prompt as the only control → exec_band_L9 salary + cross-pod CV leakage | both (CISO/CTO veto) |
| CLUE-4 | Linear single-manager approval + seat-gated reviewer links (HTTP 403) → 64% of Carbon Bank reqs in an offline `.xlsm`, 310+ unbilled AM hrs/month | both |
| Extract | `MAX_CHARS = 4096` slice drops page 2+ → 62% of senior bilingual CVs score < 45% | Silico |

UXR-04 **refuted H4** ("banks and offshore agencies need two vertical ATS products"): Carbon Bank Risk reviewers and Silico's US/EU client leads hit the *identical* 403 wall and want the *identical* seat-less review portal. That is the empirical basis for a **66.7% shared core** (73.6% for Carbon Bank, 74.4% for Silico), with each client's real differences isolated to configuration and three port adapters.

**Impact equations**

- Silico: *Async tiered screening + content-hash cache* → Time-to-Shortlist **120 h → < 4 h**, AI cost **$4.12 → ≤ $0.08 per run** → standalone gross margin **19.4% → 70.4%** and capacity for 180+ placements/quarter.
- Carbon Bank: *parallel Branch + Risk quorum + seat-less reviewer links + lock-aware hand-off* → offline approvals **64% → ~0%**, screening **10 d → 2 d** → Time-to-Offer **46 → ≤ 24 days**, so the $285K renewal is defended.

**Ask.** Endorse a 10-week phased pilot (§13): 1 Silico pod + 1 Carbon Bank branch, gated on the CISO guardrail sign-off and the golden-eval pass rate. The infrastructure envelope is under $1.2K/month.

---

## 1. Introduction

### 1.1 Purpose
This SRS defines the business, user, functional, non-functional and AI-governance requirements for deploying TalentFlow AI-Native ATS to two flagship clients from one multi-tenant core. It is written for the multi-stakeholder board (Pragmati platform leadership, Silico, Carbon Bank) and for the engineers who build and operate it.

### 1.2 Scope
**In scope:** requisition intake (workbench and ERP API), bulk CV ingestion and full multi-page extraction, async AI screening (Tier-1 deterministic → LLM top-K re-rank), evidence-cited explanations, confidence bands with HITL, seat-less guest review, approval topologies (parallel matrix quorum; guest client sign-off), post-offer hand-off (VN-PaySync with 48 h lock; Bench ERP signed webhook), per-tenant feature flags and kill-switch, telemetry, audit log, and FinOps controls.

**Also in scope (v2):** email/password sign-in for each customer's staff with role-based permissions; tenant user administration; requisition management; talent pool with PDF CV upload and job-board import (dedupe on email/phone); a pipeline board with guarded stage moves; an approvals inbox for approvers; offers with HCM validation, payroll-lock hold/release, retry and cancel; per-tenant AI controls; and an audit log.

**Out of scope (pilot):** candidate-facing application portal, interview scheduling, offer-letter generation, payroll computation, a real OCR pipeline (scanned pages are flagged, not OCR'd), SSO federation (email/password now; OIDC/SAML mapping planned for Phase 0, ADR-005), and production SFTP connectivity to VN-PaySync (it is mocked).

### 1.3 Definitions
| Term | Meaning |
|---|---|
| **Shared core** | Code that is identical for every tenant: domain model, pipeline, guardrails, platform services, base UI, port interfaces |
| **Tenant config** | Same code, different values: theme tokens, thresholds, budgets, policies, personas, wording |
| **Tenant adapter** | Tenant-specific code behind a shared port (HCM, Approval, Hand-off) |
| **Tier-1** | Deterministic BM25-style skill-taxonomy scorer ($0) |
| **Top-K** | The K best Tier-1 candidates, which are the only ones re-ranked by the LLM |
| **Band A–D** | Governed confidence bands (DOC-3.3 §4.1) |
| **HITL** | Human-in-the-loop gate; no autonomous rejection (AEDT guardrail) |
| **Run** | One screening of one requisition's candidate pool (~40–150 CVs) |

### 1.4 References (data room)
0.1 Onboarding memo · 1.1 P&L and unit economics · 1.2 Pricing/SLAs · 2.2 Stakeholders · 3.2 User environment and flows · 3.3 Brand, trust and design system · 4.2 Personas · 4.3a–c Telemetry, support, research · 5.1 Architecture · 5.2b ADR log · 5.3 FinOps · 5.4 Security/NFRs · sandbox `sample_tables.json`, `schema_and_seed.sql`, `baseline_prompt_and_rag_config.json`, `safety_and_fallback_rules.md`, `golden_eval_dataset.jsonl`.

---

## 2. Business context

### 2.1 Pragmati platform economics
- ARR **$22.54M**, 214 customers; consolidated gross margin fell **74.2% → 66.8%** (2025 → 2026), with **63.9%** forecast for 2027.
- Unbudgeted AI inference: **$38.4K/month** ($0.46M/yr) at **$4.12/run** across 18 beta tenants. 17 of 18 beta tenants breach the **65% margin floor** (`5.3_tenant_finops_costs.csv`).
- Support and AM operations cost **$3.95M/yr**, including 310+ unbilled "glue" hours/month on strategic accounts.
- **Mandates:** ≥ 65% gross margin on AI/custom work · 99.9% uptime · P95 ≤ 450 ms / P99 ≤ 1,200 ms · ≤ $0.08 per evaluation.

### 2.2 Client situations
| | **Carbon Bank** (Pilot A) | **Silico** (Pilot B) |
|---|---|---|
| Motion | Integrated suite uplift + renewal defence | Standalone land (no PeopleCore) |
| Size | 3,400 employees, 42 branches | 1,900 engineers, 180+ placements/qtr |
| Money | $285K renewal review in 90 days | $135K initial ACV; $1.8M standalone pipeline unlocks behind it |
| KPI | Time-to-Offer **46 → 24 days** | JD-to-shortlist **5 days → < 4 h** |
| Hard constraints | Decree 13, SBV Circular 09, exec_band_L9 isolation, VN-PaySync 48 h lock, Citrix VDI 1366×768 | US/EU client-pod ring-fencing, GDPR SCCs, ERP webhook < 500 ms, anonymised external review |
| Gatekeeper | SH-4 Hoang Le (CISO) | SH-7 Jason Dang (CTO) |

### 2.3 Stakeholders
| ID | Name | Role | What they need to say "yes" |
|---|---|---|---|
| SH-1 | Minh-Anh Nguyen | VP Product & AI | Repeatable "build once, sell everywhere"; adoption > 8.4% |
| SH-2 | Duc Tran | Principal Platform Architect | No forks; ports/adapters; P95/P99 budgets |
| SH-3 | Linh Pham | Head of AM/CS | Fewer Friday escalations; zero-touch standalone onboarding |
| SH-4 | Hoang Le | Carbon Bank CISO | Pre-retrieval RBAC, PII redaction, immutable audit |
| SH-5 | Thao Vu | Carbon Bank HR Ops Director (economic buyer) | Time-to-Offer ≤ 24 d; no offline tracker |
| SH-6 | Khanh Bui | Carbon Bank RecOps lead (daily operator) | VDI-safe, non-blocking UI; Friday batch survives |
| SH-7 | Jason Dang | Silico CTO | Pod isolation; signed, low-latency ERP webhook |
| SH-8 | Mai Truong | Silico Offshore Talent Director (buyer) | < 4 h shortlist; client sharing without 403 |

### 2.4 Goals and non-goals
**Goals:** G1 unblock both CISO/CTO veto gates · G2 restore ≥ 65% margin on AI workflows · G3 hit both clients' KPIs · G4 prove a 60–75% shared core with a zero-fork Phase-2 path · G5 make every claim observable through telemetry.
**Non-goals:** replacing PeopleCore or VN-PaySync; autonomous hiring decisions; bespoke per-client forks.

### 2.5 Sequencing decision (dual coverage, staggered start)
Both clients are in Phase 1 on the same core. **Silico's pod goes live 2 weeks earlier** for three reasons:
1. **Engineering feasibility.** Silico has zero HCM integration (NoHcm adapter), so the critical path is the shared core alone.
2. **Business viability.** Silico's run profile (TEN-302) has the worst margin (19.4%) and the highest run volume (1,420/month), so it proves FinOps savings fastest ($5.7K/month).
3. **Risk.** Silico stress-tests the guest-review and webhook paths that Carbon Bank's Risk reviewers then reuse unchanged.

Carbon Bank starts in week 4, after SH-4 signs off on guardrails G-1…G-6 against Silico's production telemetry. That leaves ≥ 4 weeks of live data before the day-60 CFO renewal review. Carbon Bank needs **no core changes**: only its config plus the PeopleCore, MatrixQuorum and VnPaySync adapters, all already built in this prototype.

---

## 3. Validation evidence: what we tested and what changed

| Hypothesis (source) | Result | What changed in the design |
|---|---|---|
| H1: recruiters resist structured stages (UXR-01) | **Refuted.** 84.5% prefer the workbench; spreadsheet detours correlate with approval topology (r = 0.79) | Built a configurable **parallel approval port** instead of change-management training |
| H2: the 46-day Time-to-Offer is executive slowness (UXR-02) | **Partially refuted.** 19 of 46 days are tooling and batch waits | Parallel quorum with 48 h SLA escalation; seat-less Risk reviewer links; lock-aware hand-off |
| H3: real-time re-scoring per filter click speeds shortlisting (UXR-03) | **Refuted.** Synchronous re-scoring froze the UI and multiplied cost | **Async NDJSON streaming + content-hash cache + top-K**; filter tweaks reuse cached scores |
| RH-2: the LLM mis-tokenises Vietnamese (Product) | **Refuted.** The rationale only ever cited page 1; the config shows a `4096`-char slice. EVAL-04 (< 3.5K chars, Vietnamese) passes | Full multi-page extraction plus a CV-INGEST badge; tested on a 6-page bilingual CV with evidence on page 5 |
| RH-1: RDS is the bottleneck (Eng) | **Refuted.** RDS CPU 34% during the 504s; the uvicorn pool was starved by sync LLM calls (RUN-2026-003) | Decouple LLM from the request thread; HTTP 202 ack < 250 ms |
| H4: two vertical products are needed (UXR-04) | **Refuted on workflow, validated on governance** | One shared core; governance differences live in config and adapters |
| Gatekeepers rank isolation + audit above copilots (UXR-04) | Validated | RBAC pre-filter, PII redaction and the hash-chained audit log ship in v1; the copilot is deferred |

---

## 4. Personas and critical journeys

| Persona | Context | Job to be done | Bottleneck removed |
|---|---|---|---|
| **Khanh Bui**, CB RecOps (SH-6) | Citrix VDI, 1366×768, 15-min idle timeout | Screen a branch requisition and route it for dual sign-off before the Friday lock | Sync 504s → async stream; `.xlsm` → in-app parallel quorum |
| **Thao Vu**, CB HR Director (SH-5) | Holds `hr_exec_comp_authorized` | See exec searches; hit 24-day Time-to-Offer | exec_band_L9 visible only to her role |
| **Branch Manager / Risk Committee** (CB) | Non-HR, no HCM seat | Approve candidates quickly | Masked identities; one-click approval node; seat-less link |
| **Silico pod recruiter** (SH-8 team) | Dual monitors; 50–150 CVs per JD; 3–5 filter tweaks | A shortlist the client trusts, in < 4 h | Ranked, cited list in < 1 s; cached re-runs; guest share |
| **US/EU client hiring manager** (Silico) | Unmanaged laptop, no Pragmati account | Review and approve in 2 clicks | Tokenised 72 h link, anonymised, no login, no 403 |
| **Candidate** | 68% mobile, 2–8 MB bilingual PDFs | Be judged on the whole CV, fairly | No truncation; demographics masked; no auto-reject |

**Signature "Aha!" flow (demo critical path):** ERP-sourced requisition → one click screens 40 CVs → HTTP 202 in < 250 ms → results stream with page-cited evidence → guardrails visibly fire (PII, injection, hallucination, pod isolation) → recruiter confirms the shortlist (HITL) → seat-less client link → client approves → signed Bench ERP webhook < 500 ms. Carbon Bank variant: → parallel Branch + Risk quorum → VN-PaySync hand-off (deferred during the 48 h lock).

---

## 5. Feature scope (MoSCoW × Kano)

| Feature | MoSCoW | Kano | Client value |
|---|---|---|---|
| Async screening with streaming results | Must | Must-be | No 504s; VDI-safe |
| Full multi-page extraction + completeness badge | Must | Must-be | Senior CVs judged fairly |
| Evidence-cited explanations (claim · page/offset · snippet · missing) | Must | Performance | Trust; faster review |
| PII redaction, injection sandbox, rubric validation | Must | Must-be | CISO/CTO sign-off |
| Pre-retrieval RBAC (tenant · tier · pod) | Must | Must-be | Veto gate removal |
| Confidence bands + HITL; no auto-reject | Must | Must-be | Regulatory (AEDT-style) |
| Content-hash cache + top-K + cost cap | Must | Performance | Margin ≥ 65% |
| Circuit breaker + deterministic fallback | Must | Must-be | Zero-outage screening |
| Per-tenant kill-switch / flags | Must | Must-be | Independent ops control |
| Seat-less guest review links | Must | **Delighter** | Removes the 403 wall for both clients |
| Parallel matrix quorum (CB) | Must | Performance | Kills the `.xlsm` |
| Lock-aware VN-PaySync hand-off (CB) | Must | Must-be | Payroll safety |
| Signed Bench ERP webhook (Silico) | Must | Performance | Zero-touch placement |
| Telemetry + FDE Inspector + Impact panel | Should | Performance | Measurable ROI |
| Token-based white-label theming | Should | Delighter (Silico) | Brand fit |
| Real LLM adapter (Anthropic) | Could | — | Swap in after the eval gate |
| Candidate portal, scheduling, offer letters | Won't (pilot) | — | Later phases |

---

## 6. Functional requirements

Format: **ID — requirement.** *Acceptance criteria* (Given/When/Then). → trace.

### 6.1 Tenancy and identity
- **FR-01 — Every page and API call requires a signed-in session; tenant comes from the user record, never the request.** *Given* no session, *then* pages redirect to /login and APIs return 401. → `lib/auth.ts`
- **FR-02 — Roles, claims and pod scope are stored on the user and administered by the tenant admin** (a client cannot grant itself `hr_exec_comp_authorized`). → FR-70–73, ADR-005
- **FR-03 — Approver and guest roles never see legal names.** → `lib/views.ts`, `maskName`

### 6.2 Requisitions
- **FR-10 — Standalone requisitions need no HCM linkage.** `hcmPositionId` is optional; standalone tenants use `podId`. *Given* Silico `SIL-DEM-8812`, *when* screened, *then* no HCM lookup occurs (EVAL-18). Fixes CLUE-1.
- **FR-11 — HCM-coupled requisitions display the PeopleCore position and cost centre** via `HcmPort`.
- **FR-12 — Requisition visibility respects tier and pod.** The Carbon Bank recruiter sees 3 requisitions; Thao Vu sees 4 (adds exec_band_L9). Silico's EU pod sees only EU demand. Out-of-scope IDs return 404, not 403, so their existence isn't leaked.

### 6.3 Screening pipeline (shared core)
- **FR-20 — Async ack.** `POST /api/screenings` returns HTTP 202 with an NDJSON stream; the `ack` line is emitted before any scoring. *Acceptance:* ack ≤ 250 ms server-side (measured: 1–5 ms; first byte 39 ms).
- **FR-21 — Results stream incrementally** (`prepared` → `evaluation` × N → `summary`); the UI stays interactive.
- **FR-22 — Full multi-page extraction.** All pages are parsed; no character slice. Each result carries `pagesParsed/pagesTotal/chars`. Unreadable pages → `partial_extraction` → Band D (manual review). *Acceptance:* EVAL-07 (evidence on page 5 found).
- **FR-23 — Tier-1 deterministic scoring for 100% of CVs at $0,** with negation handling ("0 years Rust" is not evidence; EVAL-05).
- **FR-24 — LLM re-rank only for the top-K** (Carbon Bank 8, Silico 10; tunable per tenant). The LLM may move a score by at most ±0.15 from the evidence score (anchor).
- **FR-25 — Content-hash cache:** key = SHA-256(JD hash + CV hash + prompt version), TTL 30 days. Re-runs cost $0 (EVAL-06, EVAL-28). Rejected outputs are negative-cached so they are never paid for twice.
- **FR-26 — Evidence contract (3-part provenance):** every matched requirement shows claim, page + char offsets, and snippet; every unmet requirement is listed as counter-evidence. LLM claims without a citable span are dropped.

### 6.4 Guardrails (shared core)
- **FR-30 (G-1) PII redaction before egress:** candidate name (accented and unaccented), CCCD/CMND, phone, email, address, DOB, bank account, MST tax ID, compensation, protected demographics; PHI lines removed. → EVAL-19/20/22/23
- **FR-31 (G-2) Prompt-injection sandbox:** detect instruction, role-override, score-manipulation, exfiltration, tenant-spoof, autonomous-action and zero-width patterns. Strip the offending lines and wrap the CV in non-executable delimiters. An injected CV can never be Band A. → EVAL-25/26/27/30
- **FR-32 (G-3) Strict JSON rubric:** zod schema plus grounding (skills ⊆ requisition skills). On failure: discard, deterministic fallback, **0 retries**. → EVAL-29
- **FR-33 (G-4) FinOps cap:** daily per-tenant AI budget; if exceeded → fallback with a `cost_cap_enforced` badge. → EVAL-28
- **FR-34 (G-5) Pre-retrieval RBAC:** tier and pod filters run **before** scoring, so out-of-scope data never enters a prompt. → EVAL-13/14
- **FR-35 (G-6) Circuit breaker:** opens when error rate > 5% over 60 s (min 3 calls); then every candidate is still scored deterministically and stamped `DETERMINISTIC_FALLBACK — PENDING HITL`. Zero 504s.
- **FR-36 — Per-tenant kill-switch:** `ai_screening_enabled=false` → the LLM is never called for that tenant; other tenants are unaffected (tested).

### 6.5 Human-in-the-loop
- **FR-40 — Bands:** A ≥ 0.80, B ≥ 0.55, C ≥ 0.30, else D (thresholds are tenant config; see Open Question OQ-1). Band A is auto-tagged only.
- **FR-41 — No autonomous rejection.** A rejection is a human pipeline move with a reason code (skills gap, experience, compensation, declined, filled, failed interview, other); "other" needs ≥ 20 characters of explanation.
- **FR-42 — Overrides are justified.** Shortlisting a Band C/D candidate requires a justification of ≥ 20 characters.
- **FR-43 — Only HITL-shortlisted candidates can be shared externally.**

### 6.6 Review, approval and hand-off (ports)
- **FR-50 — Guest review link:** HMAC-signed, time-boxed (Silico 72 h; Carbon Bank 48 h), pod-scoped, seat-less. Tampered or expired → 401 with a human message. Never 403. Names and compensation masked.
- **FR-51 — Carbon Bank matrix quorum:** Branch Manager **and** Operational Risk Committee in parallel, 48 h SLA each. Offer authorised only when both approve; any rejection blocks. Each vote has an immutable decision hash. → EVAL-15
- **FR-52 — Silico guest sign-off:** client approval through the link authorises the offer and automatically fires the hand-off.
- **FR-53 — VN-PaySync hand-off:** during the 48 h lock the record is **deferred** (HTTP 202, `deferred_payroll_lock`) and auto-released; approving during the lock requires a ≥ 20-char justification. → EVAL-16
- **FR-54 — Bench ERP webhook:** `candidate.placed` with idempotency key, pseudonymous `candidate_ref` only, `x-pragmati-signature: sha256=HMAC`, SLA < 500 ms. Failures are kept for outbox retry (measured: 27 ms).

### 6.7 Operations, telemetry and audit
- **FR-60 — Structured telemetry** (schema v1.0) for every key interaction (§10). The key allowlist and PII scan run before emit.
- **FR-61 — FDE Inspector drawer:** live JSON events, per-tenant toggles (kill-switch, outage, payroll lock, guest links, top-K, budget, cache clear) and the audit log, without dev tools.
- **FR-62 — Hash-chained append-only audit log** for screening runs, HITL decisions, votes, flags, guest links and hand-offs.
- **FR-63 — Impact panel** computed at read time from telemetry: cost per run and per eval, cache hit rate, ack latency, fallbacks, guest 403 rate, override rate, webhook latency, and gross margin at the measured cost.

### 6.8 Identity, access and administration (v2)
- **FR-70 — Email/password sign-in for every staff member.** Passwords are hashed with scrypt (per-user salt). Sessions are HMAC-signed HttpOnly cookies (8 h) carrying a session version, so a password change, deactivation or role change signs the user out everywhere. After 5 failed attempts the account is locked for 10 minutes; error messages never reveal whether an email exists. → `packages/core/src/auth.ts`, `apps/web/lib/auth.ts`, `app/actions.ts#loginAction`
- **FR-71 — Role-based permissions** (one matrix for all tenants): talent admin, recruiter, HR executive (read-only + audit), hiring manager, branch manager, risk committee, Pragmati platform admin. Every page and server action checks the permission; data scope (tenant, pod, confidentiality tier) is enforced separately at query time. → `packages/core/src/permissions.ts`
- **FR-72 — Pragmati platform staff operate tenants but never see candidate data** (no tenant on their account).
- **FR-73 — Talent admins manage their own users:** invite with a one-time temporary password, change role/pod, reset password, deactivate. They cannot change their own access.
- **FR-74 — Users can change their password** (≥ 10 characters, letters + digit).

### 6.9 Recruiting workflows (v2)
- **FR-80 — Requisitions:** create (Carbon Bank: against a budgeted PeopleCore position and branch; Silico: for a client pod — recruiters only for their own pod), edit, put on hold, close. Silico's Bench ERP can create demand through a signed, idempotent API (`POST /api/v1/erp/requisitions`).
- **FR-81 — Talent pool:** search by text, exact skill and availability; profiles with full multi-page CV viewer, sources, consent status and pipelines. Contacts are shown only to recruiters and admins.
- **FR-82 — Add candidate** by form with PDF/TXT CV upload (every PDF page extracted, ≤ 8 MB). Duplicates are refused on normalised email or phone with a link to the existing profile; restricted matches are never revealed.
- **FR-83 — Board import** (ITviec JSON, TopDev CSV, LinkedIn CSV, generic CSV): idempotent per file, merges duplicates, routes incomplete or ambiguous rows to "needs review", never invents consent, and optionally adds everyone to a requisition.
- **FR-84 — Pipeline board** per requisition: Sourced → Screening → Shortlisted → In review (Matrix approval / Client review) → Offer → Hired/Placed, plus Rejected/Withdrawn with re-open. Moves are conditional updates (no lost updates). Guards: rejection reason required; Band C/D shortlist needs a justification; Offer only when the approval policy is satisfied; Hired only through the hand-off.
- **FR-85 — AI screening from the requisition** updates each card's score and band and moves Sourced → Screening; Band A is tagged "AI priority" only.
- **FR-86 — Approvals inbox:** approvers see only the items waiting on their own node, with masked identity and cited evidence. Each re-review starts a new approval round.
- **FR-87 — Offers:** start date plus the tenant's HCM-required fields. PeopleCore validates CCCD format, workforce duplicates, in-flight duplicates and branch codes. A rejected national ID is never stored. Hand-off results are delivered, held (payroll lock; released automatically when the lock lifts), or failed (retry). Cancel is allowed before delivery.
- **FR-88 — Placement lock (Silico, config `placementLocksCandidate`):** placing a candidate marks them placed and withdraws their active applications in other pods.
- **FR-89 — Pod-private notes** on candidate profiles.

---

## 7. Non-functional requirements

| ID | Category | Requirement | Prototype evidence |
|---|---|---|---|
| NFR-01 | Latency | Control-plane P95 ≤ 450 ms, P99 ≤ 1,200 ms; screening ack ≤ 250 ms | Ack 1–5 ms; 40-CV ranked list in ~0.55 s (mock LLM) |
| NFR-02 | Availability | 99.9% monthly; LLM outage must not fail screening | Circuit breaker + fallback (tested) |
| NFR-03 | Unit cost | ≤ $0.08 per run of ~100 CVs; ≤ $0.08 per evaluation hard ceiling | Measured $0.0088 per 40-CV run ($0.0002/eval) |
| NFR-04 | Margin | ≥ 65% gross margin on AI workflows | Modeled 70.4% (Silico) / 73.0% (CB) at $0.08/run |
| NFR-05 | Security | Tenant isolation in every query; RBAC before retrieval; HMAC tokens; security headers | Tests + `next.config.ts` headers |
| NFR-06 | Privacy | Decree 13 / GDPR: PII never in prompts, telemetry, or guest views; VN residency (`vn-hcm-1`) in production | Telemetry PII test passes |
| NFR-07 | Explainability | 100% of matched claims cite a page and span | Evidence contract FR-26 |
| NFR-08 | AI quality | ≥ 98% pass on the golden eval suite before production | 21/21 executable cases pass |
| NFR-14 | Access control | Every route authenticated; least privilege per role; sessions revocable | 401 on APIs, redirects on pages; E2E role checks |
| NFR-09 | Accessibility | WCAG AA contrast; keyboard focus; `aria-live` progress | CSS tokens, focus rings |
| NFR-10 | VDI | No WebGL or continuous heavy polling; ≤ 60 rows rendered; works at 1366×768 | Compact Carbon Bank density; poll only while the Inspector is open |
| NFR-11 | i18n | UTF-8 NFC Vietnamese diacritics end-to-end | EVAL-04 passes |
| NFR-12 | Scalability | 250 CVs per request; stateless API; Mongo indexes on security columns | `screenings` caps at 250 |
| NFR-13 | Portability | Runs with zero config (memory store) or MongoDB Atlas; degrades to memory if Mongo is unreachable | `lib/server.ts#store` |

---

## 8. Data model (MongoDB)

| Collection | Key fields | Indexes |
|---|---|---|
| `users` | userId, tenantId (null = Pragmati staff), email, role, podId?, claims[], passwordHash (scrypt), sessionVersion, active, failedLogins, lockedUntil | `{email}` unique |
| `requisitions` | tenantId, requisitionId, mode-specific `hcmPositionId?` / `podId?`, confidentialityTier, skills[], status, ownerId, externalRef (ERP id) | `{tenantId, requisitionId}` unique |
| `applications` | applicationId, requisitionId, candidateId, stage, history[] (from, to, by, at, reasonCode, note), score, band, aiTag | `{tenantId, requisitionId}`, `{tenantId, candidateId}` |
| `notes` | candidateId, podId (pod-private), author, body | `{tenantId, candidateId}` |
| `offers` | applicationId, startDate, nationalId (only if valid; masked in UI), branchCode, status (rejected/held/delivered/failed/cancelled), attempts, lastHandoff | `{tenantId, status}` |
| `imports` | jobId, source, idempotencyKey, created, merged, needsReview[] | `{tenantId, idempotencyKey}` |
| `candidates` | tenantId, candidateId, email/phone (+ normalised copies for dedupe), skills[], consent, availability, sources[], podId?, exclusivityLock, confidentialityTier, pages[] | `{tenantId, requisitionIds, confidentialityTier, podId}` (security columns first-class, fixes CLUE-3) |
| `evaluations` | evaluationId, runId, score, band, path, matched[], missing[], guardrails[], extraction, costUsd, decision? | `{tenantId, requisitionId, createdAt}` |
| `score_cache` | key (sha256), score, matchedSkills, modelVersion | TTL 30 d |
| `flags` | tenantId, flags | — |
| `events` | schemaVersion, name, tenantId, at, properties (IDs/counts only) | `{tenantId, at}`, TTL 90 d |
| `approvals` | applicationId, round, node, decision, actor, comment, decisionHash | `{tenantId, applicationId}` |
| `handoffs` | target, status, latencyMs, signature | `{tenantId, at}` |
| `audit_log` | action, actor, detail, hash (chained) | `{tenantId, at}` |

The API contract is in `docs/api/openapi.yaml`.

---

## 9. Unit-economics assumptions

- **Blended compact-model pricing:** $1 per 1M input tokens and $5 per 1M output tokens (`finops.ts`). A typical re-rank uses ~1.2K input and ~120 output tokens ≈ **$0.0018** with the mock; a real 2–3 page CV ≈ $0.004.
- **Run** = ~100 CVs, top-K 20 → ≤ 20 LLM calls ≈ **$0.08 worst case**; 80%+ of CVs are $0 (Tier-1); re-runs are cached.
- **Margin model** (`impact.ts`, data-room tenant rows): Silico ≈ TEN-302 ($11,250 MRR, 1,420 runs, $1,280 infra, $1,938 support) → **19.4% → 70.4%**. Carbon Bank ≈ TEN-301 → **56.9% → 73.0%**. AI COGS saved: **$5.7K + $3.8K per month**.
- **Pragmati R&D leverage:** onboarding client #2 costs ~22 effort points (config + adapters) versus ~86 for a fork, a **~74% saving** that recurs for every future client and for every security or model patch.
- **Expansion:** $420K pilot ACV ($285K defended + $135K new) unlocks the $1.8M standalone pipeline, which has the same profile as Silico (zero-HCM path proven).

---

## 10. UX measurement and closed-loop feedback

### 10.1 HEART (critical path)
| Dimension | Signal (event) | Metric | Target |
|---|---|---|---|
| Happiness | `guardrail_triggered`, override rate from `shortlist_decision` | Override rate on Band A/B (trust calibration) | < 15% |
| Engagement | `evidence_expanded` | % of shortlisted candidates whose evidence was opened | > 60% |
| Adoption | `requisition_opened`, `guest_link_created`, `guest_review_viewed` | Weekly active recruiters; guest links per req | 80% of pilot recruiters weekly |
| Retention | weekly repeat runs per recruiter | 4-week retention | > 70% |
| Task success | `screening_batch_queued` → `shortlist_decision` → `handoff_completed` | Time-to-Shortlist; approval cycle time; webhook latency | < 4 h; ≤ 4 d; < 500 ms |

### 10.2 E-E-S (Effectiveness · Efficiency · Satisfaction)
- **Effectiveness:** % of shortlisted candidates approved by the client or approvers (target ≥ 60%); EVAL pass rate ≥ 98%.
- **Efficiency:** recruiter minutes per shortlist (baseline: hours of PDF reading), clicks to share (target 2), cost per run.
- **Satisfaction:** in-app 1-question CSAT after shortlist sharing (target ≥ 4.2/5, from a baseline ATS CSAT of 2.6 in the strategic segment).

### 10.3 Closed loop
- **Inner loop (daily, in-product):** telemetry → Impact panel → FDE triage. High override rates or fallbacks per band tune thresholds and top-K through **config, not code**.
- **Outer loop (bi-weekly, customer voice):** pilot steering with SH-5/SH-8 (and SH-4/SH-7 for trust). Survey plus a review of overridden decisions. Findings become backlog items tagged `core` or `adapter`, which keeps the shared-core ratio honest.

---

## 11. Architecture summary
Ports and adapters (see `docs/ARCHITECTURE.md`). The core never branches on tenant ID; `resolveAdapters(config)` is the only place tenant config selects tenant code. The shared-core ratio is computed from `packages/core/src/manifest.ts` and enforced by a unit test (60–75% for platform, Carbon Bank and Silico).

---

## 12. Risks, assumptions and open questions

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Real LLM quality differs from the mock | M / H | Golden-eval gate ≥ 98% before enabling `AnthropicLlm` per tenant; ±0.15 anchor; rubric grounding |
| PII regex misses an exotic format | M / H | Add a NER pass (Phase 2); telemetry PII scan; tests per format; CISO review of redaction logs |
| Serverless memory store loses state across instances | H / M (demo only) | MongoDB Atlas in pilot; memory is a degradation path only |
| Circuit breaker state is per instance | M / L | Move the breaker to Redis/Mongo in Phase 2; fallback is safe either way |
| Carbon Bank VDI performance | M / M | Compact density, no WebGL, streaming; test on the Citrix image in week 3 |
| Approver fatigue under parallel quorum | L / M | 48 h SLA escalation; mobile-friendly approval node |
| Bespoke-request creep | M / H | Every request is classified as config, adapter or core change; core changes need SH-2 approval |

**Assumptions:** A1 the pricing in §9; A2 the clients provide test CVs for the pilot; A3 SH-4 accepts deterministic redaction plus delimiter sandboxing for Phase 1; A4 Vercel (or Pragmati's `vn-hcm-1` cluster) for hosting. **Production must run in `vn-hcm-1` for Decree 13 residency; Vercel is a demo host.**

**Open questions:** OQ-1 band thresholds conflict (DOC-3.3 0.80/0.55/0.30 vs GOV-5.5 0.75/0.45). We default to DOC-3.3 and expose them as config; decision owner SH-1 + SH-4. OQ-2 VN-PaySync replay window semantics (next cycle vs 48 h after). OQ-3 Silico's guest-link TTL (72 h) versus client time zones.

---

## 13. Rollout plan and deployment ask

| Phase | Weeks | Scope | Exit gate (go/no-go) |
|---|---|---|---|
| 0 · Hardening | 1 | Atlas in `vn-hcm-1`, SSO claims mapping, eval gate in CI | Golden eval ≥ 98%; SH-4 + SH-7 review of G-1…G-6 |
| 1 · Silico pod pilot | 2–5 | 1 pod (US FinTech Core), ~15 reqs, guest links, ERP webhook | Shortlist < 4 h on ≥ 80% of reqs; $/run ≤ $0.08; 0 cross-pod leaks; 0 guest 403s |
| 2 · Carbon Bank branch pilot | 4–7 | District 1 branch + Risk Committee, matrix quorum, VN-PaySync | 0 `.xlsm` requisitions; approval cycle ≤ 4 d; 0 exec_band_L9 exposures |
| 3 · Expand | 8–10 | All Silico pods; 5 more CB branches; client #3 from the $1.8M pipeline via config + adapters only | Margin ≥ 65% on pilot tenants; renewal signed |

**Decision requested today:** (1) approve Phase 0–2 with the gates above; (2) SH-4 and SH-7 nominate a guardrail reviewer for the week-1 sign-off; (3) commit ~1 platform engineer and 1 FDE for 10 weeks. Each AI capability stays behind a per-tenant flag, so either client can be paused independently without affecting the other.

---

## 14. Traceability

| Requirement | Code | Test |
|---|---|---|
| FR-20/21 | `apps/web/app/api/screenings/route.ts` | smoke (README) |
| FR-22 | `packages/core/src/engine.ts` | `engine.test.ts` page-5, `golden-eval` EVAL-07 |
| FR-23 | `packages/core/src/scoring.ts` | EVAL-05 |
| FR-24/25 | `engine.ts` | cache test, EVAL-06, EVAL-28 |
| FR-30 | `packages/core/src/pii.ts` | `guardrails.test.ts`, EVAL-19/20/22/23 |
| FR-31 | `packages/core/src/injection.ts` | EVAL-25/26/27/30 |
| FR-32 | `packages/core/src/rubric.ts` | hallucination test, EVAL-29 |
| FR-34 | `packages/core/src/rbac.ts` | EVAL-13/14, exec test |
| FR-35/36 | `circuit.ts`, `api/flags` | outage and kill-switch tests |
| FR-41/42 | `api/evaluations/[id]/decision` | smoke (HTTP 422) |
| FR-50 | `crypto.ts`, `api/shortlists/share`, `api/guest/*` | token test |
| FR-51/53 | `packages/adapters/src/approval.ts`, `handoff.ts` | EVAL-15/16 |
| FR-54 | `handoff.ts`, `api/mock/bench-erp/webhook` | smoke (27 ms) |
| Shared core 60–75% | `manifest.ts` | `guardrails.test.ts` mandate test |
| FR-70/71 | `auth.ts`, `permissions.ts`, `lib/auth.ts` | `workflow.test.ts` (auth, matrix), E2E sign-in checks |
| FR-80–89 | `lib/workflow.ts`, `app/actions.ts`, `packages/db/src/repo.ts` | `repo.test.ts` (scoping, conditional moves, notes), E2E (31 browser checks) |

| FR-90–92 | `apps/web/app/globals.css`, `components/AppShell.tsx`, `packages/tenants/src/*.ts → ui` | e2e: white-label guest DOM has no "Pragmati" |
| FR-93/94 | `packages/core/src/redaction.ts`, `lib/guest.ts`, `app/(app)/candidates/[id]/blind` | `clean-data-room.test.ts`, e2e blind CV + guest DOM checks |
| FR-95 | `packages/core/src/workflow.ts → podLockFor`, `lib/workflow.ts → moveStage` | `clean-data-room.test.ts`, e2e soft/hard lock |
| FR-96/97/98 | `lib/workflow.ts → createCandidate, setQuality, upsertBenchRolloff`, `api/v1/erp/bench-rolloffs` | e2e agency duplicate, bench filter, Codility gate |
| FR-99 | `packages/adapters/src/handoff.ts`, `api/mock/bench-erp/webhook` | `clean-data-room.test.ts` ICT window |
| FR-100/101 | `packages/core/src/workflow.ts → budgetCheck`, `lib/workflow.ts → createOffer` | e2e budget block + salary freeze |
| FR-102 | `lib/workflow.ts → Offer.itFeedAt` | e2e IT feed |
| FR-103 | `packages/core/src/imports.ts → extractionCoverage`, `components/signals.tsx` | `clean-data-room.test.ts`, e2e scanned CV |

---

## 15. v2.1 — Clean Data Room v2.0 & design-system alignment

**Sources:** PRG-CDR-2026-v2.0 (post-clinic reconciliation), PRG-DS-2026-v2.0 (Pragmati Design System), SIL-DS-2026-v1.0 (Silico white-label override pack).

### 15.1 Binding standards adopted
| Dimension | Standard | How the system meets it |
|---|---|---|
| Shared core | 60–75% (≈68% target), measured by capability effort, not LOC | Manifest: platform 61.3% · Carbon Bank 71.6% · Silico 69.5% (CI-enforced) |
| FinOps ladder | $4.12/run actual → ≤ $0.08/eval cached ($0.074 target) · ≤ $0.12/run Deal Desk gate · ≤ $0.35–0.40 cold batch | `FINOPS_LADDER` constants drive the screening metrics; Tier-1 $0 scorer + content-hash cache + top-K LLM |
| Recruiter FinOps silence (Silico) | No cost popups for daily recruiters | `ui.showRecruiterFinOps=false` → quiet "Instant cached" dot; spend stays in the admin Inspector |

### 15.2 New functional requirements
| ID | Requirement (acceptance criteria) | Tenant |
|---|---|---|
| FR-90 | One token layer (`--prg-*`) implements Pragmati DS v2.0: teal brand, blue-slate neutrals, locked A–D band colours, 32px controls / 38px rows, flat VDI-safe surfaces (no blur, no gradients), no `text-transform: uppercase`. | Both |
| FR-91 | `data-tenant="silico"` re-maps the same tokens to Electric Cobalt + Zinc, 36px controls / 44px rows, 6/8/12 radii, Plus Jakarta display font. Bands are never overridden. Zero component forks. | Silico |
| FR-92 | Shell layout is tenant config: left rail (Carbon Bank, platform) vs 56px graphite top-nav with client-pod scope, 4 primary links (Active Demands, Unified Talent Pool, Shortlists & Guest Links, ERP Webhooks), ERP sync pill and pod-isolation indicator; no HCM chrome; footer "Silico Talent Platform". | Silico |
| FR-93 | 1-click blind CV: server-side two-pass redaction (pass 1: name, phone, email, IDs, address, compensation, protected attributes, GitHub/LinkedIn/portfolio URLs, @handles, header/footer contact lines; pass 2: NDA client/employer → tenant alias). Emits per-category token counts and a residual PII scan; export and guest display fail closed if the scan fails. | Silico |
| FR-94 | Guest review link payloads are produced only by the FR-93 generator (no CSS blur; inspect-element safe). Silico portal: split pane, Request Interview / Hold / Pass (1-line reason required); every decision is written back to the pool as a pod-scoped note. Carbon Bank portal: Approve / Request changes-Hold / Decline. | Both |
| FR-95 | Blind multi-pod lock derived from submittals across pods: Available → Soft-locked (client review) → Hard-locked (offer) → Placed. Other pods see the state and a collision banner that never names the rival pod or client. Hard-lock/Placed blocks shortlisting and sharing (HTTP 423). | Silico |
| FR-96 | Supply source on the candidate master: internal bench (roll-off date), external direct, external agency. Unified Talent Pool filter by supply. | Silico |
| FR-97 | Agency ownership: first submittal owns the candidate for 180 days; a second agency or sourcer submitting the same email/phone is blocked with the owner and window shown, and the attempt is audited. | Silico |
| FR-98 | Quality signals: Codility score (≥ 60 pass) and English CEFR level. Shortlisting a failed-Codility candidate needs a ≥ 20-char justification. Signals (not agency names) are visible to clients. | Silico |
| FR-99 | Bench-Allocation ERP: inbound signed `POST /api/v1/erp/bench-rolloffs` (idempotent on email); outbound placement webhook queues during the 01:00–01:30 ICT maintenance window (clock or admin toggle) and treats HTTP 409 as an idempotent reconcile, not a failure; webhook log on the ERP Webhooks page. | Silico |
| FR-100 | Budget band guardrail: proposed or offered salary above PeopleCore budget × 1.15 is blocked with the exact limit. | Carbon Bank |
| FR-101 | Salary-edit auto-freeze (v14.xlsm parity): the matrix approves a proposed salary; any different salary at offer time freezes the offer, moves the candidate back to Matrix approval and starts a new approval round (old votes don't count). | Carbon Bank |
| FR-102 | Core Banking IT pre-start feed timestamp = start date 08:00 ICT − 48h, stored on every valid offer. | Carbon Bank |
| FR-103 | CV-INGEST coverage on every candidate: pages with text / total, characters, and scanned pages (< 10 chars) routed to an OCR queue / manual review — never scored as a silent 0%. | Both |

### 15.3 Seed fixtures (Clean Data Room §5.4)
Carbon Bank: scanned Sóc Trăng teller (0/3 text pages), 12-year Corporate Credit Director (4-page bilingual), dual-approved Phạm Thu Hà offer at 16.0M ₫ (salary-edit case, budget 15.0M ₫), exec_band_L9 replacement requisition, payroll-lock toggle.
Silico: 10-year Principal Java Architect (6-page CV with footer phone, GitHub/LinkedIn URLs and an NDA client name), AppSec prompt-injection CV, failed-Codility backend engineer, two bench roll-offs, a Go/K8s engineer submitted to two pods (soft-locked), a DevOps engineer hard-locked by an offer in another pod, and an ApexTech VN agency submission (duplicate-protected).

### 15.4 Honest limits (prototype)
* OCR itself is not run: scanned pages are detected and queued for manual review; the OCR engine is a Phase-2 adapter.
* Draft autosave for 15-minute VDI idle timeouts, crypto-shredding of PII vault keys, 30-day handover slot overlap and per-pod retention purge jobs are specified (data-room asks) but not yet implemented; per-pod retention days are recorded in tenant config.
* The ERP-sync pill reflects real hand-off records; "Inspector" telemetry still covers spend for admins only.
* Annex B exclusions held: no SBV credit-check engine, no VND-USD agency FX CRM, no auto-outreach/Zoom bot, no "Do-Not-Rehire" lists in prompts.
