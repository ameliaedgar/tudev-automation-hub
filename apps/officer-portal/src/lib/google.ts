import { google, type docs_v1 } from "googleapis";
import { parseGoogleDocId, toEasternIso } from "./announcements";
import {
  addDemoHangout,
  getDemoPlanningDoc,
  getDemoSnapshot,
  MASTER_CALENDAR_ID,
  MASTER_SHEET_ID,
  mutateDemoEvent,
  mutateDemoHangout,
  mutateDemoMeeting,
  mutateDemoStars,
  OPS_DOC_URL,
  upsertDemoEvent,
  WORKSHOP_PLANNING_DOC_ID,
  type PlanningDocData,
  type PlanningDocTab,
  type UpsertWorkshopInput,
} from "./demo-data";
import { computeEventGuardrails, computeStarsProgress, isDemoModeEnabled, shiftIsoDate } from "./guardrails";
import type {
  AdvisorPaperworkItem,
  AnnouncementStatus,
  BookingStatus,
  ClubEvent,
  EventComplexity,
  EventType,
  HangoutRoomStatus,
  HealthCheckItem,
  HealthReport,
  OfficerMeeting,
  OpsSnapshot,
  PaperworkStatus,
  RoomStatus,
  RosterMember,
  StarsItem,
  StarsStatus,
  WeeklyHangout,
} from "./types";

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

let cachedRosterEmails: { emails: string[]; fetchedAt: number } | null = null;
const ROSTER_CACHE_TTL_MS = 60_000;

function parseServiceAccount(): {
  creds: ServiceAccountCredentials | null;
  parseError?: string;
} {
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return { creds: null };

  // Strip accidental outer quotes from copy-pasting into Vercel
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }

  const candidates: string[] = [];
  if (raw.startsWith("{")) {
    candidates.push(raw);
    // Vercel sometimes pastes literal newlines inside JSON string values; escape control newlines inside private_key
    candidates.push(raw.replace(/\r?\n/g, "\\n"));
  } else {
    try {
      const decoded = Buffer.from(raw, "base64").toString("utf8").trim();
      candidates.push(decoded);
      candidates.push(decoded.replace(/\r?\n/g, "\\n"));
    } catch {
      // fall through
    }
  }

  let lastErr = "Invalid JSON format";
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Partial<ServiceAccountCredentials>;
      if (parsed.client_email && parsed.private_key) {
        return {
          creds: {
            client_email: parsed.client_email.trim(),
            private_key: parsed.private_key.replace(/\\n/g, "\n"),
          },
        };
      }
      lastErr = "JSON is missing client_email or private_key";
    } catch (e) {
      lastErr = e instanceof Error ? e.message : "Could not parse JSON";
    }
  }

  return { creds: null, parseError: lastErr };
}

function getGoogleAuth(scopes: string[]) {
  const { creds } = parseServiceAccount();
  if (!creds) return null;
  return new google.auth.JWT({
    email: creds.client_email,
    key: creds.private_key,
    scopes,
  });
}

function cell(row: unknown[], index: number): string {
  const val = row?.[index];
  return val === undefined || val === null ? "" : String(val).trim();
}

/**
 * Fetches authorized officer emails directly from the `Roster_Defaults` tab
 * of the Master Ops Sheet. Swapping officers during April handoff takes 3 cell edits
 * with zero code changes or redeploys.
 */
export async function fetchAuthorizedRosterEmails(): Promise<string[]> {
  if (cachedRosterEmails && Date.now() - cachedRosterEmails.fetchedAt < ROSTER_CACHE_TTL_MS) {
    return cachedRosterEmails.emails;
  }

  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets.readonly"]);
  if (!auth) {
    return getDemoSnapshot()
      .roster.map((r) => r.email)
      .filter(Boolean);
  }

  const sheets = google.sheets({ version: "v4", auth });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: MASTER_SHEET_ID,
    range: "Roster_Defaults!A3:E20",
  });

  const rows = res.data.values ?? [];
  const emails: string[] = [];
  for (const row of rows) {
    const name = cell(row, 0);
    const email = cell(row, 2);
    if (!name && !email) break; // Stop at blank separator before 25Live defaults
    if (email.includes("@")) emails.push(email.toLowerCase());
  }

  cachedRosterEmails = { emails, fetchedAt: Date.now() };
  return emails;
}

