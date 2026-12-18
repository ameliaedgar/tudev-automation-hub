"use client";

import { useState } from "react";
import { Award, CheckCircle2, ClipboardCopy, ExternalLink, Mail, ShieldCheck } from "lucide-react";
import type { OpsSnapshot, PortalUser, RoomStatus, StarsStatus } from "@/lib/types";

interface OpsBoardProps {
  initialSnapshot: OpsSnapshot;
  user: PortalUser;
}

const STARS_STATUSES: StarsStatus[] = [
  "Unassigned",
  "Assigned",
  "Attended",
  "Verified in Owl Connect",
  "Missed",
];

function buildAdvisorEmailDraft(title: string, dueDate: string): string {
  return [
    "To: Prof. Jordan Ellis <tuf00001@temple.edu>",
    `Subject: TU Dev Check-In / Office Hours Request — ${title} (${dueDate})`,
    "",
    "Hi Professor Ellis,",
    "",
    "Hope your semester is going well! I would love to stop by your office hours (SERC 325) for 15 minutes next week for a quick TU Dev advisor check-in.",
    "",
    `Focus item: ${title}`,
    "1. Quick update on our Spring 2027 biweekly workshops and upcoming collab",
    "2. Any paperwork, Owl Connect re-registration, or CIS department items to coordinate",
    "",
    "Would [Option 1: Day, Time] or [Option 2: Day, Time] work for you? Happy to send a calendar invite once confirmed.",
    "",
    "Best regards,",
    "Alex Rivera",
    "President, TU Dev | Temple University",
    "tua00001@temple.edu | tudev-ops@example.com",
  ].join("\n");
}

