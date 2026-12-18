"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  ExternalLink,
  FileText,
  Megaphone,
  Plus,
  X,
  type LucideIcon,
} from "lucide-react";
import { BookingBriefDrawer } from "@/components/BookingBriefDrawer";
import { CalendarEmbedPanel } from "@/components/CalendarEmbedPanel";
import { DeadlineTrack } from "@/components/MissionControlBoard";
import { cleanTitle, daysFromToday, formatDay, formatRelative } from "@/lib/format";
import { getEasternTodayIso } from "@/lib/guardrails";
import type { BookingStatus, ClubEvent, OpsSnapshot } from "@/lib/types";

interface ScheduleBoardProps {
  initialSnapshot: OpsSnapshot;
  calendarId: string;
  todayIso?: string;
}

type FilterMode = "all" | "pending" | "confirmed" | "complex";

const STATUS_OPTIONS: BookingStatus[] = [
  "Not Started",
  "Brief Drafted",
  "Submitted",
  "Confirmed",
  "Canceled",
];

type Tone = "ok" | "danger" | "warn" | "info" | "neutral";

/** Plain-language status for an event's 25Live guardrail, with an icon so it never relies on color alone. */
function guardrailDisplay(ev: ClubEvent): { label: string; tone: Tone; icon: LucideIcon } {
  switch (ev.severity) {
    case "booked":
      return { label: "Booked", tone: "ok", icon: CheckCircle2 };
    case "past_cutoff":
      return { label: "Past cutoff", tone: "danger", icon: AlertTriangle };
    case "escalate":
      return { label: "Escalate now", tone: "danger", icon: AlertTriangle };
    case "book_now":
      return { label: "Request now", tone: "danger", icon: AlertTriangle };
    case "complex_prep":
      return { label: "Extra prep", tone: "warn", icon: Plus };
    case "canceled":
      return { label: "Canceled", tone: "neutral", icon: X };
    case "completed":
      return { label: "Done", tone: "neutral", icon: CheckCircle2 };
    default:
      return ev.status === "Submitted"
        ? { label: "Submitted", tone: "info", icon: Clock }
        : { label: "Not yet", tone: "neutral", icon: Circle };
  }
}

function trackText(ev: ClubEvent, todayIso: string): string {
  if (ev.status === "Confirmed") {
    return ev.confirmedRoom ? `Confirmed: ${ev.confirmedRoom}` : "Room confirmed";
  }
  if (ev.status === "Canceled") return "Canceled";
  if (ev.daysUntil < 0) return "Event has passed";
  if (todayIso < ev.prepDate) return `Prep opens ${formatDay(ev.prepDate)}`;
  const left = daysFromToday(ev.cutoffDate, todayIso);
  if (left >= 0) {
    return `Cutoff ${formatDay(ev.cutoffDate)} · ${left === 0 ? "today" : `${left} days left`}`;
  }
  return `Cutoff passed ${formatDay(ev.cutoffDate)}`;
}

function promoChipTone(status: ClubEvent["announcementStatus"]): Tone {
  if (status === "Approved & Posted") return "ok";
  if (status === "Draft Pending Approval") return "warn";
  return "neutral";
}

