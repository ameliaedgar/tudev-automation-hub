import { redirect } from "next/navigation";
import { AnnouncementsStudio } from "@/components/AnnouncementsStudio";
import { PortalShell } from "@/components/PortalShell";
import { isPresidentApprover } from "@/lib/announcements";
import { getPortalUser } from "@/lib/auth";
import { fetchWorkshopPlanningDoc, getOpsSnapshot } from "@/lib/google";

export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  const user = await getPortalUser();
  if (!user) redirect("/login");

  const [snapshot, planningDoc] = await Promise.all([
    getOpsSnapshot(),
    fetchWorkshopPlanningDoc(),
  ]);

  const extraSuperAdmins = (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const canApprovePublish =
    user.isDemo || isPresidentApprover(user.email, snapshot.roster, extraSuperAdmins);

  return (
    <PortalShell
      user={user}
      sheetUrl={snapshot.sheetUrl}
      calendarUrl={snapshot.calendarUrl}
      opsDocUrl={snapshot.opsDocUrl}
      mode={snapshot.mode}
      syncError={snapshot.syncError}
    >
      <AnnouncementsStudio
        events={snapshot.events}
        opsDocUrl={snapshot.opsDocUrl}
        initialPlanningDoc={planningDoc}
        user={user}
        canApprovePublish={canApprovePublish}
      />
    </PortalShell>
  );
}
