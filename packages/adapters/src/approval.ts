import type { ApprovalNode, ApprovalPort, ApprovalVote, Requisition } from "@pragmati/core";

function decide(nodes: ApprovalNode[], votes: ApprovalVote[]) {
  const latest = new Map<string, ApprovalVote>();
  for (const v of votes) latest.set(v.node, v);
  const rejected = [...latest.values()].find((v) => v.decision === "rejected");
  if (rejected) return { authorized: false, pending: [], rejectedBy: rejected.node };
  const pending = nodes.filter((n) => latest.get(n.node)?.decision !== "approved").map((n) => n.node);
  return { authorized: pending.length === 0, pending };
}

/**
 * Carbon Bank: parallel matrix quorum. Branch Manager AND Operational Risk Committee sign
 * in parallel (not a linear manager chain), each with a 48h SLA → escalation.
 * Replaces Carbon_Matrix_Hire_Tracker_v14.xlsm (64% of requisitions offline — CLUE-4).
 */
export class MatrixQuorumApproval implements ApprovalPort {
  readonly name = "matrix_quorum";
  nodes(_req: Requisition): ApprovalNode[] {
    return [
      { node: "branch_manager", label: "Branch Manager", approverRole: "branch_manager", slaHours: 48 },
      { node: "risk_committee", label: "Operational Risk Committee", approverRole: "risk_committee", slaHours: 48 },
    ];
  }
  isAuthorized(votes: ApprovalVote[], req: Requisition) {
    return decide(this.nodes(req), votes);
  }
}

/** Silico: the foreign client's hiring manager signs off through a seat-less guest link. */
export class GuestClientApproval implements ApprovalPort {
  readonly name = "guest_client";
  nodes(_req: Requisition): ApprovalNode[] {
    return [{ node: "client_hiring_manager", label: "Client hiring manager (guest)", approverRole: "external_guest", slaHours: 72 }];
  }
  isAuthorized(votes: ApprovalVote[], req: Requisition) {
    return decide(this.nodes(req), votes);
  }
}