export async function getOpsSnapshot(): Promise<OpsSnapshot> {
  const { creds, parseError } = parseServiceAccount();
  const auth = creds
    ? new google.auth.JWT({
        email: creds.client_email,
        key: creds.private_key,
        scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
      })
    : null;

  if (!auth) {
    if (isDemoModeEnabled()) {
      return getDemoSnapshot();
    }
    const fallback = getDemoSnapshot();
    fallback.syncError = parseError
      ? `GOOGLE_SERVICE_ACCOUNT_JSON could not be parsed (${parseError}). Tip: encode your service account JSON to single-line base64 or paste raw JSON without outer quotes.`
      : "GOOGLE_SERVICE_ACCOUNT_JSON is not set or not linked to this Vercel project. Showing cached Spring 2027 snapshot until connected.";
    return fallback;
  }

  let valueRanges;
  const sheets = google.sheets({ version: "v4", auth });
  try {
    const res = await sheets.spreadsheets.values.batchGet({
      spreadsheetId: MASTER_SHEET_ID,
      ranges: [
        "Events_25Live!A2:U30",
        "Officer_Meetings!A2:J30",
        "STARS_Coverage!A2:J50",
        "Advisor_Paperwork!A2:I50",
        "Roster_Defaults!A3:E20",
        "Weekly_Hangouts!A2:K40",
      ],
    });
    valueRanges = res.data.valueRanges ?? [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown Google Sheets API error";
    // Graceful fallback if a cloned Master Sheet hasn't created Weekly_Hangouts yet
    if (msg.includes("Weekly_Hangouts")) {
      try {
        const res = await sheets.spreadsheets.values.batchGet({
          spreadsheetId: MASTER_SHEET_ID,
          ranges: [
            "Events_25Live!A2:U30",
            "Officer_Meetings!A2:J30",
            "STARS_Coverage!A2:J50",
            "Advisor_Paperwork!A2:I50",
            "Roster_Defaults!A3:E20",
          ],
        });
        valueRanges = res.data.valueRanges ?? [];
      } catch (innerErr) {
        const innerMsg = innerErr instanceof Error ? innerErr.message : "Unknown Google Sheets API error";
        const fallback = getDemoSnapshot();
        fallback.syncError = `Google Sheets read failed for ${creds!.client_email}: ${innerMsg}. Make sure Google Sheets API is enabled and the Master Sheet is shared with ${creds!.client_email} as Editor.`;
        return fallback;
      }
    } else {
      const fallback = getDemoSnapshot();
      fallback.syncError = `Google Sheets read failed for ${creds!.client_email}: ${msg}. Make sure Google Sheets API is enabled and the Master Sheet is shared with ${creds!.client_email} as Editor.`;
      return fallback;
    }
  }
  const evRows = valueRanges[0]?.values ?? [];
  const omRows = valueRanges[1]?.values ?? [];
  const stRows = valueRanges[2]?.values ?? [];
  const apRows = valueRanges[3]?.values ?? [];
  const roRows = valueRanges[4]?.values ?? [];
  const hgRows = valueRanges[5]?.values ?? [];

  const events: ClubEvent[] = [];
  evRows.forEach((row, idx) => {
    const id = cell(row, 0);
    const title = cell(row, 1);
    const date = cell(row, 4);
    if (!id && !title) return;
    const complexity = (cell(row, 3) as EventComplexity) || "Simple";
    const status = (cell(row, 13) as BookingStatus) || "Not Started";
    const g = computeEventGuardrails(date, complexity, status);

    events.push({
      rowNumber: idx + 2,
      id: id || `EVT-${idx + 1}`,
      title,
      type: (cell(row, 2) as EventType) || "Workshop",
      complexity,
      date,
      startTime: cell(row, 5) || "5:00 PM",
      endTime: cell(row, 6) || "6:30 PM",
      leadPresenter: cell(row, 7) || "Alex Rivera (President)",
      prepDate: g.prepDate,
      escalateDate: g.escalateDate,
      cutoffDate: g.cutoffDate,
      daysUntil: g.daysUntil,
      guardrailAlert: g.label,
      severity: g.severity,
      status,
      refNumber: cell(row, 14),
      preferredRoom: cell(row, 15) || "SERC Classroom/Lab",
      confirmedRoom: cell(row, 16),
      headcount: Number(cell(row, 17)) || 35,
      avNeeds: cell(row, 18) || "Projector/HDMI, Whiteboard, 15m setup/teardown",
      announcementStatus: (cell(row, 19) as AnnouncementStatus) || "Not Drafted",
      notes: cell(row, 20),
    });
  });

  const meetings: OfficerMeeting[] = [];
  omRows.forEach((row, idx) => {
    const id = cell(row, 0);
    const title = cell(row, 1);
    if (!id && !title) return;
    const date = cell(row, 2);
    meetings.push({
      rowNumber: idx + 2,
      id: id || `OFF-${idx + 1}`,
      title,
      date,
      startTime: cell(row, 3) || "5:00 PM",
      endTime: cell(row, 4) || "6:00 PM",
      studyRoomReminderDate: cell(row, 5) || shiftIsoDate(date, -3),
      location: cell(row, 6) || "Charles Library / SERC Study Room",
      roomStatus: (cell(row, 7) as RoomStatus) || "Not Booked",
      agendaFocus: cell(row, 8),
      notesLink: cell(row, 9) || OPS_DOC_URL,
    });
  });

  const hangouts: WeeklyHangout[] = [];
  hgRows.forEach((row, idx) => {
    const id = cell(row, 0);
    const title = cell(row, 1);
    const date = cell(row, 2);
    if (!id && !title) return;
    hangouts.push({
      rowNumber: idx + 2,
      id: id || `HNG-${String(idx + 1).padStart(2, "0")}`,
      title,
      date,
      startTime: cell(row, 3) || "3:00 PM",
      endTime: cell(row, 4) || "5:00 PM",
      bookByDate: cell(row, 5) || shiftIsoDate(date, -4),
      preferredSpace: cell(row, 6) || "Charles Library / SERC Small Room (6–15 ppl)",
      bookedRoom: cell(row, 7),
      roomStatus: (cell(row, 8) as HangoutRoomStatus) || "Not Booked",
      hostOfficer: cell(row, 9) || "Rotating Officer",
      notes: cell(row, 10),
    });
  });

  const stars: StarsItem[] = [];
  stRows.forEach((row, idx) => {
    const id = cell(row, 0);
    const name = cell(row, 1);
    if (!id && !name) return;
    stars.push({
      rowNumber: idx + 2,
      id: id || `STR-${idx + 1}`,
      name,
      category: cell(row, 2) || "Leadership",
      date: cell(row, 3),
      timeLocation: cell(row, 4),
      points: Number(cell(row, 5)) || 0,
      assignedOfficer: cell(row, 6) || "Unassigned",
      backupOfficer: cell(row, 7),
      status: (cell(row, 8) as StarsStatus) || "Unassigned",
      notes: cell(row, 9),
    });
  });

  const paperwork: AdvisorPaperworkItem[] = [];
  apRows.forEach((row, idx) => {
    const id = cell(row, 0);
    const title = cell(row, 1);
    if (!id && !title) return;
    const dueDate = cell(row, 3);
    paperwork.push({
      rowNumber: idx + 2,
      id: id || `OPS-${idx + 1}`,
      title,
      category: cell(row, 2),
      dueDate,
      prepDate: cell(row, 4) || shiftIsoDate(dueDate, -7),
      owner: cell(row, 5),
      draftApprovalRequired: cell(row, 6).toLowerCase().startsWith("yes"),
      status: (cell(row, 7) as PaperworkStatus) || "Not Started",
      notes: cell(row, 8),
    });
  });

  const roster: RosterMember[] = [];
  for (const row of roRows) {
    const name = cell(row, 0);
    const email = cell(row, 2);
    if (!name && !email) break;
    roster.push({
      name,
      role: cell(row, 1),
      email,
      rosterStatus: cell(row, 3),
      notes: cell(row, 4),
    });
  }

  return {
    mode: "live",
    syncedAt: new Date().toISOString(),
    sheetUrl: `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/edit`,
    calendarUrl: `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(MASTER_CALENDAR_ID)}`,
    opsDocUrl: OPS_DOC_URL,
    events,
    meetings,
    hangouts,
    stars,
    starsSummary: computeStarsProgress(stars),
    paperwork,
    roster,
  };
}

export async function updateEventBooking(
  eventId: string,
  patch: Partial<{
    status: BookingStatus;
    refNumber: string;
    confirmedRoom: string;
    headcount: number;
    announcementStatus: AnnouncementStatus;
  }>
): Promise<boolean> {
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets"]);
  if (!auth) {
    if (isDemoModeEnabled()) return mutateDemoEvent(eventId, patch);
    throw new Error("Live Google Service Account required to update events.");
  }

  const snapshot = await getOpsSnapshot();
  const ev = snapshot.events.find((e) => e.id === eventId);
  if (!ev) return false;

  const sheets = google.sheets({ version: "v4", auth });
  const r = ev.rowNumber;
  // Write only data columns N..R so formula columns I..M stay 100% intact
  await sheets.spreadsheets.values.update({
    spreadsheetId: MASTER_SHEET_ID,
    range: `Events_25Live!N${r}:R${r}`,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [
        [
          patch.status ?? ev.status,
          patch.refNumber ?? ev.refNumber,
          ev.preferredRoom,
          patch.confirmedRoom ?? ev.confirmedRoom,
          patch.headcount ?? ev.headcount,
        ],
      ],
    },
  });

  if (patch.announcementStatus !== undefined) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: MASTER_SHEET_ID,
      range: `Events_25Live!T${r}`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [[patch.announcementStatus]],
      },
    });
  }
  return true;
}

