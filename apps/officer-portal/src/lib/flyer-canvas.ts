import QRCode from "qrcode";
import type { AnnouncementFormInput } from "./announcements";
import {
  announcementInputToFlyerConfig,
  FLYER_DIMENSIONS,
  flyerStorageKey,
  type FlyerConfig,
} from "./flyer-types";

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const trial = `${current} ${words[i]}`;
    if (ctx.measureText(trial).width <= maxWidth) {
      current = trial;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) break;
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/**
 * Draw the official TUDev cherry-red hexagon `</>` mark seen on club flyers.
 */
function drawTUDevHexLogo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fillHex = "#9E1B32",
  textHex = "#FFFFFF"
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const vx = cx + radius * Math.cos(angle);
    const vy = cy + radius * Math.sin(angle);
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fillStyle = fillHex;
  ctx.fill();
  ctx.lineWidth = Math.max(2, radius * 0.04);
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.stroke();

  ctx.fillStyle = textHex;
  ctx.font = `700 ${Math.round(radius * 0.72)}px "Roboto Mono", ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("</>", cx, cy + 2);
  ctx.restore();
}

function drawHexagonOutline(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  strokeStyle: string,
  fillStyle?: string,
  lineWidth = 2
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function drawAwsHexMesh(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const r = Math.round(Math.min(width, height) * 0.045);
  const dx = r * Math.sqrt(3);
  const dy = r * 1.5;
  const startX = width - r * 5.2;
  const startY = -r * 0.2;

  const cells: Array<[number, number, boolean]> = [
    [0, 0, false],
    [1, 0, true],
    [2, 0, false],
    [3, 0, false],
    [0.5, 1, false],
    [1.5, 1, false],
    [2.5, 1, true],
    [1, 2, false],
    [2, 2, false],
    [2.5, 3, false],
  ];

  for (const [col, row, filled] of cells) {
    const cx = startX + col * dx;
    const cy = startY + row * dy;
    drawHexagonOutline(
      ctx,
      cx,
      cy,
      r * 0.94,
      "rgba(255,255,255,0.28)",
      filled ? "rgba(255,255,255,0.08)" : undefined,
      1.8
    );
  }

  // Subtle decorative `x` matrix on right edge (matching AWS flyer)
  ctx.save();
  ctx.fillStyle = "rgba(255,255,255,0.34)";
  ctx.font = `600 ${Math.round(r * 0.42)}px Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const gx0 = width - r * 3.4;
  const gy0 = Math.round(height * 0.62);
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    for (let cIdx = 0; cIdx < 3; cIdx++) {
      ctx.fillText("×", gx0 + cIdx * (r * 1.15), gy0 + rIdx * (r * 0.95));
    }
  }
  ctx.restore();
}

