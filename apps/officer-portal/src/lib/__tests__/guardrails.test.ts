import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  build25LiveBookmarkletHref,
  build25LivePlainTextBrief,
  computeEventGuardrails,
  computeStarsProgress,
  evaluateOfficerAccess,
  isDemoModeEnabled,
} from "../guardrails.ts";
import type { ClubEvent, StarsItem } from "../types.ts";

describe("25Live 10-Day Guardrail Engine", () => {
  it("computes T-14 prep, T-11 escalate, and T-10 hard cutoff for Simple workshops", () => {
    const g = computeEventGuardrails("2027-01-20", "Simple", "Not Started", "2027-01-06");
    assert.equal(g.prepDate, "2027-01-06");
    assert.equal(g.escalateDate, "2027-01-09");
    assert.equal(g.cutoffDate, "2027-01-10");
    assert.equal(g.daysUntil, 14);
    assert.equal(g.severity, "book_now");
  });

  it("escalates unbooked events at T-11 and flags past 10-day cutoff", () => {
    const t11 = computeEventGuardrails("2027-01-20", "Simple", "Brief Drafted", "2027-01-09");
    assert.equal(t11.severity, "escalate");

    const t10 = computeEventGuardrails("2027-01-20", "Simple", "Not Started", "2027-01-10");
    assert.equal(t10.severity, "past_cutoff");
  });

  it("uses T-28 prep window for Complex collab events", () => {
    const complex = computeEventGuardrails(
      "2027-04-02",
      "Complex (Food/Large)",
      "Not Started",
      "2027-03-10"
    );
    assert.equal(complex.prepDate, "2027-03-05");
    assert.equal(complex.cutoffDate, "2027-03-23");
    assert.equal(complex.severity, "complex_prep");
  });

  it("silences alerts immediately when status is Confirmed", () => {
    const confirmed = computeEventGuardrails("2027-01-20", "Simple", "Confirmed", "2027-01-15");
    assert.equal(confirmed.severity, "booked");
    assert.equal(confirmed.label, "Booked");
  });
});

describe("STARS 2026-2027 1,000-Point Tier Calculator", () => {
  it("computes earned points, planned points, and official Temple STARS tiers", () => {
    const items: StarsItem[] = [
      {
        rowNumber: 2,
        id: "STR-01",
        name: "Orientation",
        category: "Org",
        date: "2027-01-22",
        timeLocation: "SLAE",
        points: 250,
        assignedOfficer: "VP",
        backupOfficer: "Pres",
        status: "Verified in Owl Connect",
        notes: "",
      },
      {
        rowNumber: 3,
        id: "STR-02",
        name: "Finance",
        category: "Finance",
        date: "2027-02-05",
        timeLocation: "HGSC",
        points: 220,
        assignedOfficer: "Treasurer",
        backupOfficer: "VP",
        status: "Attended",
        notes: "",
      },
      {
        rowNumber: 4,
        id: "STR-03",
        name: "Collab",
        category: "Collab",
        date: "2027-04-02",
        timeLocation: "SERC",
        points: 150,
        assignedOfficer: "All",
        backupOfficer: "",
        status: "Assigned",
        notes: "",
      },
    ];
    const summary = computeStarsProgress(items);
    assert.equal(summary.earnedPoints, 470);
    assert.equal(summary.plannedPoints, 150);
    assert.equal(summary.currentLevel, 3);
    assert.equal(summary.levelLabel, "Level 3: Engaged Organization");
    assert.equal(summary.pointsToNextTier, 231);
  });
});

describe("Handoff-Safe Dynamic Officer Allowlist & Production Safety", () => {
  it("allows officers listed in Roster_Defaults (case-insensitive) and rejects strangers", () => {
    const roster = ["tua00001@temple.edu", "tuf00001@temple.edu"];
    assert.equal(evaluateOfficerAccess("TUA00001@TEMPLE.EDU", roster), true);
    assert.equal(evaluateOfficerAccess("tuf00001@temple.edu", roster), true);
    assert.equal(evaluateOfficerAccess("tudev-ops@example.com", []), true);
    assert.equal(evaluateOfficerAccess("random.student@temple.edu", roster), false);
    assert.equal(evaluateOfficerAccess(null, roster), false);
  });

  it("blocks DEMO_MODE in production unless ALLOW_PROD_DEMO is explicitly true", () => {
    assert.equal(isDemoModeEnabled({ NODE_ENV: "production", DEMO_MODE: "true" }), false);
    assert.equal(
      isDemoModeEnabled({ NODE_ENV: "production", DEMO_MODE: "true", ALLOW_PROD_DEMO: "true" }),
      true
    );
    assert.equal(isDemoModeEnabled({ NODE_ENV: "development" }), true);
  });
});

describe("25Live Brief & Bookmarklet Generators", () => {
  it("generates a complete SERC brief and valid javascript: bookmarklet URL", () => {
    const ev: ClubEvent = {
      rowNumber: 2,
      id: "EVT-01",
      title: "Spring 2027 Kickoff & Workshop #1 [Tentative Slot]",
      type: "Workshop",
      complexity: "Simple",
      date: "2027-01-20",
      startTime: "5:00 PM",
      endTime: "6:30 PM",
      leadPresenter: "Alex Rivera",
      prepDate: "2027-01-06",
      escalateDate: "2027-01-09",
      cutoffDate: "2027-01-10",
      daysUntil: 41,
      guardrailAlert: "On Track",
      severity: "on_track",
      status: "Not Started",
      refNumber: "",
      preferredRoom: "SERC Classroom/Lab",
      confirmedRoom: "",
      headcount: 40,
      avNeeds: "Projector/HDMI, Whiteboard, 15m setup/teardown",
      announcementStatus: "Not Drafted",
      notes: "Kickoff workshop",
    };

    const brief = build25LivePlainTextBrief(ev);
    assert.match(brief, /SERC Classroom\/Lab/);
    assert.match(brief, /2027-01-10 \(T-10\)/);
    assert.match(brief, /screserv@temple\.edu/);

    const bm = build25LiveBookmarkletHref(ev);
    assert.ok(bm.startsWith("javascript:(function(d){"));
    assert.match(bm, /Spring 2027 Kickoff/);
  });
});