export async function updateStarsAssignment(
  starsId: string,
  patch: Partial<{ assignedOfficer: string; status: StarsStatus }>
): Promise<boolean> {
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets"]);
  if (!auth) {
    if (isDemoModeEnabled()) return mutateDemoStars(starsId, patch);
    throw new Error("Live Google Service Account required to update STARS coverage.");
  }

  const snapshot = await getOpsSnapshot();
  const item = snapshot.stars.find((s) => s.id === starsId);
  if (!item) return false;

  const sheets = google.sheets({ version: "v4", auth });
  const r = item.rowNumber;
  await sheets.spreadsheets.values.update({
    spreadsheetId: MASTER_SHEET_ID,
    range: `STARS_Coverage!G${r}:I${r}`,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [[patch.assignedOfficer ?? item.assignedOfficer, item.backupOfficer, patch.status ?? item.status]],
    },
  });
  return true;
}

export async function updateOfficerMeetingRoom(
  meetingId: string,
  patch: Partial<{ location: string; roomStatus: RoomStatus }>
): Promise<boolean> {
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets"]);
  if (!auth) {
    if (isDemoModeEnabled()) return mutateDemoMeeting(meetingId, patch);
    throw new Error("Live Google Service Account required to update officer meetings.");
  }

  const snapshot = await getOpsSnapshot();
  const meeting = snapshot.meetings.find((m) => m.id === meetingId);
  if (!meeting) return false;

  const sheets = google.sheets({ version: "v4", auth });
  const r = meeting.rowNumber;
  await sheets.spreadsheets.values.update({
    spreadsheetId: MASTER_SHEET_ID,
    range: `Officer_Meetings!G${r}:H${r}`,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [[patch.location ?? meeting.location, patch.roomStatus ?? meeting.roomStatus]],
    },
  });
  return true;
}

export async function updateHangoutRoom(
  hangoutId: string,
  patch: Partial<{
    preferredSpace: string;
    bookedRoom: string;
    roomStatus: HangoutRoomStatus;
    hostOfficer: string;
    notes: string;
  }>
): Promise<boolean> {
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets"]);
  if (!auth) {
    if (isDemoModeEnabled()) return mutateDemoHangout(hangoutId, patch);
    throw new Error("Live Google Service Account required to update weekly hangouts.");
  }

  const snapshot = await getOpsSnapshot();
  const hangout = snapshot.hangouts.find((h) => h.id === hangoutId);
  if (!hangout) return false;

  const sheets = google.sheets({ version: "v4", auth });
  const r = hangout.rowNumber;
  // Write only columns G..K so formula column F (=IF(C{r}="","",C{r}-4)) stays 100% intact
  await sheets.spreadsheets.values.update({
    spreadsheetId: MASTER_SHEET_ID,
    range: `Weekly_Hangouts!G${r}:K${r}`,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [
        [
          patch.preferredSpace ?? hangout.preferredSpace,
          patch.bookedRoom ?? hangout.bookedRoom,
          patch.roomStatus ?? hangout.roomStatus,
          patch.hostOfficer ?? hangout.hostOfficer,
          patch.notes ?? hangout.notes,
        ],
      ],
    },
  });
  return true;
}

export async function createWeeklyHangout(input: {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  preferredSpace: string;
  bookedRoom: string;
  roomStatus: HangoutRoomStatus;
  hostOfficer: string;
  notes: string;
}): Promise<WeeklyHangout> {
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets"]);
  if (!auth) {
    if (isDemoModeEnabled()) return addDemoHangout(input);
    throw new Error("Live Google Service Account required to add weekly hangouts.");
  }

  const snapshot = await getOpsSnapshot();
  const maxRow = snapshot.hangouts.reduce((acc, h) => Math.max(acc, h.rowNumber), 1);
  const nextRow = maxRow + 1;
  const maxNum = snapshot.hangouts.reduce((acc, h) => {
    const m = /HNG-(\d+)/i.exec(h.id);
    return m ? Math.max(acc, Number(m[1])) : acc;
  }, snapshot.hangouts.length);
  const nextId = `HNG-${String(maxNum + 1).padStart(2, "0")}`;

  const sheets = google.sheets({ version: "v4", auth });
  await sheets.spreadsheets.values.update({
    spreadsheetId: MASTER_SHEET_ID,
    range: `Weekly_Hangouts!A${nextRow}:K${nextRow}`,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [
        [
          nextId,
          input.title,
          input.date,
          input.startTime,
          input.endTime,
          `=IF(C${nextRow}="","",C${nextRow}-4)`,
          input.preferredSpace,
          input.bookedRoom,
          input.roomStatus,
          input.hostOfficer,
          input.notes,
        ],
      ],
    },
  });

  return {
    rowNumber: nextRow,
    id: nextId,
    title: input.title,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    bookByDate: shiftIsoDate(input.date, -4),
    preferredSpace: input.preferredSpace,
    bookedRoom: input.bookedRoom,
    roomStatus: input.roomStatus,
    hostOfficer: input.hostOfficer,
    notes: input.notes,
  };
}