export function ScheduleBoard({
  initialSnapshot,
  calendarId,
  todayIso: serverTodayIso,
}: ScheduleBoardProps) {
  const [snapshot, setSnapshot] = useState<OpsSnapshot>(initialSnapshot);
  const [filter, setFilter] = useState<FilterMode>("all");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [drawerEventId, setDrawerEventId] = useState<string | null>(null);
  const [roomDraft, setRoomDraft] = useState("");
  const [refDraft, setRefDraft] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const todayIso = serverTodayIso || getEasternTodayIso();

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  };

  const drawerEvent = useMemo(
    () => snapshot.events.find((e) => e.id === drawerEventId) ?? null,
    [snapshot.events, drawerEventId]
  );

  const filteredEvents = useMemo(() => {
    return snapshot.events.filter((ev) => {
      if (filter === "pending") return ev.status !== "Confirmed" && ev.status !== "Canceled";
      if (filter === "confirmed") return ev.status === "Confirmed";
      if (filter === "complex") return ev.complexity === "Complex (Food/Large)";
      return true;
    });
  }, [snapshot.events, filter]);

  const counts = useMemo(() => {
    const confirmed = snapshot.events.filter((e) => e.status === "Confirmed").length;
    const pending = snapshot.events.filter(
      (e) => e.status !== "Confirmed" && e.status !== "Canceled"
    ).length;
    return { confirmed, pending };
  }, [snapshot.events]);

  async function patchEvent(
    eventId: string,
    patch: Partial<{ status: BookingStatus; refNumber: string; confirmedRoom: string }>,
    closeDrawerOnSuccess = false
  ) {
    setSavingId(eventId);
    try {
      const res = await fetch("/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      if (data.snapshot) setSnapshot(data.snapshot);
      if (closeDrawerOnSuccess) setDrawerEventId(null);
      showToast(`Saved ${eventId} to Master Ops Sheet`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save change");
    } finally {
      setSavingId(null);
    }
  }

  function openBriefDrawer(ev: ClubEvent) {
    setDrawerEventId(ev.id);
    setRoomDraft(ev.confirmedRoom || "");
    setRefDraft(ev.refNumber || "");
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied to clipboard`);
    } catch {
      showToast("Copy blocked by browser permissions");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Calendar &amp; 25Live</h1>
          <p>
            The club calendar (<span className="mono">{calendarId}</span>) and every workshop&apos;s
            room request. Rooms must be requested at least 10 days before the event.
          </p>
        </div>
        <div className="toolbar">
          <a
            href={snapshot.sheetUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary"
          >
            <span>Master Sheet</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </div>

      {/* Full-Width Embedded Club Calendar + Sheet Month Grid */}
      <CalendarEmbedPanel
        calendarId={calendarId}
        calendarUrl={snapshot.calendarUrl}
        events={snapshot.events}
        meetings={snapshot.meetings}
        hangouts={snapshot.hangouts}
        paperwork={snapshot.paperwork}
        onSelectEvent={openBriefDrawer}
      />

      {/* Full-Width Spring 2027 Workshops & 25Live Queue */}
      <section className="panel" aria-labelledby="events-heading">
        <div className="panel-header">
          <div>
            <h2 id="events-heading">Workshops &amp; room requests</h2>
            <p>
              Each row shows where it is on the T-14 → T-10 track alongside announcement readiness.
              Status changes save to <span className="mono">Events_25Live</span>.
            </p>
          </div>

          <div className="toolbar" role="tablist" aria-label="Filter events">
            {(
              [
                ["all", `All (${snapshot.events.length})`],
                ["pending", `Needs a room (${counts.pending})`],
                ["confirmed", `Confirmed (${counts.confirmed})`],
                ["complex", "Food / large"],
              ] as [FilterMode, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`filter-btn${filter === key ? " active" : ""}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap">
          <table className="ops-table events-table">
            <thead>
              <tr>
                <th style={{ width: "31%" }}>Event &amp; Promo</th>
                <th style={{ width: "14%" }}>Date</th>
                <th style={{ width: "25%" }}>25Live track</th>
                <th style={{ width: "18%" }}>Status</th>
                <th style={{ width: "12%" }}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.map((ev) => {
                const g = guardrailDisplay(ev);
                const GIcon = g.icon;
                const urgent = g.tone === "danger";
                return (
                  <tr key={ev.id} className={urgent ? "row-urgent" : undefined}>
                    <td>
                      <div className="event-title-cell">{cleanTitle(ev.title)}</div>
                      <div className="event-meta-cell">
                        {ev.confirmedRoom || ev.preferredRoom} · {ev.headcount} people
                        {ev.complexity === "Complex (Food/Large)" ? " · food / large" : ""}
                        {ev.refNumber ? ` · Ref #${ev.refNumber}` : ""}
                      </div>
                      {ev.announcementStatus !== "N/A" && (
                        <div style={{ marginTop: 6 }}>
                          <Link
                            href="/announcements"
                            className={`chip chip-${promoChipTone(ev.announcementStatus)}`}
                            title="Open in Announcements Studio"
                          >
                            <Megaphone size={11} />
                            <span>{ev.announcementStatus}</span>
                          </Link>
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                        {formatDay(ev.date)}
                      </div>
                      <div className="event-meta-cell">
                        {ev.daysUntil >= 0 ? formatRelative(ev.date, todayIso) : "Past"} ·{" "}
                        {ev.startTime}
                      </div>
                    </td>
                    <td>
                      {ev.status !== "Confirmed" && ev.status !== "Canceled" && ev.daysUntil >= 0 ? (
                        <DeadlineTrack event={ev} todayIso={todayIso} compact />
                      ) : null}
                      <div className="event-meta-cell" style={{ marginTop: 5 }}>
                        {trackText(ev, todayIso)}
                      </div>
                    </td>
                    <td>
                      <span className={`chip chip-${g.tone}`}>
                        <GIcon size={12} />
                        {g.label}
                      </span>
                      <select
                        aria-label={`25Live status for ${cleanTitle(ev.title)}`}
                        className="select-inline status-select"
                        value={ev.status}
                        disabled={savingId === ev.id}
                        onChange={(e) =>
                          patchEvent(ev.id, { status: e.target.value as BookingStatus })
                        }
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${urgent ? "btn-primary" : "btn-secondary"}`}
                        onClick={() => openBriefDrawer(ev)}
                        id={`brief-btn-${ev.id}`}
                      >
                        <FileText size={13} />
                        <span>Brief</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Unified Slide-over 25Live Brief Drawer */}
      {drawerEvent && (
        <BookingBriefDrawer
          event={drawerEvent}
          roomDraft={roomDraft}
          refDraft={refDraft}
          saving={savingId === drawerEvent.id}
          onChangeRoom={setRoomDraft}
          onChangeRef={setRefDraft}
          onSave={(status) =>
            patchEvent(
              drawerEvent.id,
              {
                confirmedRoom: roomDraft,
                refNumber: refDraft,
                status,
              },
              true
            )
          }
          onCopy={copyText}
          onClose={() => setDrawerEventId(null)}
        />
      )}

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
