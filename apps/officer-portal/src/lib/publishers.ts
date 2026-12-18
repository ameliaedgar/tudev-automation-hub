import { createHash } from "node:crypto";
import type { MultiChannelBundle } from "./announcements.ts";

export interface PublishChannelResult {
  channel: "discord" | "social_kit" | "email" | "website" | "calendar" | "instagram";
  status: "published" | "staged_draft" | "skipped" | "error";
  detail: string;
  externalId?: string;
  externalUrl?: string;
}

export interface PublishOptions {
  discord: boolean;
  stageSocialKit: boolean;
  email: boolean;
  emailMode: "draft" | "send";
  website: boolean;
  websiteStatus: "draft" | "published";
  calendar: boolean;
  instagramMetaApi: boolean;
  publicImageUrl?: string;
  bannerDataUrl?: string;
  squareDataUrl?: string;
}

const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID || "000000000000000000";
const DISCORD_ANNOUNCEMENTS_CHANNEL_ID =
  process.env.DISCORD_ANNOUNCEMENTS_CHANNEL_ID || "000000000000000000";
const DISCORD_SOCIAL_MEDIA_CHANNEL_ID =
  process.env.DISCORD_SOCIAL_MEDIA_CHANNEL_ID || "000000000000000000";

const DISCORD_ROLE_IDS: Record<string, string> = {
  officers: "000000000000000000",
  interns: "000000000000000000",
  undergrad: "000000000000000000",
  faculty: "000000000000000000",
  alumni: "000000000000000000",
};

const COMPOSIO_MCP_URL = "https://connect.composio.dev/mcp";
// CRITICAL: Club account ownership guardrail — ALWAYS pinned to tudev-ops@example.com
export const CLUB_COMPOSIO_GMAIL_ACCOUNT = "gmail_club-account";

function decodePngDataUrl(dataUrl?: string): Buffer | null {
  if (!dataUrl || !dataUrl.startsWith("data:image/png;base64,")) return null;
  try {
    return Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
  } catch {
    return null;
  }
}

function buildDiscordMentions(roleMentions: string[]): {
  content: string;
  allowed_mentions: { parse: string[]; roles?: string[] };
} {
  const tokens: string[] = [];
  const roles: string[] = [];
  let allowEveryone = false;

  for (const raw of roleMentions) {
    const cleaned = raw.trim().replace(/^@/, "").toLowerCase();
    if (!cleaned) continue;
    if (cleaned === "everyone" || cleaned === "here") {
      tokens.push(`@${cleaned}`);
      allowEveryone = true;
    } else if (/^\d+$/.test(cleaned)) {
      tokens.push(`<@&${cleaned}>`);
      roles.push(cleaned);
    } else if (DISCORD_ROLE_IDS[cleaned]) {
      const rid = DISCORD_ROLE_IDS[cleaned];
      tokens.push(`<@&${rid}>`);
      roles.push(rid);
    }
  }

  return {
    content: tokens.join(" "),
    allowed_mentions: {
      parse: allowEveryone ? ["everyone"] : [],
      ...(roles.length ? { roles } : {}),
    },
  };
}

