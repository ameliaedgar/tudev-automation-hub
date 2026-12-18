import Link from "next/link";
import { ExternalLink, GraduationCap, ShieldCheck } from "lucide-react";
import { formatDay } from "@/lib/format";

export const TEMPLE_ANCHORS = [
  { date: "2027-01-11", label: "Spring 2027 classes begin", note: "16-week term starts" },
  { date: "2027-01-18", label: "MLK Jr. Day", note: "No classes" },
  { date: "2027-01-25", label: "Add/drop deadline", note: "Full-term courses" },
  { date: "2027-03-01", label: "Spring break (Mar 1–7)", note: "No workshops scheduled" },
  { date: "2027-04-26", label: "Last day of classes", note: "Finals Apr 28 – May 4" },
];

interface ClubSystemsPanelProps {
  sheetUrl: string;
  opsDocUrl?: string;
}

/** Governance dates, constitution rules and Tracks A–D status (moved here from the home screen). */
export function ClubSystemsPanel({ sheetUrl, opsDocUrl }: ClubSystemsPanelProps) {
  return (
    <div className="split-grid zfold-split">
      <section className="panel" aria-labelledby="anchors-heading">
        <div className="panel-header">
          <div>
            <h2 id="anchors-heading">Temple dates &amp; club rules</h2>
            <p>Registrar dates for Spring 2027 and the TUDev Constitution rules officers need.</p>
          </div>
          <GraduationCap size={16} style={{ color: "var(--cherry)" }} />
        </div>
        <div className="panel-body" style={{ display: "grid", gap: 10 }}>
          <div className="mc-anchor-list">
            {TEMPLE_ANCHORS.map((a) => (
              <div key={a.date} className="mc-anchor-row">
                <span style={{ fontWeight: 600, color: "var(--cherry)", minWidth: 92 }}>
                  {formatDay(a.date)}
                </span>
                <span style={{ fontWeight: 600 }}>{a.label}</span>
                <span style={{ color: "var(--ink-muted)", marginLeft: "auto" }}>{a.note}</span>
              </div>
            ))}
          </div>
          <div className="callout">
            <ShieldCheck size={15} style={{ color: "var(--cherry)", flexShrink: 0, marginTop: 1 }} />
            <span>
              <strong>Money &amp; room rules:</strong> AHFCU disbursements need President + VP +
              Treasurer; expenses over $75 need President + VP and itemized receipts; cancelling a
              25Live booking with less than 10 business days&apos; notice costs $25.
            </span>
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="tracks-heading">
        <div className="panel-header">
          <div>
            <h2 id="tracks-heading">Club automation (Tracks A–D)</h2>
            <p>
              Club-owned tools under <span className="mono">tudev-ops@example.com</span> and{" "}
              <span className="mono">github.com/tudev</span>.
            </p>
          </div>
          <div className="toolbar">
            <a href={sheetUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
              <span>Sheet</span>
              <ExternalLink size={12} />
            </a>
            {opsDocUrl && (
              <a
                href={opsDocUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <span>Ops Hub</span>
                <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>
        <div className="panel-body">
          <div className="track-strip" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <div className="track-tile">
              <div style={{ marginBottom: 6 }}>
                <span className="badge badge-ok">Track C · Live</span>
              </div>
              <h3>Schedule, 25Live &amp; portal</h3>
              <p>Today screen, club calendar, Mon/Thu T-14 reminders, Outlook/Teams .ics.</p>
            </div>
            <div className="track-tile">
              <div style={{ marginBottom: 6 }}>
                <span className="badge badge-ok">Track A · Connected</span>
              </div>
              <h3>Discord bot &amp; approvals</h3>
              <p>TUDev Bot on Discord with President DM Approve / Edit / Dismiss.</p>
            </div>
            <Link href="/announcements" className="track-tile" style={{ display: "block" }}>
              <div style={{ marginBottom: 6 }}>
                <span className="badge badge-ok">Track B · Studio + CLI</span>
              </div>
              <h3>Announcement fan-out →</h3>
              <p>
                One brief → Discord, Instagram, email, <span className="mono">cms.example.org</span>{" "}
                and Calendar (<span className="mono">tudev-announce</span>).
              </p>
            </Link>
            <div className="track-tile">
              <div style={{ marginBottom: 6 }}>
                <span className="badge badge-ok">Track D · Live repo</span>
              </div>
              <h3>Suitable CSV pipeline</h3>
              <p>
                Live Form → deduplicated Suitable import CSV (
                <span className="mono">tudev-suitable-pipeline</span>).
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
