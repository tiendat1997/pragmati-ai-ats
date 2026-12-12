"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { TelemetryEvent } from "@pragmati/core/client";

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
 * Telemetry & audit drawer for talent admins and the FDE: live structured JSON events
 * (no PII by construction) and the hash-chained audit log — no browser dev-tools needed.
 */
export function Inspector({ onClose, canControl }: { onClose(): void; canControl: boolean }) {
  const [tab, setTab] = useState<"telemetry" | "audit">("telemetry");
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [filter, setFilter] = useState("");
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const r = await fetch("/api/telemetry?limit=150", { cache: "no-store" }).then((x) => (x.ok ? x.json() : { events: [] })).catch(() => ({ events: [] }));
      if (stop) return;
      if (!seen.current) seen.current = new Set((r.events as TelemetryEvent[]).map((e) => e.eventId));
      setEvents(r.events);
      if (tab === "audit") {
        const a = await fetch("/api/audit", { cache: "no-store" }).then((x) => (x.ok ? x.json() : { entries: [] })).catch(() => ({ entries: [] }));
        if (!stop) setAudit(a.entries);
      }
    };
    load();
    const id = setInterval(load, 2500);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [tab]);

  const shown = events.filter((e) => !filter || e.name.includes(filter) || JSON.stringify(e.properties).includes(filter));
  const counts = events.reduce<Record<string, number>>((a, e) => ((a[e.name] = (a[e.name] ?? 0) + 1), a), {});

  return (
    <aside className="drawer" aria-label="FDE Inspector">
      <div className="dh">
        <strong>FDE Inspector</strong>
        <span className="small" style={{ color: "#94a3b8" }}>live · every 2.5s</span>
        <div className="spacer" />
        {canControl && (
          <Link className="btn sm" href="/admin/settings" onClick={onClose}>
            Kill-switch & controls →
          </Link>
        )}
        <button className="btn sm" onClick={onClose} aria-label="Close inspector">✕</button>
      </div>
      <div className="dh tabs">
        <button className={`tab ${tab === "telemetry" ? "on" : ""}`} onClick={() => setTab("telemetry")}>Telemetry ({events.length})</button>
        <button className={`tab ${tab === "audit" ? "on" : ""}`} onClick={() => setTab("audit")}>Audit log</button>
      </div>
      <div className="db">
        {tab === "telemetry" && (
          <>
            <input className="select" style={{ background: "#111827", borderColor: "#334155", color: "#e2e8f0", width: "100%", maxWidth: "none", marginBottom: 10 }} placeholder="filter: guardrail, stage_changed, cost…" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="row small" style={{ marginBottom: 10 }}>
              {Object.entries(counts)
                .slice(0, 12)
                .map(([k, v]) => (
                  <button key={k} className="chip" style={{ background: "#111827", borderColor: "#334155", color: "#cbd5e1" }} onClick={() => setFilter(k)}>
                    {k} · {v}
                  </button>
                ))}
            </div>
            {shown.length === 0 && <p style={{ color: "#94a3b8" }}>No events yet. Use the app — every action emits a structured event.</p>}
            {shown.slice(0, 120).map((e) => (
              <div key={e.eventId} className={`evt ${seen.current && !seen.current.has(e.eventId) ? "new" : ""}`}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="n">{e.name}</span>
                  <span className="small" style={{ color: "#64748b" }}>
                    {e.metric ? `→ ${e.metric} · ` : ""}
                    {new Date(e.at).toLocaleTimeString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })} ICT
                  </span>
                </div>
                <pre>{JSON.stringify({ schema: e.schemaVersion, actor_role: e.actorRole, surface: e.surface, properties: e.properties }, null, 1)}</pre>
              </div>
            ))}
          </>
        )}
        {tab === "audit" && (
          <>
            <p className="small" style={{ color: "#94a3b8", marginTop: 0 }}>Append-only and hash-chained: each entry includes the previous entry&apos;s hash.</p>
            {audit.length === 0 && <p style={{ color: "#94a3b8" }}>No entries visible to your role.</p>}
            {audit.map((a) => (
              <div key={a.auditId} className="evt">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="n">{a.action}</span>
                  <span className="small" style={{ color: "#64748b" }}>{new Date(a.at).toLocaleString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })}</span>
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
