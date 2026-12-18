import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot, scheduleWorkshopAndCalendar, updateEventBooking } from "@/lib/google";
import type { AnnouncementStatus, BookingStatus, EventComplexity, EventType } from "@/lib/types";

const VALID_STATUSES: BookingStatus[] = [
  "Not Started",
  "Brief Drafted",
  "Submitted",
  "Confirmed",
  "Canceled",
];

const VALID_ANNOUNCEMENT_STATUSES: AnnouncementStatus[] = [
  "Not Drafted",
  "Draft Pending Approval",
  "Approved & Posted",
  "N/A",
];

const VALID_EVENT_TYPES: EventType[] = [
  "Workshop",
  "Club Collab",
  "Partner Event",
  "Special Event",
];

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      eventId?: string;
      title?: string;
      type?: EventType;
      complexity?: EventComplexity;
      date?: string;
      startTime?: string;
      endTime?: string;
      leadPresenter?: string;
      preferredRoom?: string;
      confirmedRoom?: string;
      headcount?: number;
      notes?: string;
    };

    const title = body.title?.trim();
    const date = body.date?.trim();
    if (!title) {
      return NextResponse.json({ error: "Workshop topic / title is required." }, { status: 400 });
    }
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Valid workshop date (YYYY-MM-DD) is required." }, { status: 400 });
    }

    const type: EventType =
      body.type && VALID_EVENT_TYPES.includes(body.type) ? body.type : "Workshop";
    const complexity: EventComplexity =
      body.complexity === "Complex (Food/Large)" ? "Complex (Food/Large)" : "Simple";

    const result = await scheduleWorkshopAndCalendar({
      eventId: body.eventId?.trim() || undefined,
      title,
      type,
      complexity,
      date,
      startTime: body.startTime?.trim() || "5:00 PM",
      endTime: body.endTime?.trim() || "6:30 PM",
      leadPresenter: body.leadPresenter?.trim() || `${user.name} (${user.role})`,
      preferredRoom: body.preferredRoom?.trim() || "SERC Classroom / Lab (1925 N. 12th St.)",
      confirmedRoom: body.confirmedRoom?.trim() || undefined,
      headcount: body.headcount,
      notes: body.notes?.trim() || undefined,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to schedule workshop" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      eventId?: string;
      status?: BookingStatus;
      refNumber?: string;
      confirmedRoom?: string;
      headcount?: number;
      announcementStatus?: AnnouncementStatus;
    };

    if (!body.eventId) {
      return NextResponse.json({ error: "eventId is required" }, { status: 400 });
    }
    if (body.status && !VALID_STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "Invalid 25Live status" }, { status: 400 });
    }
    if (
      body.announcementStatus &&
      !VALID_ANNOUNCEMENT_STATUSES.includes(body.announcementStatus)
    ) {
      return NextResponse.json({ error: "Invalid announcement status" }, { status: 400 });
    }

    const updated = await updateEventBooking(body.eventId, {
      status: body.status,
      refNumber: body.refNumber,
      confirmedRoom: body.confirmedRoom,
      headcount: body.headcount,
      announcementStatus: body.announcementStatus,
    });

    if (!updated) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const snapshot = await getOpsSnapshot();
    return NextResponse.json({ ok: true, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update event" },
      { status: 500 }
    );
  }
}
