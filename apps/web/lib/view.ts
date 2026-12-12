import type { TenantConfig } from "@pragmati/core/client";
import { DEFAULT_STAGE_LABELS, type Stage } from "@pragmati/core/client";

export const stageLabel = (cfg: TenantConfig, s: Stage | string) => cfg.terminology.stageLabels[s as Stage] ?? DEFAULT_STAGE_LABELS[s as Stage] ?? s;

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" }) : "—";
export const fmtDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }) + " ICT" : "—";

export const daysSince = (iso?: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000)) : 0);

export const STAGE_TONE: Record<string, string> = {
  sourced: "",
  screening: "info",
  shortlisted: "ok",
  in_review: "warn",
  offer: "lock",
  hired: "ok",
  rejected: "bad",
  withdrawn: "",
};

export const podLabel = (cfg: TenantConfig, podId?: string | null) => (podId ? cfg.pods?.find((p) => p.podId === podId)?.label ?? podId : null);
