"use client";

import { useMemo, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  ClipboardCopy,
  Coffee,
  ExternalLink,
  MapPin,
  Plus,
  X,
} from "lucide-react";
import type { HangoutRoomStatus, OpsSnapshot, PortalUser, WeeklyHangout } from "@/lib/types";

interface HangoutsBoardProps {
  initialSnapshot: OpsSnapshot;
  user: PortalUser;
}

type HangoutFilter = "all" | "needs_room" | "booked" | "other";

const STATUS_OPTIONS: HangoutRoomStatus[] = [
  "Not Booked",
  "Booked",
  "Open Lounge / Backup",
  "Skipped",
];

function buildDiscordHangoutDraft(h: WeeklyHangout): string {
  const cleanTitle = h.title.replace(/\s*\[.*?\]/g, "");
  const locationLine =
    h.roomStatus === "Booked" && h.bookedRoom
      ? h.bookedRoom
      : h.roomStatus === "Open Lounge / Backup"
        ? h.bookedRoom || "SERC / Charles Library Open Lounge (drop-in tables)"
        : `${h.preferredSpace} (Room # TBD — confirm before posting)`;

  return [
    `**TU Dev Weekly Hangout — ${cleanTitle}**`,
    `Date: ${h.date} (${h.startTime} – ${h.endTime} ET)`,
    `Location: ${locationLine}`,
    `Host: ${h.hostOfficer}`,
    "",
    h.notes
      ? `What we're doing: ${h.notes}`
      : "Bring your laptop, side projects, class assignments, or just drop by to hang out with other Temple devs!",
    "",
    "No formal slides — drop in anytime!",
  ].join("\n");
}

function statusBadgeClass(status: HangoutRoomStatus): string {
  if (status === "Booked") return "badge badge-ok";
  if (status === "Not Booked") return "badge badge-warn";
  if (status === "Open Lounge / Backup") return "badge badge-info";
  return "badge badge-neutral";
}