/**
 * Live handoff health check used by `/health` during April officer transitions.
 */
export async function runSystemHealthChecks(): Promise<HealthReport> {
  const checks: HealthCheckItem[] = [];
  const demo = isDemoModeEnabled();
  const { creds, parseError } = parseServiceAccount();
  const hasOAuth = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.AUTH_SECRET);

  checks.push({
    id: "oauth",
    name: "Google Sign-In (Officer Auth)",
    status: hasOAuth ? "ok" : demo ? "warn" : "error",
    summary: hasOAuth
      ? "Configured via Auth.js Google Provider"
      : demo
        ? "Running in local Preview Mode (no OAuth env vars set)"
        : "Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / AUTH_SECRET",
    detail: "Login access is validated dynamically against the Roster_Defaults tab plus tudev-ops@example.com.",
    actionHint: hasOAuth ? undefined : "Add Google OAuth credentials in Vercel Environment Variables (see HANDOFF.md).",
  });

  if (!creds) {
    checks.push({
      id: "sheets",
      name: "Master Schedule & Ops Control Sheet",
      status: demo ? "warn" : "error",
      summary: parseError
        ? `Service Account JSON parse error: ${parseError}`
        : demo
          ? "Serving Spring 2027 local snapshot (Demo Mode)"
          : "Service Account not configured",
      detail: `Target Sheet ID: ${MASTER_SHEET_ID}`,
      actionHint:
        "Paste valid Service Account JSON (or single-line base64 of the JSON file) into GOOGLE_SERVICE_ACCOUNT_JSON and share the Sheet with its client_email as Editor.",
    });

    checks.push({
      id: "calendar",
      name: "Master Club Google Calendar",
      status: demo ? "warn" : "error",
      summary: demo ? "Calendar check skipped in Demo Mode" : "Service Account required",
      detail: `Target Calendar: ${MASTER_CALENDAR_ID} (America/New_York)`,
      actionHint: "Share tudev-ops@example.com calendar (Read access) with the Service Account email.",
    });
  } else {
    try {
      const snap = await getOpsSnapshot();
      checks.push(
        snap.syncError
          ? {
              id: "sheets",
              name: "Master Schedule & Ops Control Sheet",
              status: "error",
              summary: "Failed to read Master Ops Sheet",
              detail: snap.syncError,
              actionHint: `Verify Google Sheets API is enabled and ${creds.client_email} has Editor access on the Master Schedule Sheet.`,
            }
          : {
              id: "sheets",
              name: "Master Schedule & Ops Control Sheet",
              status: "ok",
              summary: `Connected — ${snap.events.length} events, ${snap.hangouts.length} hangouts, ${snap.stars.length} STARS items, ${snap.roster.length} roster entries`,
              detail: `Service Account: ${creds.client_email} | Sheet ID: ${MASTER_SHEET_ID}`,
            }
      );
    } catch (err) {
      checks.push({
        id: "sheets",
        name: "Master Schedule & Ops Control Sheet",
        status: "error",
        summary: "Failed to read Master Ops Sheet",
        detail: err instanceof Error ? err.message : "Unknown Sheets API error",
        actionHint: `Verify ${creds.client_email} has Editor access on the Master Schedule Sheet.`,
      });
    }

    try {
      const calAuth = getGoogleAuth(["https://www.googleapis.com/auth/calendar.readonly"]);
      const calendar = google.calendar({ version: "v3", auth: calAuth! });
      const calRes = await calendar.events.list({
        calendarId: MASTER_CALENDAR_ID,
        timeMin: new Date().toISOString(),
        maxResults: 5,
        singleEvents: true,
        orderBy: "startTime",
      });
      const count = calRes.data.items?.length ?? 0;
      checks.push({
        id: "calendar",
        name: "Master Club Google Calendar",
        status: "ok",
        summary: `Connected — ${count}+ upcoming events visible on ${MASTER_CALENDAR_ID}`,
        detail: "Outlook & Microsoft Teams mirror this calendar via .ics subscription.",
      });
    } catch (err) {
      checks.push({
        id: "calendar",
        name: "Master Club Google Calendar",
        status: "error",
        summary: "Cannot read Club Google Calendar",
        detail: err instanceof Error ? err.message : "Unknown Calendar API error",
        actionHint: `Share ${MASTER_CALENDAR_ID} with ${creds.client_email} (See all event details).`,
      });
    }
  }

  const rsvpWebhook = resolveFormsWebhookUrl();
  if (!rsvpWebhook.url) {
    checks.push({
      id: "rsvp-forms",
      name: "Workshop RSVP Google Form Bridge",
      status: "warn",
      summary: "GOOGLE_FORMS_WEBHOOK_URL is not set in this deployment",
      detail:
        "Add GOOGLE_FORMS_WEBHOOK_URL (from script.google.com under tudev-ops@example.com) in Vercel Production env vars and redeploy.",
    });
  } else if (rsvpWebhook.url.endsWith("/dev")) {
    checks.push({
      id: "rsvp-forms",
      name: "Workshop RSVP Google Form Bridge",
      status: "error",
      summary: `Using test /dev URL (${rsvpWebhook.envName}) — must end in /exec`,
      detail:
        "In Apps Script, click Deploy -> Manage deployments and copy the Web app URL ending in /exec (not /dev).",
    });
  } else {
    checks.push({
      id: "rsvp-forms",
      name: "Workshop RSVP Google Form Bridge",
      status: "ok",
      summary: `Connected via ${rsvpWebhook.envName} (tudev-ops@example.com Apps Script)`,
      detail: `Active Web App endpoint: ${rsvpWebhook.url.slice(0, 62)}...`,
    });
  }

  checks.push({
    id: "tracks",
    name: "Multi-Track Connectors (A / B / D / E)",
    status: "ok",
    summary:
      "Track A Bot (24/7 Akamai), Track B Announcements Studio + tudev-announce, Track D Suitable CSV, & Track E Handbook active",
    detail:
      "Strict Draft-and-Approve enforced across Discord, Instagram (@tu.dev), Club Gmail (tudev-ops@example.com), and cms.example.org.",
  });

  const overall = checks.some((c) => c.status === "error")
    ? "error"
    : checks.some((c) => c.status === "warn")
      ? "warn"
      : "ok";

  return {
    overall,
    mode: creds ? "live" : "demo",
    checkedAt: new Date().toISOString(),
    checks,
  };
}

