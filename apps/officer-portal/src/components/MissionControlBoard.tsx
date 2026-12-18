"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardCopy,
  Clock,
  Coffee,
  FileText,
  Megaphone,
  Palette,
  Plus,
} from "lucide-react";
import { BookingBriefDrawer } from "@/components/BookingBriefDrawer";
import { TEMPLE_ANCHORS } from "@/components/ClubSystemsPanel";
import {
  cleanTitle,
  dayParts,
  daysFromToday,
  formatDay,
  formatRelative,
  formatShortDay,
  greeting,
} from "@/lib/format";
import { build25LiveBookmarkletHref, getEasternTodayIso } from "@/lib/guardrails";
import type { ClubEvent, OpsSnapshot, PortalUser } from "@/lib/types";

interface MissionControlBoardProps {
  initialSnapshot: OpsSnapshot;
  user: PortalUser;
  todayIso?: string;
}

type TodoFilter = "everyone" | "mine" | "unassigned";

interface TodoItem {
  id: string;
  title: string;
  context: string;
  owner: string;
  due: string;
  tone: "danger" | "warn" | "neutral";
  action:
    | { kind: "brief"; label: string; event: ClubEvent }
    | { kind: "link"; label: string; href: string; strong?: boolean }
    | { kind: "advisor"; label: string; title: string; dueDate: string };
}

interface AgendaEntry {
  id: string;
  date: string;
  title: string;
  note: string;
  tone: "danger" | "warn" | "neutral";
  event?: ClubEvent;
  href?: string;
}

const UNASSIGNED_RE = /^(|tbd.*|.*assign officer.*|rotating officer|unassigned)$/i;

function isUnassigned(owner: string) {
  return UNASSIGNED_RE.test(owner.trim());
}

function matchesOfficer(owner: string, firstName: string, role: string): boolean {
  const o = owner.toLowerCase();
  const fn = firstName.toLowerCase();
  if (fn && o.includes(fn)) return true;
  if (o.includes("all officers")) return true;
  const r = role.toLowerCase();
  if (r.includes("president") && !r.includes("vice") && /\bpres(ident)?\b/.test(o)) return true;
  if ((r.includes("vice president") || /\bvp\b/.test(r)) && /\b(vp|vice president)\b/.test(o)) {
    return true;
  }
  if (r.includes("treasurer") && o.includes("treasurer")) return true;
  return false;
}

