import type { ClubEvent, EventType } from "./types.ts";

export type AnnouncementCategory =
  | "workshop"
  | "collab"
  | "partner_event"
  | "general"
  | "recap";

export type ConcreteTemplateStyle = "community_promo" | "cst_formal" | "short_direct";
export type AnnouncementTemplateStyle = "auto" | ConcreteTemplateStyle;
export type AnnouncementChannelKey = "discord" | "instagram" | "email" | "website" | "calendar";

export const TEMPLATE_STYLE_LABELS: Record<AnnouncementTemplateStyle, string> = {
  auto: "Smart Defaults (Promo for Discord/IG, CST Formal for Email)",
  community_promo: "Community / Event Promo (Who / When & Where / Why / Provided)",
  cst_formal: "CST Dept / Formal Newsletter",
  short_direct: "Short & Direct (Compact TUDev Voice)",
};

export interface AnnouncementFormInput {
  eventId: string;
  category: AnnouncementCategory;
  templateStyle?: AnnouncementTemplateStyle;
  channelTemplates?: Partial<Record<AnnouncementChannelKey, ConcreteTemplateStyle>>;
  title: string;
  subtitle: string;
  description: string;
  whoIsItFor?: string;
  whatsProvided?: string[];
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  speaker: string;
  partnerOrg: string;
  rsvpUrl: string;
  repoUrl: string;
  foodOrNotes: string;
  highlights: string[];
  roleMentions: string[];
  cstRecipients: string[];
  cstCc: string[];
}

export interface MultiChannelBundle {
  eventJson: Record<string, unknown>;
  resolvedTemplates: Record<AnnouncementChannelKey, ConcreteTemplateStyle>;
  discord: {
    channel: string;
    templateUsed: ConcreteTemplateStyle;
    previewText: string;
    embedDescription: string;
    botEventJson: Record<string, unknown>;
  };
  instagram: {
    handle: string;
    templateUsed: ConcreteTemplateStyle;
    caption: string;
    hashtags: string[];
    fullCaption: string;
    flyerSizes: string[];
  };
  email: {
    from: string;
    composioAccount: string;
    templateUsed: ConcreteTemplateStyle;
    to: string[];
    cc: string[];
    subject: string;
    body: string;
    hasPlaceholderRecipient: boolean;
  };
  website: {
    cmsUrl: string;
    templateUsed: ConcreteTemplateStyle;
    payload: Record<string, unknown>;
  };
  calendar: {
    calendarId: string;
    templateUsed: ConcreteTemplateStyle;
    summary: string;
    startIso: string | null;
    endIso: string | null;
    location: string;
    description: string;
    sendUpdates: string;
  };
  cliCommands: {
    draftFromSheet: string;
    draftFromJson: string;
    approve: string;
    publish: string;
  };
}

const DEFAULT_HASHTAGS: Record<AnnouncementCategory, string[]> = {
  workshop: [
    "#TUDev",
    "#TempleUniversity",
    "#TempleCST",
    "#TempleCIS",
    "#StudentDevelopers",
    "#TechWorkshop",
  ],
  collab: ["#TUDev", "#TempleUniversity", "#TempleCST", "#TempleTech", "#CampusCollab"],
  partner_event: ["#TUDev", "#TempleUniversity", "#TempleCST", "#TempleTech"],
  general: ["#TUDev", "#TempleUniversity", "#TempleCST", "#StudentOrgs"],
  recap: ["#TUDev", "#TempleUniversity", "#TempleCST", "#StudentDevelopers"],
};

const CATEGORY_LABEL: Record<AnnouncementCategory, string> = {
  workshop: "TUDev Workshop",
  collab: "Club Collaboration",
  partner_event: "Partner Club Event",
  general: "TUDev Announcement",
  recap: "Workshop Recap",
};

const SMART_CHANNEL_DEFAULTS: Record<AnnouncementChannelKey, ConcreteTemplateStyle> = {
  discord: "community_promo",
  instagram: "community_promo",
  email: "cst_formal",
  website: "cst_formal",
  calendar: "short_direct",
};

