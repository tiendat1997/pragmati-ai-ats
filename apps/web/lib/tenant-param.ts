import type { TenantId } from "@pragmati/core/client";
import { isTenantId } from "@pragmati/tenants";

export async function tenantFrom(searchParams: Promise<Record<string, string | string[] | undefined>>): Promise<TenantId> {
  const sp = await searchParams;
  const t = Array.isArray(sp.tenant) ? sp.tenant[0] : sp.tenant;
  return isTenantId(t) ? t : "silico";
}
