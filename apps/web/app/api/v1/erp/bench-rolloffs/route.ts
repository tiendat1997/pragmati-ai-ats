import { NextResponse } from "next/server";
import { hmac, safeEqual } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { z } from "zod";
import { HttpError, emit, erpApiSecret, handle, repo } from "@/lib/server";
import { upsertBenchRolloff } from "@/lib/workflow";

export const dynamic = "force-dynamic";

const Engineer = z.object({
  employee_ref: z.string().min(1).max(64),
  full_name: z.string().min(2).max(120),
  email: z.string().email(),
  headline: z.string().min(2).max(160),
  years_experience: z.number().min(0).max(50),
  skills: z.array(z.string().min(1).max(40)).min(1).max(30),
  rolloff_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cv_text: z.string().max(40000).optional(),
});
const Body = z.object({ engineers: z.array(Engineer).min(1).max(200) });

/**
 * POST /api/v1/erp/bench-rolloffs — Bench-Allocation ERP → ATS (bidirectional sync, inbound half).
 * Engineers rolling off client work (14–30 days ahead) join the Unified Talent Pool as internal supply,
 * searchable by every pod. Same HMAC contract as /api/v1/erp/requisitions. Idempotent on email.
 */
export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  const ts = req.headers.get("x-pragmati-timestamp") ?? "";
  const sig = req.headers.get("x-pragmati-signature") ?? "";
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) throw new HttpError(401, "stale_or_missing_timestamp");
  if (!safeEqual(sig, `sha256=${hmac(erpApiSecret(), `${ts}.${raw}`)}`)) throw new HttpError(401, "bad_signature");
  let json: unknown;
  try {
    json = JSON.parse(raw || "{}");
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  const b = Body.safeParse(json);
  if (!b.success) throw new HttpError(400, b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const cfg = TENANTS.silico;
  const r = await repo();
  const results = [];
  for (const e of b.data.engineers) {
    results.push({ employee_ref: e.employee_ref, ...(await upsertBenchRolloff(r, cfg, { employeeRef: e.employee_ref, fullName: e.full_name, email: e.email, headline: e.headline, yearsExperience: e.years_experience, skills: e.skills.map((s) => s.toLowerCase()), rolloffDate: e.rolloff_date, cvText: e.cv_text })) });
  }
  await emit(r, cfg.tenantId, "bench_rolloff_synced", { engineers: results.length, created: results.filter((x) => x.created).length }, { surface: "api", metric: "adoption" });
  return NextResponse.json({ synced: results.length, results }, { status: 200 });
});
