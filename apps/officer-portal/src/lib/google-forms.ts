import type { forms_v1 } from "googleapis";
import { cleanEventTitle, resolvePublicSpeaker } from "./announcements.ts";

export interface WorkshopRsvpFormInput {
  eventId?: string;
  title: string;
  dateLabel?: string;
  timeLabel?: string;
  locationLabel?: string;
  description?: string;
  partnerName?: string;
  guestSpeaker?: string;
  includeFoodQuestion?: boolean;
}

export interface GeneratedRsvpFormResult {
  mode: "live" | "demo";
  formId: string;
  title: string;
  responderUri: string;
  editUrl: string;
  sheetUrl?: string;
  sharedWithClubEmail: boolean;
  publishedImmediately: boolean;
  note: string;
}

export function buildWorkshopFormTitle(input: WorkshopRsvpFormInput): string {
  const cleanTitle = cleanEventTitle(input.title || "TUDev Workshop");
  const partner = (input.partnerName || "").trim();
  const prefix = partner ? `TUDev x ${partner} RSVP` : "TUDev RSVP";
  return `${prefix}: ${cleanTitle}`;
}

export function buildWorkshopFormDescription(input: WorkshopRsvpFormInput): string {
  const cleanTitle = cleanEventTitle(input.title || "TUDev Workshop");
  const partner = (input.partnerName || "").trim();
  const guestSpeaker = resolvePublicSpeaker(input.guestSpeaker);
  const whenParts = [input.dateLabel?.trim(), input.timeLabel?.trim()].filter(Boolean);
  const lines: string[] = [
    partner
      ? `RSVP for ${partner} x TUDev: ${cleanTitle}.`
      : `RSVP for ${cleanTitle} with TUDev.`,
    "",
  ];
  if (whenParts.length) {
    lines.push(`When: ${whenParts.join(" | ")}`);
  }
  if (input.locationLabel?.trim()) {
    lines.push(`Where: ${input.locationLabel.trim()}`);
  }
  if (guestSpeaker) {
    lines.push(`Guest Speaker: ${guestSpeaker}`);
  }
  if (input.description?.trim()) {
    lines.push("", input.description.trim());
  }
  lines.push(
    "",
    "Open to all Temple students across majors and experience levels. Please RSVP with your Temple (@temple.edu) email."
  );
  return lines.join("\n").trim();
}

/**
 * Build Google Forms API v1 batchUpdate requests for a standard TUDev Workshop RSVP form.
 * Enforces TUDev rules: requires Temple email, collects AccessNet for Suitable tracking,
 * and omits dietary/food questions unless explicitly confirmed.
 */
export function buildWorkshopRsvpBatchRequests(
  input: WorkshopRsvpFormInput
): forms_v1.Schema$Request[] {
  const description = buildWorkshopFormDescription(input);
  const requests: forms_v1.Schema$Request[] = [
    {
      updateFormInfo: {
        info: {
          description,
        },
        updateMask: "description",
      },
    },
  ];

  const items: Array<{
    title: string;
    description?: string;
    questionItem: forms_v1.Schema$QuestionItem;
  }> = [
    {
      title: "Full Name",
      questionItem: {
        question: {
          required: true,
          textQuestion: { paragraph: false },
        },
      },
    },
    {
      title: "Temple Email (@temple.edu)",
      description: "Must use your Temple University email address (e.g., tux12345@temple.edu).",
      questionItem: {
        question: {
          required: true,
          textQuestion: { paragraph: false },
        },
      },
    },
    {
      title: "Temple AccessNet Username (Optional)",
      description: "e.g., tux12345 — helps us log attendance cleanly for Suitable / STARS.",
      questionItem: {
        question: {
          required: false,
          textQuestion: { paragraph: false },
        },
      },
    },
    {
      title: "Major & Expected Graduation Year",
      description: "e.g., Computer Science, Class of 2028",
      questionItem: {
        question: {
          required: false,
          textQuestion: { paragraph: false },
        },
      },
    },
    {
      title: "Experience Level with This Topic",
      questionItem: {
        question: {
          required: true,
          choiceQuestion: {
            type: "RADIO",
            options: [
              { value: "Complete Beginner" },
              { value: "Some Experience" },
              { value: "Intermediate" },
              { value: "Advanced" },
            ],
          },
        },
      },
    },
    {
      title: "Any questions or specific topics you hope we cover?",
      questionItem: {
        question: {
          required: false,
          textQuestion: { paragraph: true },
        },
      },
    },
  ];

  if (input.includeFoodQuestion) {
    items.push({
      title: "Dietary Restrictions or Food Allergies",
      description: "Optional — share any allergies or dietary needs for refreshments.",
      questionItem: {
        question: {
          required: false,
          textQuestion: { paragraph: false },
        },
      },
    });
  }

  items.forEach((item, index) => {
    requests.push({
      createItem: {
        item: {
          title: item.title,
          description: item.description,
          questionItem: item.questionItem,
        },
        location: { index },
      },
    });
  });

  return requests;
}
