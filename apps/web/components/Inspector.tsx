"use client";
import { useEffect, useRef, useState } from "react";
import type { FeatureFlags, TenantId } from "@pragmati/core/client";
import { TENANTS } from "@pragmati/tenants";
import { api } from "@/lib/client";
import { useDemo } from "./Shell";

type Tab = "telemetry" | "controls" | "audit";

interface AuditEntry {
  auditId: string;
  at: string;
  actorId: string;
  role: string;
  action: string;
  target: string;
  detail: string;
  hash: string;
}

/**
 * FDE Inspector — the judges' window into the system: live JSON telemetry, per-tenant
 * kill-switches & chaos toggles, and the hash-chained audit log. No dev-tools needed.
 */
export function Inspector() {
  const d = useDemo();
  const [tab, setTab] = useState<Tab>("telemetry");
  const [filter, setFilter] = useState("");
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const firstSeen = useRef(new Set<string>());
  const [, force] = useState(0);

  useEffect(() => {
    api(d.ctx, "/api/telemetry", { method: "POST", body: JSON.stringify({ name: "inspector_opened", properties: { tab } }) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab !== "audit") return;
    const load = () => api<{ entries: AuditEntry[] }>(d.ctx, "/api/audit").then((r) => setAudit(r.entries)).catch(() => {});
    load();
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [tab, d.ctx]);

  // Highlight events that arrived after the drawer opened.
  useEffect(() => {
    const t = setTimeout(() => {
      d.events.forEach((e) => firstSeen.current.add(e.eventId));
      force((x) => x + 1);
    }, 1800);
    return () => clearTimeout(t);
  }, [d.events]);

  async function patch(tenantId: TenantId, p: Partial<FeatureFlags>, clearCache = false) {
    setBusy(true);
    try {
      const r = await api<{ events: never[] }>(d.ctx, "/api/flags", { method: "PATCH", body: JSON.stringify({ tenantId, patch: p, clearCache, actorId: d.ctx.persona }) });
      if (tenantId === d.ctx.tenant) d.pushEvents(r.events);
      await d.refreshFlags();
      d.toast(`${TENANTS[tenantId].name}: ${Object.entries(p).map(([k, v]) => `${k} → ${v}`).join(", ") || "cache cleared"}`);
    } catch (e) {
      d.toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setBusy(true);
    try {
      await fetch("/api/admin/reset", { method: "POST" });
      d.toast("Demo data reset to seed");
      setTimeout(() => window.location.reload(), 400);
    } finally {
      setBusy(false);
    }
  }

  const shown = d.events.filter((e) => !filter || e.name.includes(filter) || JSON.stringify(e.properties).includes(filter));
  const counts = d.events.reduce<Record<string, number>>((a, e) => ((a[e.name] = (a[e.name] ?? 0) + 1), a), {});

  return (
    <aside className="drawer" aria-label="FDE Inspector">
      <div className="dh">
        <strong>FDE Inspector</strong>
        <span className="chip" style={{ background: "#111827", color: "#94a3b8", borderColor: "#334155" }}>tenant: {d.ctx.tenant}</span>
        <div className="spacer" />
        <button className="btn sm" onClick={() => d.setInspectorOpen(false)} aria-label="Close inspector">✕</button>
      </div>
      <div className="dh tabs">
        {(["telemetry", "controls", "audit"] as Tab[]).map((t) => (
          <button key={t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>
            {t === "telemetry" ? `Live telemetry (${d.events.length})` : t === "controls" ? "Controls & kill-switch" : "Audit log"}
          </button>
        ))}
      </div>
      <div className="db">
        {tab === "telemetry" && (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              <input className="select" style={{ background: "#111827", borderColor: "#334155", color: "#e2e8f0", flex: 1, maxWidth: "none" }} placeholder="filter: guardrail, fallback, cost…" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <button className="btn sm" onClick={() => d.refreshEvents()}>↻</button>
            </div>
            <div className="row small" style={{ marginBottom: 10, color: "#94a3b8" }}>
              {Object.entries(counts).slice(0, 10).map(([k, v]) => (
                <span key={k} className="chip" style={{ background: "#111827", borderColor: "#334155", color: "#cbd5e1" }} onClick={() => setFilter(k)}>
                  {k} · {v}
                </span>
              ))}
            </div>
            {shown.length === 0 && <p style={{ color: "#94a3b8" }}>No events yet — run a screening in the Workbench and watch them stream in.</p>}
            {shown.slice(0, 120).map((e) => (
              <div key={e.eventId} className={`evt ${firstSeen.current.has(e.eventId) ? "" : "new"}`}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="n">{e.name}</span>
                  <span className="small" style={{ color: "#64748b" }}>
                    {e.metric ? `→ ${e.metric} · ` : ""}
                    {new Date(e.at).toLocaleTimeString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })} ICT
                  </span>
                </div>
                <pre>{JSON.stringify({ schema: e.schemaVersion, tenant: e.tenantId, actor_role: e.actorRole, surface: e.surface, properties: e.properties }, null, 1)}</pre>
              </div>
            ))}
          </>
        )}

        {tab === "controls" && (
          <>
            <p className="small" style={{ color: "#94a3b8", marginTop: 0 }}>
              Per-tenant operational controls. Each tenant has its own flags and circuit breaker — flip Silico&apos;s kill-switch and Carbon Bank keeps running AI, and vice-versa.
            </p>
            {(Object.keys(TENANTS) as TenantId[]).map((t) => {
              const f = d.flags[t]?.flags;
              const circuit = d.flags[t]?.circuit ?? "?";
              if (!f) return null;
              return (
                <div key={t} className="tenantcol">
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>{TENANTS[t].name}</strong>
                    <span className="chip" style={{ background: circuit === "CLOSED" ? "#064e3b" : "#7f1d1d", color: "#fff", borderColor: "transparent" }}>circuit {circuit}</span>
                  </div>
                  <Toggle label="AI screening enabled (kill-switch)" hint="Off → LLM never called; deterministic Tier-1 scoring with HITL badge" on={f.ai_screening_enabled} onClick={() => patch(t, { ai_screening_enabled: !f.ai_screening_enabled })} disabled={busy} />
                  <Toggle red label="Simulate LLM outage" hint="Upstream 503/timeout → circuit opens → deterministic fallback, zero 504s" on={f.simulate_llm_outage} onClick={() => patch(t, { simulate_llm_outage: !f.simulate_llm_outage })} disabled={busy} />
                  {TENANTS[t].mode === "hcm_coupled" && (
                    <Toggle red label="VN-PaySync 48h payroll lock" hint="Hand-offs are deferred (HTTP 423 semantics), approvals need justification" on={f.simulate_payroll_lock} onClick={() => patch(t, { simulate_payroll_lock: !f.simulate_payroll_lock })} disabled={busy} />
                  )}
                  <Toggle label="Guest review links" hint="Seat-less, time-boxed external review" on={f.guest_review_enabled} onClick={() => patch(t, { guest_review_enabled: !f.guest_review_enabled })} disabled={busy} />
                  <div className="toggle">
                    <div>
                      <div>LLM re-rank top-K: <strong>{f.llm_rerank_top_k}</strong></div>
                      <div className="small" style={{ color: "#94a3b8" }}>Only the top-K Tier-1 candidates reach the LLM (FinOps cap)</div>
                    </div>
                    <div className="row">
                      <button className="btn sm" disabled={busy} onClick={() => patch(t, { llm_rerank_top_k: Math.max(0, f.llm_rerank_top_k - 2) })}>−</button>
                      <button className="btn sm" disabled={busy} onClick={() => patch(t, { llm_rerank_top_k: Math.min(25, f.llm_rerank_top_k + 2) })}>+</button>
                    </div>
                  </div>
                  <div className="toggle">
                    <div>
                      <div>Daily AI budget: <strong>${f.daily_ai_budget_usd.toFixed(2)}</strong></div>
                      <div className="small" style={{ color: "#94a3b8" }}>Set to $0 to watch the cost cap force fallbacks</div>
                    </div>
                    <div className="row">
                      <button className="btn sm" disabled={busy} onClick={() => patch(t, { daily_ai_budget_usd: 0 })}>$0</button>
                      <button className="btn sm" disabled={busy} onClick={() => patch(t, { daily_ai_budget_usd: TENANTS[t].defaultFlags.daily_ai_budget_usd })}>reset</button>
                    </div>
                  </div>
                  <div className="row" style={{ marginTop: 10 }}>
                    <button className="btn sm" disabled={busy} onClick={() => patch(t, {}, true)}>Clear score cache</button>
                  </div>
                </div>
              );
            })}
            <button className="btn sm" onClick={reset} disabled={busy}>{armed ? "Click again to confirm reset" : "⟲ Reset demo data"}</button>
          </>
        )}

        {tab === "audit" && (
          <>
            <p className="small" style={{ color: "#94a3b8", marginTop: 0 }}>Append-only, hash-chained (each entry hashes the previous). Exportable for SBV / Decree 13 audits.</p>
            {audit.length === 0 && <p style={{ color: "#94a3b8" }}>No audit entries yet.</p>}
            {audit.map((a) => (
              <div key={a.auditId} className="evt">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="n">{a.action}</span>
                  <span className="small" style={{ color: "#64748b" }}>{new Date(a.at).toLocaleTimeString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })} ICT</span>
                </div>
                <pre>{`actor=${a.actorId} role=${a.role}\ntarget=${a.target}\n${a.detail}\nhash=${a.hash.slice(0, 24)}…`}</pre>
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}

function Toggle({ label, hint, on, onClick, disabled, red }: { label: string; hint: string; on: boolean; onClick(): void; disabled?: boolean; red?: boolean }) {
  return (
    <div className="toggle">
      <div>
        <div>{label}</div>
        <div className="small" style={{ color: "#94a3b8" }}>{hint}</div>
      </div>
      <button className={`switch ${on ? "on" : ""} ${red ? "red" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={onClick} disabled={disabled} />
    </div>
  );
}
