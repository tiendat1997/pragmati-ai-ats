import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FlashFromUrl } from "./FlashFromUrl";
import { themeVars } from "@/lib/theme";
import { can, ROLE_LABELS, type Permission } from "@pragmati/core/client";
import type { SessionUser } from "@/lib/auth";
import { logoutAction } from "@/app/actions";
import { InspectorToggle } from "./InspectorToggle";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  perm?: Permission;
  tenantOnly?: boolean;
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "◧" },
  { href: "/requisitions", label: "Requisitions", icon: "▤", perm: "requisition.view", tenantOnly: true },
  { href: "/candidates", label: "Talent pool", icon: "◉", perm: "candidate.view", tenantOnly: true },
  { href: "/imports", label: "Board imports", icon: "⇪", perm: "candidate.import", tenantOnly: true },
  { href: "/approvals", label: "My approvals", icon: "✓", perm: "approval.vote", tenantOnly: true },
  { href: "/offers", label: "Offers & hand-off", icon: "➜", perm: "offer.manage", tenantOnly: true },
  { href: "/insights", label: "Impact", icon: "◔", perm: "insights.view" },
  { href: "/architecture", label: "Shared core", icon: "⬡", perm: "insights.view" },
  { href: "/admin/users", label: "Users", icon: "☺", perm: "users.manage", tenantOnly: true },
  { href: "/admin/settings", label: "AI & controls", icon: "⚙", perm: "settings.manage" },
  { href: "/admin/audit", label: "Audit log", icon: "≣", perm: "audit.view" },
];

export function AppShell({ user, active, title, actions, children }: { user: SessionUser; active: string; title: string; actions?: ReactNode; children: ReactNode }) {
  const cfg = user.cfg;
  const items = NAV.filter((n) => (!n.perm || can(user.role, n.perm)) && (!n.tenantOnly || cfg));
  const pod = cfg?.pods?.find((p) => p.podId === user.podId);
  return (
    <div className="app themed" style={themeVars(cfg)} data-tenant={user.tenantId ?? "platform"}>
      <aside className="side">
        <Link href="/dashboard" className="brand">
          <span className="glyph">{cfg?.theme.logoGlyph ?? "P"}</span>
          <span>
            {cfg?.theme.productName ?? "Pragmati Platform"}
            <small>{cfg ? cfg.name : "Platform operations"}</small>
          </span>
        </Link>
        <nav className="sidenav">
          {items.map((n) => (
            <Link key={n.href} href={n.href} className={active === n.href ? "on" : ""}>
              <span className="ico">{n.icon}</span>
              {n.label}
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
        </div>
      </aside>
      <div className="main">
        <header className="pagebar">
          <h1>{title}</h1>
          <div className="spacer" />
          {actions}
          {(can(user.role, "settings.manage") || can(user.role, "insights.view")) && cfg && <InspectorToggle canControl={can(user.role, "settings.manage")} tenantId={cfg.tenantId} />}
        </header>
        <div className="content">
          <Suspense fallback={null}>
            <FlashFromUrl />
          </Suspense>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card empty">{children}</div>;
}