function drawBlurredCodeBackdrop(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const codeLines = [
    "import { createServer } from '@tudev/core';",
    "export async function handleRequest(req, res) {",
    "  const payload = await req.json();",
    "  const verified = validateSchema(payload);",
    "  if (!verified.ok) return res.status(400);",
    "  const result = await deployService({",
    "    region: 'us-east-1',",
    "    campus: 'temple-serc',",
    "    runtime: 'node22',",
    "  });",
    "  return res.json({ status: 'live', url: result.url });",
    "}",
    "SELECT student_id, workshop, attended FROM tudev_rsvp",
    "WHERE semester = 'Spring2027' ORDER BY created_at DESC;",
    "const cluster = new CloudStack(app, 'TUDevWorkshop');",
    "cluster.addRoute('/api/events', { auth: 'temple-sso' });",
    "console.log('Deployment live -> https://tudev.org/events');",
  ];

  ctx.save();
  ctx.globalAlpha = 0.22;
  const fontSize = Math.max(14, Math.round(width * 0.017));
  ctx.font = `500 ${fontSize}px "Roboto Mono", ui-monospace, monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const lineH = Math.round(fontSize * 1.75);

  let y = Math.round(height * 0.14);
  let idx = 0;
  while (y < height - 60) {
    const line = codeLines[idx % codeLines.length];
    ctx.fillStyle = "rgba(148,163,184,0.65)";
    ctx.fillText(String(idx + 38).padStart(2, "0"), 18, y);

    ctx.fillStyle =
      idx % 4 === 0
        ? "#38BDF8"
        : idx % 4 === 1
          ? "#A78BFA"
          : idx % 4 === 2
            ? "#34D399"
            : "#F472B6";
    ctx.fillText(line, 56, y);
    y += lineH;
    idx++;
  }
  ctx.restore();
}

function drawGraphGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stroke: string,
  step: number
) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const imgRatio = img.width / img.height;
  const canvasRatio = w / h;
  let drawW = w;
  let drawH = h;
  let dx = 0;
  let dy = 0;
  if (imgRatio > canvasRatio) {
    drawW = h * imgRatio;
    dx = (w - drawW) / 2;
  } else {
    drawH = w / imgRatio;
    dy = (h - drawH) / 2;
  }
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

async function generateQrCanvas(url: string, size: number, darkColor = "#0F172A"): Promise<HTMLCanvasElement | null> {
  const target = (url || "https://tudev.org/events").trim();
  if (typeof document === "undefined") return null;
  const qrCanvas = document.createElement("canvas");
  try {
    await QRCode.toCanvas(qrCanvas, target, {
      width: size,
      margin: 1,
      errorCorrectionLevel: "H",
      color: {
        dark: darkColor,
        light: "#FFFFFF",
      },
    });
    return qrCanvas;
  } catch {
    return null;
  }
}

function drawQrCard(
  ctx: CanvasRenderingContext2D,
  qrCanvas: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  caption?: string,
  radius = 18
) {
  ctx.save();
  const pad = Math.round(size * 0.065);
  const labelH = caption ? Math.round(size * 0.14) : 0;
  const cardW = size + pad * 2;
  const cardH = size + pad * 2 + labelH;

  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, x, y, cardW, cardH, radius);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.drawImage(qrCanvas, x + pad, y + pad, size, size);

  if (caption) {
    ctx.fillStyle = "#1E293B";
    ctx.font = `800 ${Math.max(13, Math.round(size * 0.078))}px Roboto, Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(caption, x + cardW / 2, y + pad + size + labelH / 2 + 1);
  }
  ctx.restore();
}

function drawTopicBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  accentHex: string,
  darkMode: boolean
): number {
  const label = text.trim().toUpperCase();
  if (!label) return 0;
  ctx.save();
  const fontSize = 26;
  ctx.font = `800 ${fontSize}px Roboto, Inter, sans-serif`;
  const textW = ctx.measureText(label).width;
  const pillW = Math.max(118, textW + 46);
  const pillH = 58;

  drawRoundedRect(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.fillStyle = darkMode ? "#FFFFFF" : "rgba(158, 27, 50, 0.1)";
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.fillStyle = darkMode ? "#1E293B" : "#9E1B32";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + pillW / 2, y + pillH / 2 + 1);
  ctx.restore();
  return pillW;
}

/**
 * Render Theme 1: AWS Dark Tech / Cyber
 * Inspired by ACM-W x TUDev AWS Technical Workshop flyer.
 */
