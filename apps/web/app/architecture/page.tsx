import { CAPABILITIES, sharedCoreReport } from "@pragmati/core/client";
import { Shell } from "@/components/Shell";
import { tenantFrom } from "@/lib/tenant-param";

export const dynamic = "force-dynamic";

const LAYER_LABEL = { shared_core: "Shared core", tenant_config: "Tenant config", tenant_adapter: "Tenant adapter" } as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await tenantFrom(searchParams);
  const reports = (["platform", "silico", "carbon_bank"] as const).map((s) => sharedCoreReport(s));
  return (
    <Shell initialTenant={tenant} active="architecture">
      <main className="page stack">
        <div>
          <div className="kicker">60–75% shared-core proof</div>
          <h1 style={{ marginTop: 4 }}>One core, two clients, zero forks</h1>
          <p className="muted" style={{ maxWidth: 900 }}>
            Measured across functional modules, workflows, services, API contracts and base UI components — weighted by build + maintenance effort, not lines of code.
            Source of truth: <code>packages/core/src/manifest.ts</code> (unit-tested: the build fails if any scope leaves the 60–75% band).
          </p>
        </div>

        <div className="card card-b stack">
          {reports.map((r) => (
            <div key={r.scope}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{r.scope === "platform" ? "Whole AI-ATS feature" : r.scope === "silico" ? "Silico deployment" : "Carbon Bank deployment"}</strong>
                <span className={`chip ${r.withinMandate ? "ok" : "bad"}`}>{r.sharedPct}% shared · {r.withinMandate ? "within mandate" : "out of band"}</span>
              </div>
              <div className="bar" style={{ marginTop: 6 }}>
                <div style={{ width: `${(r.sharedEffort / r.totalEffort) * 100}%`, background: "#059669" }}>Shared core {r.sharedEffort} pts</div>
                <div style={{ width: `${(r.configEffort / r.totalEffort) * 100}%`, background: "#d97706" }}>Config {r.configEffort}</div>
                <div style={{ width: `${(r.adapterEffort / r.totalEffort) * 100}%`, background: "#4f46e5" }}>Adapters {r.adapterEffort}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="two">
          <div className="card card-b">
            <div className="kicker">Hexagonal layout (Ports & Adapters)</div>
            <pre className="eq" style={{ whiteSpace: "pre", overflow: "auto", marginTop: 8 }}>{`┌──────────── apps/web (Next.js) ────────────┐
│ Workbench · Guest portal · Inspector · API │
└──────────────────────┬─────────────────────┘
                       │ TenantConfig (values only)
┌──────────────── packages/core ─────────────┐
│ engine: RBAC → extract → PII → injection → │
│ cache → Tier-1 → LLM top-K → rubric → band │
│ circuit · finops · telemetry · tokens      │
│ PORTS: LlmPort HcmPort ApprovalPort        │
│        HandoffPort                         │
└───────┬──────────────┬──────────────┬──────┘
        │              │              │
  Carbon Bank     shared adapters    Silico
  PeopleCore      MockLlm/Anthropic  NoHcm
  MatrixQuorum    MongoStore         GuestClient
  VN-PaySync(48h)                    BenchERP webhook`}</pre>
          </div>
          <div className="card card-b">
            <div className="kicker">Onboarding client #3</div>
            <ol style={{ paddingLeft: 18, lineHeight: 1.7 }}>
              <li>Add <code>packages/tenants/src/&lt;client&gt;.ts</code> (theme, bands, budget, policy, personas).</li>
              <li>Pick existing adapters (e.g. NoHcm + GuestClient + webhook) — or write one class behind an existing port.</li>
              <li>Zero changes to <code>packages/core</code>; the manifest test re-checks the shared-core ratio.</li>
            </ol>
            <div className="kicker" style={{ marginTop: 12 }}>Why it saves money</div>
            <ul style={{ paddingLeft: 18, lineHeight: 1.7 }}>
              <li>One codebase to patch for security / model upgrades instead of N forks.</li>
              <li>Client #2 cost ≈ config + 3 adapters (~{reports[1].configEffort + reports[1].adapterEffort} pts) vs. a full rebuild (~{reports[1].totalEffort} pts).</li>
              <li>Guardrails & telemetry inherited for free → faster CISO sign-off.</li>
            </ul>
          </div>
        </div>

        <div className="card">
          <div className="card-h"><strong>Capability manifest</strong><span className="spacer" /><span className="small muted">{CAPABILITIES.length} capabilities</span></div>
          <div style={{ overflow: "auto" }}>
            <table className="t">
              <thead>
                <tr><th>ID</th><th>Capability</th><th>Category</th><th>Layer</th><th>Effort</th><th>Clients</th><th>Code</th></tr>
              </thead>
              <tbody>
                {CAPABILITIES.map((c) => (
                  <tr key={c.id} className={`layer-${c.layer}`}>
                    <td className="mono">{c.id}</td>
                    <td>{c.name}</td>
                    <td>{c.category}</td>
                    <td>{LAYER_LABEL[c.layer]}</td>
                    <td>{c.effort}</td>
                    <td>{c.tenants.map((t) => (t === "silico" ? "Silico" : "Carbon Bank")).join(" + ")}</td>
                    <td className="mono small">{c.location}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </Shell>
  );
}
