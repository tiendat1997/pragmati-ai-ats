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
}
