import { redirect } from "next/navigation";
import { PortalShell } from "@/components/PortalShell";
import { ScheduleBoard } from "@/components/ScheduleBoard";
import { getPortalUser } from "@/lib/auth";
import { MASTER_CALENDAR_ID } from "@/lib/demo-data";
import { getOpsSnapshot } from "@/lib/google";
import { getEasternTodayIso } from "@/lib/guardrails";

export const dynamic = "force-dynamic";

export default async function SchedulePage() {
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
      <ScheduleBoard
        initialSnapshot={snapshot}
        calendarId={MASTER_CALENDAR_ID}
        todayIso={todayIso}
      />
    </PortalShell>
  );
}