export const DEFAULT_WHO_IS_IT_FOR =
  "Anyone at Temple University across majors and experience levels who wants to learn and build together.";

export const DEFAULT_WHATS_PROVIDED = [
  "On-site tech help during the session",
  "Starter repo and setup guide",
  "A great community of learners just like you",
];

/**
 * President (Alex Rivera) is the default presenter for standard TUDev workshops
 * and should NOT be listed as presenter in public announcement copy unless a
 * guest or notable speaker is explicitly provided.
 */
export function isDefaultPresidentSpeaker(rawSpeaker: string | null | undefined): boolean {
  const cleaned = (rawSpeaker || "").trim().toLowerCase();
  if (!cleaned) return true;
  if (cleaned.includes("alex rivera")) return true;
  if (cleaned === "president" || cleaned === "tudev president" || cleaned === "tudev officers") {
    return true;
  }
  if (cleaned === "tudev" || cleaned === "tudev + partner club") return true;
  return false;
}

export function resolvePublicSpeaker(rawSpeaker: string | null | undefined): string {
  const cleaned = (rawSpeaker || "").trim();
  if (!cleaned || isDefaultPresidentSpeaker(cleaned)) return "";
  return cleaned;
}

export function resolveChannelTemplate(
  channel: AnnouncementChannelKey,
  globalStyle: AnnouncementTemplateStyle = "auto",
  channelOverrides?: Partial<Record<AnnouncementChannelKey, ConcreteTemplateStyle>>
): ConcreteTemplateStyle {
  const override = channelOverrides?.[channel];
  if (override) return override;
  if (globalStyle && globalStyle !== "auto") return globalStyle;
  return SMART_CHANNEL_DEFAULTS[channel];
}

export function mapSheetTypeToCategory(sheetType: EventType): AnnouncementCategory {
  if (sheetType === "Club Collab") return "collab";
  if (sheetType === "Partner Event") return "partner_event";
  if (sheetType === "Special Event") return "general";
  return "workshop";
}

export function cleanEventTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*\[Tentative Slot\]/gi, "")
    .replace(/\s*\[Placeholder\]/gi, "")
    .trim();
}

export function clubEventToAnnouncementInput(ev: ClubEvent): AnnouncementFormInput {
  const title = cleanEventTitle(ev.title);
  const category = mapSheetTypeToCategory(ev.type);
  const location = ev.confirmedRoom || ev.preferredRoom || "SERC Classroom/Lab";

  return {
    eventId: ev.id,
    category,
    templateStyle: "auto",
    channelTemplates: {},
    title,
    subtitle:
      category === "collab"
        ? "Co-hosted campus build night and tech community event."
        : "Hands-on Temple student developer session in SERC.",
    description:
      ev.notes && ev.notes.trim().length >= 30
        ? ev.notes.trim()
        : `Join TUDev for ${title}. Open to all Temple students across majors and experience levels. Bring your laptop and questions.`,
    whoIsItFor: DEFAULT_WHO_IS_IT_FOR,
    whatsProvided: [...DEFAULT_WHATS_PROVIDED],
    date: ev.date,
    startTime: ev.startTime,
    endTime: ev.endTime,
    location,
    // Omit default President presenter from public copy; only keep notable/guest speakers
    speaker: resolvePublicSpeaker(ev.leadPresenter),
    partnerOrg: category === "collab" ? "ACM-W Temple" : "",
    rsvpUrl: "https://tudev.org/events",
    repoUrl: "https://github.com/tudev",
    foodOrNotes: "Bring your laptop. Open to all Temple majors and experience levels.",
    highlights: [
      "Hands-on walkthrough and live coding",
      "Open Q&A with TUDev officers and members",
      "Takeaway starter repo you can add to your portfolio",
    ],
    roleMentions: ["undergrad"],
    cstRecipients: ["CST_COMMUNICATIONS_TBD@temple.edu"],
    cstCc: ["tuf00001@temple.edu"],
  };
}

/**
 * Determine Eastern Time UTC offset (-05:00 EST vs -04:00 EDT) for a YYYY-MM-DD date.
 */
