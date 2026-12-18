"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, Users } from "lucide-react";
import type { HealthReport, RosterMember } from "@/lib/types";
import { ClubSystemsPanel } from "./ClubSystemsPanel";

interface HealthBoardProps {
  initialReport: HealthReport;
  roster: RosterMember[];
  sheetUrl: string;
  opsDocUrl?: string;
}

const APRIL_HANDOFF_STEPS = [
  {
    id: "step-1",
    title: "Transfer Club Google Account (tudev-ops@example.com)",
    detail:
      "Update password & 2-Step Verification phone/backup codes to the incoming President & VP. Verify Master Sheet, Master Calendar, Ops Hub Doc, and Google Cloud project remain owned by tudev-ops@example.com.",
  },
  {
    id: "step-2",
    title: "Swap TUDev GitHub Organization Owners & Vercel Access",
    detail:
      "Add incoming President and VP as Owners of the TUDev GitHub Org (grants automatic Vercel deploy access). Step outgoing officers down to Member or remove them.",
  },
  {
    id: "step-3",
    title: "Transfer Website Admin (cms.example.org) & Akamai Cloud Server",
    detail:
      "Grant incoming President & VP admin access to the website administration page (Directus CMS) and confirm the Akamai Cloud (Linode) server and any linked GitHub login are owned by a club account rather than an outgoing officer's personal account.",
  },
  {
    id: "step-4",
    title: "Update Roster_Defaults Tab & OAuth Test Users (Instant Login Swap)",
    detail:
      "Edit incoming President, VP, Treasurer, and Advisor emails in the Roster_Defaults Sheet tab, and add those Google emails under Google Cloud (tudev-ops@example.com) → Google Auth Platform → Audience → Test users. Portal access swaps within 60s with zero code edits.",
  },
  {
    id: "step-5",
    title: "Prepare Next Academic Year Sheet & Outlook/Teams .ics",
    detail:
      "Clone the Master Ops Sheet for the new academic year (if desired) and update MASTER_SHEET_ID in Vercel env vars. Have new officers subscribe to tudev-ops@example.com .ics in Temple Outlook.",
  },
  {
    id: "step-6",
    title: "Run Live Verification Check Below",
    detail:
      "Click Re-Run Diagnostics above and verify Auth, Master Sheet, and Club Calendar all report green before closing out Owl Connect re-registration.",
  },
];

