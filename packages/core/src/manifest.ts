/**
 * SHARED CORE — capability manifest: the single source of truth for the 60–75% shared-core
 * proof. Measured across functional modules, workflows, services, API contracts and base UI
 * components (NOT lines of code), weighted by build + maintenance effort points (1–5).
 * `location` points at the code that implements each capability so the claim is auditable.
 */

export type Layer = "shared_core" | "tenant_config" | "tenant_adapter";
export type Category = "Workflow" | "AI orchestration" | "Guardrail" | "Platform service" | "API contract" | "UI component" | "Integration";

export interface Capability {
  id: string;
  name: string;
  category: Category;
  layer: Layer;
  effort: number; // build+maintain effort points
  tenants: ("carbon_bank" | "silico")[];
  location: string;
}

const BOTH: Capability["tenants"] = ["carbon_bank", "silico"];

export const CAPABILITIES: Capability[] = [
  // ---------------- Shared core (one implementation, both tenants) ----------------
  { id: "C01", name: "Requisition & candidate domain model + API contract", category: "API contract", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/types.ts, docs/api/openapi.yaml" },
  { id: "C02", name: "Full multi-page CV extraction (no 4,096-char slice)", category: "AI orchestration", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/engine.ts" },
  { id: "C03", name: "Tier-1 deterministic skill-taxonomy scorer", category: "AI orchestration", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/scoring.ts" },
  { id: "C04", name: "LLM top-K re-rank orchestration", category: "AI orchestration", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/engine.ts" },
  { id: "C05", name: "PII redaction gateway (Decree 13 / GDPR)", category: "Guardrail", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/pii.ts" },
  { id: "C06", name: "Prompt-injection sandbox", category: "Guardrail", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/injection.ts" },
  { id: "C07", name: "Strict JSON rubric validation + grounding", category: "Guardrail", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/rubric.ts" },
  { id: "C08", name: "Confidence bands + HITL state machine (no auto-reject)", category: "Workflow", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/bands.ts" },
  { id: "C09", name: "Content-hash score cache", category: "Platform service", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/db/src/*" },
  { id: "C10", name: "FinOps cost cap & quota meter", category: "Guardrail", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/finops.ts" },
  { id: "C11", name: "Circuit breaker + deterministic fallback", category: "Platform service", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/circuit.ts" },
  { id: "C12", name: "Per-tenant feature flags & AI kill-switch", category: "Platform service", layer: "shared_core", effort: 2, tenants: BOTH, location: "apps/web/app/api/flags" },
  { id: "C13", name: "Telemetry event bus (JSON schema v1, PII-safe)", category: "Platform service", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/telemetry.ts" },
  { id: "C14", name: "Pre-retrieval RBAC / client-pod isolation", category: "Guardrail", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/rbac.ts" },
  { id: "C15", name: "Append-only decision audit log", category: "Platform service", layer: "shared_core", effort: 1, tenants: BOTH, location: "packages/db/src/store.ts" },
  { id: "C16", name: "Seat-less guest review tokens (HMAC, time-boxed)", category: "Workflow", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/crypto.ts" },
  { id: "C17", name: "Base UI kit: EvidenceCard, AsyncBatchDrawer, CostGuardPill, Inspector", category: "UI component", layer: "shared_core", effort: 4, tenants: BOTH, location: "apps/web/components/*" },
  { id: "C18", name: "Shortlist workbench workflow (screen → review → decide)", category: "Workflow", layer: "shared_core", effort: 3, tenants: BOTH, location: "apps/web/components/Workbench.tsx" },
  { id: "C19", name: "Port interfaces (LLM, HCM, Approval, Hand-off)", category: "API contract", layer: "shared_core", effort: 1, tenants: BOTH, location: "packages/core/src/ports.ts" },
  { id: "C20", name: "Authentication: scrypt passwords, signed sessions, lockout", category: "Platform service", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/auth.ts, apps/web/lib/auth.ts" },
  { id: "C21", name: "Role-permission matrix", category: "Platform service", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/permissions.ts" },
  { id: "C22", name: "Tenant user administration (invite, roles, reset, deactivate)", category: "Workflow", layer: "shared_core", effort: 2, tenants: BOTH, location: "apps/web/app/(app)/admin/users" },
  { id: "C23", name: "Application pipeline state machine + board", category: "Workflow", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/workflow.ts" },
  { id: "C24", name: "Unified board import + email/phone dedupe", category: "Workflow", layer: "shared_core", effort: 3, tenants: BOTH, location: "packages/core/src/imports.ts, identity.ts" },
  { id: "C25", name: "Talent pool search, profiles, pod-private notes", category: "Workflow", layer: "shared_core", effort: 2, tenants: BOTH, location: "apps/web/app/(app)/candidates" },
  { id: "C26", name: "Offer & hand-off orchestration (held / retry / cancel)", category: "Workflow", layer: "shared_core", effort: 3, tenants: BOTH, location: "apps/web/lib/workflow.ts" },
  { id: "C27", name: "Approvals inbox & approval rounds", category: "Workflow", layer: "shared_core", effort: 2, tenants: BOTH, location: "apps/web/app/(app)/approvals" },
  { id: "C28", name: "Design-system token layer (PRG-DS v2) + data-tenant override contract", category: "UI component", layer: "shared_core", effort: 3, tenants: BOTH, location: "apps/web/app/globals.css, components/AppShell.tsx" },
  { id: "C29", name: "CV-INGEST coverage badge (page/char coverage, scanned-page OCR queue)", category: "AI orchestration", layer: "shared_core", effort: 2, tenants: BOTH, location: "packages/core/src/imports.ts → extractionCoverage, components/signals.tsx" },
  { id: "C30", name: "Zero-login guest portal: split pane, approve / hold / pass, feedback to pool", category: "UI component", layer: "shared_core", effort: 2, tenants: BOTH, location: "components/GuestReview.tsx, lib/guest.ts" },
  { id: "C31", name: "Shortlists & review-link tracker", category: "Workflow", layer: "shared_core", effort: 2, tenants: BOTH, location: "apps/web/app/(app)/shortlists" },

  // ---------------- Tenant configuration (same code, different values) ----------------
  { id: "K01", name: "Brand theme tokens & terminology", category: "UI component", layer: "tenant_config", effort: 2, tenants: BOTH, location: "packages/tenants/src/*.ts → theme" },
  { id: "K02", name: "Band thresholds, AI budget, top-K, personas, pods", category: "Workflow", layer: "tenant_config", effort: 2, tenants: BOTH, location: "packages/tenants/src/*.ts" },
  { id: "K03", name: "Compliance policy pack (residency, retention, guest-link TTL)", category: "Guardrail", layer: "tenant_config", effort: 3, tenants: BOTH, location: "packages/tenants/src/*.ts → policy" },
  { id: "K04", name: "Integration endpoints, payroll-lock window, webhook mapping", category: "Integration", layer: "tenant_config", effort: 2, tenants: BOTH, location: "packages/tenants/src/*.ts → integration" },
  { id: "K05", name: "Bilingual copy & guest-portal wording (VI/EN)", category: "UI component", layer: "tenant_config", effort: 2, tenants: BOTH, location: "packages/tenants/src/*.ts → terminology" },
  { id: "K06", name: "Hiring rules & stage terminology (required HCM fields, placement lock)", category: "Workflow", layer: "tenant_config", effort: 2, tenants: BOTH, location: "packages/tenants/src/*.ts → hiring, stageLabels" },
  { id: "K07", name: "UI contract: shell layout, density, white-label wordmark, FinOps visibility, feature flags", category: "UI component", layer: "tenant_config", effort: 2, tenants: BOTH, location: "packages/tenants/src/*.ts → ui, features" },

  // ---------------- Tenant adapters (tenant-specific code behind a port) ----------------
  { id: "A01", name: "PeopleCore HCM adapter (positions, branches, CCCD validation)", category: "Integration", layer: "tenant_adapter", effort: 3, tenants: ["carbon_bank"], location: "packages/adapters/src/hcm.ts" },
  { id: "A02", name: "Parallel matrix quorum (Branch + Risk Committee)", category: "Workflow", layer: "tenant_adapter", effort: 3, tenants: ["carbon_bank"], location: "packages/adapters/src/approval.ts" },
  { id: "A03", name: "VN-PaySync hand-off with 48h payroll-lock hold & release", category: "Integration", layer: "tenant_adapter", effort: 4, tenants: ["carbon_bank"], location: "packages/adapters/src/handoff.ts" },
  { id: "A04", name: "Standalone no-HCM adapter (client_pod_id workspace)", category: "Integration", layer: "tenant_adapter", effort: 1, tenants: ["silico"], location: "packages/adapters/src/hcm.ts" },
  { id: "A05", name: "Guest client sign-off approval", category: "Workflow", layer: "tenant_adapter", effort: 2, tenants: ["silico"], location: "packages/adapters/src/approval.ts" },
  { id: "A06", name: "Bench-Allocation ERP signed webhook (<500ms, nightly-lock outbox, HTTP 409 reconcile)", category: "Integration", layer: "tenant_adapter", effort: 4, tenants: ["silico"], location: "packages/adapters/src/handoff.ts" },
  { id: "A07", name: "Bench ERP inbound demand API (HMAC, idempotent)", category: "Integration", layer: "tenant_adapter", effort: 3, tenants: ["silico"], location: "apps/web/app/api/v1/erp/requisitions" },
  { id: "A08", name: "SIL-BlindCVRedactor: server-side two-pass blind profile + NDA aliases + residual scan", category: "Guardrail", layer: "tenant_adapter", effort: 3, tenants: ["silico"], location: "packages/core/src/redaction.ts (flag blindCvRedactor), app/(app)/candidates/[id]/blind" },
  { id: "A09", name: "Blind multi-pod soft/hard lock + collision banner", category: "Workflow", layer: "tenant_adapter", effort: 2, tenants: ["silico"], location: "packages/core/src/workflow.ts → podLockFor (flag multiPodLocking)" },
  { id: "A10", name: "Bench roll-off sync, agency 180-day ownership, Codility/English quality gate", category: "Integration", layer: "tenant_adapter", effort: 2, tenants: ["silico"], location: "apps/web/app/api/v1/erp/bench-rolloffs, lib/workflow.ts" },
  { id: "A11", name: "Salary-edit auto-freeze + PeopleCore budget band guardrail (+15%)", category: "Guardrail", layer: "tenant_adapter", effort: 3, tenants: ["carbon_bank"], location: "packages/core/src/workflow.ts → budgetCheck, lib/workflow.ts → createOffer" },
  { id: "A12", name: "Core Banking IT pre-start feed (48h before start)", category: "Integration", layer: "tenant_adapter", effort: 1, tenants: ["carbon_bank"], location: "lib/workflow.ts → Offer.itFeedAt" },
];

export interface SharedCoreReport {
  scope: "platform" | "carbon_bank" | "silico";
  sharedEffort: number;
  configEffort: number;
  adapterEffort: number;
  totalEffort: number;
  sharedPct: number;
  sharedCount: number;
  totalCount: number;
  withinMandate: boolean;
}

export function sharedCoreReport(scope: SharedCoreReport["scope"] = "platform"): SharedCoreReport {
  const caps = scope === "platform" ? CAPABILITIES : CAPABILITIES.filter((c) => c.tenants.includes(scope));
  const sum = (l: Layer) => caps.filter((c) => c.layer === l).reduce((s, c) => s + c.effort, 0);
  const sharedEffort = sum("shared_core");
  const configEffort = sum("tenant_config");
  const adapterEffort = sum("tenant_adapter");
  const totalEffort = sharedEffort + configEffort + adapterEffort;
  const sharedPct = Math.round((sharedEffort / totalEffort) * 1000) / 10;
  return {
    scope,
    sharedEffort,
    configEffort,
    adapterEffort,
    totalEffort,
    sharedPct,
    sharedCount: caps.filter((c) => c.layer === "shared_core").length,
    totalCount: caps.length,
    withinMandate: sharedPct >= 60 && sharedPct <= 75,
  };
}
