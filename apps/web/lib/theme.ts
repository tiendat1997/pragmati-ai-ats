import type { CSSProperties } from "react";
import type { TenantConfig } from "@pragmati/core/client";

/**
 * Theming is CSS-only now: Pragmati DS v2.0 tokens in :root, Silico DS v1.0 as a
 * [data-tenant="silico"] override layer (globals.css). Components never receive colours.
 */
export function themeVars(_cfg: TenantConfig | null): CSSProperties {
  return {};
}

export function dataTenant(cfg: TenantConfig | null | undefined): string {
  return cfg?.ui.dataTenant ?? "pragmati";
}
