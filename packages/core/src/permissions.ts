/**
 * SHARED CORE — role-based permissions. One matrix for every tenant; which roles a tenant
 * uses is configuration. Data scoping (tenant, pod, confidentiality tier) is separate: rbac.ts.
 */
import type { Role } from "./types.ts";

export type Permission =
  | "requisition.view"
  | "requisition.manage"
  | "candidate.view"
  | "candidate.manage"
  | "candidate.import"
  | "pipeline.move"
  | "screening.run"
  | "shortlist.share"
  | "approval.vote"
  | "offer.manage"
  | "notes.write"
  | "users.manage"
  | "settings.manage"
  | "audit.view"
  | "insights.view"
  | "platform.manage";

const MATRIX: Record<Role, Permission[]> = {
  platform_admin: ["settings.manage", "audit.view", "insights.view", "platform.manage"],
  tenant_admin: [
    "requisition.view",
    "requisition.manage",
    "candidate.view",
    "candidate.manage",
    "candidate.import",
    "pipeline.move",
    "screening.run",
    "shortlist.share",
    "offer.manage",
    "notes.write",
    "users.manage",
    "settings.manage",
    "audit.view",
    "insights.view",
  ],
  recruiter: [
    "requisition.view",
    "requisition.manage",
    "candidate.view",
    "candidate.manage",
    "candidate.import",
    "pipeline.move",
    "screening.run",
    "shortlist.share",
    "offer.manage",
    "notes.write",
    "insights.view",
  ],
  hr_exec: ["requisition.view", "candidate.view", "insights.view", "audit.view"],
  hiring_manager: ["requisition.view", "approval.vote"],
  branch_manager: ["approval.vote"],
  risk_committee: ["approval.vote"],
  external_guest: [],
};

export function can(role: Role, p: Permission): boolean {
  return MATRIX[role]?.includes(p) ?? false;
}

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: "Pragmati platform admin (FDE)",
  tenant_admin: "Talent admin",
  recruiter: "Recruiter",
  hr_exec: "HR executive (read-only)",
  hiring_manager: "Hiring manager",
  branch_manager: "Branch manager (approver)",
  risk_committee: "Risk committee (approver)",
  external_guest: "External guest",
};