export function HangoutsBoard({ initialSnapshot, user }: HangoutsBoardProps) {
  const [snapshot, setSnapshot] = useState<OpsSnapshot>(initialSnapshot);
  const [filter, setFilter] = useState<HangoutFilter>("all");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Quick-book fields for the highlighted next hangout reminder
  const [quickRoom, setQuickRoom] = useState("");
  const [quickHost, setQuickHost] = useState(user.name);

  // Per-row local draft inputs for Room # and Host
  const [roomDrafts, setRoomDrafts] = useState<Record<string, string>>({});
  const [hostDrafts, setHostDrafts] = useState<Record<string, string>>({});

  // Collapsible "+ Add Hangout" form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState("2027-01-21");
  const [newStart, setNewStart] = useState("3:00 PM");
  const [newEnd, setNewEnd] = useState("5:00 PM");
  const [newSpace, setNewSpace] = useState("Charles Library / SERC Small Room (6–15 ppl)");
  const [newBookedRoom, setNewBookedRoom] = useState("");
  const [newHost, setNewHost] = useState(user.name);
  const [newNotes, setNewNotes] = useState("");
  const [creating, setCreating] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800);
  };

  const sortedHangouts = useMemo(
    () => [...snapshot.hangouts].sort((a, b) => a.date.localeCompare(b.date)),
    [snapshot.hangouts]
  );

  const counts = useMemo(() => {
    const needsRoom = sortedHangouts.filter((h) => h.roomStatus === "Not Booked").length;
    const booked = sortedHangouts.filter((h) => h.roomStatus === "Booked").length;
    const backup = sortedHangouts.filter((h) => h.roomStatus === "Open Lounge / Backup").length;
    const skipped = sortedHangouts.filter((h) => h.roomStatus === "Skipped").length;
    return { total: sortedHangouts.length, needsRoom, booked, backup, skipped };
  }, [sortedHangouts]);

  const nextUnbooked = useMemo(
    () => sortedHangouts.find((h) => h.roomStatus === "Not Booked") ?? null,
    [sortedHangouts]
  );

  const filteredHangouts = useMemo(() => {
    return sortedHangouts.filter((h) => {
      if (filter === "needs_room") return h.roomStatus === "Not Booked";
      if (filter === "booked") return h.roomStatus === "Booked";
      if (filter === "other")
        return h.roomStatus === "Open Lounge / Backup" || h.roomStatus === "Skipped";
      return true;
    });
  }, [sortedHangouts, filter]);

  async function patchHangout(
    hangoutId: string,
    patch: Partial<{
      preferredSpace: string;
      bookedRoom: string;
      roomStatus: HangoutRoomStatus;
      hostOfficer: string;
      notes: string;
    }>,
    toastLabel?: string
  ) {
    setSavingId(hangoutId);
    try {
      const res = await fetch("/api/hangouts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hangoutId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      if (data.snapshot) setSnapshot(data.snapshot);
      showToast(toastLabel || `Saved ${hangoutId} to Weekly_Hangouts`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save hangout");
    } finally {
      setSavingId(null);
    }
  }

  async function handleQuickBookNext(e: React.FormEvent) {
    e.preventDefault();
    if (!nextUnbooked) return;
    const room = quickRoom.trim() || "Small Study Room Confirmed";
    const host = quickHost.trim() || user.name;
    await patchHangout(
      nextUnbooked.id,
      {
        bookedRoom: room,
        hostOfficer: host,
        roomStatus: "Booked",
      },
      `Marked ${nextUnbooked.id} booked (${room})`
    );
    setQuickRoom("");
  }

  async function handleAddHangout(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newDate.trim()) {
      showToast("Enter a hangout title and date");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/hangouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          date: newDate.trim(),
          startTime: newStart.trim() || "3:00 PM",
          endTime: newEnd.trim() || "5:00 PM",
          preferredSpace: newSpace.trim() || "Charles Library / SERC Small Room (6–15 ppl)",
          bookedRoom: newBookedRoom.trim(),
          roomStatus: newBookedRoom.trim() ? "Booked" : "Not Booked",
          hostOfficer: newHost.trim() || user.name,
          notes: newNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create hangout");
      if (data.snapshot) setSnapshot(data.snapshot);
      setNewTitle("");
      setNewBookedRoom("");
      setNewNotes("");
      setShowAddForm(false);
      showToast(`Added ${data.hangout?.id || "new hangout"} to Weekly_Hangouts`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not create hangout");
    } finally {
      setCreating(false);
    }
  }

  async function copyDiscordDraft(h: WeeklyHangout) {
    try {
      await navigator.clipboard.writeText(buildDiscordHangoutDraft(h));
      showToast(`Copied Discord invite draft for ${h.id} (review before posting!)`);
    } catch {
      showToast("Clipboard unavailable");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <Coffee size={15} style={{ color: "var(--cherry)" }} />
            <span
              className="mono"
              style={{
                fontSize: 12,
                fontWeight: 700,
                textTransform: "uppercase",
                color: "var(--cherry)",
              }}
            >
              Weekly Informal Meetings &amp; Small-Room Reminders
            </span>
          </div>
          <h1>Weekly Hangouts &amp; Small-Room Tracker</h1>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowAddForm((prev) => !prev)}
            id="toggle-add-hangout-btn"
          >
            {showAddForm ? <X size={15} /> : <Plus size={15} />}
            <span>{showAddForm ? "Close Form" : "Add Hangout"}</span>
          </button>
          <a
            href={snapshot.sheetUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary"
          >
            <span>Weekly_Hangouts Sheet</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </div>

      {/* KPI STRIP */}
      <section className="metrics-grid" aria-label="Weekly hangouts summary">
        <div className="metric-card mc-card-priority">
          <div className="mc-row-between" style={{ marginBottom: 8 }}>
            <span className="metric-label" style={{ marginBottom: 0 }}>
              Next Small-Room Due (T-4)
            </span>
            <span className={`badge ${nextUnbooked ? "badge-warn" : "badge-ok"}`}>
              {nextUnbooked ? "Action Needed" : "All Booked"}
            </span>
          </div>
          {nextUnbooked ? (
            <>
              <div className="metric-value mono cherry">{nextUnbooked.bookByDate}</div>
              <div className="metric-sub">
                <strong>{nextUnbooked.id}</strong> • Hangout on{" "}
                <span className="mono">{nextUnbooked.date}</span>
              </div>
            </>
          ) : (
            <>
              <div className="metric-value ok">All Set</div>
              <div className="metric-sub">Every scheduled hangout has a room or backup</div>
            </>
          )}
        </div>

        <div className="metric-card">
          <div className="metric-label">Small Rooms Booked</div>
          <div className="metric-value">
            {counts.booked} / {counts.total}
          </div>
          <div className="metric-sub">Charles Library, SERC, or TECH small rooms (6–15 ppl)</div>
        </div>

        <div className="metric-card">
          <div className="metric-label">Still Need Booking</div>
          <div className="metric-value cherry">{counts.needsRoom}</div>
          <div className="metric-sub">Flagged automatically in Mon/Thu reminders at T-4 days</div>
        </div>

        <div className="metric-card">
          <div className="metric-label">Open Lounge / Skipped</div>
          <div className="metric-value">
            {counts.backup} / {counts.skipped}
          </div>
          <div className="metric-sub">Drop-in lounge backups &amp; skipped weeks</div>
        </div>
      </section>

      {/* NEXT SMALL-ROOM BOOKING REMINDER HERO */}
      {nextUnbooked && (
        <section
          className="panel"
          style={{ borderColor: "var(--cherry-border)" }}
          aria-labelledby="next-hangout-reminder-heading"
        >
          <div className="panel-header">
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <BellRing size={16} style={{ color: "var(--cherry)" }} />
                <h2 id="next-hangout-reminder-heading">
                  Next Small-Room Booking Reminder — {nextUnbooked.id}
                </h2>
              </div>
              <p>
                {nextUnbooked.title.replace(/\s*\[.*?\]/g, "")} •{" "}
                <span className="mono">{nextUnbooked.date}</span> ({nextUnbooked.startTime}–
                {nextUnbooked.endTime} ET) • Book by{" "}
                <strong className="mono" style={{ color: "var(--cherry)" }}>
                  {nextUnbooked.bookByDate}
                </strong>
              </p>
            </div>
            <div className="toolbar">
              <a
                href="https://library.temple.edu/services/study-rooms"
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <span>Charles Library Rooms</span>
                <ExternalLink size={12} />
              </a>
              <a
                href="https://its.temple.edu/tech-center"
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <span>TECH Center</span>
                <ExternalLink size={12} />
              </a>
              <a
                href="https://tuportal.temple.edu"
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <span>TUPortal (25Live)</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>

          <form className="panel-body hangout-hero-grid" onSubmit={handleQuickBookNext}>
            <div>
              <label className="field-label" htmlFor="quick-hangout-room">
                Booked Small Room # (6–15 ppl)
              </label>
              <input
                id="quick-hangout-room"
                className="field-input"
                placeholder="e.g., Charles Library 340 or SERC 358"
                value={quickRoom}
                onChange={(e) => setQuickRoom(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="quick-hangout-host">
                Host / Lead Officer
              </label>
              <input
                id="quick-hangout-host"
                className="field-input"
                placeholder="Officer hosting this hangout"
                value={quickHost}
                onChange={(e) => setQuickHost(e.target.value)}
              />
            </div>
            <div className="hangout-hero-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={savingId === nextUnbooked.id}
                id="quick-mark-hangout-booked-btn"
              >
                <CheckCircle2 size={15} />
                <span>Mark {nextUnbooked.id} Booked</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => copyDiscordDraft(nextUnbooked)}
              >
                <ClipboardCopy size={14} />
                <span>Copy Discord Invite</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* COLLAPSIBLE "+ ADD HANGOUT" FORM */}
      {showAddForm && (
        <section className="panel" aria-labelledby="add-hangout-heading">
          <div className="panel-header">
            <div>
              <h2 id="add-hangout-heading">Schedule New Informal Hangout / Study Jam</h2>
              <p>
                Appends directly to the <span className="mono">Weekly_Hangouts</span> tab with an
                automatic T-4 small-room reminder date.
              </p>
            </div>
          </div>
          <form className="panel-body" onSubmit={handleAddHangout} style={{ display: "grid", gap: 14 }}>
            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="new-hangout-title">
                  Session Title *
                </label>
                <input
                  id="new-hangout-title"
                  className="field-input"
                  placeholder="e.g., Late-Night Hackathon Prep & Coffee"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label" htmlFor="new-hangout-date">
                  Date (YYYY-MM-DD) *
                </label>
                <input
                  id="new-hangout-date"
                  type="date"
                  className="field-input mono"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-grid-3">
              <div>
                <label className="field-label" htmlFor="new-hangout-start">
                  Start Time (ET)
                </label>
                <input
                  id="new-hangout-start"
                  className="field-input"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="new-hangout-end">
                  End Time (ET)
                </label>
                <input
                  id="new-hangout-end"
                  className="field-input"
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="new-hangout-host">
                  Host Officer
                </label>
                <input
                  id="new-hangout-host"
                  className="field-input"
                  value={newHost}
                  onChange={(e) => setNewHost(e.target.value)}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="new-hangout-space">
                  Preferred Small Space
                </label>
                <input
                  id="new-hangout-space"
                  className="field-input"
                  value={newSpace}
                  onChange={(e) => setNewSpace(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="new-hangout-room">
                  Booked Room # (Optional)
                </label>
                <input
                  id="new-hangout-room"
                  className="field-input"
                  placeholder="Leave blank if not booked yet"
                  value={newBookedRoom}
                  onChange={(e) => setNewBookedRoom(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="new-hangout-notes">
                Activity / Vibe Notes
              </label>
              <input
                id="new-hangout-notes"
                className="field-input"
                placeholder="e.g., Side projects, Git help, resume reviews, board games"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
              />
            </div>

            <div className="toolbar">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={creating}
                id="submit-new-hangout-btn"
              >
                <Plus size={15} />
                <span>{creating ? "Saving..." : "Add to Weekly Hangouts"}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowAddForm(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* WEEKLY HANGOUTS SCHEDULE TABLE */}
      <section className="panel" aria-labelledby="hangouts-table-heading">
        <div className="panel-header">
          <div>
            <h2 id="hangouts-table-heading">Spring 2027 Weekly Informal Hangouts</h2>
            <p>
              Weekly small-room cadence (skips Spring Break Mar 1–7). Discord invites copy as drafts
              for President approval.
            </p>
          </div>
          <div className="toolbar" role="tablist" aria-label="Filter hangouts">
            {(
              [
                ["all", `All (${counts.total})`],
                ["needs_room", `Needs Room (${counts.needsRoom})`],
                ["booked", `Booked (${counts.booked})`],
                ["other", `Backup / Skipped (${counts.backup + counts.skipped})`],
              ] as [HangoutFilter, string][]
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
          <table className="ops-table hangouts-table">
            <thead>
              <tr>
                <th>Hangout</th>
                <th>Date &amp; Time (ET)</th>
                <th>Book By (T-4)</th>
                <th>Small Room &amp; Host</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredHangouts.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", color: "var(--ink-muted)", padding: 24 }}>
                    No hangouts match this filter.
                  </td>
                </tr>
              ) : (
                filteredHangouts.map((h) => {
                  const roomVal = roomDrafts[h.id] ?? h.bookedRoom;
                  const hostVal = hostDrafts[h.id] ?? h.hostOfficer;
                  const isSaving = savingId === h.id;

                  return (
                    <tr key={h.id}>
                      <td>
                        <div className="event-title-cell">
                          <span className="mono" style={{ color: "var(--cherry)", marginRight: 6 }}>
                            {h.id}
                          </span>
                          {h.title}
                        </div>
                        <div className="event-meta-cell">
                          {h.notes || h.preferredSpace}
                        </div>
                      </td>

                      <td style={{ whiteSpace: "nowrap" }}>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          {h.date}
                        </div>
                        <div className="event-meta-cell">
                          {h.startTime} – {h.endTime}
                        </div>
                      </td>

                      <td style={{ whiteSpace: "nowrap" }}>
                        <span className={statusBadgeClass(h.roomStatus)}>
                          <MapPin size={11} />
                          <span className="mono">{h.bookByDate}</span>
                        </span>
                      </td>

                      <td>
                        <div style={{ display: "grid", gap: 5, minWidth: 145 }}>
                          <input
                            aria-label={`Booked room for ${h.id}`}
                            className="input-inline"
                            style={{ width: "100%" }}
                            placeholder="Room # (e.g., Charles 340)"
                            value={roomVal}
                            disabled={isSaving}
                            onChange={(e) =>
                              setRoomDrafts((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            onBlur={() => {
                              const nextRoom = roomVal.trim();
                              if (nextRoom !== h.bookedRoom) {
                                patchHangout(h.id, {
                                  bookedRoom: nextRoom,
                                  roomStatus:
                                    nextRoom && h.roomStatus === "Not Booked"
                                      ? "Booked"
                                      : h.roomStatus,
                                });
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                (e.target as HTMLInputElement).blur();
                              }
                            }}
                          />
                          <input
                            aria-label={`Host officer for ${h.id}`}
                            className="input-inline"
                            style={{ width: "100%", fontSize: 11.5 }}
                            placeholder="Host officer"
                            value={hostVal}
                            disabled={isSaving}
                            onChange={(e) =>
                              setHostDrafts((prev) => ({ ...prev, [h.id]: e.target.value }))
                            }
                            onBlur={() => {
                              const nextHost = hostVal.trim();
                              if (nextHost && nextHost !== h.hostOfficer) {
                                patchHangout(h.id, { hostOfficer: nextHost });
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                (e.target as HTMLInputElement).blur();
                              }
                            }}
                          />
                        </div>
                      </td>

                      <td>
                        <select
                          aria-label={`Room status for ${h.id}`}
                          className="select-inline"
                          value={h.roomStatus}
                          disabled={isSaving}
                          onChange={(e) =>
                            patchHangout(h.id, {
                              roomStatus: e.target.value as HangoutRoomStatus,
                              bookedRoom: roomVal.trim(),
                              hostOfficer: hostVal.trim() || h.hostOfficer,
                            })
                          }
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td style={{ whiteSpace: "nowrap" }}>
                        <div className="hangout-row-actions">
                          {h.roomStatus !== "Booked" && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={isSaving}
                              onClick={() =>
                                patchHangout(
                                  h.id,
                                  {
                                    roomStatus: "Booked",
                                    bookedRoom: roomVal.trim() || "Small Study Room",
                                    hostOfficer: hostVal.trim() || user.name,
                                  },
                                  `Marked ${h.id} booked`
                                )
                              }
                            >
                              <CheckCircle2 size={12} />
                              <span>Book</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => copyDiscordDraft(h)}
                            title="Copy Discord hangout invite draft (Draft-and-Approve)"
                          >
                            <ClipboardCopy size={12} />
                            <span>Discord Draft</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
