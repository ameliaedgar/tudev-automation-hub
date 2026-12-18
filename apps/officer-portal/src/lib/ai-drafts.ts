import {
  DEFAULT_WHATS_PROVIDED,
  DEFAULT_WHO_IS_IT_FOR,
  resolvePublicSpeaker,
  type AnnouncementCategory,
  type AnnouncementFormInput,
} from "./announcements.ts";

export interface AnnouncementDraftOption {
  id: string;
  label: string;
  tone: string;
  title: string;
  subtitle: string;
  description: string;
  whoIsItFor: string;
  whatsProvided: string[];
  highlights: string[];
  foodOrNotes: string;
  rsvpUrl?: string;
  repoUrl?: string;
}

export interface FeedbackEntry {
  id: string;
  author: string;
  text: string;
  createdAt: string;
  applied?: boolean;
}

export interface DraftGenerationResult {
  provider: string;
  options: AnnouncementDraftOption[];
  warning?: string;
}

export interface DraftRevisionResult {
  provider: string;
  revised: Omit<AnnouncementDraftOption, "id" | "label" | "tone">;
  summaryOfChanges: string;
  warning?: string;
}

const BANNED_PHRASES = [
  "y'all",
  "haha",
  "ghost town",
  "my DMs are wide open",
  "super excited",
  "just wanted to hop in",
  "fair call-outs",
  "awesome question",
  "great question",
  "reach out anytime!",
  "Hello CST Communications Team,",
  "(Temple University's student developer organization)",
  "A square flyer graphic is ready to attach",
];

const PRESIDENT_VOICE_SYSTEM_PROMPT = `You are drafting club announcements for TUDev at Temple University.
Voice & Standard Inclusion Rules (STRICT):
- Write like a grounded, straightforward college club president messaging peers: natural, concise, calm, genuine, and direct.
- Standard capitalization and normal punctuation. Avoid exclamation-mark spam, em-dash spam, performative hype, forced slang, or corporate PR-speak.
- Official club name is always "TUDev" (never "TU Dev" or "tuDev").
- NEVER include a generic "Hello CST Communications Team," greeting, the parenthetical "(Temple University's student developer organization)", or any "square flyer graphic is ready to attach" boilerplate.
- PRESENTER RULE: The President (Alex Rivera) is the default presenter for standard TUDev workshops. NEVER mention Alex Rivera or a presenter/speaker in general TUDev workshop copy unless a notable/guest speaker is explicitly provided in the event details.
- NEVER use these banned phrases: ${BANNED_PHRASES.join(", ")}.
- NEVER invent room numbers, dates, times, food/drink promises, or URLs not present in the confirmed event details or workshop planning notes. If food/drinks are marked unconfirmed or pending 25Live, do NOT promise food or drinks in description, highlights, or whatsProvided.
- Return ONLY valid JSON matching the requested schema.`;

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return trimmed;
}

async function callGeminiJson<T>(prompt: string): Promise<{ data: T; model: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const preferred = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const models = Array.from(
    new Set([preferred, "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"])
  );

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: PRESIDENT_VOICE_SYSTEM_PROMPT }],
            },
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.45,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) continue;
      const parsed = JSON.parse(stripCodeFences(text)) as T;
      return { data: parsed, model };
    } catch {
      continue;
    }
  }
  return null;
}

function extractBulletsFromNotes(tabContent: string): string[] {
  const lines = tabContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-•*]\s+/.test(l))
    .map((l) => l.replace(/^[-•*]\s+/, "").trim())
    .filter((l) => l.length > 8 && !/^\[.*\]$/.test(l) && !/25live/i.test(l) && !/food.*confirm/i.test(l));
  return lines.slice(0, 4);
}

function extractFirstParagraph(tabContent: string): string {
  const blocks = tabContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length >= 45 &&
        !/^[-•*]/.test(l) &&
        !/^date:/i.test(l) &&
        !/^owner:/i.test(l) &&
        !/^\[.*\]$/.test(l)
    );
  return blocks[0] ?? "";
}

function extractUrl(tabContent: string, pattern: RegExp, fallback: string): string {
  const match = tabContent.match(pattern);
  return match ? match[0] : fallback;
}