export function easternOffsetForDate(dateIso: string): "-05:00" | "-04:00" {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!match) return "-05:00";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Check noon UTC on that date in America/New_York
  const probe = new Date(Date.UTC(year, month - 1, day, 17, 0, 0));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "shortOffset",
  }).formatToParts(probe);
  const tz = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  return tz.includes("-4") ? "-04:00" : "-05:00";
}

export function toEasternIso(dateIso: string, timeStr: string): string | null {
  if (!dateIso || !timeStr) return null;
  const cleaned = timeStr.trim().toUpperCase().replace(/\s*(ET|EST|EDT)$/i, "");
  const ampm = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/.exec(cleaned);
  let hours: number;
  let minutes: number;
  if (ampm) {
    hours = Number(ampm[1]);
    minutes = Number(ampm[2] ?? "0");
    const period = ampm[3];
    if (period === "PM" && hours !== 12) hours += 12;
    if (period === "AM" && hours === 12) hours = 0;
  } else {
    const h24 = /^(\d{1,2}):(\d{2})$/.exec(cleaned);
    if (!h24) return null;
    hours = Number(h24[1]);
    minutes = Number(h24[2]);
  }
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  return `${dateIso.trim()}T${hh}:${mm}:00${easternOffsetForDate(dateIso)}`;
}

function ordinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return `${day}th`;
  const mod = day % 10;
  if (mod === 1) return `${day}st`;
  if (mod === 2) return `${day}nd`;
  if (mod === 3) return `${day}rd`;
  return `${day}th`;
}

export function formatLongDate(dateIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso.trim())) return dateIso || "TBD";
  const [y, m, d] = dateIso.trim().split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(dt);
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(dt);
  return `${weekday}, ${month} ${ordinalSuffix(d)}`;
}

export function formatReadableTimeRange(startTime: string, endTime: string): string {
  const s = startTime.trim();
  const e = endTime.trim();
  if (s && e) return `${s} - ${e} ET`;
  if (s) return `${s} ET`;
  return "TBD";
}

export function formatReadableDateTime(dateIso: string, startTime: string, endTime: string): string {
  const parts: string[] = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    const [y, m, d] = dateIso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    parts.push(
      new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(dt)
    );
  }
  if (startTime && endTime) {
    parts.push(`${startTime} - ${endTime} ET`);
  } else if (startTime) {
    parts.push(`${startTime} ET`);
  }
  return parts.length ? parts.join(" | ") : "Date & Time TBD";
}

export function hasPlaceholderEmail(addresses: string[]): boolean {
  if (addresses.length === 0) return true;
  return addresses.some((a) => {
    const low = a.trim().toLowerCase();
    return !low || low.includes("tbd") || low.includes("placeholder") || low.includes("<");
  });
}

function buildCommunityPromoBody(params: {
  input: AnnouncementFormInput;
  publicSpeaker: string;
  whoIsItFor: string;
  cleanHighlights: string[];
  cleanProvided: string[];
  includeLinks: boolean;
  includeSignature: boolean;
}): string {
  const { input, publicSpeaker, whoIsItFor, cleanHighlights, cleanProvided, includeLinks, includeSignature } =
    params;
  const lines: string[] = ["Hello Everyone! 🥳", ""];

  if (input.category === "collab" && input.partnerOrg) {
    lines.push(
      `${input.partnerOrg} is collaborating with TUDev to host ${input.title}! ${input.description.trim()} 🙌`
    );
  } else if (input.category === "partner_event" && input.partnerOrg) {
    lines.push(
      `${input.partnerOrg} is hosting ${input.title}! ${input.description.trim()} 🙌`
    );
  } else if (input.category === "recap") {
    lines.push(
      `Thanks to everyone who came out to ${input.title}! ${input.description.trim()} 🙌`
    );
  } else {
    lines.push(`${input.description.trim()} 🙌`);
  }

  if (whoIsItFor) {
    lines.push("", "Who is it for?", `🏠 ${whoIsItFor}`);
  }

  if (input.category !== "recap") {
    lines.push("", "When & Where?");
    lines.push(`🗓 Date: ${formatLongDate(input.date)}`);
    lines.push(`⏱ Time: ${formatReadableTimeRange(input.startTime, input.endTime)}`);
    lines.push(`📍 Location: ${input.location || "SERC (Room TBD)"}`);
  }

  if (publicSpeaker) {
    lines.push(`🎤 Guest Speaker: ${publicSpeaker}`);
  }

  if (cleanHighlights.length) {
    lines.push(
      "",
      input.category === "recap" ? "What we covered:" : "Why should you come?",
      ...cleanHighlights.map((h) => `★ ${h}`)
    );
  }

  if (cleanProvided.length && input.category !== "recap") {
    lines.push("", "What's provided?", ...cleanProvided.map((p) => `✅ ${p}`));
  }

  if (input.foodOrNotes.trim()) {
    lines.push("", `Notes: ${input.foodOrNotes.trim()}`);
  }

  if (includeLinks) {
    const linkLines: string[] = [];
    if (input.rsvpUrl) linkLines.push(`Event Page: ${input.rsvpUrl}`);
    if (input.repoUrl) linkLines.push(`Slides / Repo: ${input.repoUrl}`);
    if (linkLines.length) {
      lines.push("", ...linkLines);
    }
  }

  if (includeSignature) {
    lines.push(
      "",
      "Alex Rivera",
      "President, TUDev | Temple University",
      "tudev-ops@example.com | https://tudev.org"
    );
  }

  return lines.join("\n").trim();
}

