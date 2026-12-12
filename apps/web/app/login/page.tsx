import { redirect } from "next/navigation";
import { DEFAULT_SEED_PASSWORD, SEED_USERS } from "@pragmati/db";
import { ROLE_LABELS } from "@pragmati/core/client";
import { getSessionUser } from "@/lib/auth";
import { DemoAccounts, LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (await getSessionUser()) redirect("/dashboard");
  const sp = await searchParams;
  // Pilot environment: show the seeded staff accounts so reviewers can sign in as each customer.
  // Set SHOW_DEMO_ACCOUNTS=false in production tenants.
  const showAccounts = process.env.SHOW_DEMO_ACCOUNTS !== "false";
  const accounts = SEED_USERS.map((u) => ({ email: u.email, name: u.name, org: u.tenantId === "carbon_bank" ? "Carbon Bank" : u.tenantId === "silico" ? "Silico" : "Pragmati", role: ROLE_LABELS[u.role] + (u.podId ? ` · ${u.podId.replace("pod_", "").replace("_", " ")}` : "") }));
  return (
    <div className="login-wrap">
      <section className="login-hero">
        <div className="row" style={{ gap: 10 }}>
          <span className="glyph" style={{ background: "#fff", color: "#1e40af" }}>P</span>
          <strong>Pragmati TalentFlow AI</strong>
        </div>
        <h1>One AI-native ATS for every hiring team.</h1>
        <p>Evidence-cited AI screening, human-in-the-loop decisions, seat-less client review and payroll-safe hand-off — with each customer&apos;s data, pods and confidential roles isolated by design.</p>
        <ul style={{ color: "#dbe4ff", lineHeight: 1.8, paddingLeft: 18 }}>
          <li>Carbon Bank — integrated with PeopleCore &amp; VN-PaySync</li>
          <li>Silico — standalone, with client pods and Bench ERP</li>
        </ul>
      </section>
      <section className="login-panel">
        <div className="login-card stack">
          <div>
            <h2>Sign in</h2>
            <p className="muted small">Use your work email. Accounts are created by your organisation&apos;s talent admin.</p>
          </div>
          {sp.reset && <div className="flash ok">Demo data was reset. Sign in again.</div>}
          <LoginForm next={sp.next ?? ""} />
          {showAccounts && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="small muted">
                <strong>Pilot accounts</strong> — click one to fill the form{process.env.SEED_PASSWORD ? "." : <> · password <code>{DEFAULT_SEED_PASSWORD}</code></>}
              </div>
              <DemoAccounts accounts={accounts} password={process.env.SEED_PASSWORD ? null : DEFAULT_SEED_PASSWORD} />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