export function MissionControlBoard({
  initialSnapshot,
  user,
  todayIso: serverTodayIso,
}: MissionControlBoardProps) {
  const [snapshot, setSnapshot] = useState<OpsSnapshot>(initialSnapshot);
  const [drawerEventId, setDrawerEventId] = useState<string | null>(null);
  const [roomDraft, setRoomDraft] = useState("");
  const [refDraft, setRefDraft] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [filter, setFilter] = useState<TodoFilter>("everyone");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const newMenuRef = useRef<HTMLDivElement>(null);

  const todayIso = serverTodayIso || getEasternTodayIso();
  const firstName = user.name.split(" ")[0];

  useEffect(() => {
    if (!newMenuOpen) return;
    function onClick(e: MouseEvent) {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [newMenuOpen]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  };

  const drawerEvent = useMemo(
    () => snapshot.events.find((e) => e.id === drawerEventId) ?? null,
    [snapshot.events, drawerEventId]
  );

  const stats = useMemo(() => {
    const confirmed = snapshot.events.filter((e) => e.status === "Confirmed").length;
    const pending = snapshot.events.filter(
      (e) => e.status !== "Confirmed" && e.status !== "Canceled" && e.daysUntil >= 0
    );
    const nextUnbooked =
      [...pending].sort((a, b) => a.cutoffDate.localeCompare(b.cutoffDate))[0] ?? null;
    const unassignedStars = snapshot.stars.filter((s) => s.status === "Unassigned");
    const openPaperwork = snapshot.paperwork.filter((p) => p.status !== "Completed");
    const paperworkNext30 = openPaperwork.filter((p) => {
      const n = daysFromToday(p.dueDate, todayIso);
      return n >= 0 && n <= 30;
    });
    const bookingPct = snapshot.events.length
      ? Math.round((confirmed / snapshot.events.length) * 100)
      : 0;
    return {
      totalEvents: snapshot.events.length,
      confirmed,
      nextUnbooked,
      unassignedStars,
      openPaperworkCount: openPaperwork.length,
      paperworkNext30: paperworkNext30.length,
      bookingPct,
    };
  }, [snapshot, todayIso]);

  const todos = useMemo<TodoItem[]>(() => {
    const items: TodoItem[] = [];

    // 25Live requests due soon (prep window open or opening within 21 days).
    for (const ev of snapshot.events) {
      if (ev.status !== "Not Started" && ev.status !== "Brief Drafted") continue;
      if (ev.daysUntil < 0) continue;
      const prepIn = daysFromToday(ev.prepDate, todayIso);
      if (prepIn > 21 && ev.id !== stats.nextUnbooked?.id) continue;
      const pastPrep = prepIn <= 0;
      items.push({
        id: `ev-${ev.id}`,
        title: `Submit 25Live request — ${cleanTitle(ev.title)}`,
        context: "25Live",
        owner: ev.leadPresenter.replace(/\s*\(.*\)/, ""),
        due: pastPrep ? ev.cutoffDate : ev.prepDate,
        tone: ["past_cutoff", "escalate", "book_now"].includes(ev.severity)
          ? "danger"
          : pastPrep
            ? "warn"
            : "neutral",
        action: { kind: "brief", label: "Open brief", event: ev },
      });
    }

    // Upcoming workshop needing announcement draft (Track B visibility on Today screen).
    const nextUndrafted = snapshot.events
      .filter(
        (ev) =>
          ev.status !== "Canceled" &&
          ev.daysUntil >= 0 &&
          ev.announcementStatus === "Not Drafted"
      )
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (nextUndrafted) {
      items.push({
        id: `ann-${nextUndrafted.id}`,
        title: `Draft announcement — ${cleanTitle(nextUndrafted.title)}`,
        context: "Announcements · Not Drafted",
        owner: "President + VP",
        due: nextUndrafted.cutoffDate,
        tone: daysFromToday(nextUndrafted.cutoffDate, todayIso) <= 7 ? "warn" : "neutral",
        action: { kind: "link", label: "Draft post", href: "/announcements" },
      });
    }

    const meeting = snapshot.meetings
      .filter((m) => m.roomStatus === "Not Booked" && daysFromToday(m.date, todayIso) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (meeting) {
      items.push({
        id: `mt-${meeting.id}`,
        title: `Book a study room for ${cleanTitle(meeting.title)}`,
        context: "Officer sync",
        owner: "All officers",
        due: meeting.studyRoomReminderDate,
        tone: "neutral",
        action: { kind: "link", label: "Mark booked", href: "/ops" },
      });
    }

    const hangout = snapshot.hangouts
      .filter((h) => h.roomStatus === "Not Booked" && daysFromToday(h.date, todayIso) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (hangout) {
      items.push({
        id: `hg-${hangout.id}`,
        title: `Book a small room for ${cleanTitle(hangout.title)}`,
        context: `Hangout · ${formatDay(hangout.date)}`,
        owner: hangout.hostOfficer,
        due: hangout.bookByDate,
        tone: "neutral",
        action: { kind: "link", label: "Book room", href: "/hangouts" },
      });
    }

    for (const p of snapshot.paperwork
      .filter((x) => x.status !== "Completed" && daysFromToday(x.dueDate, todayIso) >= 0)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 2)) {
      items.push({
        id: `pw-${p.id}`,
        title: cleanTitle(p.title),
        context: p.draftApprovalRequired ? `${p.category} · needs approval to send` : p.category,
        owner: p.owner,
        due: p.dueDate,
        tone: "neutral",
        action: p.draftApprovalRequired
          ? { kind: "advisor", label: "Copy draft", title: p.title, dueDate: p.dueDate }
          : { kind: "link", label: "Open", href: "/ops" },
      });
    }

    const star = [...stats.unassignedStars].sort((a, b) => a.date.localeCompare(b.date))[0];
    if (star) {
      items.push({
        id: `st-${star.id}`,
        title: `Cover ${star.name} (+${star.points} STARS)`,
        context: "STARS",
        owner: star.assignedOfficer,
        due: star.date,
        tone: "neutral",
        action: { kind: "link", label: "Assign", href: "/ops", strong: true },
      });
    }

    return items.sort((a, b) => a.due.localeCompare(b.due));
  }, [snapshot, stats, todayIso]);

  const visibleTodos = useMemo(() => {
    if (filter === "mine") {
      return todos.filter((t) => matchesOfficer(t.owner, firstName, user.role));
    }
    if (filter === "unassigned") return todos.filter((t) => isUnassigned(t.owner));
    return todos;
  }, [todos, filter, firstName, user.role]);

  const agenda = useMemo<{ entries: AgendaEntry[]; windowed: boolean }>(() => {
    const all: AgendaEntry[] = [];
    for (const ev of snapshot.events) {
      if (ev.status === "Canceled") continue;
      all.push({
        id: `${ev.id}-ev`,
        date: ev.date,
        title: cleanTitle(ev.title),
        note: `${ev.startTime}–${ev.endTime} · ${ev.confirmedRoom || ev.preferredRoom}`,
        tone: "neutral",
        event: ev,
      });
      if (ev.status !== "Confirmed") {
        all.push({
          id: `${ev.id}-prep`,
          date: ev.prepDate,
          title: `25Live window opens: ${ev.id}`,
          note: "Start the room request",
          tone: "warn",
          event: ev,
        });
        all.push({
          id: `${ev.id}-cut`,
          date: ev.cutoffDate,
          title: `25Live cutoff: ${ev.id}`,
          note: "Hard deadline",
          tone: "danger",
          event: ev,
        });
      }
    }
    for (const h of snapshot.hangouts) {
      if (h.roomStatus === "Skipped") continue;
      all.push({
        id: h.id,
        date: h.date,
        title: cleanTitle(h.title),
        note: h.roomStatus === "Booked" ? h.bookedRoom || "Room booked" : "Hangout · room not booked",
        tone: "neutral",
        href: "/hangouts",
      });
    }
    for (const m of snapshot.meetings) {
      all.push({
        id: m.id,
        date: m.date,
        title: cleanTitle(m.title),
        note: "Officer sync",
        tone: "neutral",
        href: "/ops",
      });
    }
    for (const a of TEMPLE_ANCHORS) {
      all.push({ id: `anchor-${a.date}`, date: a.date, title: a.label, note: a.note, tone: "neutral" });
    }
    const upcoming = all
      .filter((e) => daysFromToday(e.date, todayIso) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    const inWindow = upcoming.filter((e) => daysFromToday(e.date, todayIso) <= 21);
    if (inWindow.length >= 3) return { entries: inWindow.slice(0, 8), windowed: true };
    return { entries: upcoming.slice(0, 8), windowed: false };
  }, [snapshot, todayIso]);

  const nextAnchor = TEMPLE_ANCHORS.find((a) => {
    const n = daysFromToday(a.date, todayIso);
    return n >= 0 && n <= 45;
  });

  function openBriefDrawer(ev: ClubEvent) {
    setDrawerEventId(ev.id);
    setRoomDraft(ev.confirmedRoom || "");
    setRefDraft(ev.refNumber || "");
  }

  async function saveQuickConfirm(eventId: string, status: "Confirmed" | "Submitted") {
    setSavingId(eventId);
    try {
      const res = await fetch("/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId,
          confirmedRoom: roomDraft,
          refNumber: refDraft,
          status,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed");
      if (data.snapshot) setSnapshot(data.snapshot);
      setDrawerEventId(null);
      showToast(`Saved ${eventId} as ${status}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save event");
    } finally {
      setSavingId(null);
    }
  }

  async function copyAdvisorDraft(title: string, dueDate: string) {
    const draft = [
      "To: Prof. Jordan Ellis <tuf00001@temple.edu>",
      `Subject: TUDev Monthly Check-In — ${title} (${dueDate})`,
      "",
      "Hi Professor Ellis,",
      "",
      "Hope your semester is going well. I'd love to stop by your office hours (SERC 325) for 15 minutes next week for a quick TUDev check-in on our Spring 2027 workshops and any department or re-registration items.",
      "",
      "Would [Option 1: Day, Time] or [Option 2: Day, Time] work for you?",
      "",
      "Best regards,",
      "Alex Rivera",
      "President, TUDev | Temple University",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(draft);
      showToast("Draft advisor email copied (review before sending!)");
    } catch {
      showToast("Clipboard unavailable");
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied to clipboard`);
    } catch {
      showToast("Clipboard unavailable");
    }
  }

  const hero = stats.nextUnbooked;
  const heroCutoffDays = hero ? daysFromToday(hero.cutoffDate, todayIso) : null;

  return (
    <>
      <div className="page-head today-head">
        <div>
          <div className="today-date" suppressHydrationWarning>
            {formatDay(todayIso)}
            {nextAnchor && ` · ${nextAnchor.label} ${formatRelative(nextAnchor.date, todayIso)}`}
          </div>
          <h1 suppressHydrationWarning>
            {greeting()}, {firstName}
          </h1>
        </div>
        <div className="toolbar">
          <Link href="/schedule" className="btn btn-secondary" id="mc-goto-schedule">
            <CalendarDays size={14} />
            <span>Open calendar</span>
          </Link>
          <div className="menu-anchor" ref={newMenuRef}>
            <button
              type="button"
              className="btn btn-primary"
              aria-haspopup="menu"
              aria-expanded={newMenuOpen}
              onClick={() => setNewMenuOpen((o) => !o)}
            >
              <Plus size={15} />
              <span>New</span>
              <ChevronDown size={14} />
            </button>
            {newMenuOpen && (
              <div className="dropdown-menu" role="menu">
                <Link role="menuitem" href="/announcements" className="account-menu-item">
                  <Megaphone size={15} />
                  <span>Workshop announcement</span>
                </Link>
                <Link role="menuitem" href="/hangouts" className="account-menu-item">
                  <Coffee size={15} />
                  <span>Hangout</span>
                </Link>
                <Link role="menuitem" href="/flyers" className="account-menu-item">
                  <Palette size={15} />
                  <span>Flyer</span>
                </Link>
                <Link role="menuitem" href="/briefs" className="account-menu-item">
                  <FileText size={15} />
                  <span>25Live brief</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hero + stats */}
      <div className="today-top">
        {hero ? (
          <section className="hero-card" aria-labelledby="hero-heading">
            <div className="hero-meta">
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span className={`chip ${hero.severity === "on_track" ? "chip-warn" : "chip-danger"}`}>
                  <Clock size={12} />
                  Next hard deadline
                </span>
                <span className="hero-sub">
                  {cleanTitle(hero.title)} · {formatDay(hero.date)} ·{" "}
                  {hero.confirmedRoom || hero.preferredRoom}
                </span>
              </div>
              {heroCutoffDays !== null && !Number.isNaN(heroCutoffDays) && (
                <span
                  className={`chip ${heroCutoffDays < 0 ? "chip-danger" : heroCutoffDays <= 7 ? "chip-warn" : "chip-neutral"}`}
                >
                  {heroCutoffDays < 0
                    ? `${Math.abs(heroCutoffDays)}d past cutoff`
                    : heroCutoffDays === 0
                      ? "Cutoff today"
                      : `${heroCutoffDays} days to cutoff`}
                </span>
              )}
            </div>
            <div className="hero-title-row">
              <h2 id="hero-heading">
                {hero.status === "Brief Drafted"
                  ? "Finish the 25Live room request"
                  : "Submit the 25Live room request"}
              </h2>
              <span className="hero-due">
                Cutoff <strong>{formatDay(hero.cutoffDate)}</strong> —{" "}
                {formatRelative(hero.cutoffDate, todayIso)}
              </span>
            </div>
            <DeadlineTrack event={hero} todayIso={todayIso} />
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openBriefDrawer(hero)}
                id="mc-next-brief-btn"
              >
                Open booking brief
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => copyText(build25LiveBookmarkletHref(hero), "Bookmarklet URL")}
              >
                Copy bookmarklet
              </button>
              <Link href="/schedule" className="btn btn-ghost">
                All workshops
              </Link>
            </div>
          </section>
        ) : (
          <section className="hero-card hero-card-ok" aria-labelledby="hero-heading">
            <span className="chip chip-ok">
              <CheckCircle2 size={12} />
              All rooms booked
            </span>
            <h2 id="hero-heading">Every Spring 2027 workshop has a confirmed room</h2>
            <p className="hero-sub">
              Nothing is waiting on 25Live. New workshops will show up here.
            </p>
          </section>
        )}

        <div className="stat-stack">
          <Link href="/schedule" className="stat-tile stat-tile-link">
            <div className="stat-label">
              <span>Rooms booked</span>
              <span className="text-cherry">{stats.bookingPct}% →</span>
            </div>
            <div className="stat-value">
              {stats.confirmed} <span>of {stats.totalEvents} events</span>
            </div>
            <div className="stars-meter" style={{ height: 6, marginTop: 8 }}>
              <div
                className="stars-meter-fill"
                style={{ width: `${Math.max(stats.bookingPct, 2)}%`, background: "var(--ok-text)" }}
              />
            </div>
          </Link>

          <Link href="/ops" className="stat-tile stat-tile-link">
            <div className="stat-label">
              <span>STARS points</span>
              <span className="text-cherry">Level {snapshot.starsSummary.currentLevel} →</span>
            </div>
            <div className="stat-value">
              {snapshot.starsSummary.earnedPoints} <span>of 1,000</span>
            </div>
            <div className="stars-meter" style={{ height: 6, marginTop: 8 }}>
              <div
                className="stars-meter-fill"
                style={{ width: `${Math.max(snapshot.starsSummary.progressPercent, 2)}%` }}
              />
            </div>
            <div className="stat-foot">
              {stats.unassignedStars.length > 0 ? (
                <>
                  {stats.unassignedStars.length} events need an officer ·{" "}
                  <span className="link-strong">Assign</span>
                </>
              ) : (
                `${snapshot.starsSummary.pointsToNextTier} pts to the next level`
              )}
            </div>
          </Link>

          <Link href="/ops" className="stat-tile stat-tile-link">
            <div className="stat-label">
              <span>Advisor paperwork</span>
              <span className="text-cherry">{stats.openPaperworkCount} open →</span>
            </div>
            <div className="stat-value">
              {stats.paperworkNext30} <span>due in the next 30 days</span>
            </div>
          </Link>
        </div>
      </div>

      {/* To-do + agenda */}
      <div className="today-bottom">
        <section className="panel today-todo" aria-labelledby="todo-heading">
          <div className="panel-header">
            <h2 id="todo-heading">
              To do <span className="muted-count">· {visibleTodos.length}</span>
            </h2>
            <div className="seg" role="group" aria-label="Filter to-dos">
              {(["everyone", "mine", "unassigned"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`seg-btn${filter === f ? " active" : ""}`}
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f === "everyone" ? "Everyone" : f === "mine" ? "Mine" : "Unassigned"}
                </button>
              ))}
            </div>
          </div>
          {visibleTodos.length === 0 ? (
            <div className="empty-row">
              <CheckCircle2 size={16} />
              {filter === "mine" ? "Nothing assigned to you right now." : "Nothing here right now."}
            </div>
          ) : (
            <ul className="todo-list">
              {visibleTodos.map((t) => {
                const unassigned = isUnassigned(t.owner);
                return (
                  <li key={t.id} className="todo-row">
                    <div className="todo-main">
                      <div className="todo-title">{t.title}</div>
                      <div className="todo-meta">
                        {t.context} ·{" "}
                        {unassigned ? <span className="text-cherry">Unassigned</span> : t.owner}
                      </div>
                    </div>
                    <span
                      className={`todo-due due-${t.tone}`}
                      title={formatRelative(t.due, todayIso)}
                    >
                      {formatDay(t.due)}
                    </span>
                    {t.action.kind === "brief" && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => t.action.kind === "brief" && openBriefDrawer(t.action.event)}
                      >
                        {t.action.label}
                      </button>
                    )}
                    {t.action.kind === "link" && (
                      <Link
                        href={t.action.href}
                        className={`btn btn-sm ${t.action.strong ? "btn-dark" : "btn-secondary"}`}
                      >
                        {t.action.label}
                      </Link>
                    )}
                    {t.action.kind === "advisor" && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          t.action.kind === "advisor" &&
                          copyAdvisorDraft(t.action.title, t.action.dueDate)
                        }
                      >
                        <ClipboardCopy size={13} />
                        <span>{t.action.label}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel today-agenda" aria-labelledby="agenda-heading">
          <div className="panel-header">
            <h2 id="agenda-heading">{agenda.windowed ? "Next 3 weeks" : "Coming up"}</h2>
            <Link href="/schedule" className="link-strong" style={{ fontSize: 12.5 }}>
              Calendar →
            </Link>
          </div>
          <ol className="agenda-list">
            {agenda.entries.map((e) => {
              const p = dayParts(e.date);
              const inner = (
                <>
                  <div className="agenda-day">
                    <strong className={e.tone === "danger" ? "text-danger" : undefined}>
                      {p.day}
                    </strong>
                    {agenda.windowed ? p.weekday : p.month}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="agenda-title">{e.title}</div>
                    <div className={`agenda-note${e.tone !== "neutral" ? ` due-${e.tone}` : ""}`}>
                      {e.note}
                    </div>
                  </div>
                </>
              );

              if (e.event) {
                const ev = e.event;
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      className="agenda-row agenda-row-btn"
                      onClick={() => openBriefDrawer(ev)}
                    >
                      {inner}
                    </button>
                  </li>
                );
              }
              if (e.href) {
                return (
                  <li key={e.id}>
                    <Link href={e.href} className="agenda-row agenda-row-btn">
                      {inner}
                    </Link>
                  </li>
                );
              }
              return (
                <li key={e.id} className="agenda-row">
                  {inner}
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {/* Unified Slide-over 25Live Brief Drawer */}
      {drawerEvent && (
        <BookingBriefDrawer
          event={drawerEvent}
          roomDraft={roomDraft}
          refDraft={refDraft}
          saving={savingId === drawerEvent.id}
          onChangeRoom={setRoomDraft}
          onChangeRef={setRefDraft}
          onSave={(status) => saveQuickConfirm(drawerEvent.id, status)}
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

/** Horizontal track showing prep → escalate → cutoff → event with a "today" marker. */
export function DeadlineTrack({
  event,
  todayIso,
  compact = false,
}: {
  event: ClubEvent;
  todayIso: string;
  compact?: boolean;
}) {
  const start = event.prepDate < todayIso ? event.prepDate : todayIso;
  const span = Math.max(1, daysFromToday(event.date, start));
  const pos = (iso: string) =>
    Math.min(100, Math.max(0, (daysFromToday(iso, start) / span) * 100));
  const todayPos = pos(todayIso);
  const prepPos = pos(event.prepDate);
  const escPos = pos(event.escalateDate);
  const cutPos = pos(event.cutoffDate);
  const pastCutoff = todayIso > event.cutoffDate;
  const label = `Prep ${formatDay(event.prepDate)}, escalate ${formatDay(event.escalateDate)}, cutoff ${formatDay(event.cutoffDate)}, event ${formatDay(event.date)}`;

  if (compact) {
    return (
      <div className="track track-compact" role="img" aria-label={label}>
        <div className="track-rail" />
        <div className="track-fill" style={{ width: `${todayPos}%` }} />
        <div className="track-cut" style={{ left: `${cutPos}%` }} />
      </div>
    );
  }

  return (
    <div className="track-wrap">
      <div className="track" role="img" aria-label={label}>
        <div className="track-rail" />
        <div
          className={`track-fill${pastCutoff ? " track-fill-late" : ""}`}
          style={{ width: `${todayPos}%` }}
        />
        <div className="track-dot track-dot-prep" style={{ left: `${prepPos}%` }} />
        <div className="track-dot track-dot-esc" style={{ left: `${escPos}%` }} />
        <div className="track-cut" style={{ left: `${cutPos}%` }} />
        <div className="track-end" />
        <div className="track-today" style={{ left: `${todayPos}%` }}>
          <span
            className="track-today-label"
            style={{
              transform:
                todayPos < 8 ? "none" : todayPos > 92 ? "translateX(-100%)" : "translateX(-50%)",
            }}
          >
            Today
          </span>
        </div>
      </div>
      <ul className="track-legend">
        <li>
          <span className="legend-mark legend-prep" />
          Prep (T-{daysFromToday(event.date, event.prepDate)}) · {formatShortDay(event.prepDate)}
        </li>
        <li>
          <span className="legend-mark legend-esc" />
          Escalate (T-11) · {formatShortDay(event.escalateDate)}
        </li>
        <li className="legend-strong">
          <span className="legend-mark legend-cut" />
          Cutoff (T-10) · {formatShortDay(event.cutoffDate)}
        </li>
        <li>
          <span className="legend-mark legend-event" />
          Event · {formatShortDay(event.date)}
        </li>
      </ul>
      {pastCutoff && (
        <div className="track-warning">
          <AlertTriangle size={13} /> Past the 10-day cutoff — contact the venue directly.
        </div>
      )}
    </div>
  );
}
