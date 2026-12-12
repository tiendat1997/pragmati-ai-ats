import { NextResponse } from "next/server";
import { signGuestToken, uid } from "@pragmati/core";
import { z } from "zod";
import { HttpError, emit, handle, resolveActor, signingSecret, store } from "@/lib/server";

export const dynamic = "force-dynamic";

const Body = z.object({ requisitionId: z.string(), candidateIds: z.array(z.string()).min(1).max(20) });

/**
 * POST /api/shortlists/share — mint a time-boxed, pod-scoped, seat-less review link.
 * Replaces HTTP 403 ERR_HCM_SEAT_REQUIRED for Silico's foreign client hiring managers and
 * Carbon Bank's non-HR Risk reviewers. Only HITL-shortlisted candidates can be shared.
 */
export const POST = handle(async (req: Request) => {
  const { cfg, actor } = resolveActor(req);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) throw new HttpError(400, "Body must be { requisitionId, candidateIds[1..20] }");
  const s = await store();
  const flags = await s.getFlags(cfg.tenantId);
  if (!flags.guest_review_enabled) throw new HttpError(423, "Guest review is disabled for this tenant (feature flag).");
  const evals = await s.listEvaluations(cfg.tenantId, b.data.requisitionId);
  const ok = new Set(evals.filter((e) => e.decision?.status === "shortlisted").map((e) => e.candidateId));
  const ids = b.data.candidateIds.filter((c) => ok.has(c));
  if (!ids.length) throw new HttpError(409, "Only recruiter-confirmed (HITL) shortlisted candidates can be shared externally.");
  const req0 = await s.getRequisition(cfg.tenantId, b.data.requisitionId);
  const ttlMs = cfg.policy.guestLinkTtlHours * 3600_000;
  const jti = uid("share");
  const token = signGuestToken({ t: cfg.tenantId, r: b.data.requisitionId, c: ids, pod: req0?.podId, aud: cfg.policy.guestAudience, exp: Date.now() + ttlMs, jti }, signingSecret());
  const origin = new URL(req.url).origin;
  const event = await emit(s, cfg.tenantId, "guest_link_created", { requisition_id: b.data.requisitionId, candidates: ids.length, ttl_hours: cfg.policy.guestLinkTtlHours, audience: cfg.policy.guestAudience, share_id: jti }, { actorRole: actor.role, surface: "workbench", metric: "adoption" });
  await s.audit({ tenantId: cfg.tenantId, actorId: actor.actorId, role: actor.role, action: "GUEST_LINK_CREATED", target: b.data.requisitionId, detail: `share=${jti} candidates=${ids.length} ttl=${cfg.policy.guestLinkTtlHours}h` });
  return NextResponse.json({ url: `${origin}/review/${token}`, expiresAt: new Date(Date.now() + ttlMs).toISOString(), shared: ids, event });
});
