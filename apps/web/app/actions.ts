"use server";
/**
 * Server actions for every form in the app. Each one: authenticate → authorise → validate →
 * call the workflow service → revalidate. Errors come back as messages, never stack traces.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { breakerFor, can, generateTempPassword, hashPassword, passwordProblems, signSession, SESSION_TTL_MS, uid, verifyPassword, type FeatureFlags, type Role, type Stage, type TenantId } from "@pragmati/core";
import { TENANTS, isTenantId } from "@pragmati/tenants";
import { seedDatabase } from "@pragmati/db";
import { SESSION_COOKIE, requireTenantUser, requireUser } from "@/lib/auth";
import { HttpError, emit, repo, sessionSecret } from "@/lib/server";
import { extractCv } from "@/lib/pdf";
import * as wf from "@/lib/workflow";

export interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  data?: Record<string, unknown>;
}

const fail = (e: unknown): ActionResult => {
  if (e instanceof HttpError) return { ok: false, error: e.message };
  if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
  console.error(e);
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
};

async function origin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (fd: FormData, k: string, d = 0) => {
  const n = Number(fd.get(k));
  return Number.isFinite(n) ? n : d;
};

// ============================================================ auth
const LOCK_AFTER = 5;
const LOCK_MINUTES = 10;

export async function loginAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const email = str(fd, "email").toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!email || !password) return { ok: false, error: "Enter your work email and password." };
  const r = await repo();
  const u = await r.findUserByEmail(email);
  const generic = { ok: false, error: "Email or password is incorrect." };
  if (!u || !u.active) return generic;
  if (u.lockedUntil && u.lockedUntil > new Date().toISOString()) return { ok: false, error: `Too many attempts. Try again after ${new Date(u.lockedUntil).toLocaleTimeString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })} ICT.` };
  if (!verifyPassword(password, u.passwordHash)) {
    const failed = u.failedLogins + 1;
    await r.updateUser(u.userId, { failedLogins: failed >= LOCK_AFTER ? 0 : failed, lockedUntil: failed >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null });
    await r.audit({ tenantId: u.tenantId ?? "platform", actorId: u.userId, role: u.role, action: "LOGIN_FAILED", target: u.userId, detail: `attempt=${failed}` });
    return generic;
  }
  await r.updateUser(u.userId, { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date().toISOString() });
  await r.audit({ tenantId: u.tenantId ?? "platform", actorId: u.userId, role: u.role, action: "LOGIN", target: u.userId, detail: "password" });
  if (u.tenantId) await emit(r, u.tenantId, "user_login", { role: u.role }, { actorRole: u.role, surface: "workbench", metric: "adoption" });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, signSession({ uid: u.userId, sv: u.sessionVersion, exp: Date.now() + SESSION_TTL_MS }, sessionSecret()), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  const next = str(fd, "next");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
}

export async function logoutAction() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

export async function changePasswordAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const me = await requireUser();
    const r = await repo();
    const u = (await r.getUser(me.userId))!;
    if (!verifyPassword(String(fd.get("current") ?? ""), u.passwordHash)) return { ok: false, error: "Current password is incorrect." };
    const next = String(fd.get("next") ?? "");
    if (next !== String(fd.get("confirm") ?? "")) return { ok: false, error: "The new passwords don't match." };
    const p = passwordProblems(next);
    if (p) return { ok: false, error: p };
    await r.updateUser(u.userId, { passwordHash: hashPassword(next), sessionVersion: u.sessionVersion + 1 });
    await r.audit({ tenantId: u.tenantId ?? "platform", actorId: u.userId, role: u.role, action: "PASSWORD_CHANGED", target: u.userId, detail: "self" });
    const jar = await cookies();
    jar.set(SESSION_COOKIE, signSession({ uid: u.userId, sv: u.sessionVersion + 1, exp: Date.now() + SESSION_TTL_MS }, sessionSecret()), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_TTL_MS / 1000 });
    return { ok: true, message: "Password changed. Other sessions were signed out." };
  } catch (e) {
    return fail(e);
  }
}

// ============================================================ requisitions
const SkillsText = z.string().min(1, "Add at least one skill");
function parseSkills(text: string) {
  // "go:3, postgresql:3 (postgres), redis:2" → weighted skills with optional aliases
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = /^(.+?)(?::\s*([123]))?\s*(?:\(([^)]*)\))?$/.exec(s)!;
      return { skill: m[1].trim().toLowerCase(), weight: Number(m[2] ?? 2), aliases: m[3] ? m[3].split(/[|/]/).map((a) => a.trim().toLowerCase()).filter(Boolean) : undefined };
    })
    .slice(0, 15);
}

export async function createRequisitionAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  let id: string;
  try {
    const u = await requireTenantUser("requisition.manage");
    const r = await repo();
    const skills = parseSkills(SkillsText.parse(str(fd, "skills")));
    const req = await wf.createRequisition(r, u.cfg, u.actor, {
      title: z.string().min(3, "Title is too short").parse(str(fd, "title")),
      titleLocal: str(fd, "titleLocal"),
      location: z.string().min(2, "Add a location").parse(str(fd, "location")),
      minYears: num(fd, "minYears"),
      openings: Math.max(1, num(fd, "openings", 1)),
      jdText: str(fd, "jdText"),
      skills,
      hcmPositionId: str(fd, "hcmPositionId") || undefined,
      branchCode: str(fd, "branchCode") || undefined,
      podId: u.actor.podId ?? (str(fd, "podId") || undefined),
    });
    id = req.requisitionId;
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/requisitions");
  redirect(`/requisitions/${id}`);
}

export async function updateRequisitionAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const u = await requireTenantUser("requisition.manage");
    const r = await repo();
    const id = str(fd, "requisitionId");
    const status = str(fd, "status") as "open" | "on_hold" | "filled" | "closed" | "";
    await wf.updateRequisition(r, u.actor, id, {
      title: str(fd, "title") || undefined,
      titleLocal: fd.has("titleLocal") ? str(fd, "titleLocal") : undefined,
      location: str(fd, "location") || undefined,
      minYears: fd.has("minYears") ? num(fd, "minYears") : undefined,
      openings: fd.has("openings") ? Math.max(1, num(fd, "openings", 1)) : undefined,
      jdText: fd.has("jdText") ? str(fd, "jdText") : undefined,
      skills: fd.has("skills") ? parseSkills(str(fd, "skills")) : undefined,
      status: status || undefined,
    });
    revalidatePath(`/requisitions/${id}`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

// ============================================================ candidates
export async function createCandidateAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  let id: string;
  try {
    const u = await requireTenantUser("candidate.manage");
    const r = await repo();
    const file = fd.get("cv");
    let pages: { page: number; text: string }[] | undefined;
    let cvText = str(fd, "cvText");
    if (file instanceof File && file.size > 0) {
      const x = await extractCv(file);
      pages = x.pages;
      cvText = x.text;
    }
    const c = await wf.createCandidate(
      r,
      u.cfg,
      u.actor,
      {
        fullName: z.string().min(2, "Enter the candidate's name").parse(str(fd, "fullName")),
        email: str(fd, "email") || undefined,
        phone: str(fd, "phone") || undefined,
        headline: str(fd, "headline"),
        location: str(fd, "location"),
        yearsExperience: num(fd, "yearsExperience"),
        skills: str(fd, "skills").split(/[,;\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 25),
        cvText,
        pages,
        consentVerified: fd.get("consent") === "on",
        confidential: fd.get("confidential") === "on",
        exclusiveToPod: fd.get("exclusive") === "on",
        source: (str(fd, "source") as never) || "manual",
        supplyType: (str(fd, "supplyType") as never) || undefined,
        agencyName: str(fd, "agencyName") || undefined,
        rolloffDate: str(fd, "rolloffDate") || undefined,
      },
      str(fd, "requisitionId") || undefined,
    );
    id = c.candidateId;
  } catch (e) {
    if (e instanceof HttpError && e.message.startsWith("DUPLICATE:")) {
      return { ok: false, error: "This person is already in your talent pool (matched on email or phone).", data: { duplicateId: e.message.slice(10) } };
    }
    return fail(e);
  }
  revalidatePath("/candidates");
  redirect(`/candidates/${id}`);
}

export async function importAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  let jobId: string;
  try {
    const u = await requireTenantUser("candidate.import");
    const r = await repo();
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a board export file." };
    if (file.size > 10 * 1024 * 1024) return { ok: false, error: "File is larger than 10 MB." };
    const job = await wf.importBoardFile(r, u.cfg, u.actor, file.name, await file.text(), str(fd, "requisitionId") || null);
    jobId = job.jobId;
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/candidates");
  redirect(`/imports/${jobId}`);
}

export async function addToRequisitionAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const u = await requireTenantUser("pipeline.move");
    const r = await repo();
    const cid = str(fd, "candidateId");
    const rid = str(fd, "requisitionId");
    if (!rid) return { ok: false, error: "Choose a requisition." };
    await wf.addToRequisition(r, u.actor, cid, rid);
    revalidatePath(`/candidates/${cid}`);
    revalidatePath(`/requisitions/${rid}`);
    return { ok: true, message: "Added to the pipeline (Sourced)." };
  } catch (e) {
    return fail(e);
  }
}

export async function addNoteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const u = await requireTenantUser("notes.write");
    const r = await repo();
    const cid = str(fd, "candidateId");
    await wf.addNote(r, u.actor, cid, str(fd, "body"));
    revalidatePath(`/candidates/${cid}`);
    return { ok: true, message: "Note added (visible to your team only)." };
  } catch (e) {
    return fail(e);
  }
}

// ============================================================ pipeline
export async function moveStageAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const u = await requireTenantUser("pipeline.move");
    const r = await repo();
    const salary = Number(str(fd, "proposedSalary").replace(/[^\d]/g, "")) || null;
    await wf.moveStage(r, u.cfg, u.actor, str(fd, "applicationId"), str(fd, "to") as Stage, str(fd, "reasonCode") || null, str(fd, "note") || null, { proposedSalary: salary });
    revalidatePath(`/requisitions/${str(fd, "requisitionId")}`);
    return { ok: true, message: "Moved." };
  } catch (e) {
    return fail(e);
  }
}

export async function shareShortlistAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  let target: string;
  try {
    const u = await requireTenantUser("shortlist.share");
    const r = await repo();
    const rid = str(fd, "requisitionId");
    const ids = fd.getAll("applicationId").map(String);
    const res = await wf.shareShortlist(r, u.cfg, u.actor, rid, ids, await origin());
    revalidatePath(`/requisitions/${rid}`);
    target = `/requisitions/${rid}?shared=${encodeURIComponent(res.url)}&until=${encodeURIComponent(res.expiresAt)}`;
  } catch (e) {
    return fail(e);
  }
  redirect(target);
}

const flashUrl = (path: string, msg: string, tone = "ok") => `${path}?flash=${encodeURIComponent(msg)}&tone=${tone}`;

export async function voteAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  let msg: string;
  try {
    const u = await requireTenantUser("approval.vote");
    const r = await repo();
    const decision = str(fd, "decision") === "approved" ? "approved" : "rejected";
    if (decision === "rejected" && str(fd, "comment").length < 5) return { ok: false, error: "Add a short comment so the recruiter knows why." };
    const state = await wf.castVote(r, u.cfg, { actorId: u.userId, role: u.role }, str(fd, "applicationId"), str(fd, "node"), decision, str(fd, "comment") || undefined);
    msg = state.authorized ? "Approved — all approvals are in; the recruiter can now make the offer." : state.rejectedBy ? "Declined — returned to the recruiter." : "Approved. Waiting for the other approver.";
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/approvals");
  redirect(flashUrl("/approvals", msg));
}

// ============================================================ offers
export async function createOfferAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  let target: string;
  try {
    const u = await requireTenantUser("offer.manage");
    const r = await repo();
    const offer = await wf.createOffer(r, u.cfg, u.actor, str(fd, "applicationId"), { startDate: str(fd, "startDate"), nationalId: str(fd, "nationalId") || undefined, branchCode: str(fd, "branchCode") || undefined, salary: Number(str(fd, "salary").replace(/[^\d]/g, "")) || null }, await origin());
    revalidatePath(`/requisitions/${str(fd, "requisitionId")}`);
    revalidatePath("/offers");
    if (offer.status === "rejected") return { ok: false, error: offer.errors.map((e) => e.split(": ").slice(1).join(": ")).join(" ") };
    target = flashUrl(
      `/requisitions/${str(fd, "requisitionId")}`,
      offer.status === "held"
        ? u.cfg.terminology.heldMessage
        : offer.status === "failed"
          ? `${u.cfg.terminology.handoffSystemName} did not accept the hand-off — it is kept for retry on the Offers page.`
          : `Delivered to ${u.cfg.terminology.handoffSystemName}. Candidate marked ${u.cfg.terminology.stageLabels.hired ?? "Hired"}.`,
      offer.status === "delivered" ? "ok" : "warn",
    );
  } catch (e) {
    if (e instanceof wf.SalaryFrozen) {
      revalidatePath(`/requisitions/${str(fd, "requisitionId")}`);
      revalidatePath("/approvals");
      redirect(flashUrl(`/requisitions/${str(fd, "requisitionId")}`, e.message, "warn"));
    }
    return fail(e);
  }
  redirect(target);
}

export async function offerOpAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const u = await requireTenantUser("offer.manage");
    const r = await repo();
    const op = str(fd, "op");
    if (op === "retry") await wf.deliverOffer(r, u.cfg, u.actor, str(fd, "offerId"), await origin());
    else if (op === "cancel") await wf.cancelOffer(r, u.cfg, u.actor, str(fd, "offerId"), str(fd, "reason"));
    else if (op === "release") {
      const res = await wf.releaseHeld(r, u.cfg, u.actor, await origin());
      revalidatePath("/offers");
      return { ok: true, message: `${res.delivered} of ${res.held} held hand-offs delivered.` };
    }
    revalidatePath("/offers");
    return { ok: true, message: "Done." };
  } catch (e) {
    return fail(e);
  }
}

// ============================================================ users (tenant admin)
const ROLES_FOR_TENANT: Role[] = ["tenant_admin", "recruiter", "hr_exec", "hiring_manager", "branch_manager", "risk_committee"];

export async function createUserAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const me = await requireTenantUser("users.manage");
    const r = await repo();
    const email = z.string().email("Enter a valid email").parse(str(fd, "email").toLowerCase());
    const role = z.enum(ROLES_FOR_TENANT as [Role, ...Role[]]).parse(str(fd, "role"));
    if (await r.findUserByEmail(email)) return { ok: false, error: "A user with this email already exists." };
    const podId = str(fd, "podId") || undefined;
    if (podId && !me.cfg.pods?.some((p) => p.podId === podId)) return { ok: false, error: "Unknown pod." };
    const temp = generateTempPassword();
    const userId = uid("u");
    await r.createUser({
      userId,
      tenantId: me.cfg.tenantId,
      email,
      name: z.string().min(2, "Enter a name").parse(str(fd, "name")),
      title: str(fd, "title"),
      role,
      podId,
      claims: fd.get("execClaim") === "on" && me.claims.includes("hr_exec_comp_authorized") ? ["hr_exec_comp_authorized"] : [],
      passwordHash: hashPassword(temp),
      sessionVersion: 1,
      active: true,
      failedLogins: 0,
      createdAt: new Date().toISOString(),
      createdBy: me.userId,
    });
    await r.audit({ tenantId: me.cfg.tenantId, actorId: me.userId, role: me.role, action: "USER_CREATED", target: userId, detail: `role=${role}${podId ? ` pod=${podId}` : ""}` });
    revalidatePath("/admin/users");
    return { ok: true, message: "User created. Share the temporary password securely; they should change it after signing in.", data: { email, tempPassword: temp } };
  } catch (e) {
    return fail(e);
  }
}

export async function userOpAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const me = await requireTenantUser("users.manage");
    const r = await repo();
    const target = await r.getUser(str(fd, "userId"));
    if (!target || target.tenantId !== me.cfg.tenantId) return { ok: false, error: "User not found." };
    const op = str(fd, "op");
    if (target.userId === me.userId && op !== "reset") return { ok: false, error: "You can't change your own role or access here." };
    if (op === "deactivate" || op === "activate") {
      await r.updateUser(target.userId, { active: op === "activate", sessionVersion: target.sessionVersion + 1 });
    } else if (op === "role") {
      const role = z.enum(ROLES_FOR_TENANT as [Role, ...Role[]]).parse(str(fd, "role"));
      const podId = str(fd, "podId") || undefined;
      await r.updateUser(target.userId, { role, podId, sessionVersion: target.sessionVersion + 1 });
    } else if (op === "reset") {
      const temp = generateTempPassword();
      await r.updateUser(target.userId, { passwordHash: hashPassword(temp), sessionVersion: target.sessionVersion + 1, failedLogins: 0, lockedUntil: null });
      await r.audit({ tenantId: me.cfg.tenantId, actorId: me.userId, role: me.role, action: "PASSWORD_RESET", target: target.userId, detail: "by admin" });
      revalidatePath("/admin/users");
      return { ok: true, message: `Temporary password for ${target.email}`, data: { tempPassword: temp } };
    }
    await r.audit({ tenantId: me.cfg.tenantId, actorId: me.userId, role: me.role, action: `USER_${op.toUpperCase()}`, target: target.userId, detail: op === "role" ? `role=${str(fd, "role")}` : "" });
    revalidatePath("/admin/users");
    return { ok: true, message: "Updated. The user's open sessions were signed out." };
  } catch (e) {
    return fail(e);
  }
}

// ============================================================ settings / flags
export async function setFlagsAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const me = await requireUser("settings.manage");
    const tenantId = str(fd, "tenantId");
    if (!isTenantId(tenantId)) return { ok: false, error: "Unknown tenant" };
    if (me.tenantId && me.tenantId !== tenantId) return { ok: false, error: "You can only change your own organisation's settings." };
    const r = await repo();
    const patch: Partial<FeatureFlags> = {};
    for (const k of ["ai_screening_enabled", "simulate_llm_outage", "simulate_payroll_lock", "guest_review_enabled"] as const) if (fd.has(k)) patch[k] = fd.get(k) === "true";
    if (fd.has("llm_rerank_top_k")) patch.llm_rerank_top_k = Math.max(0, Math.min(25, num(fd, "llm_rerank_top_k")));
    if (fd.has("daily_ai_budget_usd")) patch.daily_ai_budget_usd = Math.max(0, Math.min(1000, num(fd, "daily_ai_budget_usd")));
    const before = await r.getFlags(tenantId as TenantId);
    const after = await r.setFlags(tenantId as TenantId, patch);
    if (patch.simulate_llm_outage === false || patch.ai_screening_enabled === true) breakerFor(tenantId).reset();
    if (fd.get("clearCache") === "1") await r.cacheClear();
    for (const k of Object.keys(patch) as (keyof FeatureFlags)[]) {
      if (before[k] === after[k]) continue;
      await emit(r, tenantId as TenantId, "feature_flag_changed", { flag: k, from: String(before[k]), to: String(after[k]) }, { surface: "inspector", metric: "guardrail" });
      await r.audit({ tenantId: tenantId as TenantId, actorId: me.userId, role: me.role, action: "FLAG_CHANGED", target: k, detail: `${before[k]} → ${after[k]}` });
    }
    let message = "Saved.";
    if (before.simulate_payroll_lock && patch.simulate_payroll_lock === false) {
      const cfg = TENANTS[tenantId as TenantId];
      const actor = { actorId: me.userId, displayName: me.name, tenantId: tenantId as TenantId, role: me.role, claims: [] };
      const res = await wf.releaseHeld(r, cfg, actor, await origin());
      message = `Lock lifted: ${res.delivered} of ${res.held} held hand-offs delivered.`;
    }
    revalidatePath("/admin/settings");
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return fail(e);
  }
}

export async function resetDemoDataAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const me = await requireUser("platform.manage");
    if (str(fd, "confirm") !== "RESET") return { ok: false, error: 'Type RESET to confirm.' };
    const r = await repo();
    const res = await seedDatabase(r);
    breakerFor("carbon_bank").reset();
    breakerFor("silico").reset();
    await r.audit({ tenantId: "platform", actorId: me.userId, role: me.role, action: "DEMO_RESET", target: "all", detail: JSON.stringify(res) });
  } catch (e) {
    return fail(e);
  }
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login?reset=1");
}

export async function permissionCheck(perm: Parameters<typeof can>[1]) {
  const me = await requireUser();
  return can(me.role, perm);
}

export async function setQualityAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const u = await requireTenantUser("candidate.manage");
    const r = await repo();
    const raw = str(fd, "codility");
    await wf.setQuality(r, u.cfg, u.actor, str(fd, "candidateId"), { codilityScore: raw === "" ? null : Number(raw), english: str(fd, "english") || null });
    revalidatePath(`/candidates/${str(fd, "candidateId")}`);
    return { ok: true, message: "Quality signals saved." };
  } catch (e) {
    return fail(e);
  }
}
