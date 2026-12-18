import { redirect } from "next/navigation";
import { FlyerStudio } from "@/components/FlyerStudio";
import { PortalShell } from "@/components/PortalShell";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot } from "@/lib/google";

export const dynamic = "force-dynamic";

export default async function FlyersPage() {
  const user = await getPortalUser();
  if (!user) redirect("/login");

  const snapshot = await getOpsSnapshot();

  return (
    <PortalShell
      user={user}
      sheetUrl={snapshot.sheetUrl}
      calendarUrl={snapshot.calendarUrl}
      opsDocUrl={snapshot.opsDocUrl}
      mode={snapshot.mode}
      syncError={snapshot.syncError}
    >
      <FlyerStudio events={snapshot.events} />
    </PortalShell>
  );
}
