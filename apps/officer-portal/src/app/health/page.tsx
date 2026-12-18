import { redirect } from "next/navigation";
import { HealthBoard } from "@/components/HealthBoard";
import { PortalShell } from "@/components/PortalShell";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot, runSystemHealthChecks } from "@/lib/google";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
  const user = await getPortalUser();
  if (!user) redirect("/login");

  const [snapshot, report] = await Promise.all([getOpsSnapshot(), runSystemHealthChecks()]);

  return (
    <PortalShell
      user={user}
      sheetUrl={snapshot.sheetUrl}
      calendarUrl={snapshot.calendarUrl}
      opsDocUrl={snapshot.opsDocUrl}
      mode={snapshot.mode}
      syncError={snapshot.syncError}
    >
      <HealthBoard
        initialReport={report}
        roster={snapshot.roster}
        sheetUrl={snapshot.sheetUrl}
        opsDocUrl={snapshot.opsDocUrl}
      />
    </PortalShell>
  );
}
