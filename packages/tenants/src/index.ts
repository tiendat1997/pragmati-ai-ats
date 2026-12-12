import type { TenantConfig, TenantId } from "@pragmati/core/client";
import { carbonBank } from "./carbon-bank.ts";
import { silico } from "./silico.ts";

export const TENANTS: Record<TenantId, TenantConfig> = {
  carbon_bank: carbonBank,
  silico,
};

export const TENANT_IDS = Object.keys(TENANTS) as TenantId[];

export function getTenant(id: string | null | undefined): TenantConfig {
  const t = TENANTS[(id ?? "") as TenantId];
  if (!t) throw new Error(`Unknown tenant: ${id}`);
  return t;
}

export function isTenantId(id: unknown): id is TenantId {
  return typeof id === "string" && id in TENANTS;
}

export { carbonBank, silico };
