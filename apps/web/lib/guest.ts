import "server-only";
import { maskName, verifyGuestToken, type GuestTokenPayload } from "@pragmati/core";
import { TENANTS } from "@pragmati/tenants";
import { HttpError, signingSecret, store } from "./server";

export async function loadGuestShortlist(token: string) {
  const v = verifyGuestToken(token, signingSecret());
  if (!v.ok) throw new HttpError(401, v.reason === "expired" ? "This review link has expired." : "This review link is not valid.");
  const p: GuestTokenPayload = v.payload;
  const cfg = TENANTS[p.t as keyof typeof TENANTS];
  const s = await store();
  const req = await s.getRequisition(cfg.tenantId, p.r);
  if (!req) throw new HttpError(404, "Requisition no longer available");
  const cands = await s.getCandidates(cfg.tenantId, p.c);
  const evals = (await s.listEvaluations(cfg.tenantId, p.r)).filter((e) => p.c.includes(e.candidateId));
  const votes = await s.listVotes(cfg.tenantId, p.r);
  return {
    payload: p,
    cfg,
    requisition: { requisitionId: req.requisitionId, title: req.title, podId: req.podId, location: req.location, minYears: req.minYears, skills: req.skills.map((x) => x.skill) },
    candidates: evals
      .map((e) => {
        const c = cands.find((x) => x.candidateId === e.candidateId)!;
        const vote = [...votes].reverse().find((x) => x.candidateId === e.candidateId);
        return {
          candidateId: e.candidateId,
          displayName: maskName(c.fullName, c.candidateId), // legal name & compensation never shown to guests
          headline: c.headline.replace(/\d+(\.\d+)?\s*(triệu|million|VND)/gi, "[masked]"),
          yearsExperience: c.yearsExperience,
          score: e.score,
          band: e.band,
          bandLabel: e.bandLabel,
          matched: e.matched.map((m) => ({ skill: m.skill, page: m.page, snippet: m.snippet })),
          missing: e.missing,
          decision: vote ? { decision: vote.decision, at: vote.at } : null,
        };
      })
      .sort((a, b) => b.score - a.score),
  };
}
