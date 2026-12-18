"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  ImagePlus,
  LayoutGrid,
  Megaphone,
  QrCode,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
} from "lucide-react";
import {
  loadSavedFlyerConfig,
  renderFlyerDataUrl,
  saveFlyerConfig,
} from "@/lib/flyer-canvas";
import { cleanTitle } from "@/lib/format";
import type { GeneratedRsvpFormResult } from "@/lib/google-forms";
import {
  applyGalleryTheme,
  clubEventToFlyerConfig,
  DEFAULT_FAVORITE_THEME_IDS,
  FLYER_CUSTOM_THEMES_STORAGE_KEY,
  FLYER_DIMENSIONS,
  FLYER_FAVORITES_STORAGE_KEY,
  FLYER_GALLERY_PAGE_SIZE,
  FLYER_THEME_GALLERY,
  suggestThemeForWorkshop,
  THEME_PRESETS,
  type FlyerAspectRatio,
  type FlyerConfig,
  type FlyerGalleryCategory,
  type FlyerGalleryTheme,
} from "@/lib/flyer-types";
import type { ClubEvent } from "@/lib/types";

interface FlyerStudioProps {
  events: ClubEvent[];
}

type InspectorTab = "themes" | "ai" | "rsvp" | "copy";
type GalleryFilter = "all" | "favorites" | FlyerGalleryCategory;

const QUICK_PROMPTS = [
  "Cyber emerald green dark tech vibe for a Linux/CLI workshop",
  "Electric blue & cyan cloud architecture theme with hex mesh",
  "Clean minimal editorial light grid with bold cherry accents",
  "Warm amber and cherry glow for a hands-on project build night",
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
}

function loadStoredFavorites(): string[] {
  if (typeof window === "undefined") return DEFAULT_FAVORITE_THEME_IDS;
  try {
    const raw = window.localStorage.getItem(FLYER_FAVORITES_STORAGE_KEY);
    if (!raw) return DEFAULT_FAVORITE_THEME_IDS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    // ignore storage errors
  }
  return DEFAULT_FAVORITE_THEME_IDS;
}

function loadStoredCustomThemes(): FlyerGalleryTheme[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(FLYER_CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as FlyerGalleryTheme[];
  } catch {
    // ignore storage errors
  }
  return [];
}

function MiniThemeThumbnail({ theme }: { theme: FlyerGalleryTheme }) {
  const isLight = theme.category === "light" || theme.palette.bgStart.toUpperCase().startsWith("#F");
  const bg = `linear-gradient(145deg, ${theme.palette.bgStart} 0%, ${theme.palette.bgEnd} 100%)`;
  const gridOverlay = theme.showGrid
    ? isLight
      ? "linear-gradient(to right, rgba(164,30,53,0.10) 1px, transparent 1px), linear-gradient(to bottom, rgba(164,30,53,0.10) 1px, transparent 1px)"
      : "linear-gradient(to right, rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.08) 1px, transparent 1px)"
    : undefined;

  return (
    <div
      className="theme-thumb"
      style={{
        backgroundImage: gridOverlay ? `${gridOverlay}, ${bg}` : bg,
        backgroundSize: gridOverlay ? "16px 16px, 16px 16px, cover" : "cover",
        color: theme.palette.textPrimary,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 5, paddingRight: 22 }}>
        <span
          style={{
            width: 11,
            height: 11,
            borderRadius: 3,
            background: "#A41E35",
            display: "inline-block",
            flexShrink: 0,
          }}
        />
        <span
          style={{
            fontSize: 8,
            fontWeight: 700,
            padding: "1px 5px",
            borderRadius: 999,
            border: `1px solid ${theme.palette.pillBorderStart}`,
            background: isLight ? theme.palette.accent : "rgba(255,255,255,0.12)",
            color: isLight ? "#FFFFFF" : theme.palette.accent,
            lineHeight: 1.2,
          }}
        >
          TOPIC
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              height: 5,
              width: "84%",
              borderRadius: 99,
              background: theme.palette.textPrimary,
              opacity: 0.9,
            }}
          />
          <div
            style={{
              height: 4,
              width: "58%",
              borderRadius: 99,
              marginTop: 3,
              background: theme.palette.textMuted,
              opacity: 0.65,
            }}
          />
        </div>
        <div
          style={{
            width: 16,
            height: 16,
            borderRadius: 3,
            background: "#FFFFFF",
            padding: 2,
            display: "grid",
            gridTemplateColumns: "repeat(2, 1fr)",
            gap: 1.5,
            flexShrink: 0,
            border: "1px solid rgba(0,0,0,0.12)",
          }}
        >
          <span style={{ background: "#111", borderRadius: 1 }} />
          <span style={{ background: "#888", borderRadius: 1 }} />
          <span style={{ background: "#888", borderRadius: 1 }} />
          <span style={{ background: "#111", borderRadius: 1 }} />
        </div>
      </div>

      <div
        style={{
          height: 4,
          width: "100%",
          borderRadius: 99,
          background: theme.palette.accent,
          opacity: 0.9,
        }}
      />
    </div>
  );
}

