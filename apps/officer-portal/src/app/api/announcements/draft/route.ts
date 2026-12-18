import { NextResponse } from "next/server";
import { generateAnnouncementOptions, reviseAnnouncementDraft } from "@/lib/ai-drafts";
import type { AnnouncementCategory, AnnouncementFormInput } from "@/lib/announcements";
import { getPortalUser } from "@/lib/auth";

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      action?: "generate" | "revise";
      title?: string;
      category?: AnnouncementCategory;
      date?: string;
      startTime?: string;
      endTime?: string;
      location?: string;
      speaker?: string;
      partnerOrg?: string;
      tabTitle?: string;
      tabContent?: string;
      currentForm?: AnnouncementFormInput;
      feedback?: string;
    };

    if (body.action === "revise") {
      if (!body.currentForm || !body.feedback?.trim()) {
        return NextResponse.json(
          { error: "Both currentForm and non-empty feedback are required to revise." },
          { status: 400 }
        );
      }
      const revision = await reviseAnnouncementDraft({
        currentForm: body.currentForm,
        feedback: body.feedback,
        tabTitle: body.tabTitle,
        tabContent: body.tabContent,
      });
      return NextResponse.json({ ok: true, ...revision });
    }

    const result = await generateAnnouncementOptions({
      title: body.title?.trim() || "TUDev Workshop",
      category: body.category || "workshop",
      date: body.date || "",
      startTime: body.startTime || "5:00 PM",
      endTime: body.endTime || "6:30 PM",
      location: body.location || "SERC Classroom/Lab",
      speaker: body.speaker?.trim() || "",
      partnerOrg: body.partnerOrg || "",
      tabTitle: body.tabTitle || "Workshop Notes",
      tabContent: body.tabContent || "",
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate announcement drafts" },
      { status: 500 }
    );
  }
}
