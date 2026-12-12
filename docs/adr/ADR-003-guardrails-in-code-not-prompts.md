# ADR-003 — Guardrails enforced in code, never by prompt

**Status:** Accepted · **Driver:** SH-4 / SH-7 veto (CLUE-3)

## Context
The baseline system prompt asked the model to "please try not to mention exact executive salary numbers". Vector metadata lived in unindexed JSONB without RLS, and AUD-90041 recorded a branch manager retrieving a VP Treasury salary (VND 420M/month).

## Decision
Deterministic controls around the model, in this order:
1. **Pre-retrieval RBAC** (tenant → tier → pod) as first-class indexed fields and code filters.
2. **PII redaction** (regex; NER in Phase 2), including the candidate's own name and protected demographics; PHI lines dropped.
3. **Injection sandbox:** line-level detection and stripping, then non-executable delimiters. Injected CVs are capped at Band B.
4. **Output validation:** strict zod schema plus skill grounding. Ungrounded claims are dropped; on failure we fall back with 0 retries.
5. **Governed bands + HITL:** no autonomous rejection; reasons are required.
6. **Cost cap, circuit breaker, per-tenant kill-switch.**

## Consequences
+ Every control is unit-tested and visible in the UI as a chip and in telemetry. + Works with any model vendor. − Regex PII has recall limits, mitigated by NER in Phase 2 and CISO log review.
