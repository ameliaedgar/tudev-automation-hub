"use client";

import { useEffect } from "react";
import { Bookmark, CheckCircle2, ClipboardCopy, ExternalLink, X } from "lucide-react";
import { cleanTitle, formatShortDay } from "@/lib/format";
import { build25LiveBookmarkletHref, build25LivePlainTextBrief } from "@/lib/guardrails";
import type { ClubEvent } from "@/lib/types";

interface BookingBriefDrawerProps {
  event: ClubEvent;
  roomDraft: string;
  refDraft: string;
  saving: boolean;
  onChangeRoom: (value: string) => void;
  onChangeRef: (value: string) => void;
  onSave: (status: "Submitted" | "Confirmed") => void;
  onCopy: (text: string, label: string) => void;
  onClose: () => void;
}

/** Unified 3-step slide-over 25Live booking brief drawer shared by Today and Calendar & 25Live. */
export function BookingBriefDrawer({
  event,
  roomDraft,
  refDraft,
  saving,
  onChangeRoom,
  onChangeRef,
  onSave,
  onCopy,
  onClose,
}: BookingBriefDrawerProps) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const step2Done = event.status === "Submitted" || event.status === "Confirmed";
  const step3Done = event.status === "Confirmed";

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="brief-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-panel">
        <div className="drawer-head">
          <div>
            <div style={{ color: "var(--ink-muted)", fontSize: 12.5 }}>
              25Live booking brief · <span className="mono">{event.id}</span> · cutoff{" "}
              {formatShortDay(event.cutoffDate)}
            </div>
            <h2 id="brief-drawer-title" style={{ fontSize: 18, marginTop: 2 }}>
              {cleanTitle(event.title)}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Close 25Live drawer"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          <ol className="brief-steps">
            <li className="done">
              <span className="brief-step-num">
                <CheckCircle2 size={14} />
              </span>
              Brief filled in from the Master Sheet
            </li>
            <li className={step2Done ? "done" : "current"}>
              <span className="brief-step-num">
                {step2Done ? <CheckCircle2 size={14} /> : "2"}
              </span>
              Open 25Live and run the autofill bookmarklet
            </li>
            <li className={step3Done ? "done" : step2Done ? "current" : undefined}>
              <span className="brief-step-num">
                {step3Done ? <CheckCircle2 size={14} /> : "3"}
              </span>
              Save the confirmed room and reference number below
            </li>
          </ol>

          <pre className="brief-pre">{build25LivePlainTextBrief(event)}</pre>

          <div className="toolbar" style={{ marginBottom: 14 }}>
            <a
              href="https://tuportal.temple.edu"
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary btn-sm"
            >
              <span>Open TUPortal</span>
              <ExternalLink size={13} />
            </a>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onCopy(build25LivePlainTextBrief(event), "25Live brief")}
            >
              <ClipboardCopy size={13} />
              <span>Copy brief</span>
            </button>
          </div>

          <div className="bookmarklet-box" style={{ marginBottom: 16 }}>
            <a
              href={build25LiveBookmarkletHref(event)}
              draggable={true}
              className="bookmarklet-pill"
              onClick={(e) => {
                e.preventDefault();
                onCopy(build25LiveBookmarkletHref(event), "Bookmarklet URL");
              }}
            >
              <Bookmark size={14} />
              <span>TUDev 25Live Autofill ({event.id})</span>
            </a>
            <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginTop: 8 }}>
              Drag to Bookmarks Bar — or click to copy its bookmark URL after Temple SSO login.
            </div>
          </div>

          <div className="form-grid-2" style={{ marginBottom: 14 }}>
            <div>
              <label className="field-label" htmlFor="brief-drawer-room">
                Confirmed room
              </label>
              <input
                id="brief-drawer-room"
                className="field-input"
                placeholder="e.g., SERC 306"
                value={roomDraft}
                onChange={(e) => onChangeRoom(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="brief-drawer-ref">
                25Live reference #
              </label>
              <input
                id="brief-drawer-ref"
                className="field-input mono"
                placeholder="e.g., 2027-AABSX"
                value={refDraft}
                onChange={(e) => onChangeRef(e.target.value)}
              />
            </div>
          </div>

          <div className="toolbar">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={saving}
              onClick={() => onSave("Submitted")}
            >
              Mark submitted
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={saving}
              onClick={() => onSave("Confirmed")}
            >
              <CheckCircle2 size={14} />
              <span>Mark confirmed</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
