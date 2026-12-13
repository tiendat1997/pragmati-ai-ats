import "server-only";
/**
 * Workflow services — the application layer between UI/API and the shared core.
 * Every function receives the signed-in actor and enforces scope itself (defence in depth:
 * pages and actions check permissions too). No function here branches on tenant id; tenant
 * differences come from TenantConfig and the port adapters.
 */
import type { Actor, Application, Candidate, ImportJob, Offer, Requisition, TenantConfig } from "@pragmati/core";
import {
  ACTIVE_STAGES,
  budgetCheck,
  canSeeCandidate,
  canSeeRequisition,
  checkTransition,
  extractionCoverage,
  fmtVnd,
  inIctWindow,
  normalizeEmail,
  normalizePhone,
  parseBoardExport,
  podLockFor,
  qualityGate,
  sha256,
  signGuestToken,
  textToPages,
  uid,
  type Stage,
} from "@pragmati/core";
import type { Repo } from "@pragmati/db";
import { HttpError, adaptersFor, emit, signingSecret } from "./server";

const now = () => new Date().toISOString();

export async function visibleRequisition(r: Repo, actor: Actor, id: string) {
  const req = await r.getRequisition(actor.tenantId, id);
  if (!req || !canSeeRequisition(actor, req)) throw new HttpError(404, "Requisition not found");
  return req;
}

export async function visibleCandidate(r: Repo, actor: Actor, id: string) {
  const c = await r.getCandidate(actor.tenantId, id);
  if (!c || !canSeeCandidate(actor, c)) throw new HttpError(404, "Candidate not found");
  return c;
}

async function audit(r: Repo, actor: Actor, action: string, target: string, detail: string) {
  await r.audit({ tenantId: actor.tenantId, actorId: actor.actorId, role: actor.role, action, target, detail });
}

// ============================================================ requisitions
export interface RequisitionInput {
  title: string;
  titleLocal?: string;
  location: string;
  minYears: number;
  openings: number;
  jdText: string;
  skills: { skill: string; weight: number; aliases?: string[] }[];
  hcmPositionId?: string;
  branchCode?: string;
  podId?: string;
  status?: Requisition["status"];
}

