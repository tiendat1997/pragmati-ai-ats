import { NextResponse } from "next/server";
import { emit, handle, repo } from "@/lib/server";
import { loadGuestShortlist } from "@/lib/guest";

export const dynamic = "force-dynamic";

/** GET /api/guest/:token — anonymised shortlist for a seat-less external reviewer. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const data = await loadGuestShortlist(token);
  await emit(await repo(), data.cfg.tenantId, "guest_review_viewed", { requisition_id: data.requisition.requisitionId, share_id: data.payload.jti, http_status: 200 }, { actorRole: "external_guest", surface: "guest_portal", metric: "adoption" });
  return NextResponse.json({ requisition: data.requisition, candidates: data.candidates, expiresAt: new Date(data.payload.exp).toISOString(), audience: data.payload.aud, ui: { dataTenant: data.cfg.ui.dataTenant ?? "pragmati", brandName: data.cfg.ui.brandName, wordmark: data.cfg.ui.wordmark, glyph: data.cfg.theme.logoGlyph, whiteLabel: data.cfg.features.blindCvRedactor, reviewerRole: data.cfg.terminology.reviewerRole, orgScope: data.cfg.terminology.orgScope } });
});
