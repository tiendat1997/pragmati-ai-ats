import { AppShell } from "@/components/AppShell";
import { ImpactView } from "@/components/ImpactView";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Insights() {
  const user = await requireUser("insights.view");
  return (
    <AppShell user={user} active="/insights" title="Impact">
      <ImpactView />
    </AppShell>
  );
}