export function buildDeterministicDraftOptions(params: {
  title: string;
  category: AnnouncementCategory;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  speaker: string;
  partnerOrg: string;
  tabTitle: string;
  tabContent: string;
}): AnnouncementDraftOption[] {
  const summary =
    extractFirstParagraph(params.tabContent) ||
    `Join TUDev for ${params.title}. Open to all Temple students across majors and experience levels.`;
  const notesBullets = extractBulletsFromNotes(params.tabContent);
  const highlights =
    notesBullets.length >= 2
      ? notesBullets.slice(0, 3)
      : [
          `Hands-on session covering ${params.title}`,
          "Step-by-step walkthrough with starter code on GitHub",
          "Open Q&A and time to meet other Temple student developers",
        ];
  const repoUrl = extractUrl(params.tabContent, /https:\/\/github\.com\/[^\s)\]]+/i, "https://github.com/tudev");
  const rsvpUrl = extractUrl(params.tabContent, /https:\/\/tudev\.org\/[^\s)\]]+/i, "https://tudev.org/events");
  const partnerPrefix = params.partnerOrg ? `TUDev x ${params.partnerOrg}: ` : "";
  const cleanTitle = params.title.trim() || params.tabTitle.trim() || "TUDev Workshop";
  const topicLower = cleanTitle.replace(/^spring\s+\d{4}\s+/i, "").trim();
  const defaultWho = `Anyone at Temple University who wants hands-on practice with ${topicLower || "this topic"} — all majors and experience levels welcome.`;
  const defaultProvided = [...DEFAULT_WHATS_PROVIDED];

  return [
    {
      id: "opt-1",
      label: "1. Direct & Brief",
      tone: "direct",
      title: `${partnerPrefix}${cleanTitle}`,
      subtitle: `Hands-on TUDev session on ${params.date || "our upcoming date"} in SERC.`,
      description: `${summary} Bring your laptop and join us in ${params.location || "SERC"}.`,
      whoIsItFor: defaultWho,
      whatsProvided: defaultProvided,
      highlights,
      foodOrNotes: "Bring your laptop. Open to all Temple majors and experience levels.",
      rsvpUrl,
      repoUrl,
    },
    {
      id: "opt-2",
      label: "2. Hands-On & Technical",
      tone: "technical",
      title: `${partnerPrefix}${cleanTitle}`,
      subtitle: "Build and ship a working project you can add to your GitHub portfolio.",
      description: `We are running a practical, code-first workshop for ${cleanTitle}. ${summary}`,
      whoIsItFor: `Temple students across majors who want practical, portfolio-ready experience with ${topicLower || "modern developer tools"}.`,
      whatsProvided: defaultProvided,
      highlights,
      foodOrNotes: "Bring a laptop with a browser and GitHub account ready. Starter repo provided.",
      rsvpUrl,
      repoUrl,
    },
    {
      id: "opt-3",
      label: "3. Warm & Welcoming",
      tone: "warm",
      title: `${partnerPrefix}${cleanTitle}`,
      subtitle: "Build together and meet other student developers at Temple.",
      description: `Whether you are writing your first project or looking to meet other builders on campus, come hang out with TUDev for ${cleanTitle}. ${summary}`,
      whoIsItFor: DEFAULT_WHO_IS_IT_FOR,
      whatsProvided: defaultProvided,
      highlights,
      foodOrNotes: "All majors and skill levels welcome. Feel free to drop in with questions.",
      rsvpUrl,
      repoUrl,
    },
    {
      id: "opt-4",
      label: "4. Kickoff & Momentum",
      tone: "upbeat",
      title: `${partnerPrefix}${cleanTitle}`,
      subtitle: "Spring 2027 biweekly TUDev workshops are underway.",
      description: `Next up on the TUDev Spring 2027 calendar: ${cleanTitle}. ${summary}`,
      whoIsItFor: defaultWho,
      whatsProvided: defaultProvided,
      highlights,
      foodOrNotes: "Bring your laptop and a friend. Open to all Temple students.",
      rsvpUrl,
      repoUrl,
    },
    {
      id: "opt-5",
      label: "5. Beginner-Friendly",
      tone: "beginner",
      title: `${partnerPrefix}${cleanTitle}`,
      subtitle: "No prior experience needed — walk out with a working project.",
      description: `New to this topic? That is who this session is built for. We will walk through ${cleanTitle} step by step from setup to working code. ${summary}`,
      whoIsItFor: `Beginners and curious Temple students from any major — no prior experience with ${topicLower || "this topic"} required.`,
      whatsProvided: [
        "Step-by-step setup and on-site tech help",
        "Starter repo and takeaway notes",
        "A welcoming community of Temple learners",
      ],
      highlights,
      foodOrNotes: "No prerequisites required. Just bring your laptop and we will get set up together.",
      rsvpUrl,
      repoUrl,
    },
  ];
}

