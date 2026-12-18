"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  CalendarDays,
  Coffee,
  ExternalLink,
  FileText,
  Home,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { logoutAction } from "@/lib/auth-actions";
import type { PortalUser } from "@/lib/types";

interface PortalShellProps {
  user: PortalUser;
  sheetUrl: string;
  calendarUrl: string;
  opsDocUrl: string;
  mode: "live" | "demo";
  syncError?: string;
  children: React.ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  keywords?: string;
}

interface NavGroup {
  label: string | null;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      { href: "/", label: "Today", shortLabel: "Today", icon: Home, keywords: "mission home dashboard" },
      {
        href: "/schedule",
        label: "Calendar & 25Live",
        shortLabel: "Calendar",
        icon: CalendarDays,
        keywords: "schedule workshops events rooms",
      },
    ],
  },
  {
    label: "Plan",
    items: [
      { href: "/hangouts", label: "Hangouts", shortLabel: "Hangouts", icon: Coffee, keywords: "study jam small room" },
      {
        href: "/briefs",
        label: "Booking briefs",
        shortLabel: "Briefs",
        icon: FileText,
        keywords: "25live bookmarklet serc brief",
      },
    ],
  },
  {
    label: "Publish",
    items: [
      {
        href: "/announcements",
        label: "Announcements",
        shortLabel: "Announce",
        icon: Megaphone,
        keywords: "discord email post publish",
      },
      { href: "/flyers", label: "Flyers", shortLabel: "Flyers", icon: Palette, keywords: "poster instagram qr rsvp theme gallery" },
    ],
  },
  {
    label: "Club",
    items: [
      {
        href: "/ops",
        label: "Officers & STARS",
        shortLabel: "Officers",
        icon: Users,
        keywords: "stars points advisor paperwork meetings",
      },
      {
        href: "/health",
        label: "Health & handoff",
        shortLabel: "Health",
        icon: Activity,
        keywords: "diagnostics roster handoff april",
      },
    ],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
const MOBILE_TABS = ["/", "/schedule", "/hangouts", "/announcements"];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** Official TUDev Temple Cherry hexagon `</>` brand mark. */
function TuDevHexMark({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="brand-hex-mark"
    >
      <path d="M18 2L32 10V26L18 34L4 26V10L18 2Z" fill="var(--cherry)" />
      <path
        d="M14.2 13.5L9.8 18L14.2 22.5M21.8 13.5L26.2 18L21.8 22.5M19.5 12L16.5 24"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function subscribeTheme(callback: () => void) {
  if (typeof document === "undefined") return () => {};
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  window.addEventListener("storage", callback);
  return () => {
    observer.disconnect();
    window.removeEventListener("storage", callback);
  };
}

function getThemeSnapshot(): "light" | "dark" {
  const current = document.documentElement.getAttribute("data-theme");
  return current === "dark" ? "dark" : "light";
}

function getThemeServerSnapshot(): "light" | "dark" {
  return "light";
}

export function PortalShell({
  user,
  sheetUrl,
  calendarUrl,
  opsDocUrl,
  mode,
  syncError,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot
  );
  const [railExpanded, setRailExpanded] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const paletteInput = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  // Close menus on navigation (reset during render when the path changes).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setAccountOpen(false);
    setMoreOpen(false);
    setPaletteOpen(false);
  }

  const openPalette = useCallback(() => {
    setQuery("");
    setHighlight(0);
    setPaletteOpen(true);
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getThemeSnapshot();
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("tudev-theme", next);
    } catch {
      // ignore storage errors
    }
  }, []);

  // ⌘K / Ctrl+K opens the jump-to palette; Escape closes overlays.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setHighlight(0);
        setPaletteOpen((open) => !open);
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
        setAccountOpen(false);
        setMoreOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (paletteOpen) requestAnimationFrame(() => paletteInput.current?.focus());
  }, [paletteOpen]);

  useEffect(() => {
    if (!accountOpen) return;
    function onClick(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [accountOpen]);

  const paletteResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const quickActions = [
      {
        id: "action-theme",
        href: "",
        label: `Switch to ${theme === "dark" ? "light" : "dark"} mode`,
        badge: "Theme",
        external: false,
        keywords: "dark light theme appearance mode",
        action: "toggle-theme" as const,
      },
      {
        id: "action-announce",
        href: "/announcements",
        label: "Draft workshop announcement",
        badge: "Quick action",
        external: false,
        keywords: "new workshop post discord email publish",
        action: null,
      },
      {
        id: "action-flyer",
        href: "/flyers",
        label: "Create workshop flyer & RSVP QR",
        badge: "Quick action",
        external: false,
        keywords: "new poster instagram qr theme gallery",
        action: null,
      },
    ];
    const internal = ALL_ITEMS.map((item) => ({
      id: `nav-${item.href}`,
      href: item.href,
      label: item.label,
      badge: "Page",
      external: false,
      keywords: item.keywords ?? "",
      action: null,
    }));
    const external = [
      {
        id: "ext-sheet",
        href: sheetUrl,
        label: "Open Master Ops Sheet",
        badge: "External",
        external: true,
        keywords: "google sheet spreadsheet master",
        action: null,
      },
      {
        id: "ext-cal",
        href: calendarUrl,
        label: "Open club Google Calendar",
        badge: "External",
        external: true,
        keywords: "google calendar schedule",
        action: null,
      },
      {
        id: "ext-ops",
        href: opsDocUrl,
        label: "Open Operations Hub doc",
        badge: "External",
        external: true,
        keywords: "google doc handbook templates",
        action: null,
      },
    ];
    return [...quickActions, ...internal, ...external].filter(
      (r) =>
        !q ||
        r.label.toLowerCase().includes(q) ||
        r.keywords.includes(q) ||
        r.badge.toLowerCase().includes(q)
    );
  }, [query, sheetUrl, calendarUrl, opsDocUrl, theme]);

  function goTo(index: number) {
    const result = paletteResults[index];
    if (!result) return;
    setPaletteOpen(false);
    if (result.action === "toggle-theme") {
      toggleTheme();
      return;
    }
    if (result.external) window.open(result.href, "_blank", "noopener,noreferrer");
    else router.push(result.href);
  }

  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const firstName = user.name.split(" ")[0];

  const status = syncError
    ? { tone: "danger", label: "Sheets sync needs attention" }
    : mode === "demo"
      ? { tone: "warn", label: "Preview mode" }
      : { tone: "ok", label: "Live sync OK" };

  const accountMenu = (
    <div className="account-menu" role="menu">
      <div className="account-menu-head">
        <div style={{ fontWeight: 600 }}>{user.name}</div>
        <div className="account-menu-sub">{user.email}</div>
        <div className="account-menu-sub">{user.role}</div>
      </div>
      <button type="button" role="menuitem" className="account-menu-item" onClick={toggleTheme}>
        {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
      </button>
      <a
        role="menuitem"
        className="account-menu-item"
        href={opsDocUrl}
        target="_blank"
        rel="noreferrer"
      >
        <ExternalLink size={15} />
        <span>Operations Hub doc</span>
      </a>
      {!user.isDemo && (
        <form action={logoutAction}>
          <button type="submit" role="menuitem" className="account-menu-item" id="portal-logout-btn">
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </form>
      )}
    </div>
  );

  const sidebarClasses = [
    "sidebar",
    desktopCollapsed ? "sidebar-collapsed" : "",
    railExpanded ? "sidebar-rail-expanded" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="portal-shell">
      <div className="shell-body">
        {/* Desktop & Z Fold Unfolded / Tablet collapsible icon rail sidebar */}
        <aside className={sidebarClasses} aria-label="Officer portal">
          <div className="sidebar-brand-row">
            <Link href="/" className="brand-group" id="brand-home-link" title="TUDev Officers">
              <TuDevHexMark size={34} />
              <div className="sidebar-label-hide">
                <div className="brand-title">TUDev Officers</div>
                <div className="brand-sub">Temple University · Spring 2027</div>
              </div>
            </Link>

            {/* Tablet / Z Fold Unfolded rail expand toggle */}
            <button
              type="button"
              className="icon-btn rail-toggle-tablet"
              aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              title={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              onClick={() => setRailExpanded((v) => !v)}
            >
              {railExpanded ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            </button>

            {/* Desktop collapse toggle */}
            <button
              type="button"
              className="icon-btn rail-toggle-desktop"
              aria-label={desktopCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={desktopCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setDesktopCollapsed((v) => !v)}
            >
              {desktopCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>

          <button
            type="button"
            className="jump-btn"
            onClick={openPalette}
            title="Jump to… (⌘K)"
            aria-label="Jump to page or action"
          >
            <Search size={15} />
            <span className="jump-btn-label sidebar-label-hide">Jump to…</span>
            <kbd className="sidebar-label-hide">⌘K</kbd>
          </button>

          <nav className="side-nav" aria-label="Portal sections">
            {NAV_GROUPS.map((group, gi) => (
              <div key={group.label ?? gi} className="side-nav-group">
                {group.label && (
                  <div className="side-nav-label sidebar-label-hide">{group.label}</div>
                )}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={item.label}
                      className={`side-nav-link${active ? " active" : ""}`}
                      aria-current={active ? "page" : undefined}
                    >
                      <Icon size={17} />
                      <span className="sidebar-label-hide">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="sidebar-foot">
            <Link
              href="/health"
              className={`status-pill status-${status.tone}`}
              title={status.label}
            >
              <span className="status-dot" aria-hidden="true" />
              <span className="sidebar-label-hide">{status.label}</span>
            </Link>

            <div className="sidebar-ext sidebar-label-hide">
              <a href={sheetUrl} target="_blank" rel="noreferrer">
                Sheet <ExternalLink size={11} />
              </a>
              <a href={calendarUrl} target="_blank" rel="noreferrer">
                Calendar <ExternalLink size={11} />
              </a>
            </div>

            <button
              type="button"
              className="icon-btn icon-btn-bordered rail-theme-btn"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
              onClick={toggleTheme}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <div className="sidebar-user" ref={accountRef}>
              <span className="user-avatar" title={`${user.name} (${user.role})`}>
                {initials}
              </span>
              <div className="sidebar-user-text sidebar-label-hide">
                <div className="sidebar-user-name">{user.name}</div>
                <div className="sidebar-user-role">{user.role}</div>
              </div>
              <button
                type="button"
                className="icon-btn sidebar-label-hide"
                aria-label="Account and theme"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((o) => !o)}
                id="theme-toggle-btn"
              >
                <MoreHorizontal size={17} />
              </button>
              {accountOpen && accountMenu}
            </div>
          </div>
        </aside>

        <div className="shell-main">
          {/* Preview / Sync Banner inside shell-main so the sticky sidebar never overflows 100vh */}
          {syncError ? (
            <div className="preview-strip preview-strip-error" role="alert">
              <span>
                <strong>Sheets sync needs attention:</strong> {syncError}
              </span>
              <Link href="/health">Open diagnostics →</Link>
            </div>
          ) : (
            mode === "demo" && (
              <div className="preview-strip" role="status">
                <span>
                  <strong>Preview mode:</strong> showing the Spring 2027 schedule snapshot.
                </span>
                <Link href="/health">Setup checklist →</Link>
              </div>
            )
          )}

          {/* Mobile / Z Fold Cover Screen top bar */}
          <header className="mobile-topbar">
            <Link href="/" className="brand-group">
              <TuDevHexMark size={30} />
              <div className="brand-title">TUDev Officers</div>
            </Link>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="icon-btn icon-btn-bordered"
                aria-label="Jump to"
                onClick={openPalette}
              >
                <Search size={17} />
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-bordered"
                aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
                onClick={toggleTheme}
              >
                {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              </button>
            </div>
          </header>

          <main className="portal-main">{children}</main>

          <footer className="portal-footer">
            <div className="portal-footer-inner">
              <span>
                Source of truth: Google Sheets &amp;{" "}
                <span className="mono">tudev-ops@example.com</span> (ET). Nothing is sent without
                approval.
              </span>
              <div style={{ display: "flex", gap: "14px" }}>
                <a href={opsDocUrl} target="_blank" rel="noreferrer">
                  Operations Hub doc
                </a>
                <Link href="/health">April handoff</Link>
              </div>
            </div>
          </footer>
        </div>
      </div>

      {/* Mobile / Z Fold Cover Screen bottom bar: 4 tabs + More */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        {MOBILE_TABS.map((href) => {
          const item = ALL_ITEMS.find((i) => i.href === href)!;
          const Icon = item.icon;
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              className={`mobile-nav-item${active ? " active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={19} />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className={`mobile-nav-item${
            !MOBILE_TABS.some((h) => isActive(pathname, h)) ? " active" : ""
          }`}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(true)}
        >
          <Menu size={19} />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className="sheet-backdrop"
          onClick={(e) => e.target === e.currentTarget && setMoreOpen(false)}
        >
          <div className="more-sheet" role="dialog" aria-modal="true" aria-label="More sections">
            <div className="more-sheet-head">
              <div>
                <div style={{ fontWeight: 600 }}>{user.name}</div>
                <div className="account-menu-sub">{user.role}</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setMoreOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="more-sheet-grid">
              {ALL_ITEMS.filter((i) => !MOBILE_TABS.includes(i.href)).map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className="more-sheet-link">
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
            <div className="more-sheet-row">
              <a href={sheetUrl} target="_blank" rel="noreferrer" className="more-sheet-chip">
                Sheet <ExternalLink size={12} />
              </a>
              <a href={calendarUrl} target="_blank" rel="noreferrer" className="more-sheet-chip">
                Calendar <ExternalLink size={12} />
              </a>
              <Link href="/health" className={`status-pill status-${status.tone}`}>
                <span className="status-dot" aria-hidden="true" />
                <span>{status.label}</span>
              </Link>
            </div>
            {!user.isDemo && (
              <form action={logoutAction}>
                <button type="submit" className="btn btn-secondary" style={{ width: "100%" }}>
                  <LogOut size={15} />
                  <span>Sign out {firstName}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {paletteOpen && (
        <div
          className="palette-backdrop"
          onClick={(e) => e.target === e.currentTarget && setPaletteOpen(false)}
        >
          <div className="palette" role="dialog" aria-modal="true" aria-label="Jump to">
            <div className="palette-input-row">
              <Search size={16} />
              <input
                ref={paletteInput}
                value={query}
                placeholder="Jump to a page, action, or external link…"
                aria-label="Search pages and actions"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlight(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setHighlight((h) => Math.min(h + 1, paletteResults.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setHighlight((h) => Math.max(h - 1, 0));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    goTo(highlight);
                  }
                }}
              />
              <kbd>Esc</kbd>
            </div>
            <ul className="palette-list" role="listbox" aria-label="Results">
              {paletteResults.length === 0 && <li className="palette-empty">No matches</li>}
              {paletteResults.map((r, i) => (
                <li key={r.id} role="option" aria-selected={i === highlight}>
                  <button
                    type="button"
                    className={`palette-item${i === highlight ? " active" : ""}`}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => goTo(i)}
                  >
                    <span>{r.label}</span>
                    <span className="palette-badge">
                      {r.badge}
                      {r.external && <ExternalLink size={12} />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
