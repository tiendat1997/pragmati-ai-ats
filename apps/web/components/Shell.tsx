"use client";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { FeatureFlags, TelemetryEvent, TenantConfig, TenantId } from "@pragmati/core/client";
import { TENANTS } from "@pragmati/tenants";
import { api, type Ctx } from "@/lib/client";
import { Inspector } from "./Inspector";

type FlagsByTenant = Record<string, { flags: FeatureFlags; circuit: string }>;

interface Demo {
  ctx: Ctx;
  cfg: TenantConfig;
  setTenant(t: TenantId): void;
  setPersona(p: string): void;
  events: TelemetryEvent[];
  pushEvents(e: TelemetryEvent[]): void;
  refreshEvents(): Promise<void>;
  flags: FlagsByTenant;
  refreshFlags(): Promise<void>;
  inspectorOpen: boolean;
  setInspectorOpen(v: boolean): void;
  toast(msg: string): void;
}

const DemoCtx = createContext<Demo | null>(null);
export const useDemo = () => {
  const d = useContext(DemoCtx);
  if (!d) throw new Error("useDemo outside <Shell>");
  return d;
};

export function themeVars(cfg: TenantConfig): CSSProperties {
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

export function Shell({ initialTenant, active, children }: { initialTenant: TenantId; active: "workbench" | "impact" | "architecture" | "overview"; children: ReactNode }) {
  const [tenant, setTenantState] = useState<TenantId>(initialTenant);
  const cfg = TENANTS[tenant];
  const [persona, setPersona] = useState(cfg.personas[0].actorId);
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [flags, setFlags] = useState<FlagsByTenant>({});
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [toastMsg, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctx = useMemo(() => ({ tenant, persona }), [tenant, persona]);

  const setTenant = useCallback((t: TenantId) => {
    setTenantState(t);
    setPersona(TENANTS[t].personas[0].actorId);
    setEvents([]);
    const u = new URL(window.location.href);
    u.searchParams.set("tenant", t);
    window.history.replaceState(null, "", u.toString());
  }, []);

  const pushEvents = useCallback((incoming: TelemetryEvent[]) => {
    setEvents((prev) => {
      const seen = new Set(prev.map((e) => e.eventId));
      const fresh = incoming.filter((e) => e && !seen.has(e.eventId));
      return [...fresh, ...prev].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 300);
    });
  }, []);

  const refreshEvents = useCallback(async () => {
    try {
      const r = await api<{ events: TelemetryEvent[] }>(ctx, "/api/telemetry?limit=150");
      pushEvents(r.events);
    } catch {
      /* telemetry is best-effort in the UI */
    }
  }, [ctx, pushEvents]);

  const refreshFlags = useCallback(async () => {
    const r = await api<{ tenants: FlagsByTenant }>(ctx, "/api/flags");
    setFlags(r.tenants);
  }, [ctx]);

  const toast = useCallback((m: string) => {
    setToast(m);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    refreshFlags().catch(() => {});
    refreshEvents();
  }, [refreshFlags, refreshEvents]);

  useEffect(() => {
    if (!inspectorOpen) return;
    const id = setInterval(() => {
      refreshEvents();
      refreshFlags().catch(() => {});
    }, 2500);
    return () => clearInterval(id);
  }, [inspectorOpen, refreshEvents, refreshFlags]);

  const value: Demo = { ctx, cfg, setTenant, setPersona, events, pushEvents, refreshEvents, flags, refreshFlags, inspectorOpen, setInspectorOpen, toast };
  const tf = flags[tenant]?.flags;

  return (
    <DemoCtx.Provider value={value}>
      <div style={themeVars(cfg)} data-tenant={tenant} className="themed">
        <header className="topbar">
          <Link href={`/?tenant=${tenant}`} className="brand">
            <span className="glyph">{cfg.theme.logoGlyph}</span>
            <span>
              {cfg.theme.productName}
              <small>{cfg.mode === "standalone" ? "Standalone ATS · powered by Pragmati" : "Pragmati HCM Suite · Integrated mode"}</small>
            </span>
          </Link>
          <nav className="nav">
            <Link className={active === "workbench" ? "active" : ""} href={`/workbench?tenant=${tenant}`}>Workbench</Link>
            <Link className={active === "impact" ? "active" : ""} href={`/impact?tenant=${tenant}`}>Impact</Link>
            <Link className={active === "architecture" ? "active" : ""} href={`/architecture?tenant=${tenant}`}>Shared core</Link>
          </nav>
          <div className="spacer" />
          <div className="seg" role="tablist" aria-label="Client tenant">
            {(Object.keys(TENANTS) as TenantId[]).map((t) => (
              <button key={t} className={t === tenant ? "on" : ""} onClick={() => setTenant(t)} role="tab" aria-selected={t === tenant}>
                {TENANTS[t].name.split(" ")[0] === "Carbon" ? "Carbon Bank" : "Silico"}
              </button>
            ))}
          </div>
          <select className="select" value={persona} onChange={(e) => setPersona(e.target.value)} aria-label="Persona">
            {cfg.personas
              .filter((p) => p.role === "recruiter" || p.role === "hr_exec")
              .map((p) => (
                <option key={p.actorId} value={p.actorId}>
                  {p.displayName} — {p.title}
                </option>
              ))}
          </select>
          <button className="btn primary sm" onClick={() => setInspectorOpen(!inspectorOpen)} aria-pressed={inspectorOpen}>
            ⚙ FDE Inspector <span className="chip" style={{ background: "rgba(255,255,255,.2)", color: "inherit", borderColor: "transparent" }}>{events.length}</span>
          </button>
        </header>
        {active === "workbench" && (
          <div className={`contextbar ${tf?.simulate_payroll_lock && cfg.mode === "hcm_coupled" ? "lock" : ""}`}>
            <strong>{cfg.name}</strong>
            <span className="chip info">{cfg.mode === "hcm_coupled" ? "HCM-integrated (PeopleCore + VN-PaySync)" : "Standalone (no Core HCM)"}</span>
            {cfg.compliance.map((c) => (
              <span key={c} className="chip lock">🔒 {c}</span>
            ))}
            <span className="spacer" />
            {tf && !tf.ai_screening_enabled && <span className="chip bad">AI kill-switch ON — deterministic scoring only</span>}
            {tf?.simulate_llm_outage && <span className="chip warn">LLM outage simulated</span>}
            {tf?.simulate_payroll_lock && cfg.mode === "hcm_coupled" && <span className="chip warn">VN-PaySync 48h lock active: start dates defer to next cycle</span>}
          </div>
        )}
        {children}
        {inspectorOpen && <Inspector />}
        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>
    </DemoCtx.Provider>
  );
}
