"use client";

import { useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, ExternalLink, Grid } from "lucide-react";
import type { AdvisorPaperworkItem, ClubEvent, OfficerMeeting, WeeklyHangout } from "@/lib/types";

interface CalendarEmbedPanelProps {
  calendarId: string;
  calendarUrl: string;
  events: ClubEvent[];
  meetings: OfficerMeeting[];
  hangouts?: WeeklyHangout[];
  paperwork: AdvisorPaperworkItem[];
  onSelectEvent: (ev: ClubEvent) => void;
}

type CalendarDisplayMode = "google_month" | "google_week" | "google_agenda" | "sheet_grid";

const MONTHS_2027 = [
  { year: 2027, month: 0, label: "January 2027" },
  { year: 2027, month: 1, label: "February 2027" },
  { year: 2027, month: 2, label: "March 2027" },
  { year: 2027, month: 3, label: "April 2027" },
  { year: 2027, month: 4, label: "May 2027" },
];

interface GridBadge {
  key: string;
  label: string;
  tone: "workshop" | "prep" | "cutoff" | "officer" | "hangout" | "ops" | "break";
  event?: ClubEvent;
}

export function CalendarEmbedPanel({
  calendarId,
  calendarUrl,
  events,
  meetings,
  hangouts = [],
  paperwork,
  onSelectEvent,
}: CalendarEmbedPanelProps) {
  const [displayMode, setDisplayMode] = useState<CalendarDisplayMode>("google_month");
  const [monthIdx, setMonthIdx] = useState(0); // Default Jan 2027 (Spring kickoff)

  const embedUrl = useMemo(() => {
    const modeParam =
      displayMode === "google_week"
        ? "WEEK"
        : displayMode === "google_agenda"
          ? "AGENDA"
          : "MONTH";
    const params = new URLSearchParams({
      src: calendarId,
      ctz: "America/New_York",
      mode: modeParam,
      showTitle: "0",
      showNav: "1",
      showDate: "1",
      showPrint: "0",
      showTabs: "0",
      showCalendars: "0",
      wkst: "1",
    });
    return `https://calendar.google.com/calendar/embed?${params.toString()}`;
  }, [calendarId, displayMode]);

  const activeMonth = MONTHS_2027[monthIdx];

  const itemsByDate = useMemo(() => {
    const map = new Map<string, GridBadge[]>();
    const add = (iso: string, item: GridBadge) => {
      if (!iso) return;
      const arr = map.get(iso) ?? [];
      arr.push(item);
      map.set(iso, arr);
    };

    for (const ev of events) {
      add(ev.date, {
        key: `${ev.id}-main`,
        label: `${ev.id}: ${ev.title.replace(/\s*\[.*?\]/g, "")}`,
        tone: "workshop",
        event: ev,
      });
      if (ev.status !== "Confirmed" && ev.status !== "Canceled") {
        add(ev.prepDate, {
          key: `${ev.id}-prep`,
          label: `25Live Prep (${ev.id})`,
          tone: "prep",
          event: ev,
        });
        add(ev.cutoffDate, {
          key: `${ev.id}-cut`,
          label: `T-10 Cutoff (${ev.id})`,
          tone: "cutoff",
          event: ev,
        });
      }
    }

    for (const m of meetings) {
      add(m.date, {
        key: `${m.id}-mtg`,
        label: `${m.id}: Officer Sync`,
        tone: "officer",
      });
    }

    for (const h of hangouts) {
      if (h.roomStatus === "Skipped") continue;
      add(h.date, {
        key: `${h.id}-hng`,
        label: `${h.id}: Hangout${h.bookedRoom ? ` (${h.bookedRoom})` : ""}`,
        tone: "hangout",
      });
    }

    for (const p of paperwork) {
      add(p.dueDate, {
        key: `${p.id}-ops`,
        label: p.title.split("—")[0].trim(),
        tone: "ops",
      });
    }

    // Temple Spring Break Mar 1-7, 2027
    for (let d = 1; d <= 7; d++) {
      add(`2027-03-0${d}`, {
        key: `spring-break-${d}`,
        label: "Spring Break (No Classes)",
        tone: "break",
      });
    }

    return map;
  }, [events, meetings, hangouts, paperwork]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(activeMonth.year, activeMonth.month, 1));
    const startWeekday = firstDay.getUTCDay();
    const daysInMonth = new Date(Date.UTC(activeMonth.year, activeMonth.month + 1, 0)).getUTCDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ day: null, iso: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(activeMonth.month + 1).padStart(2, "0");
      const dd = String(d).padStart(2, "0");
      cells.push({ day: d, iso: `${activeMonth.year}-${mm}-${dd}` });
    }
    while (cells.length % 7 !== 0) cells.push({ day: null, iso: null });
    return cells;
  }, [activeMonth]);

  const activeMonthAgenda = useMemo(() => {
    const prefix = `${activeMonth.year}-${String(activeMonth.month + 1).padStart(2, "0")}-`;
    const list: Array<{ iso: string; items: GridBadge[] }> = [];
    for (const [iso, items] of itemsByDate.entries()) {
      if (iso.startsWith(prefix)) list.push({ iso, items });
    }
    return list.sort((a, b) => a.iso.localeCompare(b.iso));
  }, [activeMonth, itemsByDate]);

  return (
    <section className="panel" aria-labelledby="calendar-embed-heading">
      <div className="panel-header">
        <div>
          <h2 id="calendar-embed-heading">Club Master Calendar ({calendarId})</h2>
        </div>

        <div className="toolbar" role="tablist" aria-label="Calendar display mode">
          {(
            [
              ["google_month", "Google Month"],
              ["google_week", "Week"],
              ["google_agenda", "Agenda"],
              ["sheet_grid", "Sheet Month Grid"],
            ] as [CalendarDisplayMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={displayMode === mode}
              className={`filter-btn${displayMode === mode ? " active" : ""}`}
              onClick={() => setDisplayMode(mode)}
              id={`cal-mode-${mode}`}
            >
              {mode === "sheet_grid" ? <Grid size={12} /> : mode === "google_month" ? <CalendarIcon size={12} /> : null}
              <span>{label}</span>
            </button>
          ))}
          <a
            href={calendarUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary btn-sm"
          >
            <span>Open Full</span>
            <ExternalLink size={12} />
          </a>
        </div>
      </div>

      {displayMode !== "sheet_grid" ? (
        <div className="calendar-iframe-wrap">
          <iframe
            title="TUDev Club Master Google Calendar"
            src={embedUrl}
            className="calendar-iframe"
            loading="lazy"
          />
          <div className="calendar-footnote">
            <span>
              Tip: Officers need Google Calendar view access to <span className="mono">{calendarId}</span>{" "}
              (or browser sign-in) to see live Google Calendar events. In incognito/strict cookie
              browsers, click <strong>Sheet Month Grid</strong> above.
            </span>
          </div>
        </div>
      ) : (
        <div className="panel-body">
          <div className="month-nav">
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={monthIdx === 0}
                onClick={() => setMonthIdx((i) => Math.max(0, i - 1))}
                aria-label="Previous month"
              >
                <ChevronLeft size={14} />
              </button>
              <h3 style={{ fontSize: 16, minWidth: 132, textAlign: "center" }}>
                {activeMonth.label}
              </h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={monthIdx === MONTHS_2027.length - 1}
                onClick={() => setMonthIdx((i) => Math.min(MONTHS_2027.length - 1, i + 1))}
                aria-label="Next month"
              >
                <ChevronRight size={14} />
              </button>
            </div>
            <div className="cal-legend">
              <span className="cal-dot dot-workshop">Workshop / Collab</span>
              <span className="cal-dot dot-hangout">Weekly Hangout</span>
              <span className="cal-dot dot-prep">25Live Prep (T-14)</span>
              <span className="cal-dot dot-cutoff">T-10 Cutoff</span>
              <span className="cal-dot dot-officer">Officer Sync</span>
              <span className="cal-dot dot-ops">Advisor / Ops</span>
            </div>
          </div>

          {/* Desktop & Z Fold Unfolded 7-Column Grid */}
          <div className="month-grid-desktop">
            <div className="month-grid-head">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} className="month-grid-dow">
                  {d}
                </div>
              ))}
            </div>
            <div className="month-grid">
              {calendarCells.map((cell, idx) => {
                const items = cell.iso ? itemsByDate.get(cell.iso) ?? [] : [];
                return (
                  <div
                    key={cell.iso ?? `blank-${idx}`}
                    className={`month-cell${cell.day === null ? " is-blank" : ""}`}
                  >
                    {cell.day !== null && <div className="month-cell-num mono">{cell.day}</div>}
                    <div className="month-cell-items">
                      {items.slice(0, 3).map((item) =>
                        item.event ? (
                          <button
                            key={item.key}
                            type="button"
                            className={`cal-pill pill-${item.tone}`}
                            onClick={() => onSelectEvent(item.event!)}
                            title="Click to open 25Live Brief & room details"
                          >
                            {item.label}
                          </button>
                        ) : (
                          <div key={item.key} className={`cal-pill pill-${item.tone}`}>
                            {item.label}
                          </div>
                        )
                      )}
                      {items.length > 3 && (
                        <div className="month-cell-more">+{items.length - 3} more</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dedicated Mobile Agenda List (Zero Horizontal Overflow) */}
          <div className="month-agenda-mobile">
            {activeMonthAgenda.length === 0 ? (
              <div style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                No scheduled events in {activeMonth.label}.
              </div>
            ) : (
              activeMonthAgenda.map((group) => (
                <div key={group.iso} className="mobile-agenda-day">
                  <div className="mobile-agenda-date mono">{group.iso}</div>
                  <div className="mobile-agenda-items">
                    {group.items.map((item) =>
                      item.event ? (
                        <button
                          key={item.key}
                          type="button"
                          className={`cal-pill pill-${item.tone}`}
                          onClick={() => onSelectEvent(item.event!)}
                        >
                          {item.label}
                        </button>
                      ) : (
                        <div key={item.key} className={`cal-pill pill-${item.tone}`}>
                          {item.label}
                        </div>
                      )
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
