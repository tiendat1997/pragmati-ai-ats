import { NextResponse } from "next/server";
import { hmac, safeEqual, type Actor } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { z } from "zod";
import { HttpError, erpApiSecret, handle, repo } from "@/lib/server";
import { createRequisition } from "@/lib/workflow";

export const dynamic = "force-dynamic";

const Body = z.object({
  demand_id: z.string().min(1).max(64),
  client_pod_id: z.string(),
  title: z.string().min(3).max(160),
  location: z.string().min(2).max(120),
  min_years: z.number().min(0).max(30),
  openings: z.number().int().min(1).max(200),
  skills: z.array(z.object({ skill: z.string().min(1), weight: z.number().int().min(1).max(3), aliases: z.array(z.string()).optional() })).min(1).max(15),
  description: z.string().max(5000).default(""),
});

/**
 * POST /api/v1/erp/requisitions — Silico Bench-Allocation ERP creates demand (zero-touch, no HCM).
 * Headers: X-Pragmati-Timestamp (unix s), X-Pragmati-Signature: sha256=HMAC(secret, `${ts}.${body}`).
 * Idempotent on demand_id. Replies 201 (created) or 200 (already received).
 */
export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  const ts = req.headers.get("x-pragmati-timestamp") ?? "";
  const sig = req.headers.get("x-pragmati-signature") ?? "";
  if (!ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300) throw new HttpError(401, "stale_or_missing_timestamp");
  if (!safeEqual(sig, `sha256=${hmac(erpApiSecret(), `${ts}.${raw}`)}`)) throw new HttpError(401, "bad_signature");
  const b = Body.safeParse(JSON.parse(raw || "{}"));
  if (!b.success) throw new HttpError(400, b.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const cfg = TENANTS.silico;
  if (!cfg.pods?.some((p) => p.podId === b.data.client_pod_id)) throw new HttpError(400, "unknown client_pod_id");
  const r = await repo();
  const existing = await r.findRequisitionByExternalRef(cfg.tenantId, b.data.demand_id);
  if (existing) return NextResponse.json({ requisition_id: existing.requisitionId, duplicate: true }, { status: 200 });
  const system: Actor = { actorId: "system:bench_erp", displayName: "Bench ERP", tenantId: cfg.tenantId, role: "recruiter", claims: [] };
  const created = await createRequisition(
    r,
    cfg,
    system,
    { title: b.data.title, location: b.data.location, minYears: b.data.min_years, openings: b.data.openings, jdText: b.data.description, skills: b.data.skills.map((s) => ({ ...s, skill: s.skill.toLowerCase() })), podId: b.data.client_pod_id },
    "erp_api",
    b.data.demand_id,
  );
  return NextResponse.json({ requisition_id: created.requisitionId, duplicate: false }, { status: 201 });
});