export function OpsBoard({ initialSnapshot, user }: OpsBoardProps) {
  const [snapshot, setSnapshot] = useState<OpsSnapshot>(initialSnapshot);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  };

  async function updateStars(
    starsId: string,
    patch: Partial<{ assignedOfficer: string; status: StarsStatus }>
  ) {
    setSavingId(starsId);
    try {
      const res = await fetch("/api/stars", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ starsId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      if (data.snapshot) setSnapshot(data.snapshot);
      showToast(`Updated ${starsId} in STARS_Coverage tab`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update STARS item");
    } finally {
      setSavingId(null);
    }
  }

  async function updateMeeting(
    meetingId: string,
    patch: Partial<{ location: string; roomStatus: RoomStatus }>
  ) {
    setSavingId(meetingId);
    try {
      const res = await fetch("/api/meetings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meetingId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      if (data.snapshot) setSnapshot(data.snapshot);
      showToast(`Saved ${meetingId} study room status`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update meeting");
    } finally {
      setSavingId(null);
    }
  }

  async function copyDraft(title: string, dueDate: string) {
    try {
      await navigator.clipboard.writeText(buildAdvisorEmailDraft(title, dueDate));
      showToast("Draft advisor email copied (review before sending!)");
    } catch {
      showToast("Clipboard permission denied");
    }
  }

  const { starsSummary } = snapshot;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Officer Operations, STARS &amp; Compliance</h1>
          <p>
            Coordinate non-President officer coverage for Temple STARS, track T-3 study rooms for
            biweekly officer syncs, and stay ahead of Prof. Jordan Ellis check-ins and Owl Connect
            deadlines.
          </p>
        </div>
        <a href={snapshot.opsDocUrl} target="_blank" rel="noreferrer" className="btn btn-secondary">
          <span>Open Meeting Notes &amp; Email Templates</span>
          <ExternalLink size={14} />
        </a>
      </div>

      {/* STARS 1,000-Point Tracker */}
      <section className="panel" aria-labelledby="stars-heading">
        <div className="panel-header">
          <div>
            <h2 id="stars-heading">STARS 2026–2027 Officer Coverage (1,000-Point Model)</h2>
            <p>
              Earned: <strong>{starsSummary.earnedPoints} pts</strong> • Planned:{" "}
              <strong>{starsSummary.plannedPoints} pts</strong> • Current Tier:{" "}
              <strong>{starsSummary.levelLabel}</strong>
            </p>
          </div>
          <span className="badge badge-info">
            <Award size={13} />
            {starsSummary.pointsToNextTier > 0
              ? `${starsSummary.pointsToNextTier} pts to next tier`
              : "Top Tier Reached"}
          </span>
        </div>

        <div className="panel-body" style={{ paddingBottom: 12 }}>
          <div className="stars-meter" aria-label="STARS point progress">
            <div className="stars-meter-fill" style={{ width: `${starsSummary.progressPercent}%` }} />
          </div>
          <div className="tier-markers">
            <div>
              <strong>Level 1 (1–200)</strong>Getting Started
            </div>
            <div>
              <strong>Level 2 (201–450)</strong>Emerging Leader
            </div>
            <div>
              <strong>Level 3 (451–700)</strong>Engaged Org
            </div>
            <div>
              <strong>Level 4 (701–1,000)</strong>STARS Excellence
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>STARS Event / Training</th>
                <th>Date</th>
                <th>Points</th>
                <th>Assigned Officer</th>
                <th>Status</th>
                <th>Quick Action</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.stars.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div className="event-title-cell">
                      <span className="mono" style={{ color: "var(--cherry)", marginRight: 6 }}>
                        {item.id}
                      </span>
                      {item.name}
                    </div>
                    <div className="event-meta-cell">
                      {item.category} • {item.timeLocation}
                    </div>
                  </td>
                  <td className="mono">{item.date}</td>
                  <td>
                    <span className="badge badge-neutral mono">+{item.points} pts</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{item.assignedOfficer}</div>
                    <div className="event-meta-cell">Backup: {item.backupOfficer || "TBD"}</div>
                  </td>
                  <td>
                    <select
                      aria-label={`STARS status for ${item.id}`}
                      className="select-inline"
                      value={item.status}
                      disabled={savingId === item.id}
                      onChange={(e) =>
                        updateStars(item.id, { status: e.target.value as StarsStatus })
                      }
                    >
                      {STARS_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={savingId === item.id}
                      onClick={() =>
                        updateStars(item.id, {
                          assignedOfficer: user.name,
                          status: item.status === "Unassigned" ? "Assigned" : item.status,
                        })
                      }
                    >
                      Claim Coverage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Biweekly Officer Meetings & T-3 Study Rooms */}
      <section className="panel" aria-labelledby="meetings-heading">
        <div className="panel-header">
          <div>
            <h2 id="meetings-heading">In-Person Officer Syncs &amp; T-3 Study Rooms</h2>
            <p>
              Alternate Wednesdays (tentative 5:00–6:00 PM ET). Study room reminders trigger 3 days
              before each meeting.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Meeting</th>
                <th>Date (ET)</th>
                <th>Book By (T-3)</th>
                <th>Study Room</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.meetings.map((mtg) => (
                <tr key={mtg.id}>
                  <td>
                    <div className="event-title-cell">
                      <span className="mono" style={{ color: "var(--cherry)", marginRight: 6 }}>
                        {mtg.id}
                      </span>
                      {mtg.title}
                    </div>
                    <div className="event-meta-cell">{mtg.agendaFocus}</div>
                  </td>
                  <td className="mono">{mtg.date}</td>
                  <td className="mono">{mtg.studyRoomReminderDate}</td>
                  <td>{mtg.location}</td>
                  <td>
                    <span
                      className={`badge ${
                        mtg.roomStatus === "Booked"
                          ? "badge-ok"
                          : mtg.roomStatus === "Virtual/Backup"
                            ? "badge-info"
                            : "badge-warn"
                      }`}
                    >
                      {mtg.roomStatus}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={savingId === mtg.id}
                      onClick={() =>
                        updateMeeting(mtg.id, {
                          roomStatus: mtg.roomStatus === "Booked" ? "Not Booked" : "Booked",
                        })
                      }
                    >
                      <CheckCircle2 size={13} />
                      <span>{mtg.roomStatus === "Booked" ? "Unmark" : "Mark Booked"}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Advisor & Compliance Deadlines */}
      <section className="panel" aria-labelledby="paperwork-heading">
        <div className="panel-header">
          <div>
            <h2 id="paperwork-heading">Advisor Office Hours &amp; Paperwork Deadlines</h2>
            <p>
              Strict Draft-and-Approve rule: external advisor or election emails are drafted for
              President review and never sent automatically.
            </p>
          </div>
          <span className="badge badge-warn">
            <ShieldCheck size={13} />
            Draft-and-Approve Enforced
          </span>
        </div>
        <div className="table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>Milestone</th>
                <th>Category</th>
                <th>Due Date</th>
                <th>Owner</th>
                <th>Status</th>
                <th>Draft Helper</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.paperwork.map((task) => (
                <tr key={task.id}>
                  <td>
                    <div className="event-title-cell">
                      <span className="mono" style={{ color: "var(--cherry)", marginRight: 6 }}>
                        {task.id}
                      </span>
                      {task.title}
                    </div>
                    <div className="event-meta-cell">{task.notes}</div>
                  </td>
                  <td>
                    <span className="badge badge-neutral">{task.category}</span>
                  </td>
                  <td className="mono">{task.dueDate}</td>
                  <td>{task.owner}</td>
                  <td>
                    <span
                      className={`badge ${task.status === "Completed" ? "badge-ok" : "badge-warn"}`}
                    >
                      {task.status}
                    </span>
                  </td>
                  <td>
                    {task.draftApprovalRequired ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => copyDraft(task.title, task.dueDate)}
                      >
                        <Mail size={13} />
                        <ClipboardCopy size={12} />
                        <span>Copy Draft</span>
                      </button>
                    ) : (
                      <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>Internal Ops</span>
                    )}
                  </td>
                </tr>
              ))}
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
