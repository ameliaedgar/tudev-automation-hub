import { NextResponse } from "next/server";
import {
  buildAnnouncementBundle,
  isPresidentApprover,
  type AnnouncementFormInput,
} from "@/lib/announcements";
import { getPortalUser } from "@/lib/auth";
import { getOpsSnapshot, syncEventToCalendar, updateEventBooking } from "@/lib/google";
import {
  publishClubGmail,
  publishDirectusEvent,
  publishDiscordAnnouncement,
  publishInstagramMeta,
  type PublishChannelResult,
  type PublishOptions,
} from "@/lib/publishers";

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const snapshot = await getOpsSnapshot();
    const extraSuperAdmins = (process.env.SUPER_ADMIN_EMAILS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const canApprove =
      user.isDemo || isPresidentApprover(user.email, snapshot.roster, extraSuperAdmins);

    if (!canApprove) {
      return NextResponse.json(
        {
          error:
            "Strict Draft-and-Approve Gate: Only the TUDev President (per Roster_Defaults) or Club Admin (tudev-ops@example.com) can approve and auto-publish announcements.",
        },
        { status: 403 }
      );
    }

    const body = (await request.json()) as {
      form?: AnnouncementFormInput;
      options?: Partial<PublishOptions>;
      confirmApproved?: boolean;
    };

    if (!body.form) {
      return NextResponse.json({ error: "Announcement form data is required." }, { status: 400 });
    }
    if (!body.confirmApproved) {
      return NextResponse.json(
        { error: "Explicit President confirmation (confirmApproved=true) is required before publishing." },
        { status: 400 }
      );
    }

    const opts: PublishOptions = {
      discord: body.options?.discord ?? true,
      stageSocialKit: body.options?.stageSocialKit ?? true,
      email: body.options?.email ?? true,
      emailMode: body.options?.emailMode === "send" ? "send" : "draft",
      website: body.options?.website ?? true,
      websiteStatus: body.options?.websiteStatus === "published" ? "published" : "draft",
      calendar: body.options?.calendar ?? true,
      instagramMetaApi: body.options?.instagramMetaApi ?? false,
      publicImageUrl: body.options?.publicImageUrl,
      bannerDataUrl: body.options?.bannerDataUrl,
      squareDataUrl: body.options?.squareDataUrl,
    };

    const bundle = buildAnnouncementBundle(body.form);
    const results: PublishChannelResult[] = [];

    // 1. Discord (#announcements + optional #social-media-posts IG kit)
    if (opts.discord || opts.stageSocialKit) {
      const discordRes = await publishDiscordAnnouncement(bundle, {
        stageSocialKit: opts.stageSocialKit,
        bannerDataUrl: opts.bannerDataUrl,
        squareDataUrl: opts.squareDataUrl,
      });
      if (!opts.discord) {
        results.push(...discordRes.filter((r) => r.channel === "social_kit"));
      } else {
        results.push(...discordRes);
      }
    }

    // 2. Club Gmail (tudev-ops@example.com via Composio gmail_club-account)
    if (opts.email) {
      results.push(await publishClubGmail(bundle, opts.emailMode));
    }

    // 3. TUDev Website Directus CMS (cms.example.org/items/events)
    if (opts.website) {
      results.push(
        await publishDirectusEvent(bundle, {
          status: opts.websiteStatus,
          bannerDataUrl: opts.bannerDataUrl,
        })
      );
    }

    // 4. Shared Club Google Calendar (tudev-ops@example.com)
    if (opts.calendar) {
      const cal = await syncEventToCalendar({
        eventId: body.form.eventId || undefined,
        summary: bundle.calendar.summary,
        date: body.form.date,
        startTime: body.form.startTime,
        endTime: body.form.endTime,
        location: bundle.calendar.location,
        description: bundle.calendar.description,
        colorId: body.form.category === "collab" ? "3" : "11",
      });
      results.push({
        channel: "calendar",
        status: cal.synced ? "published" : "staged_draft",
        detail: cal.note,
        externalId: cal.eventId,
        externalUrl: cal.link,
      });
    }

    // 5. Instagram (@tu.dev) — Meta Graph API if configured, else ready-to-post kit status
    if (opts.instagramMetaApi) {
      results.push(await publishInstagramMeta(bundle, opts.publicImageUrl));
    }

    // 6. Sync Announcement Status back to Master Schedule Sheet (Events_25Live column T)
    const anyLive = results.some((r) => r.status === "published");
    let updatedSnapshot = snapshot;
    if (body.form.eventId) {
      const nextSheetStatus = anyLive ? "Approved & Posted" : "Draft Pending Approval";
      await updateEventBooking(body.form.eventId, { announcementStatus: nextSheetStatus });
      updatedSnapshot = await getOpsSnapshot();
    }

    return NextResponse.json({
      ok: true,
      approvedBy: `${user.name} (${user.email})`,
      approvedAt: new Date().toISOString(),
      results,
      snapshot: updatedSnapshot,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to publish announcement" },
      { status: 500 }
    );
  }
}
