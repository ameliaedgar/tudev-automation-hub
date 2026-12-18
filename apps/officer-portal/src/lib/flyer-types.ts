import {
  cleanEventTitle,
  formatLongDate,
  formatReadableDateTime,
  formatReadableTimeRange,
  resolvePublicSpeaker,
  type AnnouncementFormInput,
} from "./announcements.ts";
import type { ClubEvent } from "./types.ts";

export type FlyerThemeId = "aws_dark_tech" | "sql_grid_qr" | "tudev_cherry";

export type FlyerAspectRatio = "portrait_4_5" | "square_1_1" | "story_9_16" | "banner_16_9";

export interface FlyerPalette {
  bgStart: string;
  bgEnd: string;
  glowPrimary: string;
  glowSecondary: string;
  accent: string;
  textPrimary: string;
  textMuted: string;
  pillBorderStart: string;
  pillBorderEnd: string;
}

export interface FlyerConfig {
  eventId: string;
  theme: FlyerThemeId;
  aspectRatio: FlyerAspectRatio;
  orgHeader: string;
  title: string;
  description: string;
  dateLabel: string;
  timeLabel: string;
  locationLabel: string;
  rsvpUrl: string;
  showQr: boolean;
  qrCaption: string;
  qrSubCaption: string;
  topicBadgeText: string;
  partnerName: string;
  guestSpeaker: string;
  bottomBannerText: string;
  palette: FlyerPalette;
  showCodeOverlay: boolean;
  showHexMesh: boolean;
  showGrid: boolean;
  backgroundDim: number;
  customBackgroundDataUrl: string | null;
  partnerLogoDataUrl: string | null;
  topicIconDataUrl: string | null;
}

export const FLYER_DIMENSIONS: Record<
  FlyerAspectRatio,
  { width: number; height: number; label: string; shortLabel: string }
> = {
  portrait_4_5: {
    width: 1080,
    height: 1350,
    label: "4:5 Instagram Portrait (1080×1350)",
    shortLabel: "4:5 IG Portrait",
  },
  square_1_1: {
    width: 1080,
    height: 1080,
    label: "1:1 Instagram Square (1080×1080)",
    shortLabel: "1:1 Square",
  },
  story_9_16: {
    width: 1080,
    height: 1920,
    label: "9:16 Instagram Story (1080×1920)",
    shortLabel: "9:16 Story",
  },
  banner_16_9: {
    width: 1200,
    height: 630,
    label: "1200×630 Discord & Web Banner",
    shortLabel: "1200×630 Banner",
  },
};

export const THEME_PRESETS: Record<
  FlyerThemeId,
  {
    name: string;
    tagline: string;
    palette: FlyerPalette;
    showCodeOverlay: boolean;
    showHexMesh: boolean;
    showGrid: boolean;
    backgroundDim: number;
  }
