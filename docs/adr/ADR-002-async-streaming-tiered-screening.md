# ADR-002 — Async NDJSON streaming + Tier-1 deterministic + LLM top-K re-rank

**Status:** Accepted · **Supersedes:** the synchronous in-request LLM pattern (baseline config `2025.11.beta-prod-hotfix3`)

## Context
Baseline: frontier model called synchronously in the uvicorn thread, 3 retries, no cache, 4,096-char slice → 2,380 ms P95 / 6,840 ms P99, HTTP 504 on >25 CVs, $4.12/run, 19.4% margin. RDS was healthy (34% CPU), so the database was not the bottleneck (RH-1 refuted).

## Decision
1. `POST /api/screenings` returns **HTTP 202 with an NDJSON stream**: an `ack` line, a `prepared` line, one `evaluation` line per CV, then a `summary` line.
2. **Every** CV is scored by the deterministic Tier-1 skill matcher on the **full** document ($0).
3. Only the **top-K** (tenant config) go to the LLM, with a 2.5 s timeout and **0 retries**; the score is anchored at ±0.15 of the evidence score.
4. A content-hash cache (JD + CV + prompt version) with a 30-day TTL; rejected outputs are negative-cached.

## Alternatives
- **Queue + polling (Redis/SQS workers):** needed for >250 CVs and for production durability; planned for Phase 2. For ≤250 CVs, streaming gives the same UX with fewer moving parts on serverless.
- **LLM for all CVs, cheaper model:** still O(N) spend and latency; it fails the margin floor on re-runs.

## Consequences
+ Measured: ack 1–5 ms, 40 CVs ranked in ~0.55 s, $0.0088/run, $0 on re-runs. + Zero 504s via fallback. − A long stream is bound to `maxDuration` (60 s), so 250 CVs is the cap per request.
