import type { HcmPort, Requisition } from "@pragmati/core";

/** Carbon Bank: PeopleCore (FEAT-01) system-of-record lookups (mocked). */
export class PeopleCoreHcm implements HcmPort {
  readonly name = "peoplecore";
  private positions: Record<string, { label: string; costCenter: string; budgetLedger: string }> = {
    "POS-CB-4410": { label: "Saigon Tower Branch · Retail Teller", costCenter: "CC-RET-D1", budgetLedger: "GL-CB-2026-RETAIL-09" },
    "POS-CB-5120": { label: "Operational Risk · Head Office", costCenter: "CC-RISK-HO", budgetLedger: "GL-CB-2026-RISK-02" },
    "POS-CB-6230": { label: "Retail Credit · Thu Duc Hub", costCenter: "CC-CRD-TD", budgetLedger: "GL-CB-2026-CREDIT-04" },
    "POS-CB-9901": { label: "Executive Board · Treasury", costCenter: "CC-EXEC", budgetLedger: "GL-CB-2026-EXEC-L9" },
  };
  describePosition(req: Requisition) {
    return req.hcmPositionId ? this.positions[req.hcmPositionId] ?? null : null;
  }
  listPositions() {
    return Object.entries(this.positions).map(([positionId, p]) => ({ positionId, label: p.label, costCenter: p.costCenter, tier: (p.budgetLedger.includes("EXEC") ? "exec_band_L9" : "standard") as "standard" | "exec_band_L9" }));
  }
  private branches = [
    { code: "BR-D1-SGT", name: "Saigon Tower Branch (District 1)" },
    { code: "BR-D3-VTS", name: "Vo Thi Sau Branch (District 3)" },
    { code: "BR-TD-HUB", name: "Thu Duc Hub" },
    { code: "BR-HN-HK", name: "Hoan Kiem Branch (Hanoi)" },
    { code: "BR-DN-HC", name: "Hai Chau Branch (Da Nang)" },
    { code: "HO-RISK", name: "Head Office — Operational Risk" },
    { code: "HO-EXEC", name: "Head Office — Executive Board" },
  ];
  /** Mirror of PeopleCore's existing workforce national IDs (simulator data). */
  private existingWorkforceIds = new Set(["079090001234", "079085004321"]);
  listBranches() {
    return this.branches;
  }
  validateHire(input: { nationalId?: string | null; branchCode?: string | null }, inFlight: string[]) {
    const errors: string[] = [];
    const id = (input.nationalId ?? "").replace(/\s/g, "");
    if (!id) errors.push("national_id_missing: National ID (CCCD) is required by PeopleCore.");
    else if (!/^\d{12}$/.test(id)) errors.push("national_id_format: National ID must be exactly 12 digits.");
    else if (this.existingWorkforceIds.has(id)) errors.push("national_id_duplicate: This national ID already belongs to a PeopleCore employee.");
    else if (inFlight.includes(id)) errors.push("national_id_in_flight: Another hire with this national ID is already in progress.");
    if (!input.branchCode) errors.push("branch_code_missing: Branch code is required by PeopleCore.");
    else if (!this.branches.some((b) => b.code === input.branchCode)) errors.push("branch_code_unknown: Branch code is not in PeopleCore.");
    return errors;
  }
}

/**
 * Silico: standalone. No HCM, no dummy rows — the requisition carries client_pod_id instead.
 * (Retires the 1,900 dummy hcm_employees rows AMs injected to satisfy NOT NULL FKs — CLUE-1.)
 */
export class NoHcm implements HcmPort {
  readonly name = "none";
  describePosition() {
    return null;
  }
  listPositions() {
    return [];
  }
  listBranches() {
    return [];
  }
  validateHire() {
    return [];
  }
}
