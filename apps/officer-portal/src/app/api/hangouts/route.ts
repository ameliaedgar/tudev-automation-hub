import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { createWeeklyHangout, getOpsSnapshot, updateHangoutRoom } from "@/lib/google";
import type { HangoutRoomStatus } from "@/lib/types";

const VALID_HANGOUT_STATUSES: HangoutRoomStatus[] = [
  "Not Booked",
  "Booked",
  "Open Lounge / Backup",
  "Skipped",
];

export async function PATCH(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      hangoutId?: string;
      preferredSpace?: string;
      bookedRoom?: string;
      roomStatus?: HangoutRoomStatus;
      hostOfficer?: string;
      notes?: string;
    };

    if (!body.hangoutId) {
      return NextResponse.json({ error: "hangoutId is required" }, { status: 400 });
    }
    if (body.roomStatus && !VALID_HANGOUT_STATUSES.includes(body.roomStatus)) {
      return NextResponse.json({ error: "Invalid hangout room status" }, { status: 400 });
    }

    const updated = await updateHangoutRoom(body.hangoutId, {
      preferredSpace: body.preferredSpace,
      bookedRoom: body.bookedRoom,
      roomStatus: body.roomStatus,
      hostOfficer: body.hostOfficer,
      notes: body.notes,
    });

    if (!updated) {
      return NextResponse.json({ error: "Weekly hangout not found" }, { status: 404 });
    }

    const snapshot = await getOpsSnapshot();
    return NextResponse.json({ ok: true, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update hangout" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      title?: string;
      date?: string;
      startTime?: string;
      endTime?: string;
      preferredSpace?: string;
      bookedRoom?: string;
      roomStatus?: HangoutRoomStatus;
      hostOfficer?: string;
      notes?: string;
    };

    const title = body.title?.trim() ?? "";
    const date = body.date?.trim() ?? "";
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { error: "Title and valid YYYY-MM-DD date are required" },
        { status: 400 }
      );
    }

    if (body.roomStatus && !VALID_HANGOUT_STATUSES.includes(body.roomStatus)) {
      return NextResponse.json({ error: "Invalid hangout room status" }, { status: 400 });
    }

    const created = await createWeeklyHangout({
      title,
      date,
      startTime: body.startTime?.trim() || "3:00 PM",
      endTime: body.endTime?.trim() || "5:00 PM",
      preferredSpace: body.preferredSpace?.trim() || "Charles Library / SERC Small Room (6–15 ppl)",
      bookedRoom: body.bookedRoom?.trim() || "",
      roomStatus: body.roomStatus || (body.bookedRoom?.trim() ? "Booked" : "Not Booked"),
      hostOfficer: body.hostOfficer?.trim() || "Rotating Officer",
      notes: body.notes?.trim() || "",
    });

    const snapshot = await getOpsSnapshot();
    return NextResponse.json({ ok: true, hangout: created, snapshot }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create hangout" },
      { status: 500 }
    );
  }
}
