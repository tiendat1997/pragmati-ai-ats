import { buildBlindProfile, canSeeCandidate } from "@pragmati/core";
import { apiTenantUser } from "@/lib/auth";
import { HttpError, handle, repo } from "@/lib/server";

export const dynamic = "force-dynamic";

/** GET /api/candidates/:id/blind — downloadable blind profile; blocked unless the residual scan passes. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await apiTenantUser(req, "shortlist.share");
  if (!u.cfg.features.blindCvRedactor) throw new HttpError(404, "Not available");
  const { id } = await ctx.params;
  const r = await repo();
  const c = await r.getCandidate(u.cfg.tenantId, id);
  if (!c || !canSeeCandidate(u.actor, c)) throw new HttpError(404, "Not found");
  const b = buildBlindProfile(c, { handle: `ENG-${c.candidateId.replace(/[^A-Z0-9]/gi, "").slice(-4).toUpperCase()}`, ndaAliases: u.cfg.ndaAliases });
  if (b.residualPiiScan !== "PASS") throw new HttpError(422, `Residual PII found (${b.residualFindings.join(", ")}) — export blocked.`);
  const body = [`${u.cfg.ui.brandName} ${u.cfg.ui.wordmark} — Blind engineer profile`, `${b.handle} · ${b.headline} · ${b.yearsExperience} yrs`, `Skills: ${b.skills.join(", ")}`, `Residual PII scan: PASS (${b.tokensMasked} tokens stripped)`, "", ...b.pages.map((p) => `--- page ${p.page} ---\n${p.text}`)].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${b.handle}.txt"`, "cache-control": "no-store" } });
});
