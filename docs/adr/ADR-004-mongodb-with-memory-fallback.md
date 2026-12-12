# ADR-004 — Build vs Buy: MongoDB Atlas + in-memory degradation store

**Status:** Accepted

## Context
The prototype must run live on a hosted URL with zero local setup, persist screening state across serverless invocations, and never break in front of the jury.

## Decision
- **Buy:** MongoDB Atlas (managed, regional, TTL indexes for the cache and events, a document model that fits evaluations with nested evidence).
- **Build (small):** a `Store` port with `MongoStore` and `MemoryStore`. If `MONGODB_URI` is missing, or Mongo is unreachable at boot, the app degrades to the seeded memory store and keeps working.
- Security columns (`tenantId`, `confidentialityTier`, `podId`) are top-level, indexed fields, never buried in a metadata blob.

## Build vs Buy summary
| Component | Decision | Why |
|---|---|---|
| Database | Buy (Atlas) | Managed HA, TTL, regional; no DBA in pilot |
| LLM | Buy (Anthropic via port) | Swap vendors without touching the core |
| Guardrails | Build | Differentiating, must be auditable, cheap |
| Queue (>250 CVs) | Buy later (managed Redis/SQS) | Not needed for pilot volumes |
| Identity | Buy later (client IdP via OIDC/SAML) | Carbon Bank requires its own IdP |
| Vector search | Defer | Tier-1 + LLM top-K meets quality on the eval set; revisit with pgvector/Atlas Vector + RBAC pre-filter |

## Consequences
+ Zero-config demo, production-grade persistence when configured. − Two store implementations must stay behaviourally identical (covered by the same seed and tests).
