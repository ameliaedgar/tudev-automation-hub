import {
  FLYER_DIMENSIONS,
  THEME_PRESETS,
  type FlyerAspectRatio,
  type FlyerThemeId,
} from "./flyer-types.ts";

export const SVG_THEME_DIRECTION: Record<FlyerThemeId, string> = {
  aws_dark_tech:
    "sleek dark obsidian (#09081F) and deep midnight-indigo (#140A29) tech background, glowing soft bokeh orbs, subtle isometric/hexagonal wireframes and circuit paths around the edges, violet/electric-blue and Temple cherry-red (#A41E35) atmospheric corner glows, dark calm center for crisp white foreground text",
  sql_grid_qr:
    "clean minimalist warm off-white (#F6F4EF) architectural graph-paper background with subtle geometric data/circuit line accents and soft Temple cherry (#A41E35) / slate corner geometry, bright uncluttered center for dark text and a QR code",
  tudev_cherry:
    "modern editorial abstract tech background blending Temple University cherry red (#A41E35) into deep charcoal (#181418) with diagonal geometric light ribbons, subtle dot/node constellations, and soft glassmorphism depth",
};

/**
 * Detect whether a Gemini raster image HTTP error indicates free-tier quota
 * exhaustion (e.g., `limit: 0` on `generate_content_free_tier_*` metrics).
 */
export function isFreeTierImageQuotaError(status: number, body: string): boolean {
  if (status !== 429) return false;
  const lower = body.toLowerCase();
  return (
    lower.includes("limit: 0") ||
    lower.includes("free_tier") ||
    lower.includes("exceeded your current quota") ||
    lower.includes("resource_exhausted")
  );
}

/**
 * Build a prompt for free-tier Gemini text/code models (e.g. gemini-3.5-flash-lite)
 * to generate a bespoke, text-free SVG vector artwork backdrop.
 */
export function buildGeminiSvgBackgroundPrompt(input: {
  theme: FlyerThemeId;
  aspectRatio: FlyerAspectRatio;
  title: string;
  userPrompt: string;
}): string {
  const dims = FLYER_DIMENSIONS[input.aspectRatio] ?? FLYER_DIMENSIONS.portrait_4_5;
  const topic = (input.title || "university coding workshop").trim();
  const extra = (input.userPrompt || "").trim();

  return [
    `Output ONLY raw valid standalone SVG markup (no markdown fences, no commentary) with root tag <svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}">.`,
    `Design a high-craft, modern graphic design BACKGROUND ONLY for a university computer science club event about "${topic}".`,
    `Visual style: ${SVG_THEME_DIRECTION[input.theme]}.`,
    extra ? `Additional visual direction from the designer: ${extra}.` : "",
    "COMPOSITION & SAFETY RULES (STRICT):",
    "1. ZERO text, letters, numbers, words, <text>, <tspan>, logos, watermarks, badges, or QR codes.",
    "2. ZERO <script>, <foreignObject>, <image>, <use>, <iframe>, event handlers, or external URLs.",
    "3. Keep the central 60% visually calm and balanced in contrast so foreground typography and a QR code remain 100% readable.",
    "4. Use rich <defs> with multi-stop <linearGradient>, <radialGradient>, and soft <filter><feGaussianBlur/></filter> atmospheric glow layers, plus crisp geometric accents (hexagons, circuit traces, light beams, or abstract waves) concentrated near the borders and corners.",
    "5. Keep the SVG concise (under ~120 elements) and strictly well-formed XML ending with </svg>.",
  ]
    .filter(Boolean)
    .join("\n");
}

function upsertSvgAttr(openTag: string, name: string, value: string): string {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, "i");
  if (re.test(openTag)) {
    return openTag.replace(re, ` ${name}="${value}"`);
  }
  return openTag.replace(/^<svg\b/i, `<svg ${name}="${value}"`);
}

/**
 * Extract and strictly sanitize an SVG string so it is guaranteed text-free,
 * script-free, external-resource-free, and sized to exact canvas pixel bounds
 * (preventing HTML5 canvas tainting when exported to PNG).
 */
