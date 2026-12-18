import { diffCalendarDays } from "./guardrails";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, weekday };
}

/** "2027-01-10" → "Sun, Jan 10". Falls back to the raw value for non-ISO strings. */
export function formatDay(iso: string): string {
  if (!iso || !ISO_RE.test(iso)) return iso || "—";
  const { m, d, weekday } = parts(iso);
  return `${WEEKDAYS[weekday]}, ${MONTHS[m - 1]} ${d}`;
}

/** "2027-01-10" → "Jan 10". */
export function formatShortDay(iso: string): string {
  if (!iso || !ISO_RE.test(iso)) return iso || "—";
  const { m, d } = parts(iso);
  return `${MONTHS[m - 1]} ${d}`;
}

/** Day-of-month number and weekday label for compact agenda rows. */
export function dayParts(iso: string): { day: string; weekday: string; month: string } {
  if (!iso || !ISO_RE.test(iso)) return { day: "—", weekday: "", month: "" };
  const { m, d, weekday } = parts(iso);
  return { day: String(d), weekday: WEEKDAYS[weekday], month: MONTHS[m - 1] };
}

/** Days from today (America/New_York) to the date. Negative when past. */
export function daysFromToday(iso: string, todayIso?: string): number {
  if (!iso || !ISO_RE.test(iso)) return Number.NaN;
  return diffCalendarDays(iso, todayIso);
}

/** "today", "tomorrow", "in 6 days", "yesterday", "3 days ago". */
export function formatRelative(iso: string, todayIso?: string): string {
  const n = daysFromToday(iso, todayIso);
  if (Number.isNaN(n)) return "";
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  if (n > 0) return `in ${n} days`;
  return `${Math.abs(n)} days ago`;
}

/** Strips sheet placeholders such as "[Tentative Slot]" from titles. */
export function cleanTitle(title: string): string {
  return title.replace(/\s*\[.*?\]/g, "").trim();
}

/** Greeting for the current Eastern-time hour. */
export function greeting(now: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      hourCycle: "h23",
    }).format(now)
  );
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
