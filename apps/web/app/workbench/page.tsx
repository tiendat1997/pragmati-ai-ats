import { Shell } from "@/components/Shell";
import { Workbench } from "@/components/Workbench";
import { tenantFrom } from "@/lib/tenant-param";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await tenantFrom(searchParams);
  return (
    <Shell initialTenant={tenant} active="workbench">
      <Workbench />
    </Shell>
  );
}