export async function generateAnnouncementOptions(params: {
  title: string;
  category: AnnouncementCategory;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  speaker: string;
  partnerOrg: string;
  tabTitle: string;
  tabContent: string;
}): Promise<DraftGenerationResult> {
  const guestSpeaker = resolvePublicSpeaker(params.speaker);
  const prompt = `Using the confirmed workshop details and the shared Workshop Planning Doc tab below, craft 5 distinct TUDev announcement draft options (matching the TUDev Discord Bot's 5-option style):
1. "1. Direct & Brief" (tone: "direct")
2. "2. Hands-On & Technical" (tone: "technical")
3. "3. Warm & Welcoming" (tone: "warm")
4. "4. Kickoff & Momentum" (tone: "upbeat")
5. "5. Beginner-Friendly" (tone: "beginner")

Confirmed Event Details:
- Title: ${params.title}
- Category: ${params.category}
- Date: ${params.date || "TBD"}
- Time: ${params.startTime || "TBD"} - ${params.endTime || "TBD"} ET
- Location: ${params.location || "SERC (Room TBD)"}
- Guest / Notable Speaker: ${guestSpeaker || "(none — standard TUDev workshop; DO NOT mention a presenter or Alex Rivera)"}
- Partner Org: ${params.partnerOrg || "(none)"}

Workshop Planning Doc Tab ("${params.tabTitle}"):
"""
${params.tabContent.slice(0, 6000)}
"""

Return JSON with this exact shape:
{
  "options": [
    {
      "id": "opt-1",
      "label": "1. Direct & Brief",
      "tone": "direct",
      "title": "string",
      "subtitle": "short 1-sentence flyer tagline (<120 chars)",
      "description": "2-4 plain sentences in authentic TUDev voice (never mention default presenter/President unless Guest Speaker is specified)",
      "whoIsItFor": "1 concise sentence answering 'Who is it for?' (e.g. 'Anyone at Temple University who wants to learn...')",
      "whatsProvided": ["item 1 (e.g. On-site tech help)", "item 2 (e.g. Starter repo & setup guide)", "item 3 (e.g. Welcoming community of Temple learners) — NEVER promise food/drinks unless explicitly confirmed in notes"],
      "highlights": ["bullet 1", "bullet 2", "bullet 3"],
      "foodOrNotes": "1 short practical note (laptop/prerequisites; never promise unconfirmed food)",
      "rsvpUrl": "https://tudev.org/events",
      "repoUrl": "https://github.com/tudev"
    }
  ]
}`;

  const ai = await callGeminiJson<{ options?: AnnouncementDraftOption[] }>(prompt);
  if (ai?.data?.options && Array.isArray(ai.data.options) && ai.data.options.length > 0) {
    return {
      provider: `gemini (${ai.model})`,
      options: ai.data.options.slice(0, 5).map((opt, idx) => ({
        id: opt.id || `opt-${idx + 1}`,
        label: opt.label || `Option ${idx + 1}`,
        tone: opt.tone || "direct",
        title: (opt.title || params.title).trim(),
        subtitle: (opt.subtitle || "").trim(),
        description: (opt.description || "").trim(),
        whoIsItFor: (opt.whoIsItFor || DEFAULT_WHO_IS_IT_FOR).trim(),
        whatsProvided:
          Array.isArray(opt.whatsProvided) && opt.whatsProvided.length > 0
            ? opt.whatsProvided.map((p) => String(p).trim()).filter(Boolean).slice(0, 4)
            : [...DEFAULT_WHATS_PROVIDED],
        highlights: Array.isArray(opt.highlights)
          ? opt.highlights.map((h) => String(h).trim()).filter(Boolean).slice(0, 4)
          : [],
        foodOrNotes: (opt.foodOrNotes || "Bring your laptop. Open to all majors.").trim(),
        rsvpUrl: opt.rsvpUrl || "https://tudev.org/events",
        repoUrl: opt.repoUrl || "https://github.com/tudev",
      })),
    };
  }

  return {
    provider: "local-template-fallback",
    options: buildDeterministicDraftOptions(params),
    warning: process.env.GEMINI_API_KEY
      ? "Gemini API was temporarily unavailable; generated 5 grounded TUDev draft options locally from your planning tab."
      : "GEMINI_API_KEY is not configured; generated 5 grounded TUDev draft options locally from your planning tab.",
  };
}