export function HealthBoard({ initialReport, roster, sheetUrl, opsDocUrl }: HealthBoardProps) {
  const [report, setReport] = useState<HealthReport>(initialReport);
  const [loading, setLoading] = useState(false);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});

  async function refreshHealth() {
    setLoading(true);
    try {
      const res = await fetch("/api/health");
      if (res.ok) {
        const data = (await res.json()) as HealthReport;
        setReport(data);
      }
    } finally {
      setLoading(false);
    }
  }

  function toggleStep(id: string) {
    setCheckedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const completedCount = Object.values(checkedSteps).filter(Boolean).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>System Health &amp; Annual Officer Handoff</h1>
          <p>
            Verify Google Workspace, Auth Allowlist, and Multi-Track connections in 10 seconds
            during April officer transitions. Zero personal accounts, zero code edits to swap
            officers.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={refreshHealth}
          disabled={loading}
          id="rerun-health-btn"
        >
          <RefreshCw size={14} />
          <span>{loading ? "Checking..." : "Re-Run Diagnostics"}</span>
        </button>
      </div>

      {/* Live Diagnostics */}
      <section className="panel" aria-labelledby="diagnostics-heading">
        <div className="panel-header">
          <div>
            <h2 id="diagnostics-heading">Integration Diagnostics</h2>
            <p className="mono">
              Mode: {report.mode.toUpperCase()} • Last checked:{" "}
              {new Date(report.checkedAt).toLocaleString()}
            </p>
          </div>
          <span
            className={`badge ${
              report.overall === "ok"
                ? "badge-ok"
                : report.overall === "warn"
                  ? "badge-warn"
                  : "badge-danger"
            }`}
          >
            {report.overall === "ok"
              ? "All Systems Operational"
              : report.overall === "warn"
                ? "Preview / Setup Pending"
                : "Action Needed"}
          </span>
        </div>
        <div className="panel-body">
          <div className="health-list">
            {report.checks.map((item) => (
              <div key={item.id} className="health-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{item.name}</div>
                  <div style={{ fontSize: 13.5, marginTop: 2 }}>{item.summary}</div>
                  <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 4 }}>
                    {item.detail}
                  </div>
                  {item.actionHint && (
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--cherry)",
                        fontWeight: 500,
                        marginTop: 6,
                      }}
                    >
                      Next step: {item.actionHint}
                    </div>
                  )}
                </div>
                <span
                  className={`badge ${
                    item.status === "ok"
                      ? "badge-ok"
                      : item.status === "warn"
                        ? "badge-warn"
                        : "badge-danger"
                  }`}
                >
                  {item.status === "ok" ? (
                    <CheckCircle2 size={12} />
                  ) : item.status === "warn" ? (
                    <AlertTriangle size={12} />
                  ) : (
                    <ShieldAlert size={12} />
                  )}
                  {item.status.toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="split-grid">
        {/* 15-Minute April Handoff Checklist */}
        <section className="panel" aria-labelledby="handoff-heading">
          <div className="panel-header">
            <div>
              <h2 id="handoff-heading">15-Minute April Officer Handoff</h2>
              <p>
                Matches <span className="mono">HANDOFF.md</span> and the Apr 23 Calendar milestone.
              </p>
            </div>
            <span className="badge badge-info mono">
              {completedCount}/{APRIL_HANDOFF_STEPS.length} done
            </span>
          </div>
          <div className="panel-body">
            {APRIL_HANDOFF_STEPS.map((step) => (
              <label key={step.id} className="handoff-item">
                <input
                  type="checkbox"
                  checked={Boolean(checkedSteps[step.id])}
                  onChange={() => toggleStep(step.id)}
                />
                <div>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: 13.5,
                      textDecoration: checkedSteps[step.id] ? "line-through" : "none",
                      color: checkedSteps[step.id] ? "var(--ink-muted)" : "var(--ink-primary)",
                    }}
                  >
                    {step.title}
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--ink-secondary)", marginTop: 3 }}>
                    {step.detail}
                  </div>
                </div>
              </label>
            ))}
          </div>
        </section>

        {/* Active Login Allowlist Preview */}
        <section className="panel" aria-labelledby="roster-heading">
          <div className="panel-header">
            <div>
              <h2 id="roster-heading">Active Login Allowlist (Roster_Defaults)</h2>
              <p>
                Edit emails in Google Sheets to grant/revoke portal access — no redeploy required.
              </p>
            </div>
            <a href={sheetUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
              <Users size={13} />
              <span>Edit Roster</span>
            </a>
          </div>
          <div className="table-wrap">
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Name &amp; Role</th>
                  <th>Authorized Email</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div className="event-title-cell">TUDev Club Account</div>
                    <div className="event-meta-cell">Permanent Fallback Super-Admin</div>
                  </td>
                  <td className="mono">tudev-ops@example.com</td>
                  <td>
                    <span className="badge badge-ok">Always Allowed</span>
                  </td>
                </tr>
                {roster.map((member) => (
                  <tr key={member.email}>
                    <td>
                      <div className="event-title-cell">{member.name}</div>
                      <div className="event-meta-cell">{member.role}</div>
                    </td>
                    <td className="mono">{member.email}</td>
                    <td>
                      <span
                        className={`badge ${
                          member.rosterStatus === "Confirmed" ? "badge-ok" : "badge-warn"
                        }`}
                      >
                        {member.rosterStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <ClubSystemsPanel sheetUrl={sheetUrl} opsDocUrl={opsDocUrl} />
    </>
  );
}