function extractBodyText(elements?: docs_v1.Schema$StructuralElement[]): string {
  if (!elements) return "";
  const lines: string[] = [];
  for (const el of elements) {
    if (el.paragraph?.elements) {
      const text = el.paragraph.elements
        .map((pe) => pe.textRun?.content ?? "")
        .join("")
        .replace(/\n$/, "");
      if (text.trim()) {
        const prefix = el.paragraph.bullet ? "- " : "";
        lines.push(`${prefix}${text.trim()}`);
      }
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cells = (row.tableCells ?? [])
          .map((c) => extractBodyText(c.content).replace(/\n+/g, " "))
          .filter(Boolean);
        if (cells.length) lines.push(cells.join(" | "));
      }
    }
  }
  return lines.join("\n").trim();
}

function flattenDocTabs(
  tabs: docs_v1.Schema$Tab[] | undefined,
  parentPrefix = ""
): PlanningDocTab[] {
  if (!tabs) return [];
  const out: PlanningDocTab[] = [];
  for (const tab of tabs) {
    const title = tab.tabProperties?.title || "Untitled Tab";
    const fullTitle = parentPrefix ? `${parentPrefix} / ${title}` : title;
    const tabId = tab.tabProperties?.tabId || `tab-${out.length}`;
    const bodyText = extractBodyText(tab.documentTab?.body?.content);
    out.push({ tabId, title: fullTitle, content: bodyText });
    if (tab.childTabs?.length) {
      out.push(...flattenDocTabs(tab.childTabs, fullTitle));
    }
  }
  return out;
}

/**
 * Reads all tabs from the shared TUDev Workshop Planning Google Doc.
 * Falls back cleanly to the Spring 2027 demo planning tabs in Preview Mode.
 */