async function renderAwsDarkTech(
  ctx: CanvasRenderingContext2D,
  config: FlyerConfig,
  width: number,
  height: number,
  bgImg: HTMLImageElement | null,
  partnerImg: HTMLImageElement | null,
  topicImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
) {
  const isBanner = config.aspectRatio === "banner_16_9";
  const isStory = config.aspectRatio === "story_9_16";
  const p = config.palette;

  // Base gradient or AI custom background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, p.bgStart);
  grad.addColorStop(1, p.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  if (bgImg) {
    drawImageCover(ctx, bgImg, width, height);
    ctx.fillStyle = `rgba(8, 8, 24, ${config.backgroundDim})`;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Ambient glowing orbs
    const g1 = ctx.createRadialGradient(width * 0.18, height * 0.12, 20, width * 0.18, height * 0.12, width * 0.55);
    g1.addColorStop(0, `${p.glowSecondary}66`);
    g1.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, width, height);

    const g2 = ctx.createRadialGradient(width * 0.85, height * 0.25, 20, width * 0.85, height * 0.25, width * 0.6);
    g2.addColorStop(0, `${p.glowPrimary}88`);
    g2.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, width, height);

    const g3 = ctx.createRadialGradient(width * 0.22, height * 0.88, 20, width * 0.22, height * 0.88, width * 0.55);
    g3.addColorStop(0, `${p.glowSecondary}55`);
    g3.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g3;
    ctx.fillRect(0, 0, width, height);
  }

  if (config.showCodeOverlay) {
    drawBlurredCodeBackdrop(ctx, width, height);
  }
  if (config.showGrid) {
    drawGraphGrid(ctx, width, height, "rgba(255,255,255,0.06)", 54);
  }
  if (config.showHexMesh) {
    drawAwsHexMesh(ctx, width, height);
  }

  const m = isBanner ? 58 : 74;
  const topY = isStory ? 120 : isBanner ? 52 : 76;

  // Top Header Bar: [Partner Logo] + [TUDev Cherry Hex </>] + ORG HEADER
  let cursorX = m;
  if (partnerImg) {
    const logoH = isBanner ? 56 : 74;
    const logoW = Math.min(130, Math.round((partnerImg.width / partnerImg.height) * logoH));
    ctx.drawImage(partnerImg, cursorX, topY, logoW, logoH);
    cursorX += logoW + 22;
  }

  const hexR = isBanner ? 30 : 42;
  drawTUDevHexLogo(ctx, cursorX + hexR, topY + hexR, hexR, "#A41E35", "#FFFFFF");
  cursorX += hexR * 2 + 24;

  ctx.fillStyle = p.textPrimary;
  ctx.font = `600 ${isBanner ? 26 : 36}px Roboto, Inter, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText((config.orgHeader || "TUDEV").toUpperCase(), cursorX, topY + hexR);

  // Main Headline
  const titleTop = isStory ? 340 : isBanner ? 170 : 255;
  const titleFontSize = isBanner ? 58 : isStory ? 92 : 84;
  const titleMaxW = isBanner ? width * 0.58 : width - m * 2 - 40;
  ctx.fillStyle = p.textPrimary;
  ctx.font = `900 ${titleFontSize}px Impact, "Arial Black", Roboto, sans-serif`;
  ctx.textBaseline = "top";
  const titleLines = wrapCanvasText(ctx, config.title || "TUDev Workshop", titleMaxW, 3);
  let y = titleTop;
  const titleLineH = Math.round(titleFontSize * 1.14);
  for (const line of titleLines) {
    ctx.fillText(line, m, y);
    y += titleLineH;
  }

  // Topic Badge / Uploaded Tech Icon next to or just under last title line
  const lastTitleLineW = titleLines.length
    ? ctx.measureText(titleLines[titleLines.length - 1]).width
    : 0;
  const badgeInlineX = m + lastTitleLineW + 26;
  const badgeInlineY = y - titleLineH + Math.round(titleLineH * 0.14);
  const canPlaceInline = !isBanner && badgeInlineX + 160 < width - m;

  if (topicImg) {
    const iconH = isBanner ? 62 : 84;
    const iconW = Math.min(180, Math.round((topicImg.width / topicImg.height) * iconH));
    if (canPlaceInline) {
      ctx.drawImage(topicImg, badgeInlineX, badgeInlineY, iconW, iconH);
    } else {
      ctx.drawImage(topicImg, m, y + 10, iconW, iconH);
      y += iconH + 18;
    }
  } else if (config.topicBadgeText.trim()) {
    if (canPlaceInline) {
      drawTopicBadge(ctx, config.topicBadgeText, badgeInlineX, badgeInlineY + 8, p.accent, true);
    } else {
      drawTopicBadge(ctx, config.topicBadgeText, m, y + 10, p.accent, true);
      y += 76;
    }
  }

  // Description blurb
  const descTop = y + (isBanner ? 18 : 34);
  const descFontSize = isBanner ? 24 : isStory ? 34 : 33;
  const descMaxW = isBanner ? width * 0.57 : width - m * 2 - (config.aspectRatio === "square_1_1" ? 290 : 120);
  ctx.fillStyle = p.textMuted;
  ctx.font = `400 ${descFontSize}px Roboto, Inter, sans-serif`;
  const descLines = wrapCanvasText(ctx, config.description, descMaxW, isBanner ? 3 : 5);
  let dy = descTop;
  for (const line of descLines) {
    ctx.fillText(line, m, dy);
    dy += Math.round(descFontSize * 1.42);
  }

  if (config.guestSpeaker.trim()) {
    dy += 8;
    ctx.fillStyle = p.accent;
    ctx.font = `700 ${isBanner ? 20 : 25}px Roboto, Inter, sans-serif`;
    ctx.fillText(`Guest Speaker: ${config.guestSpeaker.trim()}`, m, dy);
  }

  // Bottom Banner (only when explicitly populated, e.g. confirmed perks)
  const bannerH = config.bottomBannerText.trim() ? (isBanner ? 52 : 74) : 0;
  const bottomSafeY = height - bannerH - (isBanner ? 36 : isStory ? 110 : 64);

  // QR Code bottom-right
  const qrSize = isBanner ? 205 : isStory ? 290 : config.aspectRatio === "square_1_1" ? 230 : 270;
  const qrPad = Math.round(qrSize * 0.065);
  const qrTotalW = qrSize + qrPad * 2;
  const qrTotalH = qrSize + qrPad * 2 + (config.qrCaption ? Math.round(qrSize * 0.14) : 0);
  if (config.showQr && qrCanvas) {
    const qrX = width - m - qrTotalW;
    const qrY = isBanner ? Math.round((height - bannerH - qrTotalH) / 2) : bottomSafeY - qrTotalH;
    drawQrCard(ctx, qrCanvas, qrX, qrY, qrSize, config.qrCaption || "SCAN TO RSVP", 18);
  }

  // Gradient-bordered Date / Room / Time Pill (bottom-left — signature AWS flyer element!)
  const pillW = isBanner
    ? Math.min(620, width - m * 2 - (config.showQr ? qrTotalW + 40 : 0))
    : Math.min(545, width - m * 2 - (config.showQr ? qrTotalW + 30 : 0));
  const pillH = isBanner ? 114 : 158;
  const pillX = m;
  const pillY = bottomSafeY - pillH - (isBanner ? 0 : 22);

  ctx.save();
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 42);
  ctx.fillStyle = "rgba(10, 10, 28, 0.72)";
  ctx.fill();
  const borderGrad = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY + pillH);
  borderGrad.addColorStop(0, p.pillBorderStart);
  borderGrad.addColorStop(1, p.pillBorderEnd);
  ctx.lineWidth = 4;
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${isBanner ? 24 : 32}px Roboto, Inter, sans-serif`;
  ctx.fillText(config.dateLabel || "Date TBD", pillX + pillW / 2, pillY + pillH * 0.34);

  ctx.font = `500 ${isBanner ? 22 : 29}px Roboto, Inter, sans-serif`;
  ctx.fillStyle = "rgba(241,245,249,0.95)";
  const locTime = `${config.locationLabel || "SERC"}  |  ${config.timeLabel || "Time TBD"}`;
  ctx.fillText(locTime, pillX + pillW / 2, pillY + pillH * 0.68, pillW - 36);
  ctx.restore();

  if (bannerH > 0) {
    ctx.fillStyle = "#A41E35";
    ctx.fillRect(0, height - bannerH, width, bannerH);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${isBanner ? 22 : 28}px Roboto, Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(config.bottomBannerText.trim().toUpperCase(), width / 2, height - bannerH / 2 + 1);
  }
}