export function FlyerStudio({ events }: FlyerStudioProps) {
  const firstEvent = events[0];
  const [selectedEventId, setSelectedEventId] = useState<string>(firstEvent?.id ?? "EVT-01");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("themes");
  const [galleryFilter, setGalleryFilter] = useState<GalleryFilter>("all");
  const [galleryPage, setGalleryPage] = useState<number>(1);
  const [themeMode, setThemeMode] = useState<"smart" | "manual">("smart");
  const [activeGalleryThemeId, setActiveGalleryThemeId] = useState<string>("cherry_editorial");
  const [favoriteIds, setFavoriteIds] = useState<string[]>(DEFAULT_FAVORITE_THEME_IDS);
  const [customThemes, setCustomThemes] = useState<FlyerGalleryTheme[]>([]);

  const [config, setConfig] = useState<FlyerConfig>(() => {
    const base = firstEvent
      ? clubEventToFlyerConfig(firstEvent, "tudev_cherry")
      : {
          eventId: "EVT-01",
          theme: "tudev_cherry" as const,
          aspectRatio: "portrait_4_5" as const,
          orgHeader: "TUDEV",
          title: "Spring 2027 Kickoff Workshop",
          description:
            "Build real-world software skills through a hands-on workshop. Open to all Temple majors and experience levels.",
          dateLabel: "Wednesday, January 20th",
          timeLabel: "5:00 PM - 6:30 PM ET",
          locationLabel: "SERC 306",
          rsvpUrl: "https://tudev.org/events",
          showQr: true,
          qrCaption: "SCAN TO RSVP",
          qrSubCaption: "(MUST USE TEMPLE EMAIL)",
          topicBadgeText: "WORKSHOP",
          partnerName: "",
          guestSpeaker: "",
          bottomBannerText: "",
          palette: { ...THEME_PRESETS.tudev_cherry.palette },
          showCodeOverlay: false,
          showHexMesh: false,
          showGrid: true,
          backgroundDim: 0.42,
          customBackgroundDataUrl: null,
          partnerLogoDataUrl: null,
          topicIconDataUrl: null,
        };
    const sug = suggestThemeForWorkshop({
      title: base.title,
      description: base.description,
      eventType: firstEvent?.type,
      complexity: firstEvent?.complexity,
      partnerName: base.partnerName,
    });
    const matched =
      FLYER_THEME_GALLERY.find((t) => t.id === sug.themeId) ?? FLYER_THEME_GALLERY[0];
    return {
      ...applyGalleryTheme(base, matched),
      topicBadgeText: sug.badge,
    };
  });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  // Prompt tweaking & AI background state
  const [designPrompt, setDesignPrompt] = useState("");
  const [tweaking, setTweaking] = useState(false);
  const [promptFeedback, setPromptFeedback] = useState<string | null>(null);

  const [bgPrompt, setBgPrompt] = useState(
    "moody glowing dark IDE code and abstract cloud network nodes with subtle cherry light trails"
  );
  const [generatingBg, setGeneratingBg] = useState(false);
  const [bgStatus, setBgStatus] = useState<string | null>(null);

  // Auto-Generate Google Form RSVP state
  const [includeFoodQuestion, setIncludeFoodQuestion] = useState(false);
  const [creatingForm, setCreatingForm] = useState(false);
  const [generatedForm, setGeneratedForm] = useState<GeneratedRsvpFormResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const allThemes = useMemo<FlyerGalleryTheme[]>(
    () => [...customThemes, ...FLYER_THEME_GALLERY],
    [customThemes]
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  const smartSuggestion = useMemo(
    () =>
      suggestThemeForWorkshop({
        title: config.title,
        description: config.description,
        eventType: selectedEvent?.type,
        complexity: selectedEvent?.complexity,
        partnerName: config.partnerName,
      }),
    [config.title, config.description, config.partnerName, selectedEvent]
  );

  const suggestedTheme = useMemo(
    () => allThemes.find((t) => t.id === smartSuggestion.themeId) ?? FLYER_THEME_GALLERY[0],
    [allThemes, smartSuggestion.themeId]
  );

  const activeThemeObj = useMemo(() => {
    const id = themeMode === "smart" ? smartSuggestion.themeId : activeGalleryThemeId;
    return allThemes.find((t) => t.id === id) ?? FLYER_THEME_GALLERY[0];
  }, [allThemes, themeMode, smartSuggestion.themeId, activeGalleryThemeId]);

  const favoriteThemes = useMemo(
    () =>
      favoriteIds
        .map((id) => allThemes.find((t) => t.id === id))
        .filter((t): t is FlyerGalleryTheme => Boolean(t)),
    [favoriteIds, allThemes]
  );

  const filteredGallery = useMemo(() => {
    return allThemes.filter((t) => {
      if (galleryFilter === "favorites") return favoriteIds.includes(t.id);
      if (galleryFilter === "all") return true;
      return t.category === galleryFilter;
    });
  }, [allThemes, galleryFilter, favoriteIds]);

  const totalGalleryPages = Math.max(
    1,
    Math.ceil(filteredGallery.length / FLYER_GALLERY_PAGE_SIZE)
  );
  const safeGalleryPage = Math.min(galleryPage, totalGalleryPages);
  const pagedGallery = useMemo(() => {
    const start = (safeGalleryPage - 1) * FLYER_GALLERY_PAGE_SIZE;
    return filteredGallery.slice(start, start + FLYER_GALLERY_PAGE_SIZE);
  }, [filteredGallery, safeGalleryPage]);
  const pageStartIndex =
    filteredGallery.length === 0 ? 0 : (safeGalleryPage - 1) * FLYER_GALLERY_PAGE_SIZE + 1;
  const pageEndIndex = Math.min(
    safeGalleryPage * FLYER_GALLERY_PAGE_SIZE,
    filteredGallery.length
  );

  // Hydrate favorites, custom themes, and any saved event flyer from localStorage on mount
  useEffect(() => {
    let cancelled = false;
    const frameId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      setFavoriteIds(loadStoredFavorites());
      setCustomThemes(loadStoredCustomThemes());
      const saved = loadSavedFlyerConfig(selectedEventId);
      if (saved) {
        setConfig(saved);
        setThemeMode("manual");
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render canvas preview whenever config changes
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setRendering(true);
      renderFlyerDataUrl(config)
        .then((url) => {
          if (!cancelled) setPreviewUrl(url);
        })
        .finally(() => {
          if (!cancelled) setRendering(false);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [config]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 3000);
  }

  function persistFavorites(next: string[]) {
    setFavoriteIds(next);
    try {
      window.localStorage.setItem(FLYER_FAVORITES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function persistCustomThemes(next: FlyerGalleryTheme[]) {
    setCustomThemes(next);
    try {
      window.localStorage.setItem(FLYER_CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function toggleFavorite(themeId: string) {
    const target = allThemes.find((t) => t.id === themeId);
    if (favoriteIds.includes(themeId)) {
      persistFavorites(favoriteIds.filter((id) => id !== themeId));
      showToast(`Removed "${target?.name ?? "theme"}" from your presets`);
    } else {
      persistFavorites([themeId, ...favoriteIds]);
      showToast(`Starred "${target?.name ?? "theme"}" into your presets`);
    }
  }

  function handleApplyGalleryTheme(theme: FlyerGalleryTheme) {
    setThemeMode("manual");
    setActiveGalleryThemeId(theme.id);
    setConfig((prev) => applyGalleryTheme(prev, theme));
  }

  function handleActivateSmartMatch() {
    setThemeMode("smart");
    setActiveGalleryThemeId(suggestedTheme.id);
    setConfig((prev) => ({
      ...applyGalleryTheme(prev, suggestedTheme),
      topicBadgeText: smartSuggestion.badge,
    }));
    showToast(`Smart Match applied: ${suggestedTheme.name}`);
  }

  function handleSaveCurrentAsFavorite() {
    const customId = `custom-${Date.now()}`;
    const trimmedPrompt = designPrompt.trim();
    const label = trimmedPrompt
      ? trimmedPrompt.slice(0, 26)
      : `${activeThemeObj.name} (Custom)`;
    const isLight = config.palette.bgStart.toUpperCase().startsWith("#F");
    const newTheme: FlyerGalleryTheme = {
      id: customId,
      name: label,
      category: isLight ? "light" : config.theme === "tudev_cherry" ? "editorial" : "dark",
      tagline: "Saved from your custom Flyer Studio styling",
      baseTheme: config.theme,
      palette: { ...config.palette },
      showCodeOverlay: config.showCodeOverlay,
      showHexMesh: config.showHexMesh,
      showGrid: config.showGrid,
      backgroundDim: config.backgroundDim,
      isCustom: true,
    };
    persistCustomThemes([newTheme, ...customThemes]);
    persistFavorites([customId, ...favoriteIds]);
    setThemeMode("manual");
    setActiveGalleryThemeId(customId);
    setInspectorTab("themes");
    showToast(`Saved "${label}" to your Theme Presets & Gallery`);
  }

  function handleSelectEvent(eventId: string) {
    setSelectedEventId(eventId);
    setSavedNotice(null);
    const saved = loadSavedFlyerConfig(eventId);
    if (saved) {
      setConfig(saved);
      setThemeMode("manual");
      showToast(`Loaded saved flyer design for ${eventId}`);
      return;
    }
    const ev = events.find((e) => e.id === eventId);
    if (ev) {
      const base = clubEventToFlyerConfig(ev, activeThemeObj.baseTheme);
      if (themeMode === "smart") {
        const sug = suggestThemeForWorkshop({
          title: base.title,
          description: base.description,
          eventType: ev.type,
          complexity: ev.complexity,
          partnerName: base.partnerName,
        });
        const matched = allThemes.find((t) => t.id === sug.themeId) ?? FLYER_THEME_GALLERY[0];
        setActiveGalleryThemeId(matched.id);
        setConfig({
          ...applyGalleryTheme(base, matched),
          topicBadgeText: sug.badge,
        });
        showToast(`Loaded ${ev.id} · Smart Match picked ${matched.name}`);
      } else {
        setConfig(applyGalleryTheme(base, activeThemeObj));
      }
    }
  }

  function handleResetEventDefault() {
    const ev = events.find((e) => e.id === selectedEventId);
    if (ev) {
      const base = clubEventToFlyerConfig(ev, activeThemeObj.baseTheme);
      setConfig(applyGalleryTheme(base, activeThemeObj));
      showToast("Reset flyer fields to Master Schedule event details");
    }
  }

  async function handleAutoGenerateRsvpForm() {
    if (!config.title.trim()) {
      showToast("Enter a workshop title first.");
      return;
    }
    setCreatingForm(true);
    setFormError(null);
    try {
      const res = await fetch("/api/flyers/rsvp-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: config.eventId,
          title: config.title,
          dateLabel: config.dateLabel,
          timeLabel: config.timeLabel,
          locationLabel: config.locationLabel,
          description: config.description,
          partnerName: config.partnerName,
          guestSpeaker: config.guestSpeaker,
          includeFoodQuestion,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        form?: GeneratedRsvpFormResult;
      };
      if (!res.ok || !data.form) {
        setFormError(data.error || "Could not create Google Form.");
        showToast("Google Form creation needs setup — see details below");
        return;
      }
      setGeneratedForm(data.form);
      const nextConfig: FlyerConfig = {
        ...config,
        rsvpUrl: data.form.responderUri,
        showQr: true,
      };
      setConfig(nextConfig);
      saveFlyerConfig(nextConfig);
      showToast("Created workshop RSVP Google Form & updated QR code!");
    } finally {
      setCreatingForm(false);
    }
  }

  async function handleApplyDesignPrompt(promptOverride?: string) {
    const text = (promptOverride ?? designPrompt).trim();
    if (!text) {
      showToast("Type a design prompt first.");
      return;
    }
    setTweaking(true);
    setPromptFeedback(null);
    try {
      const res = await fetch("/api/flyers/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config, prompt: text }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        config?: FlyerConfig;
        summary?: string;
        provider?: string;
        suggestedBackgroundPrompt?: string;
      };
      if (!res.ok || !data.config) {
        showToast(data.error || "Could not apply design prompt.");
        return;
      }
      setThemeMode("manual");
      setConfig(data.config);
      setPromptFeedback(
        `${data.summary || "Applied prompt tweaks."}${data.provider ? ` (${data.provider})` : ""}`
      );
      if (data.suggestedBackgroundPrompt) {
        setBgPrompt(data.suggestedBackgroundPrompt);
      }
      if (!promptOverride) setDesignPrompt("");
      showToast("Updated flyer from prompt");
    } finally {
      setTweaking(false);
    }
  }

  async function handleGenerateAiBackground() {
    setGeneratingBg(true);
    setBgStatus(null);
    try {
      const res = await fetch("/api/flyers/background", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: bgPrompt,
          theme: config.theme,
          aspectRatio: config.aspectRatio,
          title: config.title,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        dataUrl?: string;
        model?: string;
        mode?: string;
        notice?: string;
      };
      if (!res.ok || !data.dataUrl) {
        setBgStatus(data.error || "Failed to generate AI background.");
        showToast(data.error || "AI background generation failed");
        return;
      }
      setConfig((prev) => ({
        ...prev,
        customBackgroundDataUrl: data.dataUrl!,
      }));
      setBgStatus(
        data.notice || `Generated custom AI background via ${data.model || "Gemini Image"}`
      );
      showToast(
        data.mode === "raster"
          ? "AI raster background applied behind crisp vector text & QR"
          : "Custom AI vector background applied behind crisp typography & QR"
      );
    } finally {
      setGeneratingBg(false);
    }
  }

  async function handleImageUpload(
    file: File | undefined,
    field: "customBackgroundDataUrl" | "partnerLogoDataUrl" | "topicIconDataUrl",
    label: string
  ) {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setConfig((prev) => ({ ...prev, [field]: dataUrl }));
      showToast(`Uploaded ${label}`);
    } catch {
      showToast(`Could not load ${label}`);
    }
  }

  function handleSaveForAnnouncements() {
    saveFlyerConfig(config);
    setSavedNotice(
      `Saved for ${config.eventId}. Announcements Studio (/announcements) will now use this exact flyer design & QR code automatically.`
    );
    showToast(`Saved custom flyer for ${config.eventId}`);
  }

  async function handleDownloadRatio(ratio: FlyerAspectRatio) {
    const url =
      ratio === config.aspectRatio && previewUrl
        ? previewUrl
        : await renderFlyerDataUrl({ ...config, aspectRatio: ratio });
    if (!url) return;
    const dims = FLYER_DIMENSIONS[ratio];
    const slug = (config.eventId || "tudev_flyer").toLowerCase();
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}_${activeThemeObj.id}_${dims.width}x${dims.height}.png`;
    a.click();
    showToast(`Downloaded ${dims.shortLabel} PNG`);
  }

  const activeDims = FLYER_DIMENSIONS[config.aspectRatio];
  const isCurrentFavorited = favoriteIds.includes(activeThemeObj.id);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Flyer Studio</h1>
          <p>
            Browse visual theme examples, star favorites into your quick presets, or let Smart Match
            suggest a style from your workshop details.
          </p>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSaveForAnnouncements}
            id="save-flyer-for-announcements-btn"
          >
            <CheckCircle2 size={14} />
            <span>Save &amp; Sync to Announcements</span>
          </button>
          <Link href="/announcements" className="btn btn-secondary">
            <Megaphone size={14} />
            <span>Announcements</span>
          </Link>
        </div>
      </div>

      {savedNotice && (
        <div
          className="panel"
          style={{
            marginBottom: 16,
            borderColor: "var(--ok-border)",
            background: "var(--ok-bg)",
          }}
        >
          <div
            className="panel-body"
            style={{
              padding: "10px 14px",
              fontSize: 13,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span>{savedNotice}</span>
            <Link href="/announcements" className="btn btn-primary btn-sm">
              Go to /announcements →
            </Link>
          </div>
        </div>
      )}

      <div
        className={`flyer-studio-grid${
          inspectorTab === "themes" ? " flyer-studio-grid-aligned" : ""
        }`}
      >
        {/* LEFT PANE: Sticky Live Flyer Canvas + Multi-Size Export */}
        <section
          className="panel flyer-canvas-sticky flyer-preview-panel"
          style={{ marginBottom: 0 }}
        >
          <div className="panel-header">
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h2>Live preview</h2>
                <span className={`chip ${themeMode === "smart" ? "chip-info" : "chip-neutral"}`}>
                  {themeMode === "smart" ? (
                    <>
                      <Sparkles size={11} />
                      <span>Smart Match</span>
                    </>
                  ) : (
                    activeThemeObj.name
                  )}
                </span>
              </div>
              <p>
                {activeDims.label} {rendering ? "· Updating..." : "· Ready to export"}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => toggleFavorite(activeThemeObj.id)}
              title={isCurrentFavorited ? "Remove from favorite presets" : "Star as favorite preset"}
              style={
                isCurrentFavorited
                  ? { color: "var(--warn-text)", borderColor: "var(--warn-border)" }
                  : undefined
              }
            >
              <Star size={13} fill={isCurrentFavorited ? "currentColor" : "none"} />
              <span>{isCurrentFavorited ? "Favorited" : "Favorite"}</span>
            </button>
          </div>

          <div className="panel-body flyer-preview-body">
            <div className="flyer-preview-stage">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Live TUDev Flyer Preview"
                  className="flyer-preview-img"
                />
              ) : (
                <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                  Rendering flyer preview...
                </span>
              )}
            </div>

            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => handleDownloadRatio(config.aspectRatio)}
                id="download-active-flyer-btn"
              >
                <Download size={14} />
                <span>Download {activeDims.shortLabel}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleDownloadRatio("portrait_4_5")}
              >
                4:5 IG
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleDownloadRatio("story_9_16")}
              >
                9:16 Story
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleDownloadRatio("banner_16_9")}
              >
                1200×630
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleResetEventDefault}
                title="Reset fields from Master Schedule Sheet"
              >
                <RotateCcw size={13} />
                <span>Reset</span>
              </button>
            </div>

            <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              QR encodes:{" "}
              <span className="mono">{config.rsvpUrl || "https://tudev.org/events"}</span>
            </div>
          </div>
        </section>

        {/* RIGHT PANE: Clean 4-Tab Studio Inspector (Themes Gallery | AI & Size | RSVP & QR | Copy) */}
        <section className="panel flyer-inspector-panel" style={{ marginBottom: 0 }}>
          <div className="flyer-inspector-tabs" role="tablist" aria-label="Flyer controls">
            {(
              [
                ["themes", "Themes"],
                ["ai", "AI & Size"],
                ["rsvp", "RSVP & QR"],
                ["copy", "Copy"],
              ] as [InspectorTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={inspectorTab === id}
                className={`flyer-tab-btn${inspectorTab === id ? " active" : ""}`}
                onClick={() => setInspectorTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="panel-body flyer-inspector-body">
            {/* TAB 1: THEME GALLERY, FAVORITES PRESETS & SMART MATCH */}
            {inspectorTab === "themes" && (
              <div className="flyer-themes-pane">
                <div>
                  <label className="field-label" htmlFor="flyer-event-select">
                    Workshop slot (switch to test Smart Match)
                  </label>
                  <select
                    id="flyer-event-select"
                    className="field-input"
                    value={selectedEventId}
                    onChange={(e) => handleSelectEvent(e.target.value)}
                  >
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.id}: {cleanTitle(ev.title)} ({ev.date})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Pinned Presets: Smart Match + Starred Favorites */}
                <div style={{ display: "grid", gap: 8 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 13.5 }}>Your theme presets</strong>
                    <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                      Smart Match + {favoriteThemes.length} starred
                    </span>
                  </div>

                  <button
                    type="button"
                    className={`smart-match-card${themeMode === "smart" ? " active" : ""}`}
                    onClick={handleActivateSmartMatch}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontWeight: 700,
                          fontSize: 13,
                          color: themeMode === "smart" ? "var(--cherry)" : "var(--ink-primary)",
                        }}
                      >
                        <Sparkles size={14} />
                        <span>Suggested for this workshop</span>
                      </span>
                      <span className={`chip ${themeMode === "smart" ? "chip-ok" : "chip-info"}`}>
                        {suggestedTheme.name}
                      </span>
                    </div>
                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: 12,
                        color: "var(--ink-secondary)",
                        lineHeight: 1.35,
                      }}
                    >
                      {smartSuggestion.reason}
                    </p>
                  </button>

                  {favoriteThemes.length > 0 ? (
                    <div className="fav-preset-strip">
                      {favoriteThemes.map((ft) => {
                        const active = themeMode === "manual" && activeGalleryThemeId === ft.id;
                        return (
                          <button
                            key={ft.id}
                            type="button"
                            className={`fav-preset-pill${active ? " active" : ""}`}
                            onClick={() => handleApplyGalleryTheme(ft)}
                          >
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: 99,
                                background: ft.palette.accent,
                                border: "1px solid rgba(255,255,255,0.4)",
                                flexShrink: 0,
                              }}
                            />
                            <span>{ft.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "9px 12px",
                        borderRadius: "var(--radius-sm)",
                        border: "1px dashed var(--border-strong)",
                        fontSize: 12,
                        color: "var(--ink-muted)",
                        textAlign: "center",
                      }}
                    >
                      Star any theme in the gallery below to pin it as a quick preset.
                    </div>
                  )}
                </div>

                {/* Visual Theme Gallery (max 8 per page + bottom page navigator) */}
                <div className="flyer-gallery-section">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontWeight: 700,
                        fontSize: 13.5,
                      }}
                    >
                      <LayoutGrid size={14} />
                      <span>Theme Gallery</span>
                    </span>
                    <div className="toolbar" style={{ gap: 4 }}>
                      {(
                        [
                          ["all", `All (${allThemes.length})`],
                          ["favorites", `Starred (${favoriteThemes.length})`],
                          ["dark", "Dark"],
                          ["light", "Light"],
                          ["editorial", "Editorial"],
                        ] as [GalleryFilter, string][]
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          className={`filter-btn${galleryFilter === key ? " active" : ""}`}
                          style={{ padding: "4px 8px", fontSize: 11.5 }}
                          onClick={() => {
                            setGalleryFilter(key);
                            setGalleryPage(1);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {pagedGallery.length > 0 ? (
                    <div className="theme-gallery-grid">
                      {pagedGallery.map((t) => {
                        const isFav = favoriteIds.includes(t.id);
                        const isSelected = activeThemeObj.id === t.id;
                        return (
                          <div
                            key={t.id}
                            role="button"
                            tabIndex={0}
                            className={`theme-card${isSelected ? " active" : ""}`}
                            title={`${t.name} — ${t.tagline}`}
                            onClick={() => handleApplyGalleryTheme(t)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleApplyGalleryTheme(t);
                              }
                            }}
                          >
                            <div className="theme-thumb-wrap">
                              <MiniThemeThumbnail theme={t} />
                              <button
                                type="button"
                                className={`theme-fav-btn${isFav ? " starred" : ""}`}
                                aria-label={
                                  isFav
                                    ? `Unfavorite ${t.name}`
                                    : `Favorite ${t.name} into theme presets`
                                }
                                title={isFav ? "Remove from favorites" : "Favorite into presets"}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFavorite(t.id);
                                }}
                              >
                                <Star size={12} fill={isFav ? "currentColor" : "none"} />
                              </button>
                            </div>
                            <div className="theme-card-meta">
                              <div
                                className="theme-card-title"
                                style={{
                                  color: isSelected ? "var(--cherry)" : "var(--ink-primary)",
                                }}
                              >
                                {t.name}
                              </div>
                              <div className="theme-card-tagline">{t.tagline}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "18px 12px",
                        borderRadius: "var(--radius-sm)",
                        border: "1px dashed var(--border-strong)",
                        fontSize: 12.5,
                        color: "var(--ink-muted)",
                        textAlign: "center",
                      }}
                    >
                      No themes in this filter yet. Star any theme or switch back to All.
                    </div>
                  )}

                  <nav className="theme-gallery-pagination" aria-label="Theme gallery pages">
                    <span className="theme-page-info">
                      {filteredGallery.length === 0
                        ? "0 themes"
                        : `Showing ${pageStartIndex}–${pageEndIndex} of ${filteredGallery.length} themes`}
                    </span>
                    <div className="theme-page-controls">
                      <button
                        type="button"
                        className="theme-page-btn"
                        aria-label="Previous theme page"
                        disabled={safeGalleryPage <= 1}
                        onClick={() => setGalleryPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft size={14} />
                        <span>Prev</span>
                      </button>
                      {Array.from({ length: totalGalleryPages }, (_, i) => i + 1).map((page) => (
                        <button
                          key={page}
                          type="button"
                          className={`theme-page-btn${safeGalleryPage === page ? " active" : ""}`}
                          aria-label={`Theme page ${page}`}
                          aria-current={safeGalleryPage === page ? "page" : undefined}
                          onClick={() => setGalleryPage(page)}
                        >
                          {page}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="theme-page-btn"
                        aria-label="Next theme page"
                        disabled={safeGalleryPage >= totalGalleryPages}
                        onClick={() =>
                          setGalleryPage((p) => Math.min(totalGalleryPages, p + 1))
                        }
                      >
                        <span>Next</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </nav>
                </div>
              </div>
            )}

            {/* TAB 2: AI PROMPT TWEAKING, ASPECT RATIO & BACKGROUNDS */}
            {inspectorTab === "ai" && (
              <div style={{ display: "grid", gap: 16 }}>
                <div>
                  <span className="field-label">Format / Aspect Ratio</span>
                  <div className="form-grid-2" style={{ marginTop: 6 }}>
                    {(Object.keys(FLYER_DIMENSIONS) as FlyerAspectRatio[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        className={`btn btn-sm ${
                          config.aspectRatio === ratio ? "btn-primary" : "btn-secondary"
                        }`}
                        style={{ justifyContent: "center" }}
                        onClick={() => setConfig((p) => ({ ...p, aspectRatio: ratio }))}
                      >
                        {FLYER_DIMENSIONS[ratio].shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  style={{
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 14,
                    display: "grid",
                    gap: 10,
                  }}
                >
                  <label className="field-label" htmlFor="flyer-design-prompt" style={{ margin: 0 }}>
                    Gemini Prompt-to-Design Tweaker
                  </label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      id="flyer-design-prompt"
                      className="field-input"
                      placeholder="e.g., Cyber emerald dark tech vibe, or make it a clean light poster..."
                      value={designPrompt}
                      onChange={(e) => setDesignPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyDesignPrompt();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={tweaking}
                      onClick={() => handleApplyDesignPrompt()}
                    >
                      <Wand2 size={13} />
                      <span>{tweaking ? "Tweaking..." : "Apply"}</span>
                    </button>
                  </div>
                  <div className="toolbar">
                    {QUICK_PROMPTS.map((qp) => (
                      <button
                        key={qp}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: 11.5 }}
                        disabled={tweaking}
                        onClick={() => handleApplyDesignPrompt(qp)}
                      >
                        {qp.slice(0, 38)}…
                      </button>
                    ))}
                  </div>
                  {promptFeedback && (
                    <div style={{ fontSize: 12.5, color: "var(--ok-text)" }}>{promptFeedback}</div>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ justifyContent: "center" }}
                    onClick={handleSaveCurrentAsFavorite}
                  >
                    <Star size={13} />
                    <span>Save current custom look to Favorites &amp; Gallery</span>
                  </button>
                </div>

                <div
                  style={{
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 14,
                    display: "grid",
                    gap: 10,
                  }}
                >
                  <label className="field-label" htmlFor="flyer-bg-prompt" style={{ margin: 0 }}>
                    Gemini AI Background Art (Text-Free Backdrop)
                  </label>
                  <input
                    id="flyer-bg-prompt"
                    className="field-input"
                    value={bgPrompt}
                    onChange={(e) => setBgPrompt(e.target.value)}
                  />
                  <div className="toolbar">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={generatingBg}
                      onClick={handleGenerateAiBackground}
                    >
                      <ImagePlus size={13} />
                      <span>{generatingBg ? "Generating..." : "Generate AI Background"}</span>
                    </button>
                    <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                      <Upload size={13} />
                      <span>Upload BG</span>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: "none" }}
                        onChange={(e) =>
                          handleImageUpload(
                            e.target.files?.[0],
                            "customBackgroundDataUrl",
                            "custom background"
                          )
                        }
                      />
                    </label>
                    {config.customBackgroundDataUrl && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setConfig((p) => ({ ...p, customBackgroundDataUrl: null }))}
                      >
                        <Trash2 size={13} />
                        <span>Clear BG</span>
                      </button>
                    )}
                  </div>
                  {bgStatus && (
                    <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>{bgStatus}</div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <label htmlFor="bg-dim-slider" className="field-label" style={{ margin: 0 }}>
                      Background Dim ({Math.round(config.backgroundDim * 100)}%)
                    </label>
                    <input
                      id="bg-dim-slider"
                      type="range"
                      min={0}
                      max={80}
                      value={Math.round(config.backgroundDim * 100)}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, backgroundDim: Number(e.target.value) / 100 }))
                      }
                      style={{ flex: 1 }}
                    />
                  </div>

                  <div className="toolbar">
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={config.showCodeOverlay}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, showCodeOverlay: e.target.checked }))
                        }
                      />
                      Code Overlay
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={config.showHexMesh}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, showHexMesh: e.target.checked }))
                        }
                      />
                      Hex Mesh
                    </label>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={config.showGrid}
                        onChange={(e) => setConfig((p) => ({ ...p, showGrid: e.target.checked }))}
                      />
                      Graph Grid
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: AUTO-GENERATE RSVP GOOGLE FORM & QR */}
            {inspectorTab === "rsvp" && (
              <div style={{ display: "grid", gap: 14 }}>
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: "var(--radius-md)",
                    background: "var(--bg-inset)",
                    border: "1px solid var(--border-subtle)",
                    display: "grid",
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontWeight: 700,
                        fontSize: 13.5,
                      }}
                    >
                      <QrCode size={15} style={{ color: "var(--cherry)" }} />
                      <span>1-Click Workshop RSVP Google Form</span>
                    </span>
                    <span className="chip chip-ok">tudev-ops@example.com</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                    Pre-builds Full Name, Temple Email (<span className="mono">@temple.edu</span>),
                    Major, Class Standing, Experience Level, and Topics — and auto-syncs the QR.
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={includeFoodQuestion}
                      onChange={(e) => setIncludeFoodQuestion(e.target.checked)}
                    />
                    <span>Include food / dietary question (only when food is confirmed)</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ justifyContent: "center" }}
                    disabled={creatingForm}
                    onClick={handleAutoGenerateRsvpForm}
                    id="auto-generate-rsvp-form-btn"
                  >
                    <Sparkles size={13} />
                    <span>
                      {creatingForm
                        ? "Creating Club Google Form..."
                        : "Auto-Generate Workshop RSVP Form + Sync QR"}
                    </span>
                  </button>

                  {generatedForm && (
                    <div
                      style={{
                        padding: "9px 11px",
                        borderRadius: "var(--radius-sm)",
                        background: "var(--ok-bg)",
                        border: "1px solid var(--ok-border)",
                        fontSize: 12,
                        display: "grid",
                        gap: 6,
                      }}
                    >
                      <div>
                        <strong>Form live &amp; QR synced:</strong> {generatedForm.title}
                      </div>
                      <div className="toolbar">
                        <a
                          href={generatedForm.responderUri}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <span>Public RSVP Form</span>
                          <ExternalLink size={12} />
                        </a>
                        <a
                          href={generatedForm.editUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <span>Edit Form</span>
                          <ExternalLink size={12} />
                        </a>
                        {generatedForm.sheetUrl && (
                          <a
                            href={generatedForm.sheetUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            <FileSpreadsheet size={12} />
                            <span>Responses Sheet</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {formError && (
                    <div
                      style={{
                        padding: "9px 11px",
                        borderRadius: "var(--radius-sm)",
                        background: "var(--warn-bg)",
                        border: "1px solid var(--warn-border)",
                        fontSize: 12,
                        color: "var(--warn-text)",
                      }}
                    >
                      {formError}
                    </div>
                  )}
                </div>

                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={config.showQr}
                    onChange={(e) => setConfig((p) => ({ ...p, showQr: e.target.checked }))}
                  />
                  <span>Show QR code on flyer</span>
                </label>

                <div>
                  <label className="field-label" htmlFor="flyer-rsvp-url">
                    RSVP Google Form / Event URL
                  </label>
                  <input
                    id="flyer-rsvp-url"
                    className="field-input mono"
                    placeholder="https://docs.google.com/forms/d/e/..."
                    value={config.rsvpUrl}
                    onChange={(e) => setConfig((p) => ({ ...p, rsvpUrl: e.target.value }))}
                  />
                </div>

                <div className="form-grid-2">
                  <div>
                    <label className="field-label" htmlFor="flyer-qr-caption">
                      QR Caption
                    </label>
                    <input
                      id="flyer-qr-caption"
                      className="field-input"
                      value={config.qrCaption}
                      onChange={(e) => setConfig((p) => ({ ...p, qrCaption: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="flyer-qr-sub">
                      QR Sub-Caption
                    </label>
                    <input
                      id="flyer-qr-sub"
                      className="field-input"
                      value={config.qrSubCaption}
                      onChange={(e) => setConfig((p) => ({ ...p, qrSubCaption: e.target.value }))}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: WORKSHOP COPY, DETAILS & LOGOS */}
            {inspectorTab === "copy" && (
              <div style={{ display: "grid", gap: 11 }}>
                <div className="form-grid-2">
                  <div>
                    <label className="field-label" htmlFor="flyer-org-header">
                      Header / Partner Lockup
                    </label>
                    <input
                      id="flyer-org-header"
                      className="field-input"
                      value={config.orgHeader}
                      onChange={(e) => setConfig((p) => ({ ...p, orgHeader: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="flyer-topic-badge">
                      Topic Badge
                    </label>
                    <input
                      id="flyer-topic-badge"
                      className="field-input"
                      value={config.topicBadgeText}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, topicBadgeText: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label" htmlFor="flyer-title">
                    Flyer Title (updates Smart Match suggestions live)
                  </label>
                  <input
                    id="flyer-title"
                    className="field-input"
                    value={config.title}
                    onChange={(e) => setConfig((p) => ({ ...p, title: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="field-label" htmlFor="flyer-desc">
                    Short Description
                  </label>
                  <textarea
                    id="flyer-desc"
                    rows={3}
                    className="field-input"
                    value={config.description}
                    onChange={(e) => setConfig((p) => ({ ...p, description: e.target.value }))}
                  />
                </div>

                <div className="form-grid-3">
                  <div>
                    <label className="field-label" htmlFor="flyer-date-label">
                      Date
                    </label>
                    <input
                      id="flyer-date-label"
                      className="field-input"
                      value={config.dateLabel}
                      onChange={(e) => setConfig((p) => ({ ...p, dateLabel: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="flyer-time-label">
                      Time
                    </label>
                    <input
                      id="flyer-time-label"
                      className="field-input"
                      value={config.timeLabel}
                      onChange={(e) => setConfig((p) => ({ ...p, timeLabel: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="flyer-loc-label">
                      Room
                    </label>
                    <input
                      id="flyer-loc-label"
                      className="field-input"
                      value={config.locationLabel}
                      onChange={(e) => setConfig((p) => ({ ...p, locationLabel: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div>
                    <label className="field-label" htmlFor="flyer-banner-text">
                      Optional Bottom Banner (confirmed perks only)
                    </label>
                    <input
                      id="flyer-banner-text"
                      className="field-input"
                      placeholder="Leave blank unless food/sponsor is confirmed"
                      value={config.bottomBannerText}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, bottomBannerText: e.target.value }))
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="flyer-guest-speaker">
                      Guest Speaker (optional)
                    </label>
                    <input
                      id="flyer-guest-speaker"
                      className="field-input"
                      placeholder="Omitted by default"
                      value={config.guestSpeaker}
                      onChange={(e) => setConfig((p) => ({ ...p, guestSpeaker: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="toolbar" style={{ marginTop: 4 }}>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                    <Upload size={13} />
                    <span>
                      {config.partnerLogoDataUrl ? "Replace Partner Logo" : "Upload Partner Logo"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(e) =>
                        handleImageUpload(e.target.files?.[0], "partnerLogoDataUrl", "partner logo")
                      }
                    />
                  </label>
                  {config.partnerLogoDataUrl && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setConfig((p) => ({ ...p, partnerLogoDataUrl: null }))}
                    >
                      Clear Partner Logo
                    </button>
                  )}

                  <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                    <Upload size={13} />
                    <span>
                      {config.topicIconDataUrl ? "Replace Topic Icon" : "Upload Topic Icon"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(e) =>
                        handleImageUpload(e.target.files?.[0], "topicIconDataUrl", "topic icon")
                      }
                    />
                  </label>
                  {config.topicIconDataUrl && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setConfig((p) => ({ ...p, topicIconDataUrl: null }))}
                    >
                      Clear Topic Icon
                    </button>
                  )}
                </div>
              </div>
            )}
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
