import type { CSSProperties } from "react";
import type { TenantConfig } from "@pragmati/core/client";

/** Token-based white-labelling: same components, tenant-specific CSS variables. */
export function themeVars(cfg: TenantConfig | null): CSSProperties {
  if (!cfg) return {};
  const t = cfg.theme;
  return {
    "--primary": t.colorPrimary,
    "--primary-contrast": t.colorPrimaryContrast,
    "--accent": t.colorAccent,
    "--surface": t.colorSurface,
    "--surface-alt": t.colorSurfaceAlt,
    "--border": t.colorBorder,
    "--text": t.colorText,
    "--muted": t.colorTextMuted,
    "--radius": t.radius,
    "--font": t.fontFamily,
  } as CSSProperties;
}
