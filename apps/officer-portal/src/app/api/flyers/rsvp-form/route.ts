import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { createWorkshopRsvpForm, FormsSetupRequiredError } from "@/lib/google";
import type { WorkshopRsvpFormInput } from "@/lib/google-forms";

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Partial<WorkshopRsvpFormInput>;
    if (!body.title?.trim()) {
      return NextResponse.json(
        { error: "Workshop title is required to generate an RSVP Google Form." },
        { status: 400 }
      );
    }

    const result = await createWorkshopRsvpForm({
      eventId: body.eventId?.trim(),
      title: body.title.trim(),
      dateLabel: body.dateLabel?.trim(),
      timeLabel: body.timeLabel?.trim(),
      locationLabel: body.locationLabel?.trim(),
      description: body.description?.trim(),
      partnerName: body.partnerName?.trim(),
      guestSpeaker: body.guestSpeaker?.trim(),
      includeFoodQuestion: Boolean(body.includeFoodQuestion),
    });

    return NextResponse.json({ ok: true, form: result });
  } catch (err) {
    if (err instanceof FormsSetupRequiredError) {
      return NextResponse.json(
        { error: err.message, needsSetup: true },
        { status: 422 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to auto-generate workshop RSVP Google Form.",
      },
      { status: 500 }
    );
  }
}
