import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FlashFromUrl } from "./FlashFromUrl";
import { can, ROLE_LABELS, type Permission, type TenantConfig } from "@pragmati/core/client";
import type { SessionUser } from "@/lib/auth";
import { logoutAction } from "@/app/actions";
import { InspectorToggle } from "./InspectorToggle";
import { repo } from "@/lib/server";

interface NavItem {
  href: string;
  label: (cfg: TenantConfig | null) => string;
  icon: string;
  perm?: Permission;
  tenantOnly?: boolean;
  /** Silico top-nav: primary links (max 4); the rest go under "More". */
  primary?: boolean;
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: () => "Dashboard", icon: "◧" },
  { href: "/requisitions", label: (c) => (c?.ui.shellLayout === "top_nav" ? "Active Demands" : "Requisitions"), icon: "▤", perm: "requisition.view", tenantOnly: true, primary: true },
  { href: "/candidates", label: (c) => c?.terminology.candidatePool ?? "Candidates", icon: "◉", perm: "candidate.view", tenantOnly: true, primary: true },
  { href: "/shortlists", label: (c) => (c?.ui.shellLayout === "top_nav" ? "Shortlists & Guest Links" : "Shortlists & review links"), icon: "⇄", perm: "shortlist.share", tenantOnly: true, primary: true },
  { href: "/offers", label: (c) => (c?.ui.shellLayout === "top_nav" ? "ERP Webhooks" : c?.terminology.offers ?? "Offers"), icon: "➜", perm: "offer.manage", tenantOnly: true, primary: true },
  { href: "/imports", label: () => "Board imports", icon: "⇪", perm: "candidate.import", tenantOnly: true },
  { href: "/approvals", label: () => "My approvals", icon: "✓", perm: "approval.vote", tenantOnly: true },
  { href: "/insights", label: () => "Impact", icon: "◔", perm: "insights.view" },
  { href: "/architecture", label: () => "Shared core", icon: "⬡", perm: "insights.view" },
  { href: "/admin/users", label: () => "Users", icon: "☺", perm: "users.manage", tenantOnly: true },
  { href: "/admin/settings", label: () => "AI & controls", icon: "⚙", perm: "settings.manage" },
  { href: "/admin/audit", label: () => "Audit log", icon: "≣", perm: "audit.view" },
  { href: "/account", label: () => "My account", icon: "◌" },
];

/** SIL-ErpSyncPill state, derived from real hand-off records (not a mock). */
async function erpState(cfg: TenantConfig) {
  const r = await repo();
  const [flags, held, handoffs] = await Promise.all([r.getFlags(cfg.tenantId), r.listOffers(cfg.tenantId, { status: "held" }), r.listHandoffs(cfg.tenantId)]);
  const last = handoffs[0];
  if (flags.simulate_payroll_lock || held.length) return { tone: "held", text: `ERP maintenance lock · ${held.length} queued` };
  if (last?.status === "failed") return { tone: "bad", text: "Bench ERP · last sync failed (retry)" };
  if (last?.detail?.includes("409")) return { tone: "", text: "Bench ERP · HTTP 409 handled" };
  return { tone: "", text: last ? `Bench ERP synced · ${last.latencyMs}ms` : "Bench ERP · ready" };
}

