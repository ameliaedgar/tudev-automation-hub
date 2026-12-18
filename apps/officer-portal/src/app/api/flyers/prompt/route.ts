import { NextResponse } from "next/server";
import { getPortalUser } from "@/lib/auth";
import { mergeFlyerPatch, type FlyerConfig, type FlyerPatch } from "@/lib/flyer-types";

const FLYER_PROMPT_SYSTEM = `You are a visual design assistant for TUDev (Temple University's student developer organization) inside the TUDev Officer Portal Flyer Studio.
Given the current FlyerConfig JSON and an officer's natural-language tweak prompt, return a minimal JSON patch that updates the flyer design cleanly.

STRICT RULES:
- Official club name is always "TUDev" (or uppercase "TUDEV" in headers).
- Supported themes: "aws_dark_tech" (dark tech/cyber with blurred code, glowing orbs, hex mesh, gradient pill, corner QR), "sql_grid_qr" (cream graph paper grid, large centered QR, cherry bordered pill), "tudev_cherry" (Temple Cherry #A41E35 editorial card).
- Supported aspectRatio values: "portrait_4_5" (1080x1350), "square_1_1" (1080x1080), "story_9_16" (1080x1920), "banner_16_9" (1200x630).
- All palette colors MUST be 6-digit hex codes like "#10B981".
- NEVER invent unconfirmed food/drinks or bottomBannerText unless the user explicitly asks for it in their prompt.
- NEVER add Alex Rivera or a default presenter name unless the user explicitly names a guest speaker.
- If the user asks for a custom visual background artwork (e.g., "cloud servers background", "neon terminal vibe", "abstract cherry waves"), also populate "suggestedBackgroundPrompt" (no text/letters/QR in that prompt!).
- Return ONLY valid JSON matching:
{
  "patch": { ...partial FlyerConfig fields to change... },
  "summary": "1 concise sentence explaining what was updated",
  "suggestedBackgroundPrompt": "optional short image generation prompt if user wants custom backdrop art, else empty string"
}`;

