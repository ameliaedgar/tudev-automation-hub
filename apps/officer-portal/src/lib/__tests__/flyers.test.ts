import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyThemePreset,
  clubEventToFlyerConfig,
  FLYER_DIMENSIONS,
  inferTopicBadge,
  mergeFlyerPatch,
} from "../flyer-types.ts";
import {
  buildWorkshopFormDescription,
  buildWorkshopFormTitle,
  buildWorkshopRsvpBatchRequests,
} from "../google-forms.ts";
import type { ClubEvent } from "../types.ts";

describe("TUDev Flyer Studio Config & Prompt Merger", () => {
  const sampleEvent: ClubEvent = {
    rowNumber: 2,
    id: "EVT-01",
    title: "AWS Technical Workshop [Tentative Slot]",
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
    notes: "Learn core cloud computing concepts with AWS in a hands-on session.",
  };

  it("maps a ClubEvent to AWS Dark Tech 4:5 portrait config and omits default President speaker", () => {
    const cfg = clubEventToFlyerConfig(sampleEvent, "aws_dark_tech");
    assert.equal(cfg.title, "AWS Technical Workshop");
    assert.equal(cfg.aspectRatio, "portrait_4_5");
    assert.equal(FLYER_DIMENSIONS[cfg.aspectRatio].width, 1080);
    assert.equal(FLYER_DIMENSIONS[cfg.aspectRatio].height, 1350);
    assert.equal(cfg.topicBadgeText, "AWS");
    assert.equal(cfg.showQr, true);
    assert.equal(cfg.guestSpeaker, "");
    assert.equal(cfg.bottomBannerText, "");
  });

  it("switches cleanly between AWS Dark Tech, SQL Grid QR-First, and TUDev Cherry presets", () => {
    const base = clubEventToFlyerConfig(sampleEvent, "aws_dark_tech");
    const grid = applyThemePreset(base, "sql_grid_qr");
    assert.equal(grid.theme, "sql_grid_qr");
    assert.equal(grid.showGrid, true);
    assert.equal(grid.showCodeOverlay, false);
    assert.equal(grid.palette.bgStart, "#F6F4EF");

    const cherry = applyThemePreset(grid, "tudev_cherry");
    assert.equal(cherry.theme, "tudev_cherry");
    assert.equal(cherry.palette.bgStart, "#A41E35");
  });

  it("safely merges AI prompt patches, rejecting invalid hex colors and default presenter names", () => {
    const base = clubEventToFlyerConfig(sampleEvent, "aws_dark_tech");
    const merged = mergeFlyerPatch(base, {
      theme: "sql_grid_qr",
      bottomBannerText: "FREE COFFEE PROVIDED",
      guestSpeaker: "Alex Rivera (President)",
      palette: {
        accent: "#10B981",
        bgStart: "not-a-hex",
      },
      backgroundDim: 5,
    });
    assert.equal(merged.theme, "sql_grid_qr");
    assert.equal(merged.bottomBannerText, "FREE COFFEE PROVIDED");
    assert.equal(merged.guestSpeaker, "");
    assert.equal(merged.palette.accent, "#10B981");
    assert.equal(merged.palette.bgStart, "#F6F4EF");
    assert.equal(merged.backgroundDim, 0.85);
    assert.equal(inferTopicBadge("SQL Fundamentals Workshop"), "SQL");
  });

  it("builds standard TUDev RSVP Google Form batch requests without default presenter or unconfirmed food", () => {
    const title = buildWorkshopFormTitle({
      title: "SQL Workshop [Tentative Slot]",
      partnerName: "TUDSC",
    });
    assert.equal(title, "TUDev x TUDSC RSVP: SQL Workshop");

    const desc = buildWorkshopFormDescription({
      title: "SQL Workshop",
      dateLabel: "Wed, Oct 22nd",
      timeLabel: "5:00 PM - 7:00 PM ET",
      locationLabel: "SERC 306",
      guestSpeaker: "Alex Rivera (President)",
    });
    assert.ok(desc.includes("SERC 306"));
    assert.ok(desc.includes("@temple.edu"));
    assert.ok(!desc.includes("Alex Rivera"));
    assert.ok(!desc.includes("Guest Speaker:"));

    const baseReqs = buildWorkshopRsvpBatchRequests({
      title: "SQL Workshop",
      includeFoodQuestion: false,
    });
    // 1 description update + 6 standard questions (no dietary question by default)
    assert.equal(baseReqs.length, 7);

    const foodReqs = buildWorkshopRsvpBatchRequests({
      title: "SQL Workshop",
      includeFoodQuestion: true,
    });
    assert.equal(foodReqs.length, 8);
  });

  it("detects Gemini free-tier image quota errors (HTTP 429 limit: 0) accurately", async () => {
    const { isFreeTierImageQuotaError } = await import("../flyer-svg-bg.ts");
    assert.equal(
      isFreeTierImageQuotaError(
        429,
        '{"error":{"code":429,"message":"You exceeded your current quota... limit: 0, model: gemini-3.1-flash-lite-image"}}'
      ),
      true
    );
    assert.equal(isFreeTierImageQuotaError(500, "limit: 0"), false);
    assert.equal(isFreeTierImageQuotaError(404, "not found"), false);
  });

  it("extracts and sanitizes AI-generated SVG backgrounds to be text-free, safe, and exact-sized", async () => {
    const { extractAndSanitizeSvg, svgToDataUrl, buildProceduralSvgBackground } = await import(
      "../flyer-svg-bg.ts"
    );
    const dirty = [
      "```svg",
      '<svg width="500" height="500" onload="alert(1)">',
      '  <rect width="500" height="500" fill="#09081F"/>',
      '  <text x="10" y="20">BAD TEXT</text>',
      '  <script>alert("xss")</script>',
      '  <image href="https://evil.example/a.png" width="10" height="10"/>',
      '  <circle cx="100" cy="100" r="50" fill="#A41E35" onclick="evil()"/>',
      "</svg>",
      "```",
    ].join("\n");

    const clean = extractAndSanitizeSvg(dirty, 1080, 1350);
    assert.ok(clean);
    assert.ok(clean.includes('xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(clean.includes('width="1080"'));
    assert.ok(clean.includes('height="1350"'));
    assert.ok(clean.includes('viewBox="0 0 1080 1350"'));
    assert.ok(!clean.includes("<text"));
    assert.ok(!clean.includes("BAD TEXT"));
    assert.ok(!clean.includes("<script"));
    assert.ok(!clean.includes("<image"));
    assert.ok(!clean.includes("onload="));
    assert.ok(!clean.includes("onclick="));
    assert.ok(!clean.includes("https://evil.example"));
    assert.ok(svgToDataUrl(clean).startsWith("data:image/svg+xml;base64,"));

    const proc = buildProceduralSvgBackground("aws_dark_tech", "portrait_4_5", "emerald linux terminal");
    assert.ok(proc.includes('width="1080"'));
    assert.ok(proc.includes('height="1350"'));
    assert.ok(proc.includes("#10B981"));
  });

  it("provides a visual Theme Gallery and suggests appropriate themes from workshop details", async () => {
    const {
      FLYER_GALLERY_PAGE_SIZE,
      FLYER_THEME_GALLERY,
      applyGalleryTheme,
      suggestThemeForWorkshop,
    } = await import("../flyer-types.ts");

    assert.equal(FLYER_GALLERY_PAGE_SIZE, 8);
    assert.ok(FLYER_THEME_GALLERY.length >= 16);

    const cloudSug = suggestThemeForWorkshop({
      title: "Cloud APIs & Docker Workshop",
      description: "Deploy containers to AWS",
    });
    assert.equal(cloudSug.themeId, "midnight_blueprint");

    const linuxSug = suggestThemeForWorkshop({
      title: "Linux CLI & Security Essentials",
    });
    assert.equal(linuxSug.themeId, "emerald_cli");

    const collabSug = suggestThemeForWorkshop({
      title: "Spring Collab with ACM-W",
      eventType: "Club Collab",
    });
    assert.equal(collabSug.themeId, "warm_collab");

    const base = clubEventToFlyerConfig(sampleEvent, "aws_dark_tech");
    const blueprint = FLYER_THEME_GALLERY.find((t) => t.id === "midnight_blueprint")!;
    const styled = applyGalleryTheme(base, blueprint);
    assert.equal(styled.palette.accent, "#38BDF8");
    assert.equal(styled.theme, "aws_dark_tech");
  });
});
