"use client";

import { useMemo, useState } from "react";
import { Bookmark, ClipboardCopy, ExternalLink } from "lucide-react";
import {
  build25LiveBookmarkletHref,
  build25LivePlainTextBrief,
  computeEventGuardrails,
} from "@/lib/guardrails";
import type { ClubEvent, EventComplexity } from "@/lib/types";

interface BriefStudioProps {
  events: ClubEvent[];
}

export function BriefStudio({ events }: BriefStudioProps) {
  const initial = events[0];
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  const [title, setTitle] = useState(initial?.title ?? "TU Dev Biweekly Workshop");
  const [date, setDate] = useState(initial?.date ?? "2027-01-20");
  const [startTime, setStartTime] = useState(initial?.startTime ?? "5:00 PM");
  const [endTime, setEndTime] = useState(initial?.endTime ?? "6:30 PM");
  const [complexity, setComplexity] = useState<EventComplexity>(initial?.complexity ?? "Simple");
  const [headcount, setHeadcount] = useState(initial?.headcount ?? 35);
  const [preferredRoom, setPreferredRoom] = useState(
    initial?.preferredRoom ?? "SERC Classroom / Lab (1925 N. 12th St.)"
  );
  const [avNeeds, setAvNeeds] = useState(
    initial?.avNeeds ?? "Projector/HDMI, Whiteboard, 15m setup/teardown"
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2400);
  };

  function handleSelectPreset(id: string) {
    setSelectedId(id);
    const ev = events.find((e) => e.id === id);
    if (!ev) return;
    setTitle(ev.title);
    setDate(ev.date);
    setStartTime(ev.startTime);
    setEndTime(ev.endTime);
    setComplexity(ev.complexity);
    setHeadcount(ev.headcount);
    setPreferredRoom(ev.preferredRoom);
    setAvNeeds(ev.avNeeds);
    setNotes(ev.notes);
  }

  const draftEvent: ClubEvent = useMemo(() => {
    const g = computeEventGuardrails(date, complexity, "Not Started");
    return {
      rowNumber: 0,
      id: selectedId || "CUSTOM",
      title,
      type: complexity === "Complex (Food/Large)" ? "Club Collab" : "Workshop",
      complexity,
      date,
      startTime,
      endTime,
      leadPresenter: "Alex Rivera (President)",
      prepDate: g.prepDate,
      escalateDate: g.escalateDate,
      cutoffDate: g.cutoffDate,
      daysUntil: g.daysUntil,
      guardrailAlert: g.label,
      severity: g.severity,
      status: "Not Started",
      refNumber: "",
      preferredRoom,
      confirmedRoom: "",
      headcount,
      avNeeds,
      announcementStatus: "Not Drafted",
      notes,
    };
  }, [selectedId, title, date, startTime, endTime, complexity, headcount, preferredRoom, avNeeds, notes]);

  const plainBrief = useMemo(() => build25LivePlainTextBrief(draftEvent), [draftEvent]);
  const bookmarkletHref = useMemo(() => build25LiveBookmarkletHref(draftEvent), [draftEvent]);

  async function copyVal(val: string, label: string) {
    try {
      await navigator.clipboard.writeText(val);
      showToast(`${label} copied`);
    } catch {
      showToast("Clipboard unavailable");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>25Live Booking Brief &amp; Bookmarklet Studio</h1>
          <p>
            Customize any Spring 2027 SERC room request, preview exact Temple lead-time cutoffs, and
            drag the updated autofill bookmarklet to your browser bar for quick post-Duo form fill.
          </p>
        </div>
        <a
          href="https://tuportal.temple.edu"
          target="_blank"
          rel="noreferrer"
          className="btn btn-primary"
        >
          <span>Open TUPortal (25Live)</span>
          <ExternalLink size={14} />
        </a>
      </div>

      <div className="split-grid">
        <section className="panel">
          <div className="panel-header">
            <h2>1. Event Specs (SERC Defaults)</h2>
          </div>
          <div className="panel-body" style={{ display: "grid", gap: 13 }}>
            <div>
              <label className="field-label" htmlFor="studio-preset">
                Load From Master Schedule Sheet
              </label>
              <select
                id="studio-preset"
                className="field-input"
                value={selectedId}
                onChange={(e) => handleSelectPreset(e.target.value)}
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.id}: {ev.title} ({ev.date})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="studio-title">
                Event Name
              </label>
              <input
                id="studio-title"
                className="field-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="form-grid-3">
              <div>
                <label className="field-label" htmlFor="studio-date">
                  Event Date
                </label>
                <input
                  id="studio-date"
                  type="date"
                  className="field-input mono"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="studio-start">
                  Start Time (ET)
                </label>
                <input
                  id="studio-start"
                  className="field-input"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="studio-end">
                  End Time (ET)
                </label>
                <input
                  id="studio-end"
                  className="field-input"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="studio-tier">
                  Temple Event Tier
                </label>
                <select
                  id="studio-tier"
                  className="field-input"
                  value={complexity}
                  onChange={(e) => setComplexity(e.target.value as EventComplexity)}
                >
                  <option value="Simple">Simple (Built-in A/V — T-14/T-10)</option>
                  <option value="Complex (Food/Large)">
                    Complex (Food/Large — T-28 / T-15 Bus. Days)
                  </option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="studio-hc">
                  Estimated Headcount
                </label>
                <input
                  id="studio-hc"
                  type="number"
                  className="field-input mono"
                  value={headcount}
                  onChange={(e) => setHeadcount(Number(e.target.value) || 35)}
                />
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="studio-room">
                Preferred Room / Building
              </label>
              <input
                id="studio-room"
                className="field-input"
                value={preferredRoom}
                onChange={(e) => setPreferredRoom(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="studio-av">
                A/V &amp; Setup Requirements
              </label>
              <input
                id="studio-av"
                className="field-input"
                value={avNeeds}
                onChange={(e) => setAvNeeds(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="studio-notes">
                Event Notes / Description
              </label>
              <textarea
                id="studio-notes"
                rows={3}
                className="field-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>2. Live Guardrails &amp; Bookmarklet</h2>
          </div>
          <div className="panel-body">
            <div className="form-grid-3" style={{ marginBottom: 14 }}>
              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-label">
                  {complexity === "Complex (Food/Large)" ? "Prep (T-28)" : "Prep (T-14)"}
                </div>
                <div className="mono" style={{ fontSize: 16, fontWeight: 700 }}>
                  {draftEvent.prepDate}
                </div>
              </div>
              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-label">Escalate (T-11)</div>
                <div className="mono" style={{ fontSize: 16, fontWeight: 700 }}>
                  {draftEvent.escalateDate}
                </div>
              </div>
              <div className="metric-card" style={{ padding: 12 }}>
                <div className="metric-label">Hard Cutoff (T-10)</div>
                <div
                  className="mono"
                  style={{ fontSize: 16, fontWeight: 700, color: "var(--cherry)" }}
                >
                  {draftEvent.cutoffDate}
                </div>
              </div>
            </div>

            <div className="bookmarklet-box">
              <a
                href={bookmarkletHref}
                draggable={true}
                className="bookmarklet-pill"
                onClick={(e) => {
                  e.preventDefault();
                  copyVal(bookmarkletHref, "Bookmarklet URL");
                }}
              >
                <Bookmark size={14} />
                <span>TUDev 25Live Autofill</span>
              </a>
              <p style={{ fontSize: 12, color: "var(--ink-muted)", margin: "10px 0 0" }}>
                Drag this crimson button to your Bookmarks Bar. Works client-side after Temple SSO +
                Duo 2FA login without touching credentials.
              </p>
            </div>

            <div className="toolbar" style={{ marginBottom: 12 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => copyVal(plainBrief, "Plain-text 25Live brief")}
              >
                <ClipboardCopy size={13} />
                <span>Copy Plain-Text Brief</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => copyVal(bookmarkletHref, "Bookmarklet javascript: URL")}
              >
                <Bookmark size={13} />
                <span>Copy Bookmarklet URL</span>
              </button>
            </div>

            <pre className="brief-pre">{plainBrief}</pre>
          </div>
        </section>
      </div>

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