/**
 * Render Theme 2: SQL Graph Paper / QR-First
 * Inspired by TUDev x TUDSC SQL Workshop flyer.
 */
async function renderSqlGridQr(
  ctx: CanvasRenderingContext2D,
  config: FlyerConfig,
  width: number,
  height: number,
  bgImg: HTMLImageElement | null,
  partnerImg: HTMLImageElement | null,
  topicImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
) {
  const isBanner = config.aspectRatio === "banner_16_9";
  const isStory = config.aspectRatio === "story_9_16";
  const p = config.palette;

  ctx.fillStyle = p.bgStart;
  ctx.fillRect(0, 0, width, height);

  if (bgImg) {
    drawImageCover(ctx, bgImg, width, height);
    ctx.fillStyle = `rgba(246, 244, 239, ${Math.max(0.75, 1 - config.backgroundDim)})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (config.showGrid) {
    drawGraphGrid(ctx, width, height, "rgba(148, 138, 122, 0.22)", 42);
  }

  const bannerH = config.bottomBannerText.trim() ? (isBanner ? 64 : 112) : 0;

  if (isBanner) {
    // Clean horizontal 2-column Graph Paper layout for 1200x630
    const m = 56;
    drawTUDevHexLogo(ctx, m + 42, 86, 42, p.accent, "#FFFFFF");
    ctx.fillStyle = p.textPrimary;
    ctx.font = `700 34px Roboto, Inter, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText((config.orgHeader || "TUDEV").toUpperCase(), m + 104, 86);

    ctx.font = `800 54px Roboto, Inter, sans-serif`;
    ctx.textBaseline = "top";
    const tLines = wrapCanvasText(ctx, config.title.toUpperCase(), 690, 2);
    let ty = 158;
    for (const l of tLines) {
      ctx.fillText(l, m, ty);
      ty += 64;
    }

    // Pill bar
    const pillY = Math.max(ty + 24, 330);
    drawRoundedRect(ctx, m, pillY, 680, 74, 14);
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = p.accent;
    ctx.stroke();

    ctx.fillStyle = p.textPrimary;
    ctx.font = `700 25px Roboto, Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `${config.dateLabel.toUpperCase()}   |   ${config.timeLabel.toUpperCase()}`,
      m + 340,
      pillY + 37,
      650
    );

    ctx.textAlign = "left";
    ctx.font = `600 30px Roboto, Inter, sans-serif`;
    ctx.fillText((config.locationLabel || "SERC").toUpperCase(), m, pillY + 114);

    if (config.showQr && qrCanvas) {
      drawQrCard(ctx, qrCanvas, width - m - 310, 92, 260, config.qrCaption || "SCAN TO RSVP", 14);
    }
  } else {
    // Classic vertical QR-First Graph Paper poster (4:5, 1:1, 9:16)
    const m = 72;
    ctx.fillStyle = p.textPrimary;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    const headerY = isStory ? 110 : 54;
    ctx.font = `600 ${isStory ? 66 : 60}px Roboto, Inter, sans-serif`;
    ctx.fillText((config.orgHeader || "TUDEV").toUpperCase(), width / 2, headerY, width - m * 2);

    ctx.font = `700 ${isStory ? 68 : 62}px Roboto, Inter, sans-serif`;
    const titleLines = wrapCanvasText(ctx, (config.title || "WORKSHOP").toUpperCase(), width - m * 2, 2);
    let y = headerY + (isStory ? 96 : 86);
    for (const l of titleLines) {
      ctx.fillText(l, width / 2, y);
      y += isStory ? 82 : 74;
    }

    // Icon strip: TUDev cherry hexagon left, topic icon center, partner logo/badge right
    const iconRowY = y + (isStory ? 44 : 18);
    drawTUDevHexLogo(ctx, m + 70, iconRowY + 42, 66, p.accent, "#FFFFFF");

    if (topicImg) {
      const th = 84;
      const tw = Math.min(180, Math.round((topicImg.width / topicImg.height) * th));
      ctx.drawImage(topicImg, width / 2 - tw / 2, iconRowY, tw, th);
    } else if (config.topicBadgeText.trim()) {
      ctx.save();
      ctx.font = `800 34px Roboto, Inter, sans-serif`;
      const tw = ctx.measureText(config.topicBadgeText.toUpperCase()).width + 54;
      drawRoundedRect(ctx, width / 2 - tw / 2, iconRowY + 12, tw, 64, 16);
      ctx.fillStyle = "rgba(158, 27, 50, 0.08)";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = p.accent;
      ctx.stroke();
      ctx.fillStyle = p.textPrimary;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(config.topicBadgeText.toUpperCase(), width / 2, iconRowY + 44);
      ctx.restore();
    }

    if (partnerImg) {
      const ph = 84;
      const pw = Math.min(170, Math.round((partnerImg.width / partnerImg.height) * ph));
      ctx.drawImage(partnerImg, width - m - pw - 10, iconRowY, pw, ph);
    } else if (config.partnerName.trim()) {
      ctx.save();
      drawRoundedRect(ctx, width - m - 165, iconRowY + 12, 160, 64, 32);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = p.accent;
      ctx.stroke();
      ctx.fillStyle = p.textPrimary;
      ctx.font = `700 22px Roboto, Inter, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(config.partnerName.toUpperCase(), width - m - 85, iconRowY + 44, 140);
      ctx.restore();
    }

    // Centerpiece QR code
    const qrSize =
      config.aspectRatio === "square_1_1"
        ? 330
        : isStory
          ? 520
          : 440;
    const qrTop = iconRowY + (isStory ? 135 : 108);
    if (config.showQr && qrCanvas) {
      const pad = 22;
      const cardW = qrSize + pad * 2;
      drawRoundedRect(ctx, width / 2 - cardW / 2, qrTop, cardW, cardW, 14);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.drawImage(qrCanvas, width / 2 - qrSize / 2, qrTop + pad, qrSize, qrSize);
    }

    // SCAN TO RSVP + subcaption
    const captionY = qrTop + (config.showQr ? qrSize + 58 : 40);
    ctx.fillStyle = p.textPrimary;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `800 ${isStory ? 46 : 38}px Roboto, Inter, sans-serif`;
    ctx.fillText((config.qrCaption || "SCAN TO RSVP").toUpperCase(), width / 2, captionY);

    let afterCaptionY = captionY + (isStory ? 60 : 48);
    if (config.qrSubCaption.trim()) {
      ctx.fillStyle = p.textMuted;
      ctx.font = `500 ${isStory ? 30 : 26}px Roboto, Inter, sans-serif`;
      ctx.fillText(config.qrSubCaption.trim().toUpperCase(), width / 2, afterCaptionY);
      afterCaptionY += isStory ? 54 : 42;
    }

    // Bordered Date | Time Pill (exact SQL workshop motif!)
    const pillW = width - m * 2;
    const pillH = isStory ? 96 : 84;
    const pillY = afterCaptionY + 14;
    drawRoundedRect(ctx, m, pillY, pillW, pillH, 16);
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = p.accent;
    ctx.stroke();

    ctx.fillStyle = p.textPrimary;
    ctx.font = `700 ${isStory ? 34 : 31}px Roboto, Inter, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.fillText(
      `${config.dateLabel.toUpperCase()}   |   ${config.timeLabel.toUpperCase()}`,
      width / 2,
      pillY + pillH / 2 + 1,
      pillW - 36
    );

    // SERC Room line below
    ctx.fillStyle = p.textPrimary;
    ctx.font = `600 ${isStory ? 44 : 38}px Roboto, Inter, sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillText((config.locationLabel || "SERC").toUpperCase(), width / 2, pillY + pillH + 22);
  }

  // Optional Bottom Cherry Banner
  if (bannerH > 0) {
    ctx.fillStyle = p.accent;
    ctx.fillRect(0, height - bannerH, width, bannerH);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${isBanner ? 26 : 34}px Roboto, Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      config.bottomBannerText.trim().toUpperCase(),
      width / 2,
      height - bannerH / 2 + 1,
      width - 80
    );
  }
}

