import { NextResponse } from "next/server";
import { hmac, safeEqual } from "@pragmati/core";
import { signingSecret } from "@/lib/server";

export const dynamic = "force-dynamic";

const seen = new Set<string>();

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
  return NextResponse.json({ received: true, duplicate, bench_status: "ALLOCATED", candidate_ref: body.candidate_ref });
}
