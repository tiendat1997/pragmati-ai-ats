// Prints the 60–75% shared-core report from the capability manifest (npm run report:shared-core).
import { CAPABILITIES, sharedCoreReport } from "../packages/core/src/manifest.ts";

for (const scope of ["platform", "carbon_bank", "silico"] as const) {
  const r = sharedCoreReport(scope);
  console.log(`${scope.padEnd(12)} shared ${String(r.sharedPct).padStart(5)}%  (core ${r.sharedEffort} · config ${r.configEffort} · adapters ${r.adapterEffort} pts)  ${r.withinMandate ? "✓ within 60–75%" : "✗ OUT OF BAND"}`);
}
console.log("\nLayer           ID   Effort  Capability");
for (const c of CAPABILITIES) console.log(`${c.layer.padEnd(15)} ${c.id}  ${String(c.effort).padStart(4)}    ${c.name}`);