/**
 * Render Theme 3: TUDev Cherry Editorial (upgraded with cherry hexagon </> + real QR code)
 */
async function renderTUDevCherry(
  ctx: CanvasRenderingContext2D,
  config: FlyerConfig,
  width: number,
  height: number,
  bgImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement | null
) {
  const isBanner = config.aspectRatio === "banner_16_9";
  const isStory = config.aspectRatio === "story_9_16";
  const p = config.palette;

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, p.bgStart);
  grad.addColorStop(1, p.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  if (bgImg) {
    drawImageCover(ctx, bgImg, width, height);
    ctx.fillStyle = `rgba(24, 14, 18, ${Math.max(0.45, config.backgroundDim)})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (config.showGrid) {
    drawGraphGrid(ctx, width, height, "rgba(255,255,255,0.06)", 54);
  }

  const m = isBanner ? 52 : 72;
  const topY = isStory ? 110 : isBanner ? 44 : 64;

  // Header brand
  const hexR = isBanner ? 28 : 34;
  drawTUDevHexLogo(ctx, m + hexR, topY + hexR, hexR, "#FFFFFF", "#A41E35");
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.font = `800 ${isBanner ? 26 : 30}px Roboto, Inter, sans-serif`;
  ctx.fillText("TUDev", m + hexR * 2 + 18, topY + 6);
  ctx.fillStyle = "rgba(240,224,228,0.86)";
  ctx.font = `500 ${isBanner ? 15 : 18}px Roboto, Inter, sans-serif`;
  ctx.fillText("TEMPLE UNIVERSITY", m + hexR * 2 + 18, topY + (isBanner ? 34 : 40));

  // Topic pill top-right
  const badge = (config.topicBadgeText || "WORKSHOP").toUpperCase();
  ctx.font = `700 ${isBanner ? 17 : 20}px Roboto, Inter, sans-serif`;
  const pillW = ctx.measureText(badge).width + 44;
  drawRoundedRect(ctx, width - m - pillW, topY + 10, pillW, 44, 22);
  ctx.fillStyle = "rgba(18,18,22,0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.4)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "middle";
  ctx.fillText(badge, width - m - pillW + 22, topY + 33);

  // Title & description
  ctx.textBaseline = "top";
  ctx.fillStyle = "#FFFFFF";
  const titleFont = isBanner ? 48 : isStory ? 72 : 64;
  ctx.font = `900 ${titleFont}px Roboto, Inter, sans-serif`;
  const titleMaxW = isBanner ? width * 0.56 : width - m * 2;
  const titleLines = wrapCanvasText(ctx, config.title || "TUDev Workshop", titleMaxW, 3);
  let y = isStory ? 290 : isBanner ? 148 : 206;
  for (const l of titleLines) {
    ctx.fillText(l, m, y);
    y += Math.round(titleFont * 1.18);
  }

  ctx.fillStyle = "rgba(244,236,238,0.92)";
  const descFont = isBanner ? 21 : 28;
  ctx.font = `400 ${descFont}px Roboto, Inter, sans-serif`;
  const descLines = wrapCanvasText(ctx, config.description, titleMaxW, isBanner ? 3 : 4);
  y += 12;
  for (const l of descLines) {
    ctx.fillText(l, m, y);
    y += Math.round(descFont * 1.4);
  }

  // Frosted Info Card + Integrated QR Code
  const bannerH = config.bottomBannerText.trim() ? 66 : 0;
  if (isBanner) {
    const cardX = Math.round(width * 0.62);
    const cardW = width - m - cardX;
    const cardY = 128;
    const cardH = height - cardY - bannerH - 54;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
    ctx.fillStyle = "rgba(18,18,22,0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.2)";
    ctx.lineWidth = 2;
    ctx.stroke();

    let cy = cardY + 34;
    const rows: Array<[string, string]> = [
      ["WHEN", `${config.dateLabel} • ${config.timeLabel}`],
      ["WHERE", config.locationLabel],
    ];
    if (config.guestSpeaker.trim()) rows.push(["GUEST SPEAKER", config.guestSpeaker.trim()]);
    for (const [k, v] of rows) {
      ctx.fillStyle = "#E09EA8";
      ctx.font = "700 15px Roboto, sans-serif";
      ctx.fillText(k, cardX + 26, cy);
      cy += 24;
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "600 20px Roboto, sans-serif";
      for (const vl of wrapCanvasText(ctx, v, cardW - 52, 2)) {
        ctx.fillText(vl, cardX + 26, cy);
        cy += 26;
      }
      cy += 10;
    }
    if (config.showQr && qrCanvas) {
      drawQrCard(ctx, qrCanvas, cardX + cardW - 160, cardY + cardH - 165, 132, undefined, 12);
    }
  } else {
    const cardTop = Math.max(y + 34, isStory ? 900 : 590);
    const cardH = height - bannerH - 96 - cardTop;
    drawRoundedRect(ctx, m, cardTop, width - m * 2, cardH, 24);
    ctx.fillStyle = "rgba(18,18,22,0.9)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.2)";
    ctx.lineWidth = 2;
    ctx.stroke();

    drawRoundedRect(ctx, m, cardTop + 22, 8, cardH - 44, 4);
    ctx.fillStyle = "#A41E35";
    ctx.fill();

    const qrSize = config.showQr ? Math.min(220, Math.max(165, cardH - 95)) : 0;
    const qrReserved = config.showQr ? qrSize + 64 : 0;
    const textMaxW = width - m * 2 - 70 - qrReserved;

    const rows: Array<[string, string]> = [
      ["WHEN", `${config.dateLabel} | ${config.timeLabel}`],
      ["WHERE", config.locationLabel || "SERC Classroom/Lab"],
    ];
    if (config.partnerName.trim()) rows.push(["CO-HOSTED WITH", config.partnerName.trim()]);
    if (config.guestSpeaker.trim()) rows.push(["GUEST SPEAKER", config.guestSpeaker.trim()]);

    let cy = cardTop + 42;
    for (const [k, v] of rows) {
      if (cy > cardTop + cardH - 40) break;
      ctx.fillStyle = "#E09EA8";
      ctx.font = "700 18px Roboto, Inter, sans-serif";
      ctx.fillText(k, m + 36, cy);
      cy += 28;
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "600 26px Roboto, Inter, sans-serif";
      for (const vl of wrapCanvasText(ctx, v, textMaxW, 2)) {
        ctx.fillText(vl, m + 36, cy);
        cy += 34;
      }
      cy += 16;
    }

    if (config.showQr && qrCanvas) {
      const qrX = width - m - qrSize - 44;
      const qrY = cardTop + Math.round((cardH - (qrSize + 48)) / 2);
      drawQrCard(ctx, qrCanvas, qrX, qrY, qrSize, config.qrCaption || "SCAN TO RSVP", 14);
    }
  }

  // Footer or bottom banner
  if (bannerH > 0) {
    ctx.fillStyle = "#A41E35";
    ctx.fillRect(0, height - bannerH, width, bannerH);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "800 26px Roboto, Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(config.bottomBannerText.trim().toUpperCase(), width / 2, height - bannerH / 2 + 1);
  } else {
    ctx.fillStyle = "rgba(220,212,215,0.88)";
    ctx.font = `500 ${isBanner ? 18 : 21}px Roboto, Inter, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("tudev.org/events  •  IG @tu.dev  •  Open to all Temple majors", m, height - 42);
  }
}

