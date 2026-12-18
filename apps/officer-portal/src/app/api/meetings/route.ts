import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot, updateOfficerMeetingRoom } from "@/lib/google";
import type { RoomStatus } from "@/lib/types";

const VALID_ROOM_STATUSES: RoomStatus[] = ["Not Booked", "Booked", "Virtual/Backup"];

export async function PATCH(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      meetingId?: string;
      location?: string;
      roomStatus?: RoomStatus;
    };

    if (!body.meetingId) {
      return NextResponse.json({ error: "meetingId is required" }, { status: 400 });
    }
    if (body.roomStatus && !VALID_ROOM_STATUSES.includes(body.roomStatus)) {
      return NextResponse.json({ error: "Invalid study room status" }, { status: 400 });
    }

    const updated = await updateOfficerMeetingRoom(body.meetingId, {
      location: body.location,
      roomStatus: body.roomStatus,
    });

    if (!updated) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    const snapshot = await getOpsSnapshot();
    return NextResponse.json({ ok: true, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update meeting room" },
      { status: 500 }
    );
  }
}