export async function publishDiscordAnnouncement(
  bundle: MultiChannelBundle,
  opts: { stageSocialKit: boolean; bannerDataUrl?: string; squareDataUrl?: string }
): Promise<PublishChannelResult[]> {
  const results: PublishChannelResult[] = [];
  const token = (process.env.TUDEV_DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN || "").trim();

  if (!token) {
    results.push({
      channel: "discord",
      status: "skipped",
      detail:
        "TUDEV_DISCORD_TOKEN is not configured in Portal env vars. Copy the Discord preview or add TUDEV_DISCORD_TOKEN in Vercel to auto-post.",
    });
    if (opts.stageSocialKit) {
      results.push({
        channel: "social_kit",
        status: "skipped",
        detail: "Skipped #social-media-posts kit (requires TUDEV_DISCORD_TOKEN).",
      });
    }
    return results;
  }

  const botEv = bundle.discord.botEventJson as Record<string, unknown>;
  const roleMentions = Array.isArray(botEv.role_mentions)
    ? (botEv.role_mentions as string[])
    : [];
  const { content, allowed_mentions } = buildDiscordMentions(roleMentions);

  const isPromo = bundle.discord.templateUsed === "community_promo";
  const fields: Array<{ name: string; value: string; inline: boolean }> = [];
  if (!isPromo) {
    if (botEv.date_time) {
      fields.push({ name: "When", value: String(botEv.date_time), inline: true });
    }
    if (botEv.location) {
      fields.push({ name: "Where", value: String(botEv.location), inline: true });
    }
    if (botEv.partner_org) {
      fields.push({ name: "Partner", value: String(botEv.partner_org), inline: true });
    }
    if (botEv.speaker) {
      fields.push({ name: "Guest Speaker", value: String(botEv.speaker), inline: true });
    }
  }
  const links: string[] = [];
  if (botEv.rsvp_url) links.push(`• [RSVP / Details](${String(botEv.rsvp_url)})`);
  if (botEv.slides_or_repo_url) links.push(`• [Slides / Repo](${String(botEv.slides_or_repo_url)})`);
  if (!isPromo && links.length) fields.push({ name: "Links", value: links.join("\n"), inline: false });
  if (!isPromo && botEv.food_or_notes) {
    fields.push({ name: "Notes", value: String(botEv.food_or_notes), inline: false });
  }

  const embed: Record<string, unknown> = {
    author: { name: "TUDev Announcement" },
    title: String(botEv.title || "TUDev Event"),
    description: isPromo
      ? bundle.discord.embedDescription.slice(0, 4000)
      : String(botEv.description || ""),
    color: 0xa41e35,
    fields,
    footer: { text: "TUDev • Temple University • tudev.org" },
  };
  if (botEv.rsvp_url) embed.url = String(botEv.rsvp_url);

  const bannerBuf = decodePngDataUrl(opts.bannerDataUrl);
  const payloadObj: Record<string, unknown> = {
    embeds: [embed],
    allowed_mentions,
    ...(content ? { content } : {}),
  };

  try {
    let res: Response;
    if (bannerBuf) {
      embed.image = { url: "attachment://tudev_banner.png" };
      const form = new FormData();
      form.append("payload_json", JSON.stringify(payloadObj));
      form.append("files[0]", new Blob([new Uint8Array(bannerBuf)], { type: "image/png" }), "tudev_banner.png");
      res = await fetch(
        `https://discord.com/api/v10/channels/${DISCORD_ANNOUNCEMENTS_CHANNEL_ID}/messages`,
        {
          method: "POST",
          headers: { Authorization: `Bot ${token}`, "User-Agent": "TUDevOfficerPortal/1.0" },
          body: form,
        }
      );
    } else {
      res = await fetch(
        `https://discord.com/api/v10/channels/${DISCORD_ANNOUNCEMENTS_CHANNEL_ID}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bot ${token}`,
            "Content-Type": "application/json",
            "User-Agent": "TUDevOfficerPortal/1.0",
          },
          body: JSON.stringify(payloadObj),
        }
      );
    }

    if (!res.ok) {
      const errText = await res.text();
      results.push({
        channel: "discord",
        status: "error",
        detail: `Discord API HTTP ${res.status}: ${errText.slice(0, 240)}`,
      });
    } else {
      const created = (await res.json()) as { id?: string };
      const msgId = created.id || "";
      results.push({
        channel: "discord",
        status: "published",
        detail: "Posted announcement embed to #announcements.",
        externalId: msgId || undefined,
        externalUrl: msgId
          ? `https://discord.com/channels/${DISCORD_GUILD_ID}/${DISCORD_ANNOUNCEMENTS_CHANNEL_ID}/${msgId}`
          : undefined,
      });
    }
  } catch (err) {
    results.push({
      channel: "discord",
      status: "error",
      detail: err instanceof Error ? err.message : "Discord request failed",
    });
  }

  if (opts.stageSocialKit) {
    try {
      const kitText = `**Instagram Kit Ready (${bundle.instagram.handle}) — ${String(botEv.title || "")}**\n\n${bundle.instagram.fullCaption.slice(0, 1750)}`;
      const squareBuf = decodePngDataUrl(opts.squareDataUrl);
      let kitRes: Response;
      if (squareBuf) {
        const form = new FormData();
        form.append(
          "payload_json",
          JSON.stringify({ content: kitText, allowed_mentions: { parse: [] } })
        );
        form.append(
          "files[0]",
          new Blob([new Uint8Array(squareBuf)], { type: "image/png" }),
          "tudev_instagram_square.png"
        );
        kitRes = await fetch(
          `https://discord.com/api/v10/channels/${DISCORD_SOCIAL_MEDIA_CHANNEL_ID}/messages`,
          {
            method: "POST",
            headers: { Authorization: `Bot ${token}`, "User-Agent": "TUDevOfficerPortal/1.0" },
            body: form,
          }
        );
      } else {
        kitRes = await fetch(
          `https://discord.com/api/v10/channels/${DISCORD_SOCIAL_MEDIA_CHANNEL_ID}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bot ${token}`,
              "Content-Type": "application/json",
              "User-Agent": "TUDevOfficerPortal/1.0",
            },
            body: JSON.stringify({ content: kitText, allowed_mentions: { parse: [] } }),
          }
        );
      }

      if (!kitRes.ok) {
        results.push({
          channel: "social_kit",
          status: "error",
          detail: `Discord #social-media-posts HTTP ${kitRes.status}`,
        });
      } else {
        const created = (await kitRes.json()) as { id?: string };
        const msgId = created.id || "";
        results.push({
          channel: "social_kit",
          status: "published",
          detail: "Staged Instagram caption & flyer kit in #social-media-posts.",
          externalId: msgId || undefined,
          externalUrl: msgId
            ? `https://discord.com/channels/${DISCORD_GUILD_ID}/${DISCORD_SOCIAL_MEDIA_CHANNEL_ID}/${msgId}`
            : undefined,
        });
      }
    } catch (err) {
      results.push({
        channel: "social_kit",
        status: "error",
        detail: err instanceof Error ? err.message : "Social kit staging failed",
      });
    }
  }

  return results;
}