/**
 * Primary async Flyer Studio renderer supporting all 3 themes, 4 aspect ratios,
 * real scannable QR codes, optional AI background images, and partner/topic logos.
 */
export async function renderFlyerDataUrl(config: FlyerConfig): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const dims = FLYER_DIMENSIONS[config.aspectRatio] ?? FLYER_DIMENSIONS.portrait_4_5;
  const canvas = document.createElement("canvas");
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const [bgImg, partnerImg, topicImg, qrCanvas] = await Promise.all([
    config.customBackgroundDataUrl ? loadImage(config.customBackgroundDataUrl) : Promise.resolve(null),
    config.partnerLogoDataUrl ? loadImage(config.partnerLogoDataUrl) : Promise.resolve(null),
    config.topicIconDataUrl ? loadImage(config.topicIconDataUrl) : Promise.resolve(null),
    config.showQr
      ? generateQrCanvas(
          config.rsvpUrl,
          config.theme === "sql_grid_qr" ? 520 : 320,
          config.theme === "aws_dark_tech" ? "#0B123A" : "#111827"
        )
      : Promise.resolve(null),
  ]);

  if (config.theme === "sql_grid_qr") {
    await renderSqlGridQr(ctx, config, dims.width, dims.height, bgImg, partnerImg, topicImg, qrCanvas);
  } else if (config.theme === "tudev_cherry") {
    await renderTUDevCherry(ctx, config, dims.width, dims.height, bgImg, qrCanvas);
  } else {
    await renderAwsDarkTech(ctx, config, dims.width, dims.height, bgImg, partnerImg, topicImg, qrCanvas);
  }

  return canvas.toDataURL("image/png");
}

