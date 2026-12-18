import type {
  BookingStatus,
  ClubEvent,
  EventComplexity,
  GuardrailSeverity,
  StarsItem,
  StarsSummary,
} from "./types";

export const DEFAULT_SUPER_ADMINS = ["tudev-ops@example.com"];

/** Shift an ISO YYYY-MM-DD date string by a signed integer number of calendar days. */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
}

/** Whole calendar days from `fromIso` (default today UTC/ET date) to `targetIso`. */
export function diffCalendarDays(targetIso: string, fromIso?: string): number {
  const baseIso = fromIso ?? getEasternTodayIso();
  const [ty, tm, td] = targetIso.split("-").map(Number);
  const [by, bm, bd] = baseIso.split("-").map(Number);
  const targetMs = Date.UTC(ty, tm - 1, td);
  const baseMs = Date.UTC(by, bm - 1, bd);
  return Math.round((targetMs - baseMs) / 86_400_000);
}

export function getEasternTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "12";
  const d = parts.find((p) => p.type === "day")?.value ?? "10";
  return `${y}-${m}-${d}`;
}

export interface ComputedGuardrail {
  prepDate: string;
  escalateDate: string;
  cutoffDate: string;
  daysUntil: number;
  severity: GuardrailSeverity;
  label: string;
}

/**
 * Computes Temple 25Live lead-time guardrails matching the Master Ops Sheet formulas:
 * - Simple events: T-14 prep, T-11 escalate, T-10 hard cutoff
 * - Complex events: T-28 prep window, T-11 escalate, T-10 hard cutoff
 */
export function computeEventGuardrails(
  eventDateIso: string,
  complexity: EventComplexity,
  status: BookingStatus,
  todayIso?: string
): ComputedGuardrail {
  const isComplex = complexity === "Complex (Food/Large)";
  const prepDate = shiftIsoDate(eventDateIso, isComplex ? -28 : -14);
  const escalateDate = shiftIsoDate(eventDateIso, -11);
  const cutoffDate = shiftIsoDate(eventDateIso, -10);
  const daysUntil = diffCalendarDays(eventDateIso, todayIso);

  if (status === "Confirmed") {
    return { prepDate, escalateDate, cutoffDate, daysUntil, severity: "booked", label: "Booked" };
  }
  if (status === "Canceled") {
    return { prepDate, escalateDate, cutoffDate, daysUntil, severity: "canceled", label: "Canceled" };
  }
  if (daysUntil < 0) {
    return { prepDate, escalateDate, cutoffDate, daysUntil, severity: "completed", label: "Completed" };
  }
  if (daysUntil <= 10) {
    return {
      prepDate,
      escalateDate,
      cutoffDate,
      daysUntil,
      severity: "past_cutoff",
      label: "PAST 10-DAY CUTOFF",
    };
  }
  if (daysUntil <= 11) {
    return {
      prepDate,
      escalateDate,
      cutoffDate,
      daysUntil,
      severity: "escalate",
      label: "ESCALATE (T-11)",
    };
  }
  if (daysUntil <= 14) {
    return {
      prepDate,
      escalateDate,
      cutoffDate,
      daysUntil,
      severity: "book_now",
      label: "BOOK NOW (T-14)",
    };
  }
  if (isComplex && daysUntil <= 28) {
    return {
      prepDate,
      escalateDate,
      cutoffDate,
      daysUntil,
      severity: "complex_prep",
      label: "COMPLEX PREP WINDOW",
    };
  }
  return { prepDate, escalateDate, cutoffDate, daysUntil, severity: "on_track", label: "On Track" };
}

/**
 * Official Temple University 2026-2027 STARS 1,000-point developmental model:
 * Level 1: 1-200 | Level 2: 201-450 | Level 3: 451-700 | Level 4: 701-1,000
 */
