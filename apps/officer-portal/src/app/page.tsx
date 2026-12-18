import { redirect } from "next/navigation";
import { MissionControlBoard } from "@/components/MissionControlBoard";
import { PortalShell } from "@/components/PortalShell";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot } from "@/lib/google";
import { getEasternTodayIso } from "@/lib/guardrails";

export const dynamic = "force-dynamic";

export default async function MissionControlPage() {
  const user = await getPortalUser();
  if (!user) redirect("/login");

  const snapshot = await getOpsSnapshot();
  const todayIso = getEasternTodayIso();

  return (
    <PortalShell
      user={user}
      sheetUrl={snapshot.sheetUrl}
      calendarUrl={snapshot.calendarUrl}
      opsDocUrl={snapshot.opsDocUrl}
      mode={snapshot.mode}
      syncError={snapshot.syncError}
    >
      <MissionControlBoard initialSnapshot={snapshot} user={user} todayIso={todayIso} />
    </PortalShell>
  );
}
