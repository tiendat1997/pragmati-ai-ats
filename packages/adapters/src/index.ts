/**
 * Adapter registry — the ONLY place where tenant configuration selects tenant-specific code.
 * Adding a third client = a TenantConfig file + (at most) new adapters behind existing ports.
 */
import type { TenantAdapters, TenantConfig } from "@pragmati/core";
import { GuestClientApproval, MatrixQuorumApproval } from "./approval.ts";
import { BenchErpWebhookHandoff, VnPaySyncHandoff } from "./handoff.ts";
import { NoHcm, PeopleCoreHcm } from "./hcm.ts";
import { AnthropicLlm, MockLlm } from "./llm.ts";

export function resolveAdapters(cfg: TenantConfig, env: { anthropicKey?: string; anthropicModel?: string } = {}): TenantAdapters {
  const llm = env.anthropicKey ? new AnthropicLlm(env.anthropicKey, env.anthropicModel || "claude-haiku-4-5") : new MockLlm();
  return {
    llm,
    hcm: cfg.adapters.hcm === "peoplecore" ? new PeopleCoreHcm() : new NoHcm(),
    approval: cfg.adapters.approval === "matrix_quorum" ? new MatrixQuorumApproval() : new GuestClientApproval(),
    handoff: cfg.adapters.handoff === "vn_paysync" ? new VnPaySyncHandoff() : new BenchErpWebhookHandoff(),
  };
}

export * from "./approval.ts";
export * from "./handoff.ts";
export * from "./hcm.ts";
export * from "./llm.ts";
