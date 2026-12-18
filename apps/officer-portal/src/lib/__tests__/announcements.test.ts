import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDeterministicDraftOptions } from "../ai-drafts.ts";
import {
  buildAnnouncementBundle,
  clubEventToAnnouncementInput,
  easternOffsetForDate,
  isPresidentApprover,
  parseGoogleDocId,
  toEasternIso,
} from "../announcements.ts";
import { CLUB_COMPOSIO_GMAIL_ACCOUNT, normalizeDirectusToken } from "../publishers.ts";
import type { ClubEvent } from "../types.ts";

describe("Track B Multi-Channel Announcement Builder", () => {
  it("resolves EST (-05:00) and EDT (-04:00) offsets accurately", () => {
    assert.equal(easternOffsetForDate("2027-01-20"), "-05:00");
    assert.equal(easternOffsetForDate("2027-04-02"), "-04:00");
    assert.equal(toEasternIso("2027-01-20", "5:00 PM"), "2027-01-20T17:00:00-05:00");
    assert.equal(toEasternIso("2027-04-02", "7:00 PM"), "2027-04-02T19:00:00-04:00");
  });

  it("maps a Master Schedule ClubEvent into all 5 channel drafts with safe defaults", () => {
    const ev: ClubEvent = {
      rowNumber: 2,
      id: "EVT-01",
      title: "Spring 2027 Kickoff & Workshop #1 [Tentative Slot]",
      type: "Workshop",
      complexity: "Simple",
      date: "2027-01-20",
      startTime: "5:00 PM",
      endTime: "6:30 PM",
      leadPresenter: "Alex Rivera (President)",
      prepDate: "2027-01-06",
      escalateDate: "2027-01-09",
      cutoffDate: "2027-01-10",
      daysUntil: 40,
      guardrailAlert: "On Track",
      severity: "on_track",
      status: "Confirmed",
      refNumber: "2027-ABC",
      preferredRoom: "SERC Classroom/Lab",
      confirmedRoom: "SERC 306",
      headcount: 40,
      avNeeds: "Projector/HDMI",
      announcementStatus: "Not Drafted",
      notes: "Kickoff hands-on REST API workshop open to all Temple students.",
    };

    const input = clubEventToAnnouncementInput(ev);
    assert.equal(input.title, "Spring 2027 Kickoff & Workshop #1");
    assert.equal(input.location, "SERC 306");
    // Default President presenter must be omitted from public announcement fields
    assert.equal(input.speaker, "");
    assert.equal(input.templateStyle, "auto");

    const bundle = buildAnnouncementBundle(input);
    assert.equal(bundle.resolvedTemplates.discord, "community_promo");
    assert.equal(bundle.resolvedTemplates.instagram, "community_promo");
    assert.equal(bundle.resolvedTemplates.email, "cst_formal");
    assert.equal(bundle.resolvedTemplates.website, "cst_formal");
    assert.equal(bundle.resolvedTemplates.calendar, "short_direct");

    // Verify all 4 standard exclusion rules on CST formal email
    assert.ok(!bundle.email.body.includes("Hello CST Communications Team,"));
    assert.ok(!bundle.email.body.includes("Temple University's student developer organization"));
    assert.ok(!bundle.email.body.includes("Presenter:"));
    assert.ok(!bundle.email.body.includes("square flyer graphic is ready to attach"));
    assert.ok(bundle.email.body.includes("We are writing from TUDev to share"));
    assert.ok(bundle.email.body.includes("Open to all Temple students across majors and experience levels."));

    // Verify Community Promo structure on Discord & Instagram by default
    assert.ok(bundle.discord.previewText.includes("Hello Everyone! 🥳"));
    assert.ok(bundle.discord.previewText.includes("Who is it for?"));
    assert.ok(bundle.discord.previewText.includes("When & Where?"));
    assert.ok(bundle.discord.previewText.includes("Why should you come?"));
    assert.ok(bundle.discord.previewText.includes("What's provided?"));
    assert.ok(!bundle.discord.previewText.includes("Presenter:"));

    assert.equal(bundle.instagram.handle, "@tu.dev");
    assert.ok(bundle.instagram.fullCaption.includes("Who is it for?"));
    assert.equal(bundle.email.from, "tudev-ops@example.com");
    assert.equal(bundle.email.composioAccount, "gmail_club-account");
    assert.equal(bundle.email.hasPlaceholderRecipient, true);
    assert.equal(bundle.website.payload.status, "draft");
    assert.equal(bundle.website.payload.start_time, "2027-01-20T17:00:00-05:00");
    assert.equal(bundle.calendar.calendarId, "tudev-ops@example.com");
    assert.equal(bundle.calendar.sendUpdates, "none");
  });

  it("supports per-channel template overrides and includes guest speakers only when notable", () => {
    const bundle = buildAnnouncementBundle({
      eventId: "EVT-06",
      category: "collab",
      templateStyle: "auto",
      channelTemplates: { email: "community_promo", discord: "short_direct" },
      title: "SQL Workshop",
      subtitle: "Manage relational databases hands-on.",
      description: "Learn how to build and query relational databases in a fun way.",
      whoIsItFor: "Anyone at Temple University who wants to learn the fundamentals of SQL!",
      whatsProvided: ["On-site tech help during the session", "A great community of learners"],
      date: "2027-04-02",
      startTime: "5:00 PM",
      endTime: "7:00 PM",
      location: "SERC 306",
      speaker: "Dr. Grace Hopper (Guest Speaker)",
      partnerOrg: "Temple DataScience Club",
      rsvpUrl: "https://tudev.org/events",
      repoUrl: "https://github.com/tudev",
      foodOrNotes: "Bring your laptop.",
      highlights: ["Gain practical tech skills", "Meet the TUDev & TUDSC teams"],
      roleMentions: ["undergrad"],
      cstRecipients: ["cst@temple.edu"],
      cstCc: ["tuf00001@temple.edu"],
    });

    assert.equal(bundle.email.templateUsed, "community_promo");
    assert.ok(bundle.email.body.includes("Hello Everyone! 🥳"));
    assert.ok(bundle.email.body.includes("Temple DataScience Club is collaborating with TUDev"));
    assert.ok(bundle.email.body.includes("🏠 Anyone at Temple University who wants to learn the fundamentals of SQL!"));
    assert.ok(bundle.email.body.includes("🎤 Guest Speaker: Dr. Grace Hopper (Guest Speaker)"));
    assert.ok(bundle.email.body.includes("★ Gain practical tech skills"));
    assert.ok(bundle.email.body.includes("✅ On-site tech help during the session"));

    assert.equal(bundle.discord.templateUsed, "short_direct");
    assert.ok(bundle.discord.previewText.includes("**Guest Speaker:** Dr. Grace Hopper (Guest Speaker)"));
  });

  it("extracts Google Doc IDs from full URLs or raw IDs", () => {
    assert.equal(
      parseGoogleDocId(
        "https://docs.google.com/document/d/YOUR_WORKSHOP_PLANNING_DOC_ID/edit?tab=t.0",
        "fallback"
      ),
      "YOUR_WORKSHOP_PLANNING_DOC_ID"
    );
    assert.equal(
      parseGoogleDocId("YOUR_WORKSHOP_PLANNING_DOC_ID", "fallback"),
      "YOUR_WORKSHOP_PLANNING_DOC_ID"
    );
    assert.equal(parseGoogleDocId("", "fallback"), "fallback");
  });

  it("restricts Approve & Auto-Publish strictly to President and Club Admin", () => {
    const roster = [
      { email: "tua00001@temple.edu", role: "President (Point of Contact)" },
      { email: "tua00002@temple.edu", role: "Vice President" },
      { email: "tua00003@temple.edu", role: "Treasurer" },
    ];
    assert.equal(isPresidentApprover("tua00001@temple.edu", roster), true);
    assert.equal(isPresidentApprover("tudev-ops@example.com", roster), true);
    assert.equal(isPresidentApprover("tua00002@temple.edu", roster), false);
    assert.equal(isPresidentApprover("tua00003@temple.edu", roster), false);
    assert.equal(isPresidentApprover("random@temple.edu", roster), false);
    assert.equal(CLUB_COMPOSIO_GMAIL_ACCOUNT, "gmail_club-account");
  });

  it("crafts 5 TUDev-Bot-style announcement draft options from planning doc tab notes", () => {
    const opts = buildDeterministicDraftOptions({
      title: "Build Your First API Workshop",
      category: "workshop",
      date: "2027-01-20",
      startTime: "5:00 PM",
      endTime: "6:30 PM",
      location: "SERC 306",
      speaker: "",
      partnerOrg: "",
      tabTitle: "EVT-01 Kickoff Workshop",
      tabContent:
        "Welcome students back for Spring 2027 and walk everyone through building and deploying a clean REST API from scratch.\n- Design clean REST routes\n- Deploy live for your portfolio\nhttps://github.com/tudev",
    });
    assert.equal(opts.length, 5);
    assert.equal(opts[0].label, "1. Direct & Brief");
    assert.equal(opts[4].label, "5. Beginner-Friendly");
    assert.ok(opts[0].highlights.includes("Design clean REST routes"));
    assert.ok(opts[0].whoIsItFor.length > 10);
    assert.ok(opts[0].whatsProvided.length >= 2);
    assert.equal(opts[0].repoUrl, "https://github.com/tudev");
  });

  it("normalizes DIRECTUS_API_TOKEN by stripping quotes, whitespace, and Bearer prefix", () => {
    assert.equal(normalizeDirectusToken("  abc123  \n"), "abc123");
    assert.equal(normalizeDirectusToken('"abc123"'), "abc123");
    assert.equal(normalizeDirectusToken("'Bearer abc123'"), "abc123");
    assert.equal(normalizeDirectusToken("bearer   abc_123-xyz"), "abc_123-xyz");
    assert.equal(normalizeDirectusToken(undefined), "");
  });
});