function buildCstFormalEmailBody(params: {
  input: AnnouncementFormInput;
  dateDisplay: string;
  publicSpeaker: string;
  cleanHighlights: string[];
}): string {
  const { input, dateDisplay, publicSpeaker, cleanHighlights } = params;
  const opener =
    input.category === "collab" && input.partnerOrg
      ? `We are reaching out to share an upcoming Temple student event co-hosted by TUDev and ${input.partnerOrg}, and would appreciate if this could be included in the CST/CIS student announcements or weekly digest.`
      : input.category === "partner_event" && input.partnerOrg
        ? `Sharing an upcoming technical student event hosted by ${input.partnerOrg} that may be relevant to CST and CIS students.`
        : input.category === "recap"
          ? `Thank you for helping us share ${input.title} with CST students. Below are the workshop resources and slides in case any students who could not attend would like to follow along.`
          : `We are writing from TUDev to share our upcoming student event and kindly ask if it can be included in the CST/CIS student newsletter or department announcements.`;

  return [
    opener,
    "",
    `Event: ${input.title}`,
    `Organization: TUDev${input.partnerOrg ? ` & ${input.partnerOrg}` : ""}`,
    `Date & Time: ${dateDisplay}`,
    `Location: ${input.location || "SERC (Room TBD)"}`,
    ...(publicSpeaker ? [`Guest Speaker: ${publicSpeaker}`] : []),
    `Event Page: ${input.rsvpUrl || "https://tudev.org/events"}`,
    ...(input.repoUrl ? [`Workshop Repo / Slides: ${input.repoUrl}`] : []),
    "",
    "Description:",
    input.description.trim(),
    ...(cleanHighlights.length ? ["", "Key Topics:", ...cleanHighlights.map((h) => `- ${h}`)] : []),
    ...(input.foodOrNotes.trim() ? ["", `Additional Notes: ${input.foodOrNotes.trim()}`] : []),
    "",
    "Open to all Temple students across majors and experience levels.",
    "",
    "Thank you for your support,",
    "Alex Rivera",
    "President, TUDev | Temple University",
    "tudev-ops@example.com | https://tudev.org",
  ].join("\n");
}