function parseComposioMcp(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) return JSON.parse(trimmed) as Record<string, unknown>;
  const lines = trimmed.split(/\r?\n/).reverse();
  for (const line of lines) {
    if (line.startsWith("data: ")) {
      return JSON.parse(line.slice(6)) as Record<string, unknown>;
    }
  }
  throw new Error("Could not parse Composio MCP response");
}

export async function publishClubGmail(
  bundle: MultiChannelBundle,
  mode: "draft" | "send"
): Promise<PublishChannelResult> {
  const apiKey = (process.env.COMPOSIO_API_KEY || "").trim();
  if (!apiKey) {
    return {
      channel: "email",
      status: "skipped",
      detail:
        "COMPOSIO_API_KEY is not configured in Portal env vars. Copy the CST email draft or add COMPOSIO_API_KEY in Vercel.",
    };
  }

  // Enforce placeholder safety: never live-send to TBD addresses; automatically downgrade to Gmail Draft
  const effectiveMode: "draft" | "send" =
    mode === "send" && !bundle.email.hasPlaceholderRecipient ? "send" : "draft";
  const toolSlug =
    effectiveMode === "send" ? "GMAIL_SEND_EMAIL" : "GMAIL_CREATE_EMAIL_DRAFT";

  const primaryTo = bundle.email.to[0] || "tuf00001@temple.edu";
  const cc = [...bundle.email.cc, ...bundle.email.to.slice(1)].filter(Boolean);

  const rpcBody = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "COMPOSIO_MULTI_EXECUTE_TOOL",
      arguments: {
        tools: [
          {
            tool_slug: toolSlug,
            account: CLUB_COMPOSIO_GMAIL_ACCOUNT,
            arguments: {
              recipient_email: primaryTo,
              subject: bundle.email.subject,
              body: bundle.email.body,
              is_html: false,
              ...(cc.length ? { cc } : {}),
            },
          },
        ],
      },
    },
  };

  try {
    const res = await fetch(COMPOSIO_MCP_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "x-consumer-api-key": apiKey,
      },
      body: JSON.stringify(rpcBody),
    });
    const raw = await res.text();
    if (!res.ok) {
      return {
        channel: "email",
        status: "error",
        detail: `Composio Gmail HTTP ${res.status}: ${raw.slice(0, 220)}`,
      };
    }

    const rpc = parseComposioMcp(raw) as {
      result?: { content?: Array<{ text?: string }> };
    };
    const text = rpc.result?.content?.[0]?.text || "{}";
    const parsed = JSON.parse(text) as {
      successful?: boolean;
      data?: {
        results?: Array<{
          response?: { data?: { id?: string; message?: { id?: string } } };
          error?: string;
        }>;
      };
    };

    if (!parsed.successful) {
      const errMsg = parsed.data?.results?.[0]?.error || "Composio Gmail tool returned failure";
      return { channel: "email", status: "error", detail: errMsg };
    }

    const dataObj = parsed.data?.results?.[0]?.response?.data;
    const extId = dataObj?.id || dataObj?.message?.id;
    const note =
      mode === "send" && bundle.email.hasPlaceholderRecipient
        ? " (auto-downgraded to Draft because CST recipient still has TBD)"
        : "";

    return {
      channel: "email",
      status: effectiveMode === "send" ? "published" : "staged_draft",
      detail: `${effectiveMode === "send" ? "Sent email" : "Created Gmail Draft"} in tudev-ops@example.com for ${primaryTo}${note}.`,
      externalId: extId,
    };
  } catch (err) {
    return {
      channel: "email",
      status: "error",
      detail: err instanceof Error ? err.message : "Club Gmail request failed",
    };
  }
}

export function normalizeDirectusToken(raw?: string): string {
  return (raw || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/^Bearer\s+/i, "")
    .trim();
}