export async function AppShell({ user, active, title, actions, children }: { user: SessionUser; active: string; title: string; actions?: ReactNode; children: ReactNode }) {
  const cfg = user.cfg;
  const items = NAV.filter((n) => (!n.perm || can(user.role, n.perm)) && (!n.tenantOnly || cfg));
  const pod = cfg?.pods?.find((p) => p.podId === user.podId);
  const dataTenant = cfg?.ui.dataTenant ?? "pragmati";
  const inspector = (can(user.role, "settings.manage") || can(user.role, "insights.view")) && cfg ? <InspectorToggle canControl={can(user.role, "settings.manage")} tenantId={cfg.tenantId} /> : null;

  const body = (
    <div className="main">
      <header className="pagebar">
        <h1>{title}</h1>
        <div className="spacer" />
        {actions}
        {inspector}
      </header>
      <div className="content">
        <Suspense fallback={null}>
          <FlashFromUrl />
        </Suspense>
        {children}
      </div>
    </div>
  );

  // ---------------- Silico DS v1.0 — top-navigation-only shell (zero HCM chrome) ----------------
  if (cfg?.ui.shellLayout === "top_nav") {
    const primary = items.filter((n) => n.primary).slice(0, 4);
    const more = items.filter((n) => !n.primary);
    const erp = await erpState(cfg);
    return (
      <div className="app topnav themed" data-tenant={dataTenant}>
        <header className="topnav-bar">
          <Link href="/dashboard" className="wm" aria-label={`${cfg.ui.brandName} ${cfg.ui.wordmark}`}>
            <span className="glyph" style={{ width: 28, height: 28 }}>{cfg.theme.logoGlyph}</span>
            {cfg.ui.brandName} <small>{cfg.ui.wordmark}</small>
          </Link>
          <span className="podsw" title="Your client pod scope. Every query is filtered to this pod (row-level isolation).">
            {cfg.terminology.orgScope}: <strong>{pod ? pod.label : "All pods (admin)"}</strong>
          </span>
          <nav className="topnav-links">
            {primary.map((n) => (
              <Link key={n.href} href={n.href} className={active === n.href ? "on" : ""}>{n.label(cfg)}</Link>
            ))}
            {more.length > 0 && (
              <details className="topnav-more">
                <summary className={more.some((m) => m.href === active) ? "on" : ""}>More ▾</summary>
                <div className="menu">
                  {more.map((n) => <Link key={n.href} href={n.href}>{n.label(cfg)}</Link>)}
                </div>
              </details>
            )}
          </nav>
          <div className="spacer" />
          <Link href="/offers" className={`erp ${erp.tone}`} title="SIL-ErpSyncPill — Bench-Allocation ERP webhook health"><span className="dot" />{erp.text}</Link>
          <span className="iso">● {pod ? "Pod isolation active" : "Admin scope"}</span>
          <span className="me" title={`${user.name} · ${ROLE_LABELS[user.role]}`}>
            <span>{user.name} · {ROLE_LABELS[user.role]}</span>
            <form action={logoutAction}><button className="btn sm" type="submit">Sign out</button></form>
          </span>
        </header>
        {body}
        <footer className="wl-footer">{cfg.ui.brandName} {cfg.ui.wordmark}</footer>
      </div>
    );
  }

  // ---------------- Pragmati DS v2.0 — left rail (Carbon Bank & platform) ----------------
  return (
    <div className="app rail themed" data-tenant={dataTenant}>
      <aside className="side">
        <Link href="/dashboard" className="brand">
          <span className="glyph">{cfg?.theme.logoGlyph ?? "P"}</span>
          <span>
            {cfg?.ui.wordmark ?? "Pragmati Platform"}
            <small>{cfg ? cfg.ui.subtext : "Platform operations"}</small>
          </span>
        </Link>
        <nav className="sidenav">
          {items.filter((n) => n.href !== "/account").map((n) => (
            <Link key={n.href} href={n.href} className={active === n.href ? "on" : ""}>
              <span className="ico">{n.icon}</span>
              {n.label(cfg)}
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who">
            <strong>{user.name}</strong>
            <span>{user.title || ROLE_LABELS[user.role]}</span>
            <span className="chip" style={{ marginTop: 4 }}>{ROLE_LABELS[user.role]}{pod ? ` · ${pod.label}` : ""}</span>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <Link className="btn sm" href="/account">Account</Link>
            <form action={logoutAction}>
              <button className="btn sm" type="submit">Sign out</button>
            </form>
          </div>
          <div className="small muted mono" style={{ marginTop: 8 }}>{cfg?.ui.designSystem ?? "PRG-DS-2026-v2.0"} · {cfg ? "Vietnam VPC · RLS" : "platform"}</div>
        </div>
      </aside>
      {body}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card empty">{children}</div>;
}