function buildShortDirectBody(params: {
  input: AnnouncementFormInput;
  dateDisplay: string;
  publicSpeaker: string;
  cleanHighlights: string[];
  markdownBold: boolean;
  includeSignature: boolean;
}): string {
  const { input, dateDisplay, publicSpeaker, cleanHighlights, markdownBold, includeSignature } =
    params;
  const b = (label: string) => (markdownBold ? `**${label}**` : label);
  const lines: string[] = [
    markdownBold ? `**[${CATEGORY_LABEL[input.category]}] ${input.title}**` : input.title,
    "",
    input.description.trim(),
  ];
  if (cleanHighlights.length) {
    lines.push("", ...cleanHighlights.slice(0, 3).map((h) => `- ${h}`));
  }
  lines.push("");
  if (input.category !== "recap") {
    lines.push(`${b("When:")} ${dateDisplay}`);
    if (input.location) lines.push(`${b("Where:")} ${input.location}`);
  }
  if (input.partnerOrg) {
    const label = input.category === "collab" ? "Co-hosted with:" : "Hosted by:";
    lines.push(`${b(label)} ${input.partnerOrg}`);
  }
  if (publicSpeaker) {
    lines.push(`${b("Guest Speaker:")} ${publicSpeaker}`);
  }
  if (input.foodOrNotes.trim()) {
    lines.push(`${b("Notes:")} ${input.foodOrNotes.trim()}`);
  }
  if (input.rsvpUrl) lines.push(`${b("Event Page:")} ${input.rsvpUrl}`);
  if (input.repoUrl) lines.push(`${b("Slides / Repo:")} ${input.repoUrl}`);
  if (includeSignature) {
    lines.push(
      "",
      "Alex Rivera",
      "President, TUDev | Temple University",
      "tudev-ops@example.com | https://tudev.org"
    );
  }
  return lines.join("\n").trim();
}