export function extractAndSanitizeSvg(
  raw: string,
  width: number,
  height: number
): string | null {
  if (!raw || typeof raw !== "string") return null;

  const stripped = raw
    .trim()
    .replace(/^```(?:svg|xml|html)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const match = stripped.match(/<svg\b[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0];

  // Remove dangerous or text-bearing elements entirely (paired and self-closing)
  const forbiddenPaired = ["script", "foreignObject", "iframe", "text", "tspan", "image", "audio", "video"];
  for (const tag of forbiddenPaired) {
    svg = svg.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi"), "");
    svg = svg.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"), "");
  }

  // Strip inline event handlers (onclick, onload, etc.)
  svg = svg.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // Strip external URLs (http/https/javascript) in href, xlink:href, or CSS url(...)
  svg = svg.replace(/\s(?:xlink:)?href\s*=\s*(?:"(?:https?:|javascript:|\/\/)[^"]*"|'(?:https?:|javascript:|\/\/)[^']*')/gi, "");
  svg = svg.replace(/url\(\s*['"]?(?:https?:|javascript:|\/\/)[^)]*\)/gi, "none");

  // Ensure root <svg> has explicit xmlns, width, height, viewBox
  const openTagMatch = svg.match(/^<svg\b[^>]*>/i);
  if (!openTagMatch) return null;

  let openTag = openTagMatch[0];
  openTag = upsertSvgAttr(openTag, "xmlns", "http://www.w3.org/2000/svg");
  openTag = upsertSvgAttr(openTag, "width", String(width));
  openTag = upsertSvgAttr(openTag, "height", String(height));
  openTag = upsertSvgAttr(openTag, "viewBox", `0 0 ${width} ${height}`);
  svg = openTag + svg.slice(openTagMatch[0].length);

  // Verify at least one real vector drawing primitive exists
  if (!/<(?:rect|circle|ellipse|path|polygon|polyline|line)\b/i.test(svg)) {
    return null;
  }

  return svg;
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickPromptAccents(prompt: string, theme: FlyerThemeId): {
  primary: string;
  secondary: string;
  highlight: string;
} {
  const p = prompt.toLowerCase();
  const preset = THEME_PRESETS[theme].palette;
  if (/(emerald|green|linux|terminal|matrix|bash)/i.test(p)) {
    return { primary: "#10B981", secondary: "#0EA5E9", highlight: "#34D399" };
  }
  if (/(cyan|blue|cloud|aws|docker|kubernetes|ocean)/i.test(p)) {
    return { primary: "#38BDF8", secondary: "#6366F1", highlight: "#A41E35" };
  }
  if (/(gold|amber|sunset|orange|rust|warm)/i.test(p)) {
    return { primary: "#F59E0B", secondary: "#A41E35", highlight: "#F97316" };
  }
  if (/(pink|magenta|neon|synth|cyber|purple|violet)/i.test(p)) {
    return { primary: "#C084FC", secondary: "#EC4899", highlight: "#38BDF8" };
  }
  return {
    primary: preset.glowPrimary,
    secondary: preset.glowSecondary,
    highlight: preset.accent,
  };
}

/**
 * Deterministic prompt-reactive procedural SVG backdrop used only if both
 * Gemini raster image models and Gemini free-tier text models are unavailable.
 */
export function buildProceduralSvgBackground(
  theme: FlyerThemeId,
  aspectRatio: FlyerAspectRatio,
  prompt: string
): string {
  const { width: w, height: h } = FLYER_DIMENSIONS[aspectRatio] ?? FLYER_DIMENSIONS.portrait_4_5;
  const preset = THEME_PRESETS[theme].palette;
  const accents = pickPromptAccents(prompt, theme);
  const seed = hashSeed(`${theme}:${aspectRatio}:${prompt}`);
  const isLight = theme === "sql_grid_qr";

  const orb1X = Math.round(w * (0.14 + ((seed % 19) / 100)));
  const orb1Y = Math.round(h * (0.16 + (((seed >> 3) % 17) / 100)));
  const orb2X = Math.round(w * (0.76 + (((seed >> 5) % 16) / 100)));
  const orb2Y = Math.round(h * (0.72 + (((seed >> 7) % 18) / 100)));
  const orb3X = Math.round(w * (0.82 - (((seed >> 9) % 14) / 100)));
  const orb3Y = Math.round(h * (0.18 + (((seed >> 11) % 15) / 100)));

  const lineStroke = isLight ? "rgba(164,30,53,0.16)" : "rgba(255,255,255,0.12)";
  const nodeOpacity = isLight ? "0.28" : "0.45";
  const glowOpacity = isLight ? "0.18" : "0.42";

  const hexPoints = (cx: number, cy: number, r: number) => {
    const pts: string[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      pts.push(`${Math.round(cx + r * Math.cos(a))},${Math.round(cy + r * Math.sin(a))}`);
    }
    return pts.join(" ");
  };

  const r = Math.round(Math.min(w, h) * 0.055);
  const hexes = [
    [w * 0.88, h * 0.14],
    [w * 0.94, h * 0.24],
    [w * 0.81, h * 0.22],
    [w * 0.1, h * 0.84],
    [w * 0.17, h * 0.91],
  ]
    .map(
      ([cx, cy], idx) =>
        `<polygon points="${hexPoints(cx, cy, r)}" fill="${idx % 2 === 0 ? accents.primary : "none"}" fill-opacity="${isLight ? "0.06" : "0.08"}" stroke="${lineStroke}" stroke-width="2"/>`
    )
    .join("\n    ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${preset.bgStart}"/>
      <stop offset="100%" stop-color="${preset.bgEnd}"/>
    </linearGradient>
    <radialGradient id="orb1" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accents.primary}" stop-opacity="${glowOpacity}"/>
      <stop offset="100%" stop-color="${accents.primary}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orb2" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accents.secondary}" stop-opacity="${glowOpacity}"/>
      <stop offset="100%" stop-color="${accents.secondary}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="orb3" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${accents.highlight}" stop-opacity="${isLight ? "0.14" : "0.28"}"/>
      <stop offset="100%" stop-color="${accents.highlight}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ribbon" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${accents.primary}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${accents.highlight}" stop-opacity="${isLight ? "0.22" : "0.35"}"/>
      <stop offset="100%" stop-color="${accents.secondary}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#bgGrad)"/>
  <circle cx="${orb1X}" cy="${orb1Y}" r="${Math.round(w * 0.52)}" fill="url(#orb1)"/>
  <circle cx="${orb2X}" cy="${orb2Y}" r="${Math.round(w * 0.56)}" fill="url(#orb2)"/>
  <circle cx="${orb3X}" cy="${orb3Y}" r="${Math.round(w * 0.36)}" fill="url(#orb3)"/>
  <g stroke="url(#ribbon)" stroke-width="2.5" fill="none">
    <path d="M -40 ${Math.round(h * 0.24)} C ${Math.round(w * 0.28)} ${Math.round(h * 0.14)}, ${Math.round(w * 0.68)} ${Math.round(h * 0.32)}, ${w + 40} ${Math.round(h * 0.18)}"/>
    <path d="M -40 ${Math.round(h * 0.82)} C ${Math.round(w * 0.34)} ${Math.round(h * 0.92)}, ${Math.round(w * 0.66)} ${Math.round(h * 0.72)}, ${w + 40} ${Math.round(h * 0.86)}"/>
  </g>
  <g>
    ${hexes}
  </g>
  <g fill="${accents.highlight}" fill-opacity="${nodeOpacity}">
    <circle cx="${Math.round(w * 0.14)}" cy="${Math.round(h * 0.18)}" r="5"/>
    <circle cx="${Math.round(w * 0.86)}" cy="${Math.round(h * 0.14)}" r="6"/>
    <circle cx="${Math.round(w * 0.9)}" cy="${Math.round(h * 0.84)}" r="5"/>
    <circle cx="${Math.round(w * 0.12)}" cy="${Math.round(h * 0.86)}" r="4"/>
  </g>
</svg>`;
}