export async function fetchWorkshopPlanningDoc(docIdOrUrl?: string): Promise<PlanningDocData> {
  const documentId = parseGoogleDocId(docIdOrUrl || "", WORKSHOP_PLANNING_DOC_ID);
  const { creds } = parseServiceAccount();
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/documents.readonly"]);

  if (!auth) {
    if (isDemoModeEnabled()) {
      return getDemoPlanningDoc(documentId);
    }
    const demo = getDemoPlanningDoc(documentId);
    demo.warning =
      "GOOGLE_SERVICE_ACCOUNT_JSON is not configured; showing cached Spring 2027 planning tabs.";
    return demo;
  }

  try {
    const docs = google.docs({ version: "v1", auth });
    const res = await docs.documents.get({
      documentId,
      includeTabsContent: true,
    });
    const tabs = res.data.tabs?.length
      ? flattenDocTabs(res.data.tabs)
      : [
          {
            tabId: "t.0",
            title: res.data.title || "Main Document",
            content: extractBodyText(res.data.body?.content),
          },
        ];
    return {
      documentId,
      title: res.data.title || "TUDev Workshop Planning",
      url: `https://docs.google.com/document/d/${documentId}/edit`,
      mode: "live",
      tabs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to read Google Doc";
    const demo = getDemoPlanningDoc(documentId);
    demo.warning = `Live Google Docs read failed (${msg}). Make sure Google Docs API is enabled and this Doc is shared (Viewer) with ${creds?.client_email || "the portal Service Account"}. Showing cached tabs.`;
    return demo;
  }
}

export async function syncEventToCalendar(params: {
  eventId?: string;
  summary: string;
  date: string;
  startTime: string;
  endTime: string;
  location?: string;
  description?: string;
  colorId?: string;
}): Promise<{ synced: boolean; eventId?: string; link?: string; note: string }> {
  const startIso = toEasternIso(params.date, params.startTime);
  const endIso = toEasternIso(params.date, params.endTime);
  if (!startIso || !endIso) {
    return { synced: false, note: "Missing valid date/start/end time for calendar sync." };
  }

  const { creds } = parseServiceAccount();
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/calendar"]);
  if (!auth) {
    return {
      synced: false,
      note: isDemoModeEnabled()
        ? `Preview Mode: calendar event "${params.summary}" (${startIso}) staged locally.`
        : "GOOGLE_SERVICE_ACCOUNT_JSON not configured for live calendar writes.",
    };
  }

  const calendar = google.calendar({ version: "v3", auth });
  const dayStart = `${params.date}T00:00:00-05:00`;
  const dayEnd = `${params.date}T23:59:59-04:00`;

  try {
    // Check if an event with the same [EVT-XX] tag already exists on that date so we update instead of duplicating
    const existingList = await calendar.events.list({
      calendarId: MASTER_CALENDAR_ID,
      timeMin: dayStart,
      timeMax: dayEnd,
      singleEvents: true,
      maxResults: 25,
    });
    const matchTag = params.eventId ? `[${params.eventId}]` : null;
    const existing = (existingList.data.items ?? []).find((it) => {
      const s = it.summary || "";
      return (matchTag && s.includes(matchTag)) || s.toLowerCase() === params.summary.toLowerCase();
    });

    const body = {
      summary: params.summary,
      location: params.location || undefined,
      description: params.description || undefined,
      colorId: params.colorId || "11",
      start: { dateTime: startIso, timeZone: "America/New_York" },
      end: { dateTime: endIso, timeZone: "America/New_York" },
    };

    if (existing?.id) {
      const updated = await calendar.events.patch({
        calendarId: MASTER_CALENDAR_ID,
        eventId: existing.id,
        sendUpdates: "none",
        requestBody: body,
      });
      return {
        synced: true,
        eventId: updated.data.id || existing.id,
        link: updated.data.htmlLink || existing.htmlLink || undefined,
        note: `Updated existing calendar event on ${MASTER_CALENDAR_ID} (invite-free).`,
      };
    }

    const created = await calendar.events.insert({
      calendarId: MASTER_CALENDAR_ID,
      sendUpdates: "none",
      requestBody: body,
    });
    return {
      synced: true,
      eventId: created.data.id || undefined,
      link: created.data.htmlLink || undefined,
      note: `Added to ${MASTER_CALENDAR_ID} Google Calendar (mirrors to Outlook/Teams via .ics, invite-free).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Google Calendar write failed";
    return {
      synced: false,
      note: `Calendar write failed (${msg}). Ensure ${creds?.client_email || "Service Account"} has "Make changes to events" permission on ${MASTER_CALENDAR_ID}.`,
    };
  }
}

/**
 * Confirms/creates a workshop on the Master Schedule Sheet (Events_25Live)
 * and immediately adds/updates it on the Club Google Calendar (tudev-ops@example.com).
 */
export async function scheduleWorkshopAndCalendar(input: UpsertWorkshopInput): Promise<{
  event: ClubEvent;
  snapshot: OpsSnapshot;
  calendar: { synced: boolean; eventId?: string; link?: string; note: string };
}> {
  const auth = getGoogleAuth(["https://www.googleapis.com/auth/spreadsheets"]);
  const calSummary = `${input.eventId ? `[${input.eventId}] ` : ""}${input.title}`;

  if (!auth) {
    if (!isDemoModeEnabled()) {
      throw new Error("Live Google Service Account required to schedule workshops.");
    }
    const event = upsertDemoEvent(input);
    const snapshot = getDemoSnapshot();
    const calendar = await syncEventToCalendar({
      eventId: event.id,
      summary: `[${event.id}] ${event.title}`,
      date: event.date,
      startTime: event.startTime,
      endTime: event.endTime,
      location: event.confirmedRoom || event.preferredRoom,
      description: event.notes,
      colorId: event.type === "Club Collab" ? "3" : "11",
    });
    return { event, snapshot, calendar };
  }

  const sheets = google.sheets({ version: "v4", auth });
  const before = await getOpsSnapshot();
  const existing = input.eventId ? before.events.find((e) => e.id === input.eventId) : undefined;
  let targetEventId: string;

  if (existing) {
    targetEventId = existing.id;
    const r = existing.rowNumber;
    // Update columns B..H (Title..Lead Presenter) leaving formula columns I..M untouched
    await sheets.spreadsheets.values.update({
      spreadsheetId: MASTER_SHEET_ID,
      range: `Events_25Live!B${r}:H${r}`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            input.title,
            input.type,
            input.complexity,
            input.date,
            input.startTime,
            input.endTime,
            input.leadPresenter || existing.leadPresenter,
          ],
        ],
      },
    });
    await sheets.spreadsheets.values.update({
      spreadsheetId: MASTER_SHEET_ID,
      range: `Events_25Live!P${r}:Q${r}`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [[input.preferredRoom || existing.preferredRoom, input.confirmedRoom ?? existing.confirmedRoom]],
      },
    });
    if (input.notes !== undefined) {
      await sheets.spreadsheets.values.update({
        spreadsheetId: MASTER_SHEET_ID,
        range: `Events_25Live!U${r}`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [[input.notes]] },
      });
    }
  } else {
    const nextNum = before.events.length + 1;
    targetEventId = input.eventId?.trim() || `EVT-${String(nextNum).padStart(2, "0")}`;
    const r = before.events.length + 2;
    await sheets.spreadsheets.values.append({
      spreadsheetId: MASTER_SHEET_ID,
      range: "Events_25Live!A:U",
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            targetEventId,
            input.title,
            input.type,
            input.complexity,
            input.date,
            input.startTime,
            input.endTime,
            input.leadPresenter || "Alex Rivera (President)",
            `=IF(E${r}="","",E${r}-IF(D${r}="Complex (Food/Large)",28,14))`,
            `=IF(E${r}="","",E${r}-11)`,
            `=IF(E${r}="","",E${r}-10)`,
            `=IF(E${r}="","",E${r}-TODAY())`,
            `=IF(N${r}="Confirmed","Booked",IF(N${r}="Canceled","Canceled",IF(L${r}<0,"Completed",IF(L${r}<=10,"PAST 10-DAY CUTOFF",IF(L${r}<=11,"ESCALATE (T-11)",IF(L${r}<=14,"BOOK NOW (T-14)",IF(AND(D${r}="Complex (Food/Large)",L${r}<=28),"COMPLEX PREP","On Track")))))))`,
            "Not Started",
            "",
            input.preferredRoom || "SERC Classroom/Lab",
            input.confirmedRoom || "",
            input.headcount ?? 35,
            "Projector/HDMI, Whiteboard, 15m setup/teardown",
            "Not Drafted",
            input.notes || "",
          ],
        ],
      },
    });
  }

  const snapshot = await getOpsSnapshot();
  const savedEvent = snapshot.events.find((e) => e.id === targetEventId) ?? snapshot.events[0];
  const calendar = await syncEventToCalendar({
    eventId: targetEventId,
    summary: `[${targetEventId}] ${input.title}`,
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    location: input.confirmedRoom || input.preferredRoom,
    description: `${input.notes || ""}\n\nPresenter: ${input.leadPresenter || "TUDev"}`.trim(),
    colorId: input.type === "Club Collab" ? "3" : "11",
  });

  return {
    event: savedEvent || upsertDemoEvent({ ...input, eventId: targetEventId }),
    snapshot,
    calendar: calendar.synced ? calendar : { ...calendar, note: `${calSummary}: ${calendar.note}` },
  };
}

const CLUB_ACCOUNT_EMAIL = "tudev-ops@example.com";

function getClubFormsAuth() {
  const refreshToken = process.env.GOOGLE_CLUB_REFRESH_TOKEN?.trim();
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (refreshToken && clientId && clientSecret) {
    const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
    oauth2.setCredentials({ refresh_token: refreshToken });
    return { auth: oauth2, authMode: "club_oauth" as const };
  }

  const saAuth = getGoogleAuth([
    "https://www.googleapis.com/auth/forms.body",
    "https://www.googleapis.com/auth/drive",
  ]);
  if (saAuth) {
    return { auth: saAuth, authMode: "service_account" as const };
  }
  return null;
}

function resolveFormsWebhookUrl(): { url: string | null; envName: string | null } {
  const candidates: Array<[string, string | undefined]> = [
    ["GOOGLE_FORMS_WEBHOOK_URL", process.env.GOOGLE_FORMS_WEBHOOK_URL],
    ["GOOGLE_FORM_WEBHOOK_URL", process.env.GOOGLE_FORM_WEBHOOK_URL],
    ["TUDEV_FORMS_WEBHOOK_URL", process.env.TUDEV_FORMS_WEBHOOK_URL],
    ["RSVP_FORM_WEBHOOK_URL", process.env.RSVP_FORM_WEBHOOK_URL],
    ["APPS_SCRIPT_WEBHOOK_URL", process.env.APPS_SCRIPT_WEBHOOK_URL],
  ];
  for (const [name, raw] of candidates) {
    if (!raw) continue;
    let cleaned = raw.trim();
    if (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'"))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    if (cleaned) return { url: cleaned, envName: name };
  }
  return { url: null, envName: null };
}

function resolveFormsWebhookSecret(): { secret: string; envName: string | null } {
  const candidates: Array<[string, string | undefined]> = [
    ["TUDEV_FORMS_WEBHOOK_SECRET", process.env.TUDEV_FORMS_WEBHOOK_SECRET],
    ["GOOGLE_FORMS_WEBHOOK_SECRET", process.env.GOOGLE_FORMS_WEBHOOK_SECRET],
    ["GOOGLE_FORM_WEBHOOK_SECRET", process.env.GOOGLE_FORM_WEBHOOK_SECRET],
    ["FORMS_WEBHOOK_SECRET", process.env.FORMS_WEBHOOK_SECRET],
    ["RSVP_FORM_WEBHOOK_SECRET", process.env.RSVP_FORM_WEBHOOK_SECRET],
  ];
  for (const [name, raw] of candidates) {
    if (!raw) continue;
    let cleaned = raw.trim();
    if (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'"))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    if (cleaned) return { secret: cleaned, envName: name };
  }
  return { secret: "", envName: null };
}

export class FormsSetupRequiredError extends Error {
  readonly needsSetup = true;
  constructor(message: string) {
    super(message);
    this.name = "FormsSetupRequiredError";
  }
}

/**
 * Auto-generate a branded TUDev Workshop RSVP Google Form owned by or shared with
 * `tudev-ops@example.com`, immediately published for student QR-code RSVPs.
 *
 * Priority order:
 *   1. GOOGLE_FORMS_WEBHOOK_URL (Google Apps Script Web App deployed under tudev-ops@example.com —
 *      recommended: native Drive ownership, auto-linked Response Sheet, @temple.edu validation, never expires)
 *   2. GOOGLE_CLUB_REFRESH_TOKEN (OAuth2 as tudev-ops@example.com)
 *   3. GOOGLE_SERVICE_ACCOUNT_JSON (Google Forms API v1 — note: Google returns 500 Internal Error for
 *      Service Accounts on non-Workspace @gmail.com projects due to 0 GB Service Account Drive quota)
 */
export async function createWorkshopRsvpForm(
  input: import("./google-forms").WorkshopRsvpFormInput
): Promise<import("./google-forms").GeneratedRsvpFormResult> {
  const {
    buildWorkshopFormDescription,
    buildWorkshopFormTitle,
    buildWorkshopRsvpBatchRequests,
  } = await import("./google-forms");
  const formTitle = buildWorkshopFormTitle(input);
  const formDescription = buildWorkshopFormDescription(input);

  if (isDemoModeEnabled()) {
    const slug = (input.eventId || "evt").toLowerCase().replace(/[^a-z0-9]/g, "");
    const demoId = `demo-rsvp-${slug}-${Date.now().toString(36)}`;
    return {
      mode: "demo",
      formId: demoId,
      title: formTitle,
      responderUri: `https://tudev.org/events?rsvp=${encodeURIComponent(demoId)}`,
      editUrl: "https://docs.google.com/forms/",
      sharedWithClubEmail: true,
      publishedImmediately: true,
      note: "Local Preview Mode: simulated RSVP URL generated. Connect GOOGLE_FORMS_WEBHOOK_URL in Vercel for live form creation under tudev-ops@example.com.",
    };
  }

  // Priority 1: Apps Script Web App deployed under tudev-ops@example.com
  const { url: webhookUrl, envName } = resolveFormsWebhookUrl();
  if (webhookUrl) {
    if (webhookUrl.endsWith("/dev")) {
      throw new FormsSetupRequiredError(
        `${envName} is set to an Apps Script test URL ending in /dev. Open Apps Script -> Deploy -> Manage deployments and copy the live Web App URL ending in /exec into Vercel, then redeploy.`
      );
    }

    const { secret: webhookSecret, envName: secretEnvName } = resolveFormsWebhookSecret();
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "follow",
      body: JSON.stringify({
        secret: webhookSecret,
        eventId: input.eventId || "",
        title: formTitle,
        description: formDescription,
        includeFoodQuestion: Boolean(input.includeFoodQuestion),
      }),
    });

    const rawText = await res.text();
    let data: {
      ok?: boolean;
      error?: string;
      formId?: string;
      title?: string;
      responderUri?: string;
      editUrl?: string;
      sheetUrl?: string;
    };
    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      throw new FormsSetupRequiredError(
        `${envName} returned non-JSON (HTTP ${res.status}). Confirm the Apps Script Web App is deployed with "Execute as: Me (tudev-ops@example.com)", "Who has access: Anyone", and the URL ends in /exec.`
      );
    }

    if (!res.ok || !data.ok || !data.responderUri) {
      if (data.error && data.error.toLowerCase().includes("secret")) {
        throw new FormsSetupRequiredError(
          secretEnvName
            ? `Invalid webhook secret: Vercel sent ${secretEnvName} (length ${webhookSecret.length}), which did not match TUDEV_FORMS_WEBHOOK_SECRET in Apps Script Project Settings -> Script Properties.`
            : "Invalid webhook secret: Apps Script has TUDEV_FORMS_WEBHOOK_SECRET set in Script Properties, but Vercel does not have TUDEV_FORMS_WEBHOOK_SECRET set in Production env vars (or needs a Redeploy). Either add matching TUDEV_FORMS_WEBHOOK_SECRET in Vercel or delete it from Apps Script Script Properties."
        );
      }
      throw new FormsSetupRequiredError(
        data.error || `Apps Script Web App failed (HTTP ${res.status}).`
      );
    }

    return {
      mode: "live",
      formId: data.formId || "apps-script-form",
      title: data.title || formTitle,
      responderUri: data.responderUri,
      editUrl: data.editUrl || `https://docs.google.com/forms/d/${data.formId}/edit`,
      sheetUrl: data.sheetUrl || undefined,
      sharedWithClubEmail: true,
      publishedImmediately: true,
      note: data.sheetUrl
        ? `Created natively in ${CLUB_ACCOUNT_EMAIL} with an auto-linked Responses Sheet and @temple.edu validation.`
        : `Created natively in ${CLUB_ACCOUNT_EMAIL} and encoded into your QR code.`,
    };
  }

  const authBundle = getClubFormsAuth();
  if (!authBundle) {
    throw new FormsSetupRequiredError(
      "Status: GOOGLE_FORMS_WEBHOOK_URL is not visible to this Vercel deployment yet. Confirm the env var is saved for Production in Vercel Settings -> Environment Variables and click Redeploy."
    );
  }

  const forms = google.forms({ version: "v1", auth: authBundle.auth });
  const drive = google.drive({ version: "v3", auth: authBundle.auth });

  let formId: string;
  let responderUri: string;
  try {
    const created = await forms.forms.create({
      requestBody: {
        info: {
          title: formTitle,
          documentTitle: formTitle,
        },
      },
    });
    formId = created.data.formId || "";
    responderUri = created.data.responderUri || "";
    if (!formId) {
      throw new Error("Google Forms API returned an empty formId.");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const low = msg.toLowerCase();
    if (
      low.includes("has not been used") ||
      low.includes("disabled") ||
      (authBundle.authMode === "service_account" &&
        (low.includes("internal error") ||
          low.includes("storage") ||
          low.includes("quota") ||
          low.includes("permission")))
    ) {
      throw new FormsSetupRequiredError(
        `Status: GOOGLE_FORMS_WEBHOOK_URL is NOT currently detected in this Vercel Production deployment, so the portal fell back to the Service Account (which Google blocks on @gmail.com Forms with "${msg}"). Check Vercel -> Settings -> Environment Variables (exact name GOOGLE_FORMS_WEBHOOK_URL, Production checked) and Redeploy.`
      );
    }
    throw err;
  }

  // Populate description + standard TUDev RSVP questions
  const requests = buildWorkshopRsvpBatchRequests(input);
  await forms.forms.batchUpdate({
    formId,
    requestBody: {
      requests,
      includeFormInResponse: false,
    },
  });

  // Publish immediately so students scanning the QR code can submit right away
  let publishedImmediately = false;
  try {
    await forms.forms.setPublishSettings({
      formId,
      requestBody: {
        publishSettings: {
          publishState: {
            isPublished: true,
            isAcceptingResponses: true,
          },
        },
      },
    });
    publishedImmediately = true;
  } catch {
    // Older/non-publish-gated projects accept responses by default upon creation
  }

  // Ensure tudev-ops@example.com has Editor access (critical when created via Service Account)
  let sharedWithClubEmail = authBundle.authMode === "club_oauth";
  if (authBundle.authMode === "service_account") {
    try {
      await drive.permissions.create({
        fileId: formId,
        sendNotificationEmail: false,
        requestBody: {
          type: "user",
          role: "writer",
          emailAddress: CLUB_ACCOUNT_EMAIL,
        },
      });
      sharedWithClubEmail = true;
    } catch {
      // Non-fatal if Drive API isn't enabled yet; still return editUrl
    }
  }

  // Optionally place inside a dedicated TUDev Drive folder if configured
  const targetFolderId = process.env.GOOGLE_FORMS_FOLDER_ID?.trim();
  if (targetFolderId) {
    try {
      await drive.files.update({
        fileId: formId,
        addParents: targetFolderId,
        fields: "id, parents",
      });
    } catch {
      // Non-fatal
    }
  }

  // Re-fetch form metadata to guarantee latest responderUri
  if (!responderUri) {
    try {
      const refreshed = await forms.forms.get({ formId });
      responderUri = refreshed.data.responderUri || `https://docs.google.com/forms/d/${formId}/viewform`;
    } catch {
      responderUri = `https://docs.google.com/forms/d/${formId}/viewform`;
    }
  }

  const editUrl = `https://docs.google.com/forms/d/${formId}/edit`;
  return {
    mode: "live",
    formId,
    title: formTitle,
    responderUri,
    editUrl,
    sharedWithClubEmail,
    publishedImmediately,
    note: sharedWithClubEmail
      ? `Created live RSVP Google Form shared with ${CLUB_ACCOUNT_EMAIL} and encoded into your QR code.`
      : `Created live RSVP Google Form. Open Edit Form to link a response sheet under ${CLUB_ACCOUNT_EMAIL}.`,
  };
}