export function buildAnnouncementBundle(input: AnnouncementFormInput): MultiChannelBundle {
  const dateDisplay = formatReadableDateTime(input.date, input.startTime, input.endTime);
  const startIso = input.category === "recap" ? null : toEasternIso(input.date, input.startTime);
  const endIso = input.category === "recap" ? null : toEasternIso(input.date, input.endTime);
  const cleanHighlights = input.highlights.map((h) => h.trim()).filter(Boolean);
  const cleanProvided = (input.whatsProvided ?? []).map((p) => p.trim()).filter(Boolean);
  const whoIsItFor = (input.whoIsItFor ?? "").trim() || DEFAULT_WHO_IS_IT_FOR;
  const publicSpeaker = resolvePublicSpeaker(input.speaker);
  const cleanRoles = input.roleMentions.map((r) => r.trim().replace(/^@/, "")).filter(Boolean);
  const toList = input.cstRecipients.map((r) => r.trim()).filter(Boolean);
  const ccList = input.cstCc.map((r) => r.trim()).filter(Boolean);
  const globalStyle: AnnouncementTemplateStyle = input.templateStyle ?? "auto";

  const resolvedTemplates: Record<AnnouncementChannelKey, ConcreteTemplateStyle> = {
    discord: resolveChannelTemplate("discord", globalStyle, input.channelTemplates),
    instagram: resolveChannelTemplate("instagram", globalStyle, input.channelTemplates),
    email: resolveChannelTemplate("email", globalStyle, input.channelTemplates),
    website: resolveChannelTemplate("website", globalStyle, input.channelTemplates),
    calendar: resolveChannelTemplate("calendar", globalStyle, input.channelTemplates),
  };

  const eventJson: Record<string, unknown> = {
    event_id: input.eventId || null,
    event_type: input.category,
    template_style: globalStyle,
    channel_templates: input.channelTemplates ?? {},
    title: input.title,
    subtitle: input.subtitle || null,
    description: input.description,
    who_is_it_for: whoIsItFor,
    whats_provided: cleanProvided,
    date: input.date || null,
    start_time: input.startTime || null,
    end_time: input.endTime || null,
    location: input.location || null,
    speaker: publicSpeaker || null,
    partner_org: input.partnerOrg || null,
    rsvp_url: input.rsvpUrl || null,
    slides_or_repo_url: input.repoUrl || null,
    food_or_notes: input.foodOrNotes || null,
    highlights: cleanHighlights,
    role_mentions: cleanRoles,
    discord_channel: "announcements",
    cst_recipients: toList,
    cst_cc: ccList,
  };

  // 1. Discord
  const discordStyle = resolvedTemplates.discord;
  const pingPrefix = cleanRoles.length ? `Pings: ${cleanRoles.map((r) => `@${r}`).join(" ")}\n` : "";
  let discordBody: string;
  if (discordStyle === "community_promo") {
    discordBody = buildCommunityPromoBody({
      input,
      publicSpeaker,
      whoIsItFor,
      cleanHighlights,
      cleanProvided,
      includeLinks: true,
      includeSignature: false,
    });
  } else if (discordStyle === "short_direct") {
    discordBody = buildShortDirectBody({
      input,
      dateDisplay,
      publicSpeaker,
      cleanHighlights,
      markdownBold: true,
      includeSignature: false,
    });
  } else {
    const discordLines: string[] = [`**[${CATEGORY_LABEL[input.category]}] ${input.title}**`];
    if (input.subtitle) discordLines.push(`*${input.subtitle}*`);
    discordLines.push("", input.description.trim());
    if (cleanHighlights.length) {
      discordLines.push(
        "",
        input.category === "recap" ? "**Resources & Highlights:**" : "**What we'll cover:**",
        ...cleanHighlights.map((h) => `- ${h}`)
      );
    }
    discordLines.push("");
    if (input.category !== "recap") {
      discordLines.push(`**When:** ${dateDisplay}`);
      if (input.location) discordLines.push(`**Where:** ${input.location}`);
    }
    if (input.partnerOrg) {
      discordLines.push(
        `**${input.category === "collab" ? "Co-hosted with" : "Hosted by"}:** ${input.partnerOrg}`
      );
    }
    if (publicSpeaker) discordLines.push(`**Guest Speaker:** ${publicSpeaker}`);
    if (input.foodOrNotes.trim()) discordLines.push(`**Notes:** ${input.foodOrNotes.trim()}`);
    if (input.rsvpUrl) discordLines.push(`**RSVP / Details:** ${input.rsvpUrl}`);
    if (input.repoUrl) discordLines.push(`**Slides / Repo:** ${input.repoUrl}`);
    discordBody = discordLines.join("\n").trim();
  }

  const botEventJson: Record<string, unknown> = {
    event_type: input.category === "recap" ? "general" : input.category,
    title: input.title,
    description: discordStyle === "community_promo" ? discordBody : input.description,
    date_time: dateDisplay,
    location: input.location || null,
    rsvp_url: input.rsvpUrl || null,
    slides_or_repo_url: input.repoUrl || null,
    partner_org: input.partnerOrg || null,
    speaker: publicSpeaker || null,
    food_or_notes: input.foodOrNotes || null,
    role_mentions: cleanRoles,
    channel: "announcements",
  };

  // 2. Instagram (@tu.dev)
  const igStyle = resolvedTemplates.instagram;
  const igCta =
    input.category === "recap"
      ? "Slides and starter repo are linked in our Discord. Questions? DM @tu.dev."
      : "Details and Discord invite in bio (tudev.org/events). Questions? Drop into Discord or DM @tu.dev.";
  let igCaption: string;
  if (igStyle === "community_promo") {
    const promo = buildCommunityPromoBody({
      input,
      publicSpeaker,
      whoIsItFor,
      cleanHighlights: cleanHighlights.slice(0, 4),
      cleanProvided: cleanProvided.slice(0, 4),
      includeLinks: false,
      includeSignature: false,
    });
    igCaption = `${promo}\n\n${igCta}`.trim();
  } else if (igStyle === "short_direct") {
    const compact = buildShortDirectBody({
      input,
      dateDisplay,
      publicSpeaker,
      cleanHighlights: cleanHighlights.slice(0, 3),
      markdownBold: false,
      includeSignature: false,
    });
    igCaption = `${compact}\n\n${igCta}`.trim();
  } else {
    const igLines: string[] = [];
    if (input.category === "collab") {
      igLines.push(`TUDev x ${input.partnerOrg || "Partner Org"}: ${input.title}.`);
    } else if (input.category === "partner_event") {
      igLines.push(`Sharing an upcoming event from ${input.partnerOrg || "a Temple org"}: ${input.title}.`);
    } else if (input.category === "recap") {
      igLines.push(`Thanks to everyone who came out to ${input.title}.`);
    } else if (input.category === "workshop") {
      igLines.push(`Join TUDev for ${input.title}.`);
    } else {
      igLines.push(input.title);
    }
    igLines.push("", input.description.trim());
    if (cleanHighlights.length) {
      igLines.push("", ...cleanHighlights.slice(0, 4).map((h) => `- ${h}`));
    }
    if (input.category !== "recap") {
      igLines.push("", `When: ${dateDisplay}`);
      if (input.location) igLines.push(`Where: ${input.location}`);
      if (publicSpeaker) igLines.push(`Guest Speaker: ${publicSpeaker}`);
      if (input.foodOrNotes.trim()) igLines.push(`Note: ${input.foodOrNotes.trim()}`);
    }
    igLines.push("", igCta);
    igCaption = igLines.join("\n").trim();
  }
  const hashtags = [...DEFAULT_HASHTAGS[input.category]];
  if (input.partnerOrg) {
    const slug = input.partnerOrg.replace(/[^A-Za-z0-9]/g, "");
    if (slug && !hashtags.includes(`#${slug}`)) hashtags.push(`#${slug}`);
  }

  // 3. Email (CST Formal vs. Community Promo vs. Short & Direct)
  const emailStyle = resolvedTemplates.email;
  const emailSubject =
    emailStyle === "community_promo"
      ? input.category === "collab" && input.partnerOrg
        ? `${input.partnerOrg} x TUDev: ${input.title}`
        : `TUDev: ${input.title} (${formatLongDate(input.date)})`
      : input.category === "collab" && input.partnerOrg
        ? `CST Student Event Share: TUDev x ${input.partnerOrg} - ${input.title}`
        : input.category === "recap"
          ? `TUDev Recap & Resources: ${input.title}`
          : `CST Student Event Share: TUDev - ${input.title} (${input.date || "Upcoming"})`;

  let emailBody: string;
  if (emailStyle === "community_promo") {
    emailBody = buildCommunityPromoBody({
      input,
      publicSpeaker,
      whoIsItFor,
      cleanHighlights,
      cleanProvided,
      includeLinks: true,
      includeSignature: true,
    });
  } else if (emailStyle === "short_direct") {
    emailBody = buildShortDirectBody({
      input,
      dateDisplay,
      publicSpeaker,
      cleanHighlights,
      markdownBold: false,
      includeSignature: true,
    });
  } else {
    emailBody = buildCstFormalEmailBody({
      input,
      dateDisplay,
      publicSpeaker,
      cleanHighlights,
    });
  }

  // 4. Website Directus CMS (cms.example.org/items/events)
  const webStyle = resolvedTemplates.website;
  let webDescription: string;
  if (webStyle === "community_promo") {
    webDescription = buildCommunityPromoBody({
      input,
      publicSpeaker,
      whoIsItFor,
      cleanHighlights,
      cleanProvided,
      includeLinks: true,
      includeSignature: false,
    });
  } else {
    const webDescParts = [input.description.trim()];
    if (cleanHighlights.length) webDescParts.push(cleanHighlights.map((h) => `- ${h}`).join("\n"));
    if (webStyle === "cst_formal" && whoIsItFor) {
      webDescParts.push(`Who is it for: ${whoIsItFor}`);
    }
    const metaLines: string[] = [];
    if (input.partnerOrg) metaLines.push(`Partner Organization: ${input.partnerOrg}`);
    if (publicSpeaker) metaLines.push(`Guest Speaker: ${publicSpeaker}`);
    if (input.foodOrNotes.trim()) metaLines.push(`Notes: ${input.foodOrNotes.trim()}`);
    if (input.rsvpUrl) metaLines.push(`RSVP: ${input.rsvpUrl}`);
    if (input.repoUrl) metaLines.push(`Slides / Repo: ${input.repoUrl}`);
    if (metaLines.length) webDescParts.push(metaLines.join("\n"));
    webDescription = webDescParts.join("\n\n");
  }

  const directusPayload: Record<string, unknown> = {
    title: input.title,
    start_time: startIso,
    end_time: endIso,
    location: input.location || "SERC (Room TBD)",
    description: webDescription,
    status: "draft",
    image: null,
  };

  // 5. Shared Club Calendar
  const calStyle = resolvedTemplates.calendar;
  const calSummary = `${input.eventId ? `[${input.eventId}] ` : ""}${input.title}`;
  const calDesc =
    calStyle === "community_promo"
      ? `${buildCommunityPromoBody({
          input,
          publicSpeaker,
          whoIsItFor,
          cleanHighlights,
          cleanProvided,
          includeLinks: true,
          includeSignature: false,
        })}\n\nDiscord: https://discord.gg/your-invite-code`
      : [
          input.description.trim(),
          "",
          ...(publicSpeaker ? [`Guest Speaker: ${publicSpeaker}`] : []),
          ...(input.partnerOrg ? [`Partner Org: ${input.partnerOrg}`] : []),
          ...(input.foodOrNotes.trim() ? [`Notes: ${input.foodOrNotes.trim()}`] : []),
          `Website: https://tudev.org/events`,
          `Discord: https://discord.gg/your-invite-code`,
        ].join("\n");

  const slug = (input.eventId || "event").toLowerCase();
  const templateFlag = globalStyle !== "auto" ? ` --template ${globalStyle}` : "";

  return {
    eventJson,
    resolvedTemplates,
    discord: {
      channel: "#announcements",
      templateUsed: discordStyle,
      previewText: `${pingPrefix}${discordBody}`.trim(),
      embedDescription: discordBody,
      botEventJson,
    },
    instagram: {
      handle: "@tu.dev",
      templateUsed: igStyle,
      caption: igCaption,
      hashtags,
      fullCaption: `${igCaption}\n\n${hashtags.join(" ")}`,
      flyerSizes: [
        "1080x1080 Instagram Feed Square (PNG)",
        "1080x1920 Instagram Story (PNG)",
        "1200x630 Website & Discord Banner (PNG)",
      ],
    },
    email: {
      from: "tudev-ops@example.com",
      composioAccount: "gmail_club-account",
      templateUsed: emailStyle,
      to: toList,
      cc: ccList,
      subject: emailSubject,
      body: emailBody,
      hasPlaceholderRecipient: hasPlaceholderEmail(toList),
    },
    website: {
      cmsUrl: "https://cms.example.org/items/events",
      templateUsed: webStyle,
      payload: directusPayload,
    },
    calendar: {
      calendarId: "tudev-ops@example.com",
      templateUsed: calStyle,
      summary: calSummary,
      startIso,
      endIso,
      location: input.location,
      description: calDesc,
      sendUpdates: "none",
    },
    cliCommands: {
      draftFromSheet: `tudev-announce from-sheet --event-id ${input.eventId || "EVT-01"}${templateFlag}`,
      draftFromJson: `tudev-announce draft --from-json ${slug}_event.json${templateFlag}`,
      approve: `tudev-announce approve <ann-id> --by "Alex Rivera"`,
      publish: `tudev-announce publish <ann-id> --confirm-approved`,
    },
  };
}

/**
 * Extract a Google Doc ID from either a full docs.google.com URL or a raw ID string.
 */
export function parseGoogleDocId(input: string, fallbackId: string): string {
  const trimmed = input.trim();
  if (!trimmed) return fallbackId;
  const urlMatch = /\/document\/d\/([a-zA-Z0-9_-]+)/.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) return trimmed;
  return fallbackId;
}

/**
 * Dynamic President & Club Admin approver gate (zero-redeploy April handoff safe).
 * Resolves from `Roster_Defaults` (role containing "president" but not "vice president")
 * plus `tudev-ops@example.com` and optional `SUPER_ADMIN_EMAILS`.
 */
export function isPresidentApprover(
  email: string | null | undefined,
  roster: Array<{ email: string; role: string }>,
  extraSuperAdmins: string[] = []
): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === "tudev-ops@example.com") return true;
  if (extraSuperAdmins.some((e) => e.trim().toLowerCase() === normalized)) return true;

  for (const member of roster) {
    if (member.email.trim().toLowerCase() !== normalized) continue;
    const roleLow = member.role.toLowerCase();
    if (roleLow.includes("president") && !roleLow.includes("vice")) {
      return true;
    }
  }
  return false;
}