export async function createRequisition(r: Repo, cfg: TenantConfig, actor: Actor, input: RequisitionInput, source: Requisition["source"] = "workbench", externalRef?: string) {
  const hcm = adaptersFor(cfg).hcm;
  const positions = hcm.listPositions();
  const pos = positions.find((p) => p.positionId === input.hcmPositionId);
  if (positions.length && !pos) throw new HttpError(400, "Choose a PeopleCore position.");
  if (cfg.pods?.length && !input.podId) throw new HttpError(400, "Choose the client pod this demand belongs to.");
  if (actor.podId && input.podId && input.podId !== actor.podId) throw new HttpError(403, "You can only open demand for your own pod.");
  const id = `${cfg.idPrefix}-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const req: Requisition = {
    requisitionId: id,
    tenantId: cfg.tenantId,
    code: id,
    title: input.title.trim(),
    titleLocal: input.titleLocal?.trim() || undefined,
    location: input.location.trim(),
    minYears: input.minYears,
    skills: input.skills,
    confidentialityTier: pos?.tier ?? "standard",
    podId: input.podId || undefined,
    hcmPositionId: pos?.positionId,
    costCenter: pos?.costCenter,
    branchCode: input.branchCode || undefined,
    openings: input.openings,
    status: "open",
    createdAt: now(),
    updatedAt: now(),
    source,
    jdText: input.jdText.trim(),
    ownerId: actor.actorId,
    externalRef,
  };
  await r.createRequisition(req);
  await audit(r, actor, "REQUISITION_CREATED", req.requisitionId, `source=${source} skills=${req.skills.length} openings=${req.openings}`);
  await emit(r, cfg.tenantId, "requisition_created", { requisition_id: req.requisitionId, source, skills: req.skills.length }, { actorRole: actor.role, surface: source === "erp_api" ? "api" : "workbench", metric: "adoption" });
  return req;
}

export async function updateRequisition(r: Repo, actor: Actor, id: string, set: Partial<RequisitionInput> & { status?: Requisition["status"] }) {
  const req = await visibleRequisition(r, actor, id);
  const patch: Partial<Requisition> = {};
  if (set.title) patch.title = set.title.trim();
  if (set.titleLocal !== undefined) patch.titleLocal = set.titleLocal.trim() || undefined;
  if (set.location) patch.location = set.location.trim();
  if (set.minYears !== undefined) patch.minYears = set.minYears;
  if (set.openings !== undefined) patch.openings = set.openings;
  if (set.jdText !== undefined) patch.jdText = set.jdText.trim();
  if (set.skills?.length) patch.skills = set.skills;
  if (set.status) patch.status = set.status;
  await r.updateRequisition(actor.tenantId, req.requisitionId, patch);
  await audit(r, actor, "REQUISITION_UPDATED", req.requisitionId, `fields=${Object.keys(patch).join(",")}`);
}

// ============================================================ candidates
export interface CandidateInput {
  fullName: string;
  email?: string;
  phone?: string;
  headline?: string;
  location?: string;
  yearsExperience: number;
  skills: string[];
  cvText: string;
  pages?: { page: number; text: string }[];
  consentVerified: boolean;
  confidential?: boolean;
  exclusiveToPod?: boolean;
  source?: Candidate["source"];
  supplyType?: "internal_bench" | "external_direct" | "external_agency";
  agencyName?: string;
  rolloffDate?: string;
}

const AGENCY_OWNERSHIP_DAYS = 180;

export async function createCandidate(r: Repo, cfg: TenantConfig, actor: Actor, input: CandidateInput, requisitionId?: string) {
  const emailNorm = normalizeEmail(input.email);
  const phoneNorm = normalizePhone(input.phone);
  if (input.email && !emailNorm) throw new HttpError(400, "Email address is not valid.");
  if (input.phone && !phoneNorm) throw new HttpError(400, "Phone not recognised: use a Vietnamese number (0xxxxxxxxx) or +country code.");
  if (!emailNorm && !phoneNorm) throw new HttpError(400, "Add an email or a phone number so duplicates can be detected.");
  const dupes = await r.findCandidateByContact(cfg.tenantId, emailNorm, phoneNorm);
  if (dupes.length) {
    const visible = dupes.find((d) => canSeeCandidate(actor, d));
    if (cfg.features.agencyOwnership && input.supplyType === "external_agency") {
      const owner = dupes.find((d) => d.supply?.agency && new Date(d.supply.agency.ownedUntil) > new Date());
      const by = owner?.supply?.agency ? `${owner.supply.agency.name} (ownership until ${owner.supply.agency.ownedUntil.slice(0, 10)})` : dupes[0].supply?.type === "internal_bench" ? "Silico's internal bench" : "a direct application";
      await audit(r, actor, "AGENCY_DUPLICATE_BLOCKED", (visible ?? dupes[0]).candidateId, `submitted_by=${(input.agencyName ?? "").slice(0, 60)} owner=${owner?.supply?.agency?.name ?? dupes[0].supply?.type ?? "direct"}`);
      await emit(r, cfg.tenantId, "agency_duplicate_blocked", { agency: (input.agencyName ?? "").slice(0, 60) }, { actorRole: actor.role, surface: "workbench", metric: "guardrail" });
      throw new HttpError(409, `Duplicate agency submission: this engineer is already in the talent pool via ${by}. No placement fee is owed to ${input.agencyName || "the submitting agency"}.${visible ? ` Existing profile: ${visible.candidateId}.` : ""}`);
    }
    // Never reveal a restricted record (exec tier / other pod's exclusive): generic message only.
    throw new HttpError(409, visible ? `DUPLICATE:${visible.candidateId}` : "A candidate with this contact already exists and is restricted. Ask your talent admin.");
  }
  const at = now();
  const c: Candidate = {
    candidateId: uid("cand").toUpperCase().replace("CAND_", "C-"),
    tenantId: cfg.tenantId,
    requisitionIds: [],
    fullName: input.fullName.trim(),
    headline: (input.headline ?? "").trim() || input.skills.slice(0, 3).join(" / ") || "Candidate",
    yearsExperience: input.yearsExperience,
    location: (input.location ?? "").trim(),
    languages: ["vi", "en"],
    podId: actor.podId,
    exclusivityLock: Boolean(input.exclusiveToPod && actor.podId),
    confidentialityTier: input.confidential && actor.claims.includes("hr_exec_comp_authorized") ? "exec_band_L9" : "standard",
    source: input.source ?? "manual",
    pages: input.pages?.length ? input.pages : textToPages(input.cvText),
    appliedAt: at,
    ...(cfg.features.benchSupply || cfg.features.agencyOwnership
      ? {
          supply: {
            type: input.supplyType ?? "external_direct",
            rolloffDate: input.supplyType === "internal_bench" ? input.rolloffDate || null : null,
            agency: input.supplyType === "external_agency" && input.agencyName ? { name: input.agencyName.trim().slice(0, 80), submittedAt: at, ownedUntil: new Date(Date.now() + AGENCY_OWNERSHIP_DAYS * 86400_000).toISOString() } : null,
          },
        }
      : {}),
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    emailNorm,
    phoneNorm,
    skills: input.skills,
    consent: input.consentVerified ? { status: "verified", at } : { status: "board_export_unverified" },
    availability: "available",
    sources: [{ board: input.source ?? "manual", ref: actor.actorId, at }],
    createdBy: actor.actorId,
    updatedAt: at,
  };
  c.extraction = extractionCoverage(c.pages);
  await r.createCandidate(c);
  await audit(r, actor, "CANDIDATE_CREATED", c.candidateId, `pages=${c.pages.length} source=${c.source}`);
  await emit(r, cfg.tenantId, "candidate_created", { candidate_id: c.candidateId, pages: c.pages.length, source: c.source }, { actorRole: actor.role, surface: "workbench", metric: "adoption" });
  if (requisitionId) await addToRequisition(r, actor, c.candidateId, requisitionId);
  return c;
}

export async function addToRequisition(r: Repo, actor: Actor, candidateId: string, requisitionId: string) {
  const req = await visibleRequisition(r, actor, requisitionId);
  const cand = await visibleCandidate(r, actor, candidateId);
  if (req.status !== "open") throw new HttpError(409, "This requisition is not open.");
  if (await r.findApplication(actor.tenantId, requisitionId, candidateId)) throw new HttpError(409, "Already in this requisition's pipeline.");
  if (cand.availability === "placed") {
    await emit(r, actor.tenantId, "submittal_collision_blocked", { candidate_id: candidateId, requisition_id: requisitionId }, { actorRole: actor.role, surface: "workbench", metric: "guardrail" });
    throw new HttpError(409, "This candidate is already placed. They become available again after a roll-off.");
  }
  const at = now();
  const app: Application = {
    applicationId: uid("app").toUpperCase(),
    tenantId: actor.tenantId,
    requisitionId,
    candidateId,
    podId: req.podId,
    stage: "sourced",
    history: [{ from: null, to: "sourced", by: actor.actorId, at }],
    createdAt: at,
    updatedAt: at,
    createdBy: actor.actorId,
  };
  await r.createApplication(app);
  await r.updateCandidate(actor.tenantId, candidateId, { requisitionIds: Array.from(new Set([...cand.requisitionIds, requisitionId])) });
  await emit(r, actor.tenantId, "application_created", { application_id: app.applicationId, requisition_id: requisitionId, candidate_id: candidateId }, { actorRole: actor.role, surface: "workbench", metric: "adoption" });
  return app;
}

export async function addNote(r: Repo, actor: Actor, candidateId: string, body: string) {
  await visibleCandidate(r, actor, candidateId);
  const text = body.trim();
  if (text.length < 2) throw new HttpError(400, "Write a note first.");
  if (text.length > 2000) throw new HttpError(400, "Notes are limited to 2,000 characters.");
  await r.addNote({ noteId: uid("note"), tenantId: actor.tenantId, candidateId, podId: actor.podId ?? null, authorId: actor.actorId, authorName: actor.displayName, body: text, createdAt: now() });
  await emit(r, actor.tenantId, "pod_note_added", { candidate_id: candidateId, chars: text.length }, { actorRole: actor.role, surface: "workbench", metric: "engagement" as never });
}

// ============================================================ board import (dedupe + merge)
export async function importBoardFile(r: Repo, cfg: TenantConfig, actor: Actor, filename: string, text: string, requisitionId?: string | null): Promise<ImportJob> {
  const t0 = Date.now();
  const idempotencyKey = sha256(`${actor.actorId}:${filename}:${sha256(text)}:${requisitionId ?? ""}`);
  const existing = await r.findImportByKey(cfg.tenantId, idempotencyKey);
  if (existing) return existing; // same file uploaded twice → same job, no duplicate rows
  if (requisitionId) await visibleRequisition(r, actor, requisitionId);
  let parsed;
  try {
    parsed = parseBoardExport(filename, text);
  } catch {
    throw new HttpError(400, "Could not read this file. Upload an ITviec JSON, TopDev CSV, LinkedIn CSV or a CSV with name/email/phone/skills columns.");
  }
  let created = 0;
  let merged = 0;
  const needsReview = [...parsed.needsReview];
  const at = now();
  for (const row of parsed.rows) {
    const emailNorm = normalizeEmail(row.email);
    const phoneNorm = normalizePhone(row.phone);
    const matches = await r.findCandidateByContact(cfg.tenantId, emailNorm, phoneNorm);
    const distinct = Array.from(new Set(matches.map((m) => m.candidateId)));
    if (distinct.length > 1) {
      needsReview.push({ rowNumber: row.rowNumber, reason: "matches_two_candidates", raw: { name: row.fullName, sourceRef: row.sourceRef } });
      continue;
    }
    let candidateId: string;
    if (matches[0]) {
      const m = matches[0];
      if (!canSeeCandidate(actor, m)) {
        // Never merge into, or reveal, a record the uploader can't see.
        needsReview.push({ rowNumber: row.rowNumber, reason: "restricted_match", raw: { sourceRef: row.sourceRef } });
        continue;
      }
      const pages = row.cvText.trim() ? textToPages(row.cvText) : m.pages;
      await r.updateCandidate(
        cfg.tenantId,
        m.candidateId,
        {
          skills: Array.from(new Set([...(m.skills ?? []), ...row.skills])),
          pages,
          yearsExperience: Math.max(m.yearsExperience, row.yearsExperience),
          email: m.email ?? row.email,
          emailNorm: m.emailNorm ?? emailNorm,
          phone: m.phone ?? row.phone,
          phoneNorm: m.phoneNorm ?? phoneNorm,
        },
        { sources: { board: parsed.source, ref: row.sourceRef, at } },
      );
      merged++;
      candidateId = m.candidateId;
    } else {
      const c: Candidate = {
        candidateId: uid("cand").toUpperCase().replace("CAND_", "C-"),
        tenantId: cfg.tenantId,
        requisitionIds: [],
        fullName: row.fullName || "(name not provided)",
        headline: row.headline || row.skills.slice(0, 3).join(" / ") || "Imported candidate",
        yearsExperience: row.yearsExperience,
        location: "",
        languages: ["vi", "en"],
        podId: actor.podId,
        confidentialityTier: "standard",
        source: parsed.source === "csv" ? "csv" : parsed.source,
        pages: textToPages(row.cvText),
        appliedAt: at,
        email: row.email,
        phone: row.phone,
        emailNorm,
        phoneNorm,
        skills: row.skills,
        consent: { status: "board_export_unverified" }, // consent is never invented
        availability: "available",
        sources: [{ board: parsed.source, ref: row.sourceRef, at }],
        createdBy: actor.actorId,
        updatedAt: at,
      };
      await r.createCandidate(c);
      created++;
      candidateId = c.candidateId;
    }
    if (requisitionId && !(await r.findApplication(cfg.tenantId, requisitionId, candidateId))) {
      await addToRequisition(r, actor, candidateId, requisitionId).catch(() => undefined);
    }
  }
  const job: ImportJob = {
    jobId: uid("imp").toUpperCase(),
    tenantId: cfg.tenantId,
    podId: actor.podId,
    source: parsed.source,
    filename: filename.slice(0, 120),
    idempotencyKey,
    total: parsed.rows.length + parsed.needsReview.length,
    created,
    merged,
    needsReview,
    requisitionId: requisitionId ?? null,
    createdBy: actor.actorId,
    createdAt: at,
    durationMs: Date.now() - t0,
  };
  await r.saveImport(job);
  await audit(r, actor, "BOARD_IMPORT", job.jobId, `source=${job.source} rows=${job.total} created=${created} merged=${merged} review=${needsReview.length}`);
  await emit(r, cfg.tenantId, "import_completed", { job_id: job.jobId, rows: job.total, created, merged, needs_review: needsReview.length, duration_ms: job.durationMs }, { actorRole: actor.role, surface: "workbench", metric: "adoption" });
  return job;
}

// ============================================================ pipeline
/** Each time an application re-enters review it starts a new approval round (old votes don't count). */
export const reviewRound = (app: Application) => app.history.filter((h) => h.to === "in_review").length;

export async function approvalState(r: Repo, cfg: TenantConfig, req: Requisition, app: Application) {
  const round = reviewRound(app);
  const votes = (await r.listVotes(cfg.tenantId, app.applicationId)).filter((v) => (v.round ?? 1) === round);
  const port = adaptersFor(cfg).approval;
  return { nodes: port.nodes(req), votes, ...port.isAuthorized(votes, req) };
}

/** Blind cross-pod lock for a candidate, as seen from the viewer's pod (never reveals which pod). */
export async function podLock(r: Repo, cfg: TenantConfig, candidateId: string, viewerPodId: string | null | undefined, availability?: string) {
  if (!cfg.features.multiPodLocking) return null;
  const apps = await r.listApplicationsByCandidate(cfg.tenantId, candidateId);
  return podLockFor(apps.map((a) => ({ stage: a.stage, podId: a.podId ?? null })), viewerPodId, availability);
}

export async function moveStage(r: Repo, cfg: TenantConfig, actor: Actor, applicationId: string, to: Stage, reasonCode?: string | null, note?: string | null, opts: { proposedSalary?: number | null } = {}) {
  const app = await r.getApplication(cfg.tenantId, applicationId);
  if (!app) throw new HttpError(404, "Application not found");
  const req = await visibleRequisition(r, actor, app.requisitionId);
  const cand = await visibleCandidate(r, actor, app.candidateId);
  const approvalAuthorized = to === "offer" ? (await approvalState(r, cfg, req, app)).authorized : false;
  const check = checkTransition({ from: app.stage, to, band: app.band ?? null, reasonCode, note, approvalAuthorized });
  if (!check.ok) throw new HttpError(422, check.error);
  if (to === "shortlisted" && cfg.features.qualitySignals) {
    const q = qualityGate(cand.quality, note);
    if (q) throw new HttpError(422, q);
  }
  if ((to === "shortlisted" || to === "in_review") && cfg.features.multiPodLocking) {
    const lock = await podLock(r, cfg, app.candidateId, app.podId ?? null, cand.availability);
    if (lock && lock.elsewhere && (lock.status === "HARD_LOCKED" || lock.status === "PLACED")) throw new HttpError(423, lock.message ?? "Candidate is locked by another delivery pod.");
  }
  const extra: Partial<Application> = {};
  if (to === "in_review" && cfg.features.salaryApprovalFreeze && opts.proposedSalary) {
    const b = budgetCheck(opts.proposedSalary, req.budgetMonthlyVnd, cfg.features.budgetCapPct);
    if (b) throw new HttpError(422, b);
    extra.proposedSalary = opts.proposedSalary;
    extra.approvedSalary = null;
  }
  const moved = await r.moveApplication(cfg.tenantId, applicationId, app.stage, to, actor.actorId, reasonCode, note, extra);
  if (!moved) throw new HttpError(409, "This card was moved by someone else. Refresh and try again.");
  const override = to === "shortlisted" && (app.band === "C" || app.band === "D");
  await audit(r, actor, `STAGE_${to.toUpperCase()}`, app.candidateId, `app=${applicationId} from=${app.stage}${reasonCode ? ` reason=${reasonCode}` : ""}${override ? " override=true" : ""}`);
  await emit(r, cfg.tenantId, "stage_changed", { application_id: applicationId, requisition_id: app.requisitionId, from: app.stage, to, band: app.band ?? null, override, reason: reasonCode ?? null }, { actorRole: actor.role, surface: "workbench", metric: to === "shortlisted" || to === "rejected" ? "trust" : "time_to_shortlist" });
}

/** Share shortlisted candidates through a seat-less guest link; moves them to in_review. */
export async function shareShortlist(r: Repo, cfg: TenantConfig, actor: Actor, requisitionId: string, applicationIds: string[], origin: string) {
  const req = await visibleRequisition(r, actor, requisitionId);
  const flags = await r.getFlags(cfg.tenantId);
  if (!flags.guest_review_enabled) throw new HttpError(423, "Guest review is turned off for your organisation.");
  const apps = (await r.listApplicationsByRequisition(cfg.tenantId, requisitionId)).filter((a) => applicationIds.includes(a.applicationId) && (a.stage === "shortlisted" || a.stage === "in_review"));
  if (!apps.length) throw new HttpError(409, "Select candidates in the Shortlisted stage — only human-confirmed shortlists can be shared.");
  for (const a of apps) if (a.stage === "shortlisted") await r.moveApplication(cfg.tenantId, a.applicationId, "shortlisted", "in_review", actor.actorId, null, "Shared for external review");
  const jti = uid("share");
  const ttl = cfg.policy.guestLinkTtlHours * 3600_000;
  const token = signGuestToken({ t: cfg.tenantId, r: requisitionId, c: apps.map((a) => a.candidateId), pod: req.podId, aud: cfg.policy.guestAudience, exp: Date.now() + ttl, jti }, signingSecret());
  await audit(r, actor, "GUEST_LINK_CREATED", requisitionId, `share=${jti} candidates=${apps.length} ttl=${cfg.policy.guestLinkTtlHours}h`);
  await emit(r, cfg.tenantId, "guest_link_created", { requisition_id: requisitionId, candidates: apps.length, ttl_hours: cfg.policy.guestLinkTtlHours, share_id: jti }, { actorRole: actor.role, surface: "workbench", metric: "adoption" });
  return { url: `${origin}/review/${token}`, expiresAt: new Date(Date.now() + ttl).toISOString() };
}

/** Record an approval vote; when the policy is satisfied the application advances to "offer". */
export async function castVote(r: Repo, cfg: TenantConfig, voter: { actorId: string; role: string }, applicationId: string, node: string, decision: "approved" | "rejected", comment?: string) {
  const app = await r.getApplication(cfg.tenantId, applicationId);
  if (!app) throw new HttpError(404, "Application not found");
  if (app.stage !== "in_review") throw new HttpError(409, "This candidate is not waiting for approval.");
  const req = (await r.getRequisition(cfg.tenantId, app.requisitionId))!;
  const nodeDef = adaptersFor(cfg).approval.nodes(req).find((n) => n.node === node);
  if (!nodeDef) throw new HttpError(400, "Unknown approval step");
  if (nodeDef.approverRole !== voter.role) throw new HttpError(403, `Only ${nodeDef.label} can decide this step.`);
  const round = reviewRound(app);
  const existing = (await r.listVotes(cfg.tenantId, applicationId)).find((v) => v.node === node && (v.round ?? 1) === round);
  if (existing) throw new HttpError(409, `${nodeDef.label} already decided (${existing.decision}).`);
  const flags = await r.getFlags(cfg.tenantId);
  if (cfg.hiring.requiresNationalId && flags.simulate_payroll_lock && decision === "approved" && (comment ?? "").trim().length < 20) {
    throw new HttpError(422, "The payroll lock is active: approving now needs a comment of at least 20 characters (the start date will move to the next cycle).");
  }
  const at = now();
  await r.addVote({ round, tenantId: cfg.tenantId, applicationId, requisitionId: app.requisitionId, candidateId: app.candidateId, node, decision, actor: voter.actorId, comment, justification: comment, decisionHash: sha256(`${voter.actorId}|${node}|${applicationId}|${decision}|${at}`), at });
  const state = await approvalState(r, cfg, req, (await r.getApplication(cfg.tenantId, applicationId))!);
  if (state.authorized) {
    const fresh = await r.getApplication(cfg.tenantId, applicationId);
    // Salary approved = the salary the approvers saw. Any later edit re-opens approval (anti-collusion).
    await r.moveApplication(cfg.tenantId, applicationId, "in_review", "offer", "system:approval_policy", null, "All approvals received", fresh?.proposedSalary ? { approvedSalary: fresh.proposedSalary } : {});
  }
  if (state.rejectedBy) await r.moveApplication(cfg.tenantId, applicationId, "in_review", "shortlisted", "system:approval_policy", null, `Declined at ${state.rejectedBy}${comment ? `: ${comment.slice(0, 200)}` : ""}`);
  await r.audit({ tenantId: cfg.tenantId, actorId: voter.actorId, role: voter.role, action: `APPROVAL_${decision.toUpperCase()}`, target: app.candidateId, detail: `node=${node} app=${applicationId}` });
  await emit(r, cfg.tenantId, "approval_vote", { application_id: applicationId, node, decision, authorized: state.authorized, pending: state.pending.length }, { actorRole: voter.role as never, surface: voter.role === "external_guest" ? "guest_portal" : "workbench", metric: "approval_cycle" });
  return state;
}

// ============================================================ offers & hand-off
export class SalaryFrozen extends HttpError {
  constructor(message: string) {
    super(409, message);
  }
}

export async function createOffer(r: Repo, cfg: TenantConfig, actor: Actor, applicationId: string, input: { startDate: string; nationalId?: string; branchCode?: string; salary?: number | null }, origin: string) {
  const app = await r.getApplication(cfg.tenantId, applicationId);
  if (!app) throw new HttpError(404, "Application not found");
  const req = await visibleRequisition(r, actor, app.requisitionId);
  if (app.stage !== "offer") throw new HttpError(409, "Offers can be made only after approval.");
  const open = (await r.listOffers(cfg.tenantId, { applicationId })).find((o) => ["held", "delivered"].includes(o.status));
  if (open) throw new HttpError(409, "This candidate already has an offer in progress.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new HttpError(400, "Pick a start date.");
  const salary = input.salary && input.salary > 0 ? Math.round(input.salary) : (app.approvedSalary ?? null);
  if (cfg.features.salaryApprovalFreeze) {
    const b = budgetCheck(salary, req.budgetMonthlyVnd, cfg.features.budgetCapPct);
    if (b) {
      await audit(r, actor, "OFFER_BLOCKED_BUDGET", app.candidateId, `app=${applicationId} salary=${salary}`);
      await emit(r, cfg.tenantId, "offer_blocked_budget", { application_id: applicationId }, { actorRole: actor.role, surface: "workbench", metric: "guardrail" });
      throw new HttpError(422, b);
    }
    if (app.approvedSalary && salary !== app.approvedSalary) {
      // Post-approval salary edit → auto-freeze and send back to the matrix (fresh round; old votes don't count).
      await r.moveApplication(cfg.tenantId, applicationId, "offer", "in_review", "system:salary_freeze", null, `Salary changed after approval (${fmtVnd(app.approvedSalary)} → ${fmtVnd(salary ?? 0)}) — re-approval required`, { proposedSalary: salary, approvedSalary: null });
      await audit(r, actor, "OFFER_FROZEN_SALARY_EDIT", app.candidateId, `app=${applicationId} approved=${app.approvedSalary} new=${salary}`);
      await emit(r, cfg.tenantId, "offer_frozen_salary_edit", { application_id: applicationId }, { actorRole: actor.role, surface: "workbench", metric: "guardrail" });
      throw new SalaryFrozen(`Offer frozen: the salary differs from what the matrix approved (${fmtVnd(app.approvedSalary)}). The candidate was sent back to ${cfg.terminology.stageLabels.in_review ?? "approval"} for a new round.`);
    }
  }
  const nationalId = input.nationalId?.replace(/\s/g, "") || null;
  const hcm = adaptersFor(cfg).hcm;
  const errors = hcm.validateHire({ nationalId, branchCode: input.branchCode || null }, await r.inFlightNationalIds(cfg.tenantId));
  const at = now();
  const offer: Offer = {
    offerId: uid("off").toUpperCase(),
    tenantId: cfg.tenantId,
    applicationId,
    candidateId: app.candidateId,
    requisitionId: app.requisitionId,
    podId: app.podId,
    startDate: input.startDate,
    salary,
    itFeedAt: cfg.features.itFeedHoursBeforeStart && !errors.length ? new Date(new Date(`${input.startDate}T08:00:00+07:00`).getTime() - cfg.features.itFeedHoursBeforeStart * 3600_000).toISOString() : null,
    nationalId: errors.length ? null : nationalId, // a rejected ID is never stored
    branchCode: input.branchCode || null,
    status: errors.length ? "rejected" : "held",
    errors,
    attempts: 0,
    createdBy: actor.actorId,
    createdAt: at,
    updatedAt: at,
  };
  await r.createOffer(offer);
  if (errors.length) {
    await audit(r, actor, "OFFER_REJECTED_VALIDATION", app.candidateId, errors.map((e) => e.split(":")[0]).join(","));
    await emit(r, cfg.tenantId, "hire_rejected", { offer_id: offer.offerId, reasons: errors.map((e) => e.split(":")[0]).join(",") }, { actorRole: actor.role, surface: "workbench", metric: "guardrail" });
    return offer;
  }
  await emit(r, cfg.tenantId, "hire_validated", { offer_id: offer.offerId }, { actorRole: actor.role, surface: "workbench", metric: "handoff_latency" });
  return deliverOffer(r, cfg, actor, offer.offerId, origin);
}

/** Runs the tenant's hand-off adapter. Payroll lock → held (not a failure); success → hired/placed. */
export async function deliverOffer(r: Repo, cfg: TenantConfig, actor: Actor, offerId: string, origin: string) {
  const offer = await r.getOffer(cfg.tenantId, offerId);
  if (!offer) throw new HttpError(404, "Offer not found");
  if (!["held", "failed"].includes(offer.status)) throw new HttpError(409, `Offer is ${offer.status}.`);
  const req = (await r.getRequisition(cfg.tenantId, offer.requisitionId))!;
  const cand = (await r.getCandidate(cfg.tenantId, offer.candidateId))!;
  const flags = await r.getFlags(cfg.tenantId);
  const rec = await adaptersFor(cfg).handoff.handoff(
    { tenantId: cfg.tenantId, req, candidate: cand, actor, startDate: offer.startDate, branchCode: offer.branchCode },
    { now: new Date(), payrollLockActive: flags.simulate_payroll_lock, maintenanceActive: cfg.integration.maintenanceWindowIct ? flags.simulate_payroll_lock || inIctWindow(new Date(), cfg.integration.maintenanceWindowIct) : false, signingSecret: signingSecret(), webhookUrl: cfg.integration.webhookPath ? `${origin}${cfg.integration.webhookPath}` : undefined },
  );
  await r.addHandoff(rec);
  const deferred = rec.status === "deferred_payroll_lock" || rec.status === "deferred_maintenance";
  const status: Offer["status"] = rec.status === "delivered" ? "delivered" : deferred ? "held" : "failed";
  const heldReason: Offer["heldReason"] = rec.status === "deferred_maintenance" ? "erp_maintenance" : rec.status === "deferred_payroll_lock" ? "payroll_lock" : null;
  const changed = await r.updateOffer(cfg.tenantId, offerId, ["held", "failed"], { status, heldReason, lastHandoff: rec }, { attempts: deferred ? 0 : 1 });
  if (!changed) throw new HttpError(409, "The offer changed meanwhile. Refresh.");
  await emit(r, cfg.tenantId, rec.status === "delivered" ? "handoff_sent" : deferred ? "handoff_held" : "handoff_failed", { offer_id: offerId, target: rec.target, latency_ms: rec.latencyMs }, { actorRole: actor.role, surface: "api", metric: "handoff_latency" });
  await audit(r, actor, `HANDOFF_${rec.status.toUpperCase()}`, offer.candidateId, `offer=${offerId} target=${rec.target} latency=${rec.latencyMs}ms`);
  if (status === "delivered") await completeHire(r, cfg, actor, offer);
  return { ...offer, status, lastHandoff: rec };
}

async function completeHire(r: Repo, cfg: TenantConfig, actor: Actor, offer: Offer) {
  await r.moveApplication(cfg.tenantId, offer.applicationId, "offer", "hired", "system:handoff", null, `Delivered to ${cfg.terminology.handoffSystemName}`);
  if (cfg.hiring.placementLocksCandidate) {
    await r.updateCandidate(cfg.tenantId, offer.candidateId, { availability: "placed" });
    // Multi-pod lock: withdraw this candidate's active applications everywhere else.
    const others = (await r.listApplicationsByCandidate(cfg.tenantId, offer.candidateId)).filter((a) => a.applicationId !== offer.applicationId && ACTIVE_STAGES.includes(a.stage as Stage));
    for (const o of others) {
      await r.moveApplication(cfg.tenantId, o.applicationId, o.stage, "withdrawn", "system:placement_lock", null, "Withdrawn: placed elsewhere");
      await emit(r, cfg.tenantId, "submittal_withdrawn", { application_id: o.applicationId, candidate_id: offer.candidateId }, { surface: "api", metric: "guardrail" });
    }
  }
  const req = await r.getRequisition(cfg.tenantId, offer.requisitionId);
  if (req) {
    const hired = (await r.listApplicationsByRequisition(cfg.tenantId, req.requisitionId)).filter((a) => a.stage === "hired").length;
    if (hired >= req.openings) await r.updateRequisition(cfg.tenantId, req.requisitionId, { status: "filled" });
  }
  void actor;
}

export async function cancelOffer(r: Repo, cfg: TenantConfig, actor: Actor, offerId: string, reason: string) {
  const offer = await r.getOffer(cfg.tenantId, offerId);
  if (!offer) throw new HttpError(404, "Offer not found");
  if (offer.status === "delivered") throw new HttpError(409, `Already delivered to ${cfg.terminology.handoffSystemName}: contact HR to reverse.`);
  const changed = await r.updateOffer(cfg.tenantId, offerId, ["held", "failed", "rejected"], { status: "cancelled" });
  if (!changed) throw new HttpError(409, "The offer changed meanwhile. Refresh.");
  await audit(r, actor, "OFFER_CANCELLED", offer.candidateId, `offer=${offerId} reason_len=${reason.length}`);
  await emit(r, cfg.tenantId, "hire_cancelled", { offer_id: offerId }, { actorRole: actor.role, surface: "workbench", metric: "handoff_latency" });
}

/** Retry every held hand-off (called when the payroll lock lifts, or manually). */
export async function releaseHeld(r: Repo, cfg: TenantConfig, actor: Actor, origin: string) {
  const held = await r.listOffers(cfg.tenantId, { status: "held" });
  let delivered = 0;
  for (const o of held) {
    const res = await deliverOffer(r, cfg, actor, o.offerId, origin).catch(() => null);
    if (res?.status === "delivered") delivered++;
  }
  if (held.length) await emit(r, cfg.tenantId, "handoff_released", { held: held.length, delivered }, { actorRole: actor.role, surface: "api", metric: "handoff_latency" });
  return { held: held.length, delivered };
}

/** Recruiter-entered quality signals (Codility, English readiness). */
export async function setQuality(r: Repo, cfg: TenantConfig, actor: Actor, candidateId: string, input: { codilityScore?: number | null; english?: string | null }) {
  if (!cfg.features.qualitySignals) throw new HttpError(404, "Not available for your organisation.");
  const c = await visibleCandidate(r, actor, candidateId);
  const q = { ...(c.quality ?? {}) };
  if (input.codilityScore != null) {
    if (input.codilityScore < 0 || input.codilityScore > 100) throw new HttpError(400, "Codility score must be 0–100.");
    q.codility = { score: input.codilityScore, pass: input.codilityScore >= 60, at: now() };
  }
  if (input.english) {
    if (!["A2", "B1", "B2", "C1", "C2"].includes(input.english)) throw new HttpError(400, "Pick a CEFR level.");
    q.english = input.english as "A2";
  }
  await r.updateCandidate(cfg.tenantId, candidateId, { quality: q });
  await audit(r, actor, "QUALITY_SIGNAL_SET", candidateId, `codility=${q.codility?.score ?? "-"} english=${q.english ?? "-"}`);
}

/** Bench roll-off sync (ERP → ATS): engineers rolling off client work join the pool as internal supply. */
export async function upsertBenchRolloff(r: Repo, cfg: TenantConfig, input: { employeeRef: string; fullName: string; email: string; headline: string; yearsExperience: number; skills: string[]; rolloffDate: string; cvText?: string }) {
  if (!cfg.features.benchSupply) throw new HttpError(404, "Bench sync is not enabled for this tenant.");
  const emailNorm = normalizeEmail(input.email);
  if (!emailNorm) throw new HttpError(400, "email is required");
  const existing = (await r.findCandidateByContact(cfg.tenantId, emailNorm, null))[0];
  const at = now();
  if (existing) {
    await r.updateCandidate(cfg.tenantId, existing.candidateId, { supply: { type: "internal_bench", rolloffDate: input.rolloffDate, agency: null }, availability: "available" });
    return { candidateId: existing.candidateId, created: false };
  }
  const pages = textToPages(input.cvText || `${input.headline}\nSkills: ${input.skills.join(", ")}\n${input.yearsExperience} years of experience.`);
  const c: Candidate = {
    candidateId: uid("cand").toUpperCase().replace("CAND_", "C-"),
    tenantId: cfg.tenantId,
    requisitionIds: [],
    fullName: input.fullName.trim(),
    headline: input.headline,
    yearsExperience: input.yearsExperience,
    location: "Ho Chi Minh City",
    languages: ["vi", "en"],
    podId: undefined,
    exclusivityLock: false,
    confidentialityTier: "standard",
    source: "manual",
    pages,
    appliedAt: at,
    email: input.email,
    phone: null,
    emailNorm,
    phoneNorm: null,
    skills: input.skills,
    consent: { status: "verified", at },
    availability: "available",
    sources: [{ board: "bench_erp", ref: input.employeeRef, at }],
    supply: { type: "internal_bench", rolloffDate: input.rolloffDate, agency: null },
    extraction: extractionCoverage(pages),
    createdBy: "system:bench_erp",
    updatedAt: at,
  };
  await r.createCandidate(c);
  await r.audit({ tenantId: cfg.tenantId, actorId: "system:bench_erp", role: "system", action: "BENCH_ROLLOFF_SYNCED", target: c.candidateId, detail: `ref=${input.employeeRef} rolloff=${input.rolloffDate}` });
  return { candidateId: c.candidateId, created: true };
}
