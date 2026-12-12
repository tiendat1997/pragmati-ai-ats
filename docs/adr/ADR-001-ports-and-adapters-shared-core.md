# ADR-001 — Ports & adapters with a manifest-enforced 60–75% shared core

**Status:** Accepted · **Deciders:** FDE, SH-2 Duc Tran · **Date:** 2026-12-12

## Context
Carbon Bank (HCM-coupled, regulated) and Silico (standalone, no PeopleCore) look like two products. The legacy schema (ADR-2022-014) hard-coupled ATS requisitions to HCM tables (`NOT NULL` FKs), and AMs patched Silico with 1,900 dummy HCM rows (CLUE-1). UXR-04 refuted the "two vertical products" hypothesis: the core workflow is identical; only governance, integration and branding differ.

## Decision
- A hexagonal core (`packages/core`) holds the domain model, pipeline, guardrails and platform services.
- Four ports (`LlmPort`, `HcmPort`, `ApprovalPort`, `HandoffPort`) carry every client-specific behaviour; adapters live in `packages/adapters`.
- Values-only tenant config lives in `packages/tenants`.
- A capability manifest with effort weights is the single source of truth for the shared-core ratio, and a unit test enforces 60–75% per tenant and for the platform.

## Options considered
| Option | Pros | Cons |
|---|---|---|
| Fork per client | Fast first demo | 2× maintenance, divergent guardrails, CISO re-review per fork; kills margin |
| Single code path with `if tenant ===` | Simple | Hidden coupling; every new client edits the core |
| **Ports & adapters + config (chosen)** | Client #2 ≈ 17 pts vs 61; guardrails inherited; testable | Requires port discipline and reviews |

## Consequences
+ Onboarding client #3 means a config file plus, at most, a new adapter. + One patch fixes all tenants. − Engineers must justify any core change (SH-2 approval).