> = {
  aws_dark_tech: {
    name: "AWS Dark Tech / Cyber",
    tagline: "Dark code backdrop, hex mesh, gradient pill, corner QR",
    palette: {
      bgStart: "#09081F",
      bgEnd: "#140A29",
      glowPrimary: "#4F46E5",
      glowSecondary: "#A41E35",
      accent: "#F59E0B",
      textPrimary: "#FFFFFF",
      textMuted: "#E2E8F0",
      pillBorderStart: "#38BDF8",
      pillBorderEnd: "#C084FC",
    },
    showCodeOverlay: true,
    showHexMesh: true,
    showGrid: false,
    backgroundDim: 0.48,
  },
  sql_grid_qr: {
    name: "SQL Graph Paper / QR-First",
    tagline: "Clean grid background, large centered RSVP QR, cherry pill",
    palette: {
      bgStart: "#F6F4EF",
      bgEnd: "#EFECE4",
      glowPrimary: "#A41E35",
      glowSecondary: "#621220",
      accent: "#A41E35",
      textPrimary: "#9E1B32",
      textMuted: "#475569",
      pillBorderStart: "#9E1B32",
      pillBorderEnd: "#9E1B32",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.12,
  },
  tudev_cherry: {
    name: "TUDev Cherry Editorial",
    tagline: "Signature Temple Cherry gradient, frosted info card + QR",
    palette: {
      bgStart: "#A41E35",
      bgEnd: "#181418",
      glowPrimary: "#621220",
      glowSecondary: "#A41E35",
      accent: "#E09EA8",
      textPrimary: "#FFFFFF",
      textMuted: "#F1E9EC",
      pillBorderStart: "#FFFFFF",
      pillBorderEnd: "#E09EA8",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.42,
  },
};

export type FlyerGalleryCategory = "dark" | "light" | "editorial";

export interface FlyerGalleryTheme {
  id: string;
  name: string;
  category: FlyerGalleryCategory;
  tagline: string;
  baseTheme: FlyerThemeId;
  palette: FlyerPalette;
  showCodeOverlay: boolean;
  showHexMesh: boolean;
  showGrid: boolean;
  backgroundDim: number;
  isCustom?: boolean;
}

export const FLYER_FAVORITES_STORAGE_KEY = "tudev-flyer-favorite-themes:v1";
export const FLYER_CUSTOM_THEMES_STORAGE_KEY = "tudev-flyer-custom-themes:v1";
export const FLYER_GALLERY_PAGE_SIZE = 8;

export const DEFAULT_FAVORITE_THEME_IDS: string[] = [
  "cherry_editorial",
  "obsidian_terminal",
  "graph_qr_first",
];

/** Curated visual theme gallery for Flyer Studio; officers star favorites to populate quick presets. */
export const FLYER_THEME_GALLERY: FlyerGalleryTheme[] = [
  {
    id: "cherry_editorial",
    name: "TUDev Cherry Editorial",
    category: "editorial",
    tagline: "Flagship Temple Cherry gradient, frosted info card + QR",
    baseTheme: "tudev_cherry",
    palette: { ...THEME_PRESETS.tudev_cherry.palette },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.42,
  },
  {
    id: "obsidian_terminal",
    name: "Obsidian Dark Tech",
    category: "dark",
    tagline: "Dark IDE code backdrop, hex mesh, luminous pill, corner QR",
    baseTheme: "aws_dark_tech",
    palette: { ...THEME_PRESETS.aws_dark_tech.palette },
    showCodeOverlay: true,
    showHexMesh: true,
    showGrid: false,
    backgroundDim: 0.48,
  },
  {
    id: "graph_qr_first",
    name: "Graph Paper QR-First",
    category: "light",
    tagline: "Warm architectural grid, large centered RSVP QR, cherry pill",
    baseTheme: "sql_grid_qr",
    palette: { ...THEME_PRESETS.sql_grid_qr.palette },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.12,
  },
  {
    id: "midnight_blueprint",
    name: "Midnight Blueprint",
    category: "dark",
    tagline: "Deep navy engineering canvas with crisp sky-blue callouts",
    baseTheme: "aws_dark_tech",
    palette: {
      bgStart: "#071426",
      bgEnd: "#0D223D",
      glowPrimary: "#0EA5E9",
      glowSecondary: "#6366F1",
      accent: "#38BDF8",
      textPrimary: "#F8FAFC",
      textMuted: "#BAE6FD",
      pillBorderStart: "#38BDF8",
      pillBorderEnd: "#818CF8",
    },
    showCodeOverlay: true,
    showHexMesh: true,
    showGrid: true,
    backgroundDim: 0.44,
  },
  {
    id: "emerald_cli",
    name: "Emerald CLI / Security",
    category: "dark",
    tagline: "Sharp charcoal terminal aesthetic with emerald accents",
    baseTheme: "aws_dark_tech",
    palette: {
      bgStart: "#061510",
      bgEnd: "#0D241C",
      glowPrimary: "#10B981",
      glowSecondary: "#0EA5E9",
      accent: "#34D399",
      textPrimary: "#F0FDF4",
      textMuted: "#A7F3D0",
      pillBorderStart: "#10B981",
      pillBorderEnd: "#38BDF8",
    },
    showCodeOverlay: true,
    showHexMesh: false,
    showGrid: false,
    backgroundDim: 0.46,
  },
  {
    id: "swiss_minimal",
    name: "Swiss Minimal Poster",
    category: "light",
    tagline: "Crisp off-white editorial grid with bold charcoal & cherry ink",
    baseTheme: "sql_grid_qr",
    palette: {
      bgStart: "#FBFAF7",
      bgEnd: "#F3EFE8",
      glowPrimary: "#A41E35",
      glowSecondary: "#181615",
      accent: "#A41E35",
      textPrimary: "#181615",
      textMuted: "#4A4540",
      pillBorderStart: "#181615",
      pillBorderEnd: "#A41E35",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: false,
    backgroundDim: 0.08,
  },
  {
    id: "warm_collab",
    name: "Warm Studio Collab",
    category: "editorial",
    tagline: "Welcoming sandstone & cherry poster tailored for club collabs",
    baseTheme: "sql_grid_qr",
    palette: {
      bgStart: "#F6ECE2",
      bgEnd: "#F8E5E8",
      glowPrimary: "#A41E35",
      glowSecondary: "#B45309",
      accent: "#A41E35",
      textPrimary: "#231417",
      textMuted: "#5C4A4D",
      pillBorderStart: "#A41E35",
      pillBorderEnd: "#D97706",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.1,
  },
  {
    id: "amber_study",
    name: "Amber Flame Workshop",
    category: "editorial",
    tagline: "Warm charcoal & amber-cherry glow for hands-on build nights",
    baseTheme: "tudev_cherry",
    palette: {
      bgStart: "#2A1215",
      bgEnd: "#171110",
      glowPrimary: "#D97706",
      glowSecondary: "#A41E35",
      accent: "#FBBF24",
      textPrimary: "#FFFFFF",
      textMuted: "#FDE68A",
      pillBorderStart: "#F59E0B",
      pillBorderEnd: "#F43F5E",
    },
    showCodeOverlay: false,
    showHexMesh: true,
    showGrid: false,
    backgroundDim: 0.44,
  },
  {
    id: "neon_cyber_violet",
    name: "Neon Cyber Violet",
    category: "dark",
    tagline: "Deep ultraviolet synth glow with electric magenta & cyan pills",
    baseTheme: "aws_dark_tech",
    palette: {
      bgStart: "#120724",
      bgEnd: "#1E0B3B",
      glowPrimary: "#A855F7",
      glowSecondary: "#EC4899",
      accent: "#E879F9",
      textPrimary: "#FAF5FF",
      textMuted: "#E9D5FF",
      pillBorderStart: "#C084FC",
      pillBorderEnd: "#F472B6",
    },
    showCodeOverlay: true,
    showHexMesh: true,
    showGrid: false,
    backgroundDim: 0.45,
  },
  {
    id: "carbon_slate_mono",
    name: "Carbon Slate Mono",
    category: "dark",
    tagline: "Matte charcoal & silver minimal dark poster with cherry spark",
    baseTheme: "tudev_cherry",
    palette: {
      bgStart: "#18181B",
      bgEnd: "#09090B",
      glowPrimary: "#52525B",
      glowSecondary: "#A41E35",
      accent: "#F43F5E",
      textPrimary: "#FAFAFA",
      textMuted: "#D4D4D8",
      pillBorderStart: "#E4E4E7",
      pillBorderEnd: "#F43F5E",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.4,
  },
  {
    id: "aurora_teal_dark",
    name: "Aurora AI & Data",
    category: "dark",
    tagline: "Deep oceanic dark backdrop with glowing teal & cyan highlights",
    baseTheme: "aws_dark_tech",
    palette: {
      bgStart: "#04161D",
      bgEnd: "#0B2936",
      glowPrimary: "#14B8A6",
      glowSecondary: "#38BDF8",
      accent: "#2DD4BF",
      textPrimary: "#F0FDFA",
      textMuted: "#99F6E4",
      pillBorderStart: "#2DD4BF",
      pillBorderEnd: "#38BDF8",
    },
    showCodeOverlay: true,
    showHexMesh: true,
    showGrid: false,
    backgroundDim: 0.46,
  },
  {
    id: "chalkboard_classic",
    name: "Chalkboard Lecture",
    category: "dark",
    tagline: "Classroom slate dark canvas with crisp chalk-cream typography",
    baseTheme: "tudev_cherry",
    palette: {
      bgStart: "#1B2420",
      bgEnd: "#111715",
      glowPrimary: "#3B5249",
      glowSecondary: "#A41E35",
      accent: "#FDE68A",
      textPrimary: "#F8FAFC",
      textMuted: "#CBD5E1",
      pillBorderStart: "#FDE68A",
      pillBorderEnd: "#94A3B8",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.36,
  },
  {
    id: "blueprint_ivory",
    name: "Ivory Blueprint",
    category: "light",
    tagline: "Architectural ivory paper with cobalt engineering grid + QR",
    baseTheme: "sql_grid_qr",
    palette: {
      bgStart: "#F8FAFC",
      bgEnd: "#EFF6FF",
      glowPrimary: "#1D4ED8",
      glowSecondary: "#0EA5E9",
      accent: "#1D4ED8",
      textPrimary: "#0F172A",
      textMuted: "#475569",
      pillBorderStart: "#1D4ED8",
      pillBorderEnd: "#0284C7",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.1,
  },
  {
    id: "mint_studio_light",
    name: "Mint Studio Light",
    category: "light",
    tagline: "Airy mint-tinted light canvas with forest emerald QR focus",
    baseTheme: "sql_grid_qr",
    palette: {
      bgStart: "#F3FAF7",
      bgEnd: "#ECFDF5",
      glowPrimary: "#047857",
      glowSecondary: "#0D9488",
      accent: "#047857",
      textPrimary: "#064E3B",
      textMuted: "#334155",
      pillBorderStart: "#047857",
      pillBorderEnd: "#0D9488",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.1,
  },
  {
    id: "crimson_noir",
    name: "Crimson Spotlight",
    category: "editorial",
    tagline: "Dramatic noir obsidian fading into bold Temple cherry red",
    baseTheme: "tudev_cherry",
    palette: {
      bgStart: "#621220",
      bgEnd: "#0E0A0C",
      glowPrimary: "#A41E35",
      glowSecondary: "#BE123C",
      accent: "#FDA4AF",
      textPrimary: "#FFFFFF",
      textMuted: "#FFE4E6",
      pillBorderStart: "#FDA4AF",
      pillBorderEnd: "#A41E35",
    },
    showCodeOverlay: false,
    showHexMesh: true,
    showGrid: false,
    backgroundDim: 0.44,
  },
  {
    id: "sunset_hackathon",
    name: "Sunset Hack Night",
    category: "editorial",
    tagline: "Vibrant cherry-coral to warm amber poster for buildathons",
    baseTheme: "tudev_cherry",
    palette: {
      bgStart: "#9F1239",
      bgEnd: "#3B1219",
      glowPrimary: "#F97316",
      glowSecondary: "#F43F5E",
      accent: "#FDBA74",
      textPrimary: "#FFFFFF",
      textMuted: "#FFEDD5",
      pillBorderStart: "#FDBA74",
      pillBorderEnd: "#FB7185",
    },
    showCodeOverlay: false,
    showHexMesh: false,
    showGrid: true,
    backgroundDim: 0.4,
  },
];

export interface WorkshopThemeSuggestion {
  themeId: string;
  badge: string;
  reason: string;
}

/** Suggests a visual gallery theme based on a workshop's title, description, type, and partner. */
export function suggestThemeForWorkshop(input: {
  title?: string;
  description?: string;
  eventType?: string;
  complexity?: string;
  partnerName?: string;
}): WorkshopThemeSuggestion {
  const hay = `${input.title || ""} ${input.description || ""} ${input.partnerName || ""}`.toLowerCase();
  if (
    input.eventType === "Club Collab" ||
    input.complexity === "Complex (Food/Large)" ||
    hay.includes("collab") ||
    hay.includes("acm") ||
    hay.includes("partner")
  ) {
    return {
      themeId: "warm_collab",
      badge: "COLLAB",
      reason: "Matched partner collab / larger community event → Warm Studio Collab.",
    };
  }
  if (
    hay.includes("linux") ||
    hay.includes("cli") ||
    hay.includes("security") ||
    hay.includes("cyber") ||
    hay.includes("terminal") ||
    hay.includes("shell")
  ) {
    return {
      themeId: "emerald_cli",
      badge: "LINUX / CLI",
      reason: "Matched CLI / security keywords → Emerald CLI dark terminal style.",
    };
  }
  if (
    hay.includes("cloud") ||
    hay.includes("aws") ||
    hay.includes("docker") ||
    hay.includes("api") ||
    hay.includes("kubernetes") ||
    hay.includes("system")
  ) {
    return {
      themeId: "midnight_blueprint",
      badge: inferTopicBadge(input.title || "CLOUD"),
      reason: "Matched cloud / systems keywords → Midnight Blueprint engineering grid.",
    };
  }
  if (
    hay.includes("sql") ||
    hay.includes("data") ||
    hay.includes("database") ||
    hay.includes("python") ||
    hay.includes("ml") ||
    hay.includes("ai")
  ) {
    return {
      themeId: "graph_qr_first",
      badge: inferTopicBadge(input.title || "DATA"),
      reason: "Matched data / analytics topic → Graph Paper QR-First layout.",
    };
  }
  if (hay.includes("resume") || hay.includes("career") || hay.includes("interview") || hay.includes("portfolio")) {
    return {
      themeId: "swiss_minimal",
      badge: "CAREER",
      reason: "Matched career / portfolio topic → Swiss Minimal Poster for clean clarity.",
    };
  }
  if (hay.includes("hangout") || hay.includes("project") || hay.includes("build") || hay.includes("jam")) {
    return {
      themeId: "amber_study",
      badge: "BUILD NIGHT",
      reason: "Matched hands-on build / study session → Amber Flame Workshop theme.",
    };
  }
  return {
    themeId: "cherry_editorial",
    badge: hay.includes("kickoff") ? "KICKOFF" : inferTopicBadge(input.title || ""),
    reason: "Matched flagship TUDev workshop → Official TUDev Cherry Editorial.",
  };
}

export function flyerStorageKey(eventId: string): string {
  return `tudev-flyer-config:${(eventId || "default").trim().toUpperCase()}`;
}

export function inferTopicBadge(title: string): string {
  const upper = title.toUpperCase();
  const known = [
    "AWS",
    "SQL",
    "PYTHON",
    "REACT",
    "NEXT.JS",
    "GIT",
    "DOCKER",
    "LINUX",
    "AI",
    "ML",
    "REST API",
    "API",
    "TYPESCRIPT",
    "RUST",
    "GO",
    "CLOUD",
    "CYBER",
  ];
  for (const token of known) {
    if (upper.includes(token)) return token;
  }
  return "WORKSHOP";
}

export function applyThemePreset(config: FlyerConfig, theme: FlyerThemeId): FlyerConfig {
  const preset = THEME_PRESETS[theme];
  return {
    ...config,
    theme,
    palette: { ...preset.palette },
    showCodeOverlay: preset.showCodeOverlay,
    showHexMesh: preset.showHexMesh,
    showGrid: preset.showGrid,
    backgroundDim: preset.backgroundDim,
  };
}

export function applyGalleryTheme(config: FlyerConfig, galleryTheme: FlyerGalleryTheme): FlyerConfig {
  return {
    ...config,
    theme: galleryTheme.baseTheme,
    palette: { ...galleryTheme.palette },
    showCodeOverlay: galleryTheme.showCodeOverlay,
    showHexMesh: galleryTheme.showHexMesh,
    showGrid: galleryTheme.showGrid,
    backgroundDim: galleryTheme.backgroundDim,
  };
}

export function clubEventToFlyerConfig(
  ev: ClubEvent,
  theme: FlyerThemeId = "aws_dark_tech"
): FlyerConfig {
  const preset = THEME_PRESETS[theme];
  const title = cleanEventTitle(ev.title);
  const isCollab = ev.type === "Club Collab";
  const partnerName = isCollab ? "ACM-W" : "";
  const orgHeader = partnerName ? `${partnerName.toUpperCase()} X TUDEV` : "TUDEV";
  const dateLabel = ev.date ? formatLongDate(ev.date) : "Date TBD";
  const timeLabel = formatReadableTimeRange(ev.startTime, ev.endTime);
  const locationLabel = ev.confirmedRoom || ev.preferredRoom || "SERC Classroom/Lab";
  const description =
    ev.notes && ev.notes.trim().length >= 30
      ? ev.notes.trim()
      : `Build practical, real-world skills through a hands-on ${title} session. Open to all Temple majors and experience levels.`;

  return {
    eventId: ev.id,
    theme,
    aspectRatio: "portrait_4_5",
    orgHeader,
    title,
    description,
    dateLabel,
    timeLabel,
    locationLabel,
    rsvpUrl: "https://tudev.org/events",
    showQr: true,
    qrCaption: "SCAN TO RSVP",
    qrSubCaption: "(MUST USE TEMPLE EMAIL)",
    topicBadgeText: inferTopicBadge(title),
    partnerName,
    guestSpeaker: resolvePublicSpeaker(ev.leadPresenter),
    bottomBannerText: "",
    palette: { ...preset.palette },
    showCodeOverlay: preset.showCodeOverlay,
    showHexMesh: preset.showHexMesh,
    showGrid: preset.showGrid,
    backgroundDim: preset.backgroundDim,
    customBackgroundDataUrl: null,
    partnerLogoDataUrl: null,
    topicIconDataUrl: null,
  };
}

export function announcementInputToFlyerConfig(
  form: AnnouncementFormInput,
  aspectRatio: FlyerAspectRatio = "portrait_4_5",
  theme: FlyerThemeId = "aws_dark_tech"
): FlyerConfig {
  const preset = THEME_PRESETS[theme];
  const partnerName = (form.partnerOrg || "").trim();
  const orgHeader = partnerName ? `${partnerName.toUpperCase()} X TUDEV` : "TUDEV";
  const dateLabel = form.date
    ? formatLongDate(form.date)
    : formatReadableDateTime(form.date, form.startTime, form.endTime);

  return {
    eventId: form.eventId || "EVT-01",
    theme,
    aspectRatio,
    orgHeader,
    title: form.title || "TUDev Workshop",
    description: form.description || form.subtitle || "Hands-on TUDev session in SERC.",
    dateLabel,
    timeLabel: formatReadableTimeRange(form.startTime, form.endTime),
    locationLabel: form.location || "SERC Classroom/Lab",
    rsvpUrl: form.rsvpUrl || "https://tudev.org/events",
    showQr: true,
    qrCaption: "SCAN TO RSVP",
    qrSubCaption: "(MUST USE TEMPLE EMAIL)",
    topicBadgeText: inferTopicBadge(form.title || ""),
    partnerName,
    guestSpeaker: resolvePublicSpeaker(form.speaker),
    bottomBannerText: "",
    palette: { ...preset.palette },
    showCodeOverlay: preset.showCodeOverlay,
    showHexMesh: preset.showHexMesh,
    showGrid: preset.showGrid,
    backgroundDim: preset.backgroundDim,
    customBackgroundDataUrl: null,
    partnerLogoDataUrl: null,
    topicIconDataUrl: null,
  };
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function safeHex(candidate: unknown, fallback: string): string {
  if (typeof candidate === "string" && HEX_COLOR_RE.test(candidate.trim())) {
    return candidate.trim();
  }
  return fallback;
}

export type FlyerPatch = Omit<Partial<FlyerConfig>, "palette"> & {
  palette?: Partial<FlyerPalette>;
};

/**
 * Safely merge an AI-suggested partial flyer update onto an existing FlyerConfig,
 * validating hex colors, theme IDs, aspect ratios, and bounds.
 */
export function mergeFlyerPatch(base: FlyerConfig, patch: FlyerPatch): FlyerConfig {
  let working = { ...base };
  const validThemes: FlyerThemeId[] = ["aws_dark_tech", "sql_grid_qr", "tudev_cherry"];
  const validRatios: FlyerAspectRatio[] = [
    "portrait_4_5",
    "square_1_1",
    "story_9_16",
    "banner_16_9",
  ];

  if (patch.theme && validThemes.includes(patch.theme) && patch.theme !== base.theme) {
    working = applyThemePreset(working, patch.theme);
  }
  if (patch.aspectRatio && validRatios.includes(patch.aspectRatio)) {
    working.aspectRatio = patch.aspectRatio;
  }

  const nextPalette: FlyerPalette = {
    bgStart: safeHex(patch.palette?.bgStart, working.palette.bgStart),
    bgEnd: safeHex(patch.palette?.bgEnd, working.palette.bgEnd),
    glowPrimary: safeHex(patch.palette?.glowPrimary, working.palette.glowPrimary),
    glowSecondary: safeHex(patch.palette?.glowSecondary, working.palette.glowSecondary),
    accent: safeHex(patch.palette?.accent, working.palette.accent),
    textPrimary: safeHex(patch.palette?.textPrimary, working.palette.textPrimary),
    textMuted: safeHex(patch.palette?.textMuted, working.palette.textMuted),
    pillBorderStart: safeHex(patch.palette?.pillBorderStart, working.palette.pillBorderStart),
    pillBorderEnd: safeHex(patch.palette?.pillBorderEnd, working.palette.pillBorderEnd),
  };

  return {
    ...working,
    orgHeader: typeof patch.orgHeader === "string" && patch.orgHeader.trim() ? patch.orgHeader.trim() : working.orgHeader,
    title: typeof patch.title === "string" && patch.title.trim() ? patch.title.trim() : working.title,
    description:
      typeof patch.description === "string" && patch.description.trim()
        ? patch.description.trim()
        : working.description,
    dateLabel:
      typeof patch.dateLabel === "string" && patch.dateLabel.trim()
        ? patch.dateLabel.trim()
        : working.dateLabel,
    timeLabel:
      typeof patch.timeLabel === "string" && patch.timeLabel.trim()
        ? patch.timeLabel.trim()
        : working.timeLabel,
    locationLabel:
      typeof patch.locationLabel === "string" && patch.locationLabel.trim()
        ? patch.locationLabel.trim()
        : working.locationLabel,
    rsvpUrl:
      typeof patch.rsvpUrl === "string" && patch.rsvpUrl.trim()
        ? patch.rsvpUrl.trim()
        : working.rsvpUrl,
    showQr: typeof patch.showQr === "boolean" ? patch.showQr : working.showQr,
    qrCaption: typeof patch.qrCaption === "string" ? patch.qrCaption.trim() : working.qrCaption,
    qrSubCaption:
      typeof patch.qrSubCaption === "string" ? patch.qrSubCaption.trim() : working.qrSubCaption,
    topicBadgeText:
      typeof patch.topicBadgeText === "string"
        ? patch.topicBadgeText.trim().slice(0, 24)
        : working.topicBadgeText,
    partnerName:
      typeof patch.partnerName === "string" ? patch.partnerName.trim() : working.partnerName,
    guestSpeaker:
      typeof patch.guestSpeaker === "string"
        ? resolvePublicSpeaker(patch.guestSpeaker)
        : working.guestSpeaker,
    bottomBannerText:
      typeof patch.bottomBannerText === "string"
        ? patch.bottomBannerText.trim()
        : working.bottomBannerText,
    showCodeOverlay:
      typeof patch.showCodeOverlay === "boolean" ? patch.showCodeOverlay : working.showCodeOverlay,
    showHexMesh: typeof patch.showHexMesh === "boolean" ? patch.showHexMesh : working.showHexMesh,
    showGrid: typeof patch.showGrid === "boolean" ? patch.showGrid : working.showGrid,
    backgroundDim:
      typeof patch.backgroundDim === "number" && !Number.isNaN(patch.backgroundDim)
        ? Math.max(0, Math.min(0.85, patch.backgroundDim))
        : working.backgroundDim,
    palette: nextPalette,
  };
}
