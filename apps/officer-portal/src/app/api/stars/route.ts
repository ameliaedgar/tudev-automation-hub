import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot, updateStarsAssignment } from "@/lib/google";
import type { StarsStatus } from "@/lib/types";

const VALID_STATUSES: StarsStatus[] = [
  "Unassigned",
  "Assigned",
  "Attended",
  "Verified in Owl Connect",
  "Missed",
];

export async function PATCH(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      starsId?: string;
      assignedOfficer?: string;
      status?: StarsStatus;
    };

    if (!body.starsId) {
      return NextResponse.json({ error: "starsId is required" }, { status: 400 });
    }
    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "Invalid STARS status" }, { status: 400 });
    }

    const updated = await updateStarsAssignment(body.starsId, {
      assignedOfficer: body.assignedOfficer,
      status: body.status,
    });

    if (!updated) {
      return NextResponse.json({ error: "STARS item not found" }, { status: 404 });
    }

    const snapshot = await getOpsSnapshot();
    return NextResponse.json({ ok: true, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update STARS coverage" },
      { status: 500 }
    );
  }
}