/**
 * Load any saved Flyer Studio config for an event from localStorage so
 * `/announcements` automatically renders your custom-designed flyer.
 */
export function loadSavedFlyerConfig(eventId: string): FlyerConfig | null {
  if (typeof window === "undefined" || !eventId) return null;
  try {
    const raw = window.localStorage.getItem(flyerStorageKey(eventId));
    if (!raw) return null;
    return JSON.parse(raw) as FlyerConfig;
  } catch {
    return null;
  }
}

export function saveFlyerConfig(config: FlyerConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(flyerStorageKey(config.eventId), JSON.stringify(config));
  } catch {
    // ignore quota errors when large custom backgrounds are attached
  }
}

/**
 * Render the Instagram feed flyer for `/announcements` (uses saved Flyer Studio design if present,
 * otherwise defaults to the AWS Dark Tech 4:5 portrait theme with real QR code).
 */
export async function renderInstagramFlyerDataUrl(
  form: AnnouncementFormInput
): Promise<string | null> {
  const saved = loadSavedFlyerConfig(form.eventId);
  const cfg: FlyerConfig = saved
    ? {
        ...saved,
        title: form.title || saved.title,
        rsvpUrl: form.rsvpUrl || saved.rsvpUrl,
        locationLabel: form.location || saved.locationLabel,
      }
    : announcementInputToFlyerConfig(form, "portrait_4_5", "aws_dark_tech");
  return renderFlyerDataUrl(cfg);
}

/**
 * Render the 1200x630 Discord & Website CMS banner for `/announcements`
 * (inherits theme, palette, AI background, and QR code from saved Flyer Studio config).
 */
export async function renderBannerFlyerDataUrl(
  form: AnnouncementFormInput
): Promise<string | null> {
  const saved = loadSavedFlyerConfig(form.eventId);
  const cfg: FlyerConfig = saved
    ? {
        ...saved,
        aspectRatio: "banner_16_9",
        title: form.title || saved.title,
        rsvpUrl: form.rsvpUrl || saved.rsvpUrl,
        locationLabel: form.location || saved.locationLabel,
      }
    : announcementInputToFlyerConfig(form, "banner_16_9", "aws_dark_tech");
  return renderFlyerDataUrl(cfg);
}
