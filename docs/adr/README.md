# Architecture Decision Records

| ADR | Decision | Status |
|---|---|---|
| [ADR-001](ADR-001-ports-and-adapters-shared-core.md) | Ports & adapters with a manifest-enforced 60–75% shared core | Accepted |
| [ADR-002](ADR-002-async-streaming-tiered-screening.md) | Async NDJSON streaming + Tier-1 deterministic + LLM top-K re-rank | Accepted |
| [ADR-003](ADR-003-guardrails-in-code-not-prompts.md) | Guardrails enforced in code before/after the model, never by prompt | Accepted |
| [ADR-004](ADR-004-mongodb-with-memory-fallback.md) | Build vs Buy: MongoDB Atlas (buy) + in-memory degradation store | Accepted |
| [ADR-005](ADR-005-seatless-guest-tokens-and-identity.md) | Seat-less HMAC guest tokens; server-resolved identity stub until SSO | Accepted |
