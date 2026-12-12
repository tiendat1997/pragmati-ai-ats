import { NextResponse } from "next/server";
import { emit, handle, store } from "@/lib/server";
import { loadGuestShortlist } from "@/lib/guest";

export const dynamic = "force-dynamic";

/** GET /api/guest/:token — anonymised shortlist for a seat-less external reviewer. Never 403. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const data = await loadGuestShortlist(token);
  const s = await store();
  await emit(s, data.cfg.tenantId, "guest_review_viewed", { requisition_id: data.requisition.requisitionId, share_id: data.payload.jti, http_status: 200 }, { actorRole: "external_guest", surface: "guest_portal", metric: "adoption" });
  return NextResponse.json({ requisition: data.requisition, candidates: data.candidates, expiresAt: new Date(data.payload.exp).toISOString(), brand: data.cfg.theme.brandName });
});
