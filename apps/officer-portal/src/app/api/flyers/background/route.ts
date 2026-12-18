import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import {
  buildGeminiSvgBackgroundPrompt,
  buildProceduralSvgBackground,
  extractAndSanitizeSvg,
  isFreeTierImageQuotaError,
  SVG_THEME_DIRECTION,
  svgToDataUrl,
} from "@/lib/flyer-svg-bg";
import {
  FLYER_DIMENSIONS,
  type FlyerAspectRatio,
  type FlyerThemeId,
} from "@/lib/flyer-types";

export const maxDuration = 60;

const ASPECT_DESCRIPTION: Record<FlyerAspectRatio, string> = {
  portrait_4_5: "vertical 4:5 portrait poster",
  square_1_1: "1:1 square social graphic",
  story_9_16: "tall 9:16 vertical mobile story",
  banner_16_9: "wide 16:9 horizontal banner",
};

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      prompt?: string;
      theme?: FlyerThemeId;
      aspectRatio?: FlyerAspectRatio;
      title?: string;
    };

    const theme: FlyerThemeId = body.theme || "aws_dark_tech";
    const aspect: FlyerAspectRatio = body.aspectRatio || "portrait_4_5";
    const dims = FLYER_DIMENSIONS[aspect] ?? FLYER_DIMENSIONS.portrait_4_5;
    const userPrompt = (body.prompt || "").trim();
    const topicHint = (body.title || "university coding workshop").trim();

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      const svg = buildProceduralSvgBackground(theme, aspect, userPrompt || topicHint);
      return NextResponse.json({
        ok: true,
        mode: "svg-procedural",
        model: "procedural-vector",
        dataUrl: svgToDataUrl(svg),
        notice:
          "GEMINI_API_KEY is not configured; generated a custom procedural vector backdrop locally.",
      });
    }

    const fullRasterPrompt = [
      `Create a high-resolution, modern graphic design BACKGROUND ONLY for a ${ASPECT_DESCRIPTION[aspect]} university computer science club event about "${topicHint}".`,
      `Visual style: ${SVG_THEME_DIRECTION[theme]}.`,
      userPrompt ? `Additional visual direction: ${userPrompt}.` : "",
      "CRITICAL CONSTRAINTS: Do NOT include ANY text, words, letters, numbers, logos, watermarks, badges, or QR codes anywhere in the image. Keep the center visually calm and uncluttered so foreground typography and a QR code overlay remain 100% readable.",
    ]
      .filter(Boolean)
      .join(" ");

    const forceSvgOnly = process.env.GEMINI_IMAGE_MODE?.trim().toLowerCase() === "svg";
    let hitFreeTierImageLimit = false;
    let lastError = "Gemini image generation did not return an image.";

    // 1. Try native Gemini raster image models first (automatically activates if billing/paid tier is enabled)
    if (!forceSvgOnly) {
      const preferred = process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-2.5-flash-image";
      const rasterModels = Array.from(
        new Set([
          preferred,
          "gemini-2.5-flash-image",
          "gemini-3.1-flash-image",
          "gemini-3.1-flash-lite-image",
        ])
      );

      for (const model of rasterModels) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: fullRasterPrompt }] }],
                generationConfig: {
                  responseModalities: ["IMAGE", "TEXT"],
                },
              }),
            }
          );

          if (!res.ok) {
            const errText = await res.text();
            lastError = `Model ${model} HTTP ${res.status}: ${errText.slice(0, 180)}`;
            if (isFreeTierImageQuotaError(res.status, errText)) {
              hitFreeTierImageLimit = true;
              // Google AI Studio free tier sets limit: 0 across all *-image models;
              // skip redundant 429s and immediately use free-tier Gemini SVG artwork.
              break;
            }
            continue;
          }

          const json = (await res.json()) as {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  inlineData?: { mimeType?: string; mime_type?: string; data?: string };
                  inline_data?: { mimeType?: string; mime_type?: string; data?: string };
                }>;
              };
            }>;
          };

          const parts = json.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            const inline = part.inlineData ?? part.inline_data;
            if (inline?.data) {
              const mime = inline.mimeType || inline.mime_type || "image/png";
              return NextResponse.json({
                ok: true,
                mode: "raster",
                model,
                dataUrl: `data:${mime};base64,${inline.data}`,
              });
            }
          }
          lastError = `Model ${model} returned text without an image payload.`;
        } catch (err) {
          lastError = err instanceof Error ? err.message : "Image request failed";
        }
      }
    }

    // 2. Automatic Free-Tier Fallback: generate bespoke text-free SVG vector artwork via active Gemini Flash-Lite models
    const preferredTextModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
    const textModels = Array.from(
      new Set([preferredTextModel, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"])
    );
    const svgPrompt = buildGeminiSvgBackgroundPrompt({
      theme,
      aspectRatio: aspect,
      title: topicHint,
      userPrompt,
    });

    for (const model of textModels) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: svgPrompt }] }],
              generationConfig: {
                temperature: 0.75,
                maxOutputTokens: 4096,
              },
            }),
          }
        );

        if (!res.ok) {
          lastError = `SVG model ${model} HTTP ${res.status}: ${(await res.text()).slice(0, 180)}`;
          continue;
        }

        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("\n")
          .trim();

        if (!rawText) continue;
        const cleanSvg = extractAndSanitizeSvg(rawText, dims.width, dims.height);
        if (!cleanSvg) {
          lastError = `Model ${model} returned invalid SVG markup.`;
          continue;
        }

        return NextResponse.json({
          ok: true,
          mode: "svg-gemini",
          model,
          dataUrl: svgToDataUrl(cleanSvg),
          notice: hitFreeTierImageLimit
            ? `Generated custom AI vector artwork via ${model} (free tier). Native raster Gemini Image models currently have 0 free-tier quota — enable Google AI Studio billing only if you want photorealistic raster backdrops.`
            : `Generated custom AI vector artwork via ${model}.`,
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : "SVG generation failed";
      }
    }

    // 3. Guaranteed local procedural fallback if Gemini is temporarily unavailable
    const fallbackSvg = buildProceduralSvgBackground(theme, aspect, userPrompt || topicHint);
    return NextResponse.json({
      ok: true,
      mode: "svg-procedural",
      model: "procedural-vector",
      dataUrl: svgToDataUrl(fallbackSvg),
      notice: `Applied local procedural vector backdrop (${lastError}).`,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate AI background." },
      { status: 500 }
    );
  }
}