export function computeStarsProgress(items: StarsItem[]): StarsSummary {
  let earnedPoints = 0;
  let plannedPoints = 0;
  let totalCatalogPoints = 0;

  for (const item of items) {
    const pts = Number.isFinite(item.points) ? item.points : 0;
    totalCatalogPoints += pts;
    if (item.status === "Attended" || item.status === "Verified in Owl Connect") {
      earnedPoints += pts;
    } else if (item.status === "Assigned") {
      plannedPoints += pts;
    }
  }

  let currentLevel = 0;
  let levelLabel = "Not Started (0 pts)";
  let nextTierTarget = 200;

  if (earnedPoints >= 701) {
    currentLevel = 4;
    levelLabel = "Level 4: STARS Excellence";
    nextTierTarget = 1000;
  } else if (earnedPoints >= 451) {
    currentLevel = 3;
    levelLabel = "Level 3: Engaged Organization";
    nextTierTarget = 701;
  } else if (earnedPoints >= 201) {
    currentLevel = 2;
    levelLabel = "Level 2: Emerging Leader";
    nextTierTarget = 451;
  } else if (earnedPoints >= 1) {
    currentLevel = 1;
    levelLabel = "Level 1: Getting Started";
    nextTierTarget = 201;
  }

  const pointsToNextTier = Math.max(0, nextTierTarget - earnedPoints);
  const progressPercent = Math.min(100, Math.round((earnedPoints / 1000) * 100));

  return {
    earnedPoints,
    plannedPoints,
    totalCatalogPoints,
    currentLevel,
    levelLabel,
    nextTierTarget,
    pointsToNextTier,
    progressPercent,
  };
}

/**
 * Dynamic Roster_Defaults allowlist check for handoff-safe authentication.
 * `tudev-ops@example.com` is always permitted so the club can never lock itself out.
 */
export function evaluateOfficerAccess(
  email: string | null | undefined,
  rosterEmails: string[],
  superAdminEmails: string[] = DEFAULT_SUPER_ADMINS
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return false;

  const allowed = new Set(
    [...DEFAULT_SUPER_ADMINS, ...superAdminEmails, ...rosterEmails]
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  return allowed.has(normalized);
}

/**
 * Guard against accidentally deploying demo/bypass mode to Vercel production.
 */
export function isDemoModeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const hasGoogleOAuth = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const hasServiceAccount = Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const requestedDemo = env.DEMO_MODE === "true" || (!hasGoogleOAuth && !hasServiceAccount);

  if (env.NODE_ENV === "production") {
    return env.ALLOW_PROD_DEMO === "true" && requestedDemo;
  }
  return requestedDemo;
}

export function build25LivePlainTextBrief(ev: ClubEvent): string {
  const buffer =
    ev.complexity === "Complex (Food/Large)"
      ? "30 min before / 30 min after"
      : "15 min before / 15 min after";
  const prepTag = ev.complexity === "Complex (Food/Large)" ? "T-28" : "T-14";

  return [
    "=== TUDev 25Live Room Reservation Brief ===",
    `Event ID:        ${ev.id}`,
    `Event Name:      ${ev.title.replace(/\s*\[Tentative Slot\]|\s*\[Placeholder\]/gi, "").trim()}`,
    "Organization:    TU Dev (Temple University — RSO $0 room rental)",
    "Primary Contact: Alex Rivera (tua00001@temple.edu) | tudev-ops@example.com",
    `Event Tier:      ${ev.complexity}`,
    `Date & Time:     ${ev.date} | ${ev.startTime} - ${ev.endTime} ET`,
    `Setup/Teardown:  ${buffer}`,
    `Est. Headcount:  ${ev.headcount}`,
    `Preferred Space: ${ev.preferredRoom || "SERC Classroom / Lab (1925 N. 12th St.)"}`,
    `A/V & Setup:     ${ev.avNeeds}`,
    "Food / Minors:   No minors (<18); follow Temple Complex tier if food/catering added",
    `Guardrails:      Prep ${ev.prepDate} (${prepTag}) | Escalate ${ev.escalateDate} (T-11) | Hard Cutoff ${ev.cutoffDate} (T-10)`,
    "Portal:          TUPortal -> TU Applications -> Room Requests (Events & Meetings)",
    "Event Services:  screserv@temple.edu | (215) 204-7131",
  ].join("\n");
}