export async function publishDirectusEvent(
  bundle: MultiChannelBundle,
  opts: { status: "draft" | "published"; bannerDataUrl?: string }
): Promise<PublishChannelResult> {
  const token = normalizeDirectusToken(process.env.DIRECTUS_API_TOKEN);
  const baseUrl = (process.env.DIRECTUS_URL || "https://cms.example.org")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .replace(/\/+$/, "");

  if (!token) {
    return {
      channel: "website",
      status: "skipped",
      detail: `DIRECTUS_API_TOKEN is not configured yet. Copy the Directus JSON payload or add DIRECTUS_API_TOKEN to auto-publish to ${baseUrl}.`,
      externalUrl: `${baseUrl}/admin/content/events`,
    };
  }

  const payload: Record<string, unknown> = {
    ...bundle.website.payload,
    status: opts.status,
  };

  try {
    let uploadWarn = "";
    const bannerBuf = decodePngDataUrl(opts.bannerDataUrl);
    if (bannerBuf) {
      const form = new FormData();
      form.append("title", `${String(payload.title || "TUDev Event")} Flyer`);
      form.append(
        "file",
        new Blob([new Uint8Array(bannerBuf)], { type: "image/png" }),
        "tudev_event_banner.png"
      );
      const upRes = await fetch(`${baseUrl}/files`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        body: form,
      });
      if (upRes.ok) {
        const upJson = (await upRes.json()) as { data?: { id?: string } };
        if (upJson.data?.id) payload.image = upJson.data.id;
      } else {
        uploadWarn = ` (banner upload HTTP ${upRes.status})`;
      }
    }

    const createRes = await fetch(`${baseUrl}/items/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!createRes.ok) {
      const txt = await createRes.text();
      const diag =
        createRes.status === 401
          ? ` [url=${baseUrl}, token len=${token.length}, sha256=${createHash("sha256").update(token).digest("hex").slice(0, 8)}]`
          : "";
      return {
        channel: "website",
        status: "error",
        detail: `Directus CMS HTTP ${createRes.status}: ${txt.slice(0, 220)}${diag}`,
      };
    }

    const created = (await createRes.json()) as { data?: { id?: string | number } };
    const itemId = created.data?.id ? String(created.data.id) : undefined;
    return {
      channel: "website",
      status: opts.status === "published" ? "published" : "staged_draft",
      detail: `Created event on cms.example.org (status='${opts.status}')${uploadWarn}.`,
      externalId: itemId,
      externalUrl:
        opts.status === "published" && itemId
          ? `https://tudev.org/events/${itemId}`
          : itemId
            ? `${baseUrl}/admin/content/events/${itemId}`
            : `${baseUrl}/admin/content/events`,
    };
  } catch (err) {
    return {
      channel: "website",
      status: "error",
      detail: err instanceof Error ? err.message : "Directus CMS publish failed",
    };
  }
}

export async function publishInstagramMeta(
  bundle: MultiChannelBundle,
  publicImageUrl?: string
): Promise<PublishChannelResult> {
  const token = (process.env.META_IG_ACCESS_TOKEN || "").trim();
  const userId = (process.env.META_IG_USER_ID || "").trim();

  if (!token || !userId) {
    return {
      channel: "instagram",
      status: "staged_draft",
      detail:
        "Ready-to-post @tu.dev PNG flyer & caption kit generated (Meta Graph API token not set; post directly from downloaded PNG or #social-media-posts).",
      externalUrl: "https://www.instagram.com/tu.dev/",
    };
  }

  if (!publicImageUrl) {
    return {
      channel: "instagram",
      status: "staged_draft",
      detail:
        "Meta Graph API requires a public HTTPS image URL. Download the PNG flyer below or connect Directus image hosting first.",
      externalUrl: "https://www.instagram.com/tu.dev/",
    };
  }

  try {
    const cRes = await fetch(`https://graph.facebook.com/v21.0/${userId}/media`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        image_url: publicImageUrl,
        caption: bundle.instagram.fullCaption,
        access_token: token,
      }),
    });
    if (!cRes.ok) {
      return {
        channel: "instagram",
        status: "error",
        detail: `Meta container error HTTP ${cRes.status}`,
      };
    }
    const container = (await cRes.json()) as { id?: string };
    const pRes = await fetch(`https://graph.facebook.com/v21.0/${userId}/media_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        creation_id: container.id || "",
        access_token: token,
      }),
    });
    if (!pRes.ok) {
      return {
        channel: "instagram",
        status: "error",
        detail: `Meta publish error HTTP ${pRes.status}`,
      };
    }
    const pub = (await pRes.json()) as { id?: string };
    return {
      channel: "instagram",
      status: "published",
      detail: "Published directly to @tu.dev via Meta Graph API.",
      externalId: pub.id,
      externalUrl: "https://www.instagram.com/tu.dev/",
    };
  } catch (err) {
    return {
      channel: "instagram",
      status: "error",
      detail: err instanceof Error ? err.message : "Meta Graph API request failed",
    };
  }
}
