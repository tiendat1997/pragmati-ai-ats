import { NextResponse } from "next/server";
import { hmac, safeEqual } from "@pragmati/core";
import { signingSecret } from "@/lib/server";

export const dynamic = "force-dynamic";

const seen = new Set<string>();
const allocated = new Map<string, string>(); // candidate_ref → idempotency_key

/**
 * Simulator for Silico's Bench-Allocation ERP. Verifies the HMAC signature and the
 * idempotency key exactly as the real receiver must (contract in docs/api/openapi.yaml).
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const sig = req.headers.get("x-pragmati-signature") ?? "";
  if (!safeEqual(sig, `sha256=${hmac(signingSecret(), raw)}`)) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  const body = JSON.parse(raw) as { idempotency_key: string; candidate_ref: string };
  const duplicate = seen.has(body.idempotency_key);
  seen.add(body.idempotency_key);
  const prior = allocated.get(body.candidate_ref);
  if (prior && prior !== body.idempotency_key) {
    // Real ERP behaviour: engineer already allocated by an earlier placement → 409 Conflict.
    return NextResponse.json({ error: "already_allocated", candidate_ref: body.candidate_ref, original_key: prior }, { status: 409 });
  }
  allocated.set(body.candidate_ref, body.idempotency_key);
  return NextResponse.json({ received: true, duplicate, bench_status: "ALLOCATED", candidate_ref: body.candidate_ref });
}
