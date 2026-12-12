/**
 * SHARED CORE — deterministic circuit breaker (GOV-AI-SAFE-5.5 §5).
 * Trips OPEN when LLM error rate > 5% over the window (min 3 calls) or a chaos flag is set.
 * While OPEN every evaluation uses the deterministic scorer and is stamped
 * DETERMINISTIC_FALLBACK_ACTIVE — PENDING_HITL_VERIFICATION. No HTTP 504s, ever.
 */

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

interface Sample {
  at: number;
  ok: boolean;
}

export class CircuitBreaker {
  private samples: Sample[] = [];
  private openedAt: number | null = null;
  constructor(
    private readonly windowMs = 60_000,
    private readonly errorRate = 0.05,
    private readonly cooldownMs = 30_000,
    private readonly minCalls = 3,
  ) {}

  state(now = Date.now()): CircuitState {
    if (this.openedAt === null) return "CLOSED";
    return now - this.openedAt >= this.cooldownMs ? "HALF_OPEN" : "OPEN";
  }

  allow(now = Date.now()): boolean {
    return this.state(now) !== "OPEN";
  }

  record(ok: boolean, now = Date.now()) {
    this.samples.push({ at: now, ok });
    this.samples = this.samples.filter((s) => now - s.at <= this.windowMs);
    if (ok && this.state(now) === "HALF_OPEN") {
      this.openedAt = null;
      return;
    }
    const failures = this.samples.filter((s) => !s.ok).length;
    if (this.samples.length >= this.minCalls && failures / this.samples.length > this.errorRate) {
      this.openedAt = now;
    } else if (!ok && this.state(now) === "HALF_OPEN") {
      this.openedAt = now;
    }
  }

  reset() {
    this.samples = [];
    this.openedAt = null;
  }
}

const breakers = new Map<string, CircuitBreaker>();
/** One breaker per tenant: an outage for one tenant's model route never degrades the other. */
export function breakerFor(tenantId: string): CircuitBreaker {
  let b = breakers.get(tenantId);
  if (!b) {
    b = new CircuitBreaker();
    breakers.set(tenantId, b);
  }
  return b;
}