export function build25LiveBookmarkletHref(ev: ClubEvent): string {
  const payload = {
    name: ev.title.replace(/\s*\[Tentative Slot\]|\s*\[Placeholder\]/gi, "").trim(),
    org: "TU Dev",
    date: ev.date,
    start: ev.startTime,
    end: ev.endTime,
    headcount: String(ev.headcount || 35),
    buffer:
      ev.complexity === "Complex (Food/Large)"
        ? "30 min before / 30 min after"
        : "15 min before / 15 min after",
    room: ev.preferredRoom || "SERC Classroom / Lab (1925 N. 12th St.)",
    av: ev.avNeeds || "Built-in Projector/HDMI, Whiteboard",
    desc: `Technical workshop hosted by TU Dev for Temple University students. ${ev.notes || ""}`.trim(),
  };

  // Client-side autofill + floating Copy HUD (runs strictly after Temple SSO/Duo login)
  const runner = `(function(d){function s(e,v){if(!e||!v)return false;var p=e.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;var ds=Object.getOwnPropertyDescriptor(p,"value");if(ds&&ds.set)ds.set.call(e,v);else e.value=v;e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));e.style.outline="2px solid #9D2235";return true;}var ins=Array.from(document.querySelectorAll("input,textarea")).filter(function(e){return e.type!=="hidden"&&!e.disabled;});var rules=[["Event Name",/(event.?name|event.?title|name)/i,d.name],["Headcount",/(headcount|expected|attend|count)/i,d.headcount],["Description",/(description|purpose|details)/i,d.desc],["Notes/Setup",/(comment|note|setup|special|resource|av)/i,"Preferred: "+d.room+" | "+d.buffer+" | "+d.av]];var filled=[];rules.forEach(function(r){for(var i=0;i<ins.length;i++){var el=ins[i];var k=(el.getAttribute("aria-label")||"")+" "+(el.placeholder||"")+" "+(el.name||"")+" "+(el.id||"");if(r[1].test(k)&&!el.value){if(s(el,r[2])){filled.push(r[0]);break;}}}});var old=document.getElementById("tudev-25live-hud");if(old)old.remove();var h=document.createElement("div");h.id="tudev-25live-hud";h.style.cssText="position:fixed;bottom:16px;right:16px;z-index:999999;width:330px;max-height:80vh;overflow:auto;background:#fff;border:2px solid #9D2235;border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.22);font:12px/1.4 system-ui,sans-serif;color:#1c1917;";var rows=[["Event Name",d.name],["Organization",d.org],["Date & Time",d.date+" | "+d.start+" - "+d.end+" ET"],["Setup/Teardown",d.buffer],["Headcount",d.headcount],["Preferred Room",d.room],["A/V & Setup",d.av],["Description",d.desc]];var out='<div style="background:#9D2235;color:#fff;padding:10px 12px;font-weight:700;display:flex;justify-content:space-between;align-items:center;"><span>TUDev 25Live Quick-Fill</span><button id="td-x" style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px;">×</button></div><div style="padding:8px 12px;background:#fdf2f4;border-bottom:1px solid #f1cfd5;">Auto-filled: <b>'+(filled.length?filled.join(", "):"Use Copy buttons below")+'</b></div><div style="padding:10px 12px;">';rows.forEach(function(r,i){out+='<div style="margin-bottom:8px;display:flex;justify-content:space-between;gap:8px;"><div><div style="font-size:10px;font-weight:700;color:#78716c;text-transform:uppercase;">'+r[0]+'</div><div>'+String(r[1]).replace(/</g,"&lt;")+'</div></div><button data-i="'+i+'" style="padding:4px 8px;border:1px solid #d6d3d1;border-radius:6px;background:#fafaf9;cursor:pointer;font-size:11px;font-weight:600;height:26px;">Copy</button></div>';});out+='</div>';h.innerHTML=out;document.body.appendChild(h);h.querySelector("#td-x").onclick=function(){h.remove();};h.querySelectorAll("button[data-i]").forEach(function(b){b.onclick=function(){navigator.clipboard.writeText(rows[Number(b.dataset.i)][1]);b.textContent="Copied";setTimeout(function(){b.textContent="Copy";},1200);};});})(${JSON.stringify(payload)});`;

  return `javascript:${runner}`;
}