export async function reviseAnnouncementDraft(params: {
  currentForm: AnnouncementFormInput;
  feedback: string;
  tabTitle?: string;
  tabContent?: string;
}): Promise<DraftRevisionResult> {
  const feedbackClean = params.feedback.trim();
  const prompt = `Revise the current TUDev workshop announcement draft based on the President/officer feedback below. Stay strictly grounded in the confirmed event details and planning notes, keep TUDev's calm, direct voice, never mention default presenter/President unless a guest speaker is explicitly specified, and do not invent unconfirmed food/drinks or details.

Current Draft:
- Title: ${params.currentForm.title}
- Subtitle: ${params.currentForm.subtitle}
- Description: ${params.currentForm.description}
- Who is it for: ${params.currentForm.whoIsItFor || DEFAULT_WHO_IS_IT_FOR}
- What's provided: ${JSON.stringify(params.currentForm.whatsProvided ?? DEFAULT_WHATS_PROVIDED)}
- Highlights: ${JSON.stringify(params.currentForm.highlights)}
- Food / Notes: ${params.currentForm.foodOrNotes}
- RSVP URL: ${params.currentForm.rsvpUrl}
- Repo URL: ${params.currentForm.repoUrl}

Feedback / Suggestions to Apply:
"""
${feedbackClean}
"""

Workshop Planning Doc Context (${params.tabTitle || "Notes"}):
"""
${(params.tabContent || "").slice(0, 4000)}
"""

Return JSON with this exact shape:
{
  "title": "updated title",
  "subtitle": "updated short tagline",
  "description": "updated 2-4 sentence description",
  "whoIsItFor": "updated 1-sentence audience line",
  "whatsProvided": ["provided item 1", "provided item 2", "provided item 3"],
  "highlights": ["bullet 1", "bullet 2", "bullet 3"],
  "foodOrNotes": "updated practical note",
  "rsvpUrl": "url",
  "repoUrl": "url",
  "summaryOfChanges": "1 concise sentence explaining what changed"
}`;

  const ai = await callGeminiJson<{
    title?: string;
    subtitle?: string;
    description?: string;
    whoIsItFor?: string;
    whatsProvided?: string[];
    highlights?: string[];
    foodOrNotes?: string;
    rsvpUrl?: string;
    repoUrl?: string;
    summaryOfChanges?: string;
  }>(prompt);

  if (ai?.data?.description) {
    return {
      provider: `gemini (${ai.model})`,
      revised: {
        title: (ai.data.title || params.currentForm.title).trim(),
        subtitle: (ai.data.subtitle || params.currentForm.subtitle).trim(),
        description: ai.data.description.trim(),
        whoIsItFor: (ai.data.whoIsItFor || params.currentForm.whoIsItFor || DEFAULT_WHO_IS_IT_FOR).trim(),
        whatsProvided:
          Array.isArray(ai.data.whatsProvided) && ai.data.whatsProvided.length > 0
            ? ai.data.whatsProvided.map((p) => String(p).trim()).filter(Boolean)
            : (params.currentForm.whatsProvided ?? [...DEFAULT_WHATS_PROVIDED]),
        highlights: Array.isArray(ai.data.highlights)
          ? ai.data.highlights.map((h) => String(h).trim()).filter(Boolean)
          : params.currentForm.highlights,
        foodOrNotes: (ai.data.foodOrNotes || params.currentForm.foodOrNotes).trim(),
        rsvpUrl: ai.data.rsvpUrl || params.currentForm.rsvpUrl,
        repoUrl: ai.data.repoUrl || params.currentForm.repoUrl,
      },
      summaryOfChanges: ai.data.summaryOfChanges || "Applied feedback to draft copy.",
    };
  }

  // Deterministic fallback when GEMINI_API_KEY is not set
  const updatedNotes = params.currentForm.foodOrNotes
    ? `${params.currentForm.foodOrNotes} (${feedbackClean})`
    : feedbackClean;
  return {
    provider: "local-fallback",
    revised: {
      title: params.currentForm.title,
      subtitle: params.currentForm.subtitle,
      description: `${params.currentForm.description.trim()} ${feedbackClean}`,
      whoIsItFor: params.currentForm.whoIsItFor || DEFAULT_WHO_IS_IT_FOR,
      whatsProvided: params.currentForm.whatsProvided ?? [...DEFAULT_WHATS_PROVIDED],
      highlights: params.currentForm.highlights,
      foodOrNotes: updatedNotes,
      rsvpUrl: params.currentForm.rsvpUrl,
      repoUrl: params.currentForm.repoUrl,
    },
    summaryOfChanges: "Incorporated feedback locally (add GEMINI_API_KEY for full AI rewriting).",
    warning: "GEMINI_API_KEY is not configured; applied feedback directly so you can edit cleanly.",
  };
}