function stripFences(raw: string): string {
  const t = raw.trim();
  if (t.startsWith("```")) {
    return t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return t;
}

function deterministicFlyerTweak(
  config: FlyerConfig,
  prompt: string
): { updated: FlyerConfig; summary: string; suggestedBackgroundPrompt: string } {
  const low = prompt.toLowerCase();
  const patch: FlyerPatch = {};
  const notes: string[] = [];

  if (low.includes("sql") || low.includes("grid") || low.includes("graph") || low.includes("light")) {
    patch.theme = "sql_grid_qr";
    notes.push("switched to SQL Graph Paper (QR-First) theme");
  } else if (low.includes("cherry") || low.includes("editorial") || low.includes("temple red")) {
    patch.theme = "tudev_cherry";
    notes.push("switched to TUDev Cherry Editorial theme");
  } else if (low.includes("aws") || low.includes("dark") || low.includes("cyber") || low.includes("tech")) {
    patch.theme = "aws_dark_tech";
    notes.push("switched to AWS Dark Tech theme");
  }

  if (low.includes("story") || low.includes("9:16")) {
    patch.aspectRatio = "story_9_16";
    notes.push("resized to 9:16 Instagram Story");
  } else if (low.includes("square") || low.includes("1:1")) {
    patch.aspectRatio = "square_1_1";
    notes.push("resized to 1:1 Square");
  } else if (low.includes("banner") || low.includes("discord")) {
    patch.aspectRatio = "banner_16_9";
    notes.push("resized to 1200×630 Discord/Web Banner");
  } else if (low.includes("portrait") || low.includes("4:5")) {
    patch.aspectRatio = "portrait_4_5";
    notes.push("resized to 4:5 Instagram Portrait");
  }

  if (low.includes("emerald") || low.includes("green") || low.includes("matrix") || low.includes("linux")) {
    patch.palette = {
      bgStart: "#041812",
      bgEnd: "#071E19",
      glowPrimary: "#10B981",
      glowSecondary: "#0EA5E9",
      accent: "#34D399",
      pillBorderStart: "#10B981",
      pillBorderEnd: "#38BDF8",
    };
    notes.push("applied emerald cyber palette");
  } else if (low.includes("cyan") || low.includes("blue") || low.includes("cloud")) {
    patch.palette = {
      bgStart: "#06122B",
      bgEnd: "#0F172A",
      glowPrimary: "#0EA5E9",
      glowSecondary: "#6366F1",
      accent: "#38BDF8",
      pillBorderStart: "#38BDF8",
      pillBorderEnd: "#818CF8",
    };
    notes.push("applied electric blue cloud palette");
  } else if (low.includes("orange") || low.includes("amber") || low.includes("rust")) {
    patch.palette = {
      bgStart: "#1B0C08",
      bgEnd: "#1F1016",
      glowPrimary: "#F97316",
      glowSecondary: "#A41E35",
      accent: "#FB923C",
      pillBorderStart: "#F97316",
      pillBorderEnd: "#F43F5E",
    };
    notes.push("applied amber & cherry accent palette");
  }

  if (low.includes("hide qr") || low.includes("no qr") || low.includes("remove qr")) {
    patch.showQr = false;
    notes.push("hid QR code");
  } else if (low.includes("show qr") || low.includes("add qr")) {
    patch.showQr = true;
    notes.push("enabled QR code");
  }

  if (low.includes("no code") || low.includes("hide code")) {
    patch.showCodeOverlay = false;
    notes.push("turned off background code overlay");
  }
  if (low.includes("no hex") || low.includes("hide hex")) {
    patch.showHexMesh = false;
    notes.push("hid hexagon mesh");
  }

  const bannerMatch = /(?:banner|perk|strip)[^"']*["']([^"']+)["']/i.exec(prompt);
  if (bannerMatch?.[1]) {
    patch.bottomBannerText = bannerMatch[1].trim();
    notes.push(`set bottom banner to "${bannerMatch[1].trim()}"`);
  } else if (low.includes("remove banner") || low.includes("clear banner")) {
    patch.bottomBannerText = "";
    notes.push("cleared bottom banner");
  }

  const updated = mergeFlyerPatch(config, patch);
  return {
    updated,
    summary: notes.length
      ? `Updated flyer: ${notes.join(", ")}.`
      : "Applied local tweak settings — configure GEMINI_API_KEY for full AI layout & copy prompting.",
    suggestedBackgroundPrompt:
      low.includes("background") || low.includes("backdrop") ? prompt.trim() : "",
  };
}

export async function POST(request: Request) {
  const user = await getPortalUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      config?: FlyerConfig;
      prompt?: string;
    };
    if (!body.config || !body.prompt?.trim()) {
      return NextResponse.json(
        { error: "Both config and a non-empty prompt are required." },
        { status: 400 }
      );
    }

    const cleanConfigForAi = {
      ...body.config,
      customBackgroundDataUrl: body.config.customBackgroundDataUrl ? "(custom image active)" : null,
      partnerLogoDataUrl: body.config.partnerLogoDataUrl ? "(uploaded)" : null,
      topicIconDataUrl: body.config.topicIconDataUrl ? "(uploaded)" : null,
    };

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      const preferred = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
      const models = Array.from(
        new Set([preferred, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"])
      );

      const userPrompt = `Current FlyerConfig:
${JSON.stringify(cleanConfigForAi, null, 2)}

Officer Tweak Request:
"""
${body.prompt.trim()}
"""`;

      for (const model of models) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: FLYER_PROMPT_SYSTEM }] },
                contents: [{ role: "user", parts: [{ text: userPrompt }] }],
                generationConfig: {
                  temperature: 0.35,
                  responseMimeType: "application/json",
                },
              }),
            }
          );
          if (!res.ok) continue;
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!rawText) continue;

          const parsed = JSON.parse(stripFences(rawText)) as {
            patch?: FlyerPatch;
            summary?: string;
            suggestedBackgroundPrompt?: string;
          };

          const updated = mergeFlyerPatch(body.config, parsed.patch ?? {});
          return NextResponse.json({
            ok: true,
            provider: `gemini (${model})`,
            config: updated,
            summary: parsed.summary || "Applied prompt tweaks to flyer.",
            suggestedBackgroundPrompt: parsed.suggestedBackgroundPrompt || "",
          });
        } catch {
          continue;
        }
      }
    }

    const fallback = deterministicFlyerTweak(body.config, body.prompt.trim());
    return NextResponse.json({
      ok: true,
      provider: "local-fallback",
      config: fallback.updated,
      summary: fallback.summary,
      suggestedBackgroundPrompt: fallback.suggestedBackgroundPrompt,
      warning: apiKey
        ? "Gemini was temporarily unavailable; applied deterministic style tweaks."
        : "GEMINI_API_KEY is not set; applied deterministic style tweaks.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to tweak flyer design." },
      { status: 500 }
    );
  }
}
