"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Calendar,
  CalendarPlus,
  Camera,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  Globe,
  Mail,
  MessageSquare,
  MessageSquarePlus,
  Palette,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wand2,
} from "lucide-react";
import type { AnnouncementDraftOption, FeedbackEntry } from "@/lib/ai-drafts";
import {
  buildAnnouncementBundle,
  clubEventToAnnouncementInput,
  DEFAULT_WHATS_PROVIDED,
  DEFAULT_WHO_IS_IT_FOR,
  TEMPLATE_STYLE_LABELS,
  type AnnouncementCategory,
  type AnnouncementChannelKey,
  type AnnouncementFormInput,
  type AnnouncementTemplateStyle,
  type ConcreteTemplateStyle,
} from "@/lib/announcements";
import type { PlanningDocData } from "@/lib/demo-data";
import { renderBannerFlyerDataUrl, renderInstagramFlyerDataUrl } from "@/lib/flyer-canvas";
import type { PublishChannelResult } from "@/lib/publishers";
import type { ClubEvent, EventComplexity, EventType, PortalUser } from "@/lib/types";
import { formatDay } from "@/lib/format";

interface AnnouncementsStudioProps {
  events: ClubEvent[];
  opsDocUrl: string;
  initialPlanningDoc: PlanningDocData;
  user: PortalUser;
  canApprovePublish: boolean;
}

type ChannelTab = AnnouncementChannelKey;

type StepId = 1 | 2 | 3 | 4 | 5;

const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 1, label: "Workshop", hint: "Date & calendar" },
  { id: 2, label: "Planning notes", hint: "From the Google Doc" },
  { id: 3, label: "Write the post", hint: "Pick a tone, edit" },
  { id: 4, label: "Preview channels", hint: "5 places + flyers" },
  { id: 5, label: "Approve & publish", hint: "President only" },
];

const TEMPLATE_OPTIONS: { value: AnnouncementTemplateStyle; label: string }[] = [
  { value: "auto", label: TEMPLATE_STYLE_LABELS.auto },
  { value: "community_promo", label: TEMPLATE_STYLE_LABELS.community_promo },
  { value: "cst_formal", label: TEMPLATE_STYLE_LABELS.cst_formal },
  { value: "short_direct", label: TEMPLATE_STYLE_LABELS.short_direct },
];

const CONCRETE_TEMPLATE_OPTIONS: { value: ConcreteTemplateStyle; label: string }[] = [
  { value: "community_promo", label: "Community / Event Promo (Who / When & Where / Why / Provided)" },
  { value: "cst_formal", label: "CST Dept / Formal Newsletter" },
  { value: "short_direct", label: "Short & Direct" },
];

const CATEGORY_OPTIONS: { value: AnnouncementCategory; label: string }[] = [
  { value: "workshop", label: "Biweekly Workshop" },
  { value: "collab", label: "Club Collaboration (e.g., ACM-W)" },
  { value: "partner_event", label: "Partner Club Event Share" },
  { value: "general", label: "General Announcement" },
  { value: "recap", label: "Post-Workshop Recap" },
];

function categoryToSheetType(cat: AnnouncementCategory): EventType {
  if (cat === "collab") return "Club Collab";
  if (cat === "partner_event") return "Partner Event";
  if (cat === "general") return "Special Event";
  return "Workshop";
}

export function AnnouncementsStudio({
  events: initialEvents,
  opsDocUrl,
  initialPlanningDoc,
  user,
  canApprovePublish,
}: AnnouncementsStudioProps) {
  const [events, setEvents] = useState<ClubEvent[]>(initialEvents);
  const firstEvent = events[0];

  // Step 1: Workshop Topic & Calendar Scheduling State
  const [scheduleMode, setScheduleMode] = useState<"existing" | "new">("existing");
  const [selectedId, setSelectedId] = useState<string>(firstEvent?.id ?? "");
  const [complexity, setComplexity] = useState<EventComplexity>(
    firstEvent?.complexity ?? "Simple"
  );
  const [form, setForm] = useState<AnnouncementFormInput>(() =>
    firstEvent
      ? clubEventToAnnouncementInput(firstEvent)
      : {
          eventId: "EVT-01",
          category: "workshop",
          templateStyle: "auto",
          channelTemplates: {},
          title: "Spring 2027 Kickoff Workshop",
          subtitle: "Hands-on Temple student developer session in SERC.",
          description:
            "Join TUDev for our Spring 2027 kickoff workshop. Open to all Temple students across majors and experience levels.",
          whoIsItFor: DEFAULT_WHO_IS_IT_FOR,
          whatsProvided: [...DEFAULT_WHATS_PROVIDED],
          date: "2027-01-20",
          startTime: "5:00 PM",
          endTime: "6:30 PM",
          location: "SERC Classroom/Lab",
          speaker: "",
          partnerOrg: "",
          rsvpUrl: "https://tudev.org/events",
          repoUrl: "https://github.com/tudev",
          foodOrNotes: "Bring your laptop. Open to all Temple majors and experience levels.",
          highlights: [
            "Hands-on walkthrough and live coding",
            "Open Q&A with TUDev officers and members",
          ],
          roleMentions: ["undergrad"],
          cstRecipients: ["CST_COMMUNICATIONS_TBD@temple.edu"],
          cstCc: ["tuf00001@temple.edu"],
        }
  );
  const [schedulingCal, setSchedulingCal] = useState(false);
  const [calendarFeedback, setCalendarFeedback] = useState<{
    synced: boolean;
    note: string;
    link?: string;
    eventId: string;
  } | null>(null);

  // Step 2: Shared Multi-Tab Workshop Planning Google Doc
  const [planningDoc, setPlanningDoc] = useState<PlanningDocData>(initialPlanningDoc);
  const [docUrlInput, setDocUrlInput] = useState<string>(initialPlanningDoc.url);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [selectedTabId, setSelectedTabId] = useState<string>(
    initialPlanningDoc.tabs[0]?.tabId ?? ""
  );
  const [customNotesOverride, setCustomNotesOverride] = useState<string>("");

  // Step 3: AI Draft Options (TUDev Bot Style) + Feedback / Suggestions Box
  const [generatingDrafts, setGeneratingDrafts] = useState(false);
  const [draftProvider, setDraftProvider] = useState<string | null>(null);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const [draftOptions, setDraftOptions] = useState<AnnouncementDraftOption[]>([]);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [feedbackInput, setFeedbackInput] = useState<string>("");
  const [feedbackLog, setFeedbackLog] = useState<FeedbackEntry[]>([]);
  const [revisingDraft, setRevisingDraft] = useState(false);
  const [copyConfirmed, setCopyConfirmed] = useState(false);

  // Step 4: Auto-Formatted Multi-Platform Preview + Live PNG Flyers
  const [activeTab, setActiveTab] = useState<ChannelTab>("discord");
  const [squareFlyerUrl, setSquareFlyerUrl] = useState<string | null>(null);
  const [bannerFlyerUrl, setBannerFlyerUrl] = useState<string | null>(null);

  // Step 5: President Approval & Auto-Publish
  const [pubDiscord, setPubDiscord] = useState(true);
  const [pubSocialKit, setPubSocialKit] = useState(true);
  const [pubEmail, setPubEmail] = useState(true);
  const [pubEmailMode, setPubEmailMode] = useState<"draft" | "send">("send");
  const [pubWebsite, setPubWebsite] = useState(true);
  const [pubWebsiteStatus, setPubWebsiteStatus] = useState<"draft" | "published">("published");
  const [pubCalendar, setPubCalendar] = useState(true);
  const [pubInstagramMeta, setPubInstagramMeta] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [creatingRsvpForm, setCreatingRsvpForm] = useState(false);
  const [generatedRsvpEditUrl, setGeneratedRsvpEditUrl] = useState<string | null>(null);
  const [publishResults, setPublishResults] = useState<{
    approvedBy: string;
    approvedAt: string;
    results: PublishChannelResult[];
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<StepId>(1);

  function goToStep(step: StepId) {
    setActiveStep(step);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleAutoCreateRsvpForm() {
    if (!form.title.trim()) {
      showToast("Enter a workshop topic first.");
      return;
    }
    setCreatingRsvpForm(true);
    try {
      const res = await fetch("/api/flyers/rsvp-form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: form.eventId,
          title: form.title,
          dateLabel: form.date,
          timeLabel: `${form.startTime} - ${form.endTime} ET`,
          locationLabel: form.location,
          description: form.description,
          partnerName: form.partnerOrg,
          guestSpeaker: form.speaker,
          includeFoodQuestion: false,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        form?: { responderUri: string; editUrl: string; title: string };
      };
      if (!res.ok || !data.form) {
        showToast(data.error || "Could not create Google Form.");
        return;
      }
      setForm((p) => ({ ...p, rsvpUrl: data.form!.responderUri }));
      setGeneratedRsvpEditUrl(data.form.editUrl);
      showToast("Created RSVP Google Form & updated all channels + flyer QR!");
    } finally {
      setCreatingRsvpForm(false);
    }
  }

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedId) ?? null,
    [events, selectedId]
  );

  const selectedPlanningTab = useMemo(
    () => planningDoc.tabs.find((t) => t.tabId === selectedTabId) ?? planningDoc.tabs[0] ?? null,
    [planningDoc.tabs, selectedTabId]
  );

  const effectiveTabContent = customNotesOverride || selectedPlanningTab?.content || "";
  const bundle = useMemo(() => buildAnnouncementBundle(form), [form]);

  // Render live branded PNG flyers client-side whenever form changes (honors saved Flyer Studio designs)
  useEffect(() => {
    let cancelled = false;
    Promise.all([renderInstagramFlyerDataUrl(form), renderBannerFlyerDataUrl(form)]).then(
      ([igUrl, bannerUrl]) => {
        if (!cancelled) {
          setSquareFlyerUrl(igUrl);
          setBannerFlyerUrl(bannerUrl);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [form]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800);
  }

  function handleSelectPreset(eventId: string) {
    setScheduleMode("existing");
    setSelectedId(eventId);
    const ev = events.find((e) => e.id === eventId);
    if (ev) {
      setComplexity(ev.complexity);
      setForm(clubEventToAnnouncementInput(ev));
      setCopyConfirmed(false);
      setPublishResults(null);
      // Auto-match planning doc tab if tab title contains EVT-XX
      const matchingTab = planningDoc.tabs.find((t) =>
        t.title.toLowerCase().includes(ev.id.toLowerCase())
      );
      if (matchingTab) {
        setSelectedTabId(matchingTab.tabId);
        setCustomNotesOverride("");
      }
    }
  }

  function handleStartNewWorkshop() {
    setScheduleMode("new");
    setSelectedId("");
    setComplexity("Simple");
    setCopyConfirmed(false);
    setPublishResults(null);
    setCalendarFeedback(null);
    setForm((prev) => ({
      ...prev,
      eventId: "",
      category: "workshop",
      templateStyle: prev.templateStyle ?? "auto",
      channelTemplates: {},
      title: "",
      subtitle: "Hands-on TUDev workshop in SERC.",
      description: "",
      whoIsItFor: DEFAULT_WHO_IS_IT_FOR,
      whatsProvided: [...DEFAULT_WHATS_PROVIDED],
      date: "2027-02-10",
      startTime: "5:00 PM",
      endTime: "6:30 PM",
      location: "SERC Classroom/Lab",
      speaker: "",
      partnerOrg: "",
    }));
  }

  async function handleConfirmAndAddToCalendar() {
    if (!form.title.trim() || !form.date.trim()) {
      showToast("Enter a workshop topic and date first.");
      return;
    }
    setSchedulingCal(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: scheduleMode === "existing" ? form.eventId : undefined,
          title: form.title,
          type: categoryToSheetType(form.category),
          complexity,
          date: form.date,
          startTime: form.startTime,
          endTime: form.endTime,
          leadPresenter: form.speaker.trim() || "Alex Rivera (President)",
          preferredRoom: form.location,
          confirmedRoom: form.location.toLowerCase().includes("tbd") ? "" : form.location,
          notes: form.description || form.subtitle,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        event?: ClubEvent;
        snapshot?: { events: ClubEvent[] };
        calendar?: { synced: boolean; link?: string; note: string };
      };
      if (!res.ok || !data.ok) {
        showToast(data.error || "Could not schedule workshop.");
        return;
      }
      if (data.snapshot?.events) {
        setEvents(data.snapshot.events);
      }
      if (data.event) {
        setScheduleMode("existing");
        setSelectedId(data.event.id);
        setForm((prev) => ({ ...prev, eventId: data.event!.id }));
        setCalendarFeedback({
          synced: Boolean(data.calendar?.synced),
          note: data.calendar?.note || "Saved to Master Schedule Sheet.",
          link: data.calendar?.link,
          eventId: data.event.id,
        });
      }
      showToast(`Confirmed ${data.event?.id || "workshop"} & synced to Calendar`);
    } finally {
      setSchedulingCal(false);
    }
  }

  async function handleReloadPlanningDoc() {
    setLoadingDoc(true);
    try {
      const res = await fetch(
        `/api/announcements/planning-doc?docId=${encodeURIComponent(docUrlInput.trim())}`
      );
      const data = (await res.json()) as { ok?: boolean; doc?: PlanningDocData; error?: string };
      if (!res.ok || !data.doc) {
        showToast(data.error || "Failed to load planning doc.");
        return;
      }
      setPlanningDoc(data.doc);
      setDocUrlInput(data.doc.url);
      setSelectedTabId(data.doc.tabs[0]?.tabId ?? "");
      setCustomNotesOverride("");
      showToast(`Loaded ${data.doc.tabs.length} tabs from "${data.doc.title}"`);
    } finally {
      setLoadingDoc(false);
    }
  }

  async function handleGenerateAiDrafts() {
    if (!form.title.trim()) {
      showToast("Pick a workshop topic in step 1 first.");
      goToStep(1);
      return;
    }
    setGeneratingDrafts(true);
    setDraftWarning(null);
    try {
      const res = await fetch("/api/announcements/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          title: form.title,
          category: form.category,
          date: form.date,
          startTime: form.startTime,
          endTime: form.endTime,
          location: form.location,
          speaker: form.speaker,
          partnerOrg: form.partnerOrg,
          tabTitle: selectedPlanningTab?.title || "Workshop Notes",
          tabContent: effectiveTabContent,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        provider?: string;
        warning?: string;
        options?: AnnouncementDraftOption[];
      };
      if (!res.ok || !data.options) {
        showToast(data.error || "Could not generate drafts.");
        return;
      }
      setDraftOptions(data.options);
      setDraftProvider(data.provider || null);
      setDraftWarning(data.warning || null);
      if (data.options[0]) {
        applyOptionToForm(data.options[0]);
      }
      setCopyConfirmed(false);
      showToast(`Crafted ${data.options.length} TUDev-voice draft options`);
      goToStep(3);
    } finally {
      setGeneratingDrafts(false);
    }
  }

  function applyOptionToForm(opt: AnnouncementDraftOption) {
    setSelectedOptionId(opt.id);
    setCopyConfirmed(false);
    setForm((prev) => ({
      ...prev,
      title: opt.title || prev.title,
      subtitle: opt.subtitle || prev.subtitle,
      description: opt.description || prev.description,
      whoIsItFor: opt.whoIsItFor || prev.whoIsItFor || DEFAULT_WHO_IS_IT_FOR,
      whatsProvided:
        opt.whatsProvided && opt.whatsProvided.length
          ? opt.whatsProvided
          : (prev.whatsProvided ?? [...DEFAULT_WHATS_PROVIDED]),
      highlights: opt.highlights.length ? opt.highlights : prev.highlights,
      foodOrNotes: opt.foodOrNotes || prev.foodOrNotes,
      rsvpUrl: opt.rsvpUrl || prev.rsvpUrl,
      repoUrl: opt.repoUrl || prev.repoUrl,
    }));
  }

  function addFeedbackNoteOnly() {
    const text = feedbackInput.trim();
    if (!text) return;
    setFeedbackLog((prev) => [
      {
        id: `fb-${Date.now()}`,
        author: user.name,
        text,
        createdAt: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
        applied: false,
      },
      ...prev,
    ]);
    setFeedbackInput("");
    showToast("Saved feedback note");
  }

  async function handleApplyFeedbackWithAi() {
    const text = feedbackInput.trim();
    if (!text) {
      showToast("Type feedback or a suggestion first.");
      return;
    }
    setRevisingDraft(true);
    try {
      const res = await fetch("/api/announcements/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revise",
          currentForm: form,
          feedback: text,
          tabTitle: selectedPlanningTab?.title,
          tabContent: effectiveTabContent,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        provider?: string;
        warning?: string;
        summaryOfChanges?: string;
        revised?: {
          title: string;
          subtitle: string;
          description: string;
          whoIsItFor?: string;
          whatsProvided?: string[];
          highlights: string[];
          foodOrNotes: string;
          rsvpUrl?: string;
          repoUrl?: string;
        };
      };
      if (!res.ok || !data.revised) {
        showToast(data.error || "Could not apply feedback.");
        return;
      }
      setForm((prev) => ({
        ...prev,
        title: data.revised!.title,
        subtitle: data.revised!.subtitle,
        description: data.revised!.description,
        whoIsItFor: data.revised!.whoIsItFor || prev.whoIsItFor || DEFAULT_WHO_IS_IT_FOR,
        whatsProvided:
          data.revised!.whatsProvided && data.revised!.whatsProvided.length
            ? data.revised!.whatsProvided
            : (prev.whatsProvided ?? [...DEFAULT_WHATS_PROVIDED]),
        highlights: data.revised!.highlights,
        foodOrNotes: data.revised!.foodOrNotes,
        rsvpUrl: data.revised!.rsvpUrl || prev.rsvpUrl,
        repoUrl: data.revised!.repoUrl || prev.repoUrl,
      }));
      setFeedbackLog((prev) => [
        {
          id: `fb-${Date.now()}`,
          author: user.name,
          text: `${text} → ${data.summaryOfChanges || "Applied"}`,
          createdAt: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }),
          applied: true,
        },
        ...prev,
      ]);
      setFeedbackInput("");
      setCopyConfirmed(false);
      if (data.warning) setDraftWarning(data.warning);
      showToast(data.summaryOfChanges || "Applied feedback to draft");
    } finally {
      setRevisingDraft(false);
    }
  }

  async function handleConfirmCopyForAllPlatforms() {
    setCopyConfirmed(true);
    if (selectedEvent) {
      await fetch("/api/events", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventId: selectedEvent.id,
          announcementStatus: "Draft Pending Approval",
        }),
      }).catch(() => null);
    }
    showToast("Copy confirmed — all 5 platforms formatted and ready for approval");
    goToStep(4);
  }

  async function handleApproveAndAutoPublish() {
    if (!canApprovePublish) {
      showToast("Only the TUDev President or Club Admin can approve and auto-publish.");
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch("/api/announcements/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          form,
          confirmApproved: true,
          options: {
            discord: pubDiscord,
            stageSocialKit: pubSocialKit,
            email: pubEmail,
            emailMode: pubEmailMode,
            website: pubWebsite,
            websiteStatus: pubWebsiteStatus,
            calendar: pubCalendar,
            instagramMetaApi: pubInstagramMeta,
            bannerDataUrl: bannerFlyerUrl || undefined,
            squareDataUrl: squareFlyerUrl || undefined,
          },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        approvedBy?: string;
        approvedAt?: string;
        results?: PublishChannelResult[];
        snapshot?: { events: ClubEvent[] };
      };
      if (!res.ok || !data.results) {
        showToast(data.error || "Publish failed.");
        return;
      }
      if (data.snapshot?.events) {
        setEvents(data.snapshot.events);
      }
      setPublishResults({
        approvedBy: data.approvedBy || user.name,
        approvedAt: data.approvedAt || new Date().toISOString(),
        results: data.results,
      });
      showToast("Approval executed across selected platforms");
    } finally {
      setPublishing(false);
    }
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied`);
    } catch {
      showToast("Clipboard unavailable");
    }
  }

  function downloadDataUrl(dataUrl: string | null, filename: string) {
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    a.click();
    showToast(`Downloaded ${filename}`);
  }

  function downloadEventJson() {
    const jsonText = JSON.stringify(bundle.eventJson, null, 2) + "\n";
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(form.eventId || "tudev_event").toLowerCase()}_event.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Downloaded event.json for tudev-announce");
  }

  const cliScript = [
    "# Optional CLI mirror (tudev/tudev-announce):",
    bundle.cliCommands.draftFromJson,
    bundle.cliCommands.approve,
    bundle.cliCommands.publish,
  ].join("\n");


  const selectedPublishCount = [
    pubDiscord,
    pubSocialKit,
    pubEmail,
    pubWebsite,
    pubCalendar,
    pubInstagramMeta,
  ].filter(Boolean).length;

  const stepDone: Record<StepId, boolean> = {
    1: Boolean(calendarFeedback || (form.title.trim() && form.date)),
    2: draftOptions.length > 0,
    3: copyConfirmed,
    4: copyConfirmed && (activeStep === 5 || Boolean(publishResults)),
    5: Boolean(publishResults),
  };
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Announce a workshop</h1>
          <p>
            Five short steps, one at a time. Nothing posts until the President approves in the
            last step.
          </p>
        </div>
        <div className="toolbar">
          <a href={planningDoc.url} target="_blank" rel="noreferrer" className="btn btn-secondary">
            <BookOpen size={14} />
            <span>Workshop Planning Doc</span>
            <ExternalLink size={13} />
          </a>
          <a href={opsDocUrl} target="_blank" rel="noreferrer" className="btn btn-secondary">
            <span>Track E Templates</span>
            <ExternalLink size={13} />
          </a>
        </div>
      </div>

      {/* Workflow stepper: one step visible at a time */}
      <nav className="stepper" aria-label="Announcement steps">
        <ol>
          {STEPS.map((step) => {
            const done = stepDone[step.id];
            const current = activeStep === step.id;
            return (
              <li key={step.id}>
                <button
                  type="button"
                  className={`stepper-item${current ? " current" : ""}${done ? " done" : ""}`}
                  aria-current={current ? "step" : undefined}
                  onClick={() => goToStep(step.id)}
                >
                  <span className="stepper-num" aria-hidden="true">
                    {done && !current ? <CheckCircle2 size={14} /> : step.id}
                  </span>
                  <span className="stepper-text">
                    <span className="stepper-label">{step.label}</span>
                    <span className="stepper-hint">
                      {current ? "In progress" : done ? "Done" : step.hint}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="stepper-context">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span>
            {selectedEvent ? (
              <>
                <strong>{form.title || selectedEvent.title}</strong> · {formatDay(form.date)} ·{" "}
                {form.location}
              </>
            ) : (
              <strong>{form.title || "New workshop"}</strong>
            )}
          </span>
          <span className="chip chip-info">
            {TEMPLATE_STYLE_LABELS[form.templateStyle ?? "auto"]}
          </span>
          {(squareFlyerUrl || bannerFlyerUrl) && <span className="chip chip-ok">Flyer ready</span>}
        </div>
        <span className={`chip ${canApprovePublish ? "chip-ok" : "chip-neutral"}`}>
          <ShieldCheck size={12} />
          {canApprovePublish ? "You can approve & publish" : "You can draft · President publishes"}
        </span>
      </div>

      {/* ================================================================= */}
      {/* STEP 1 + STEP 2: Confirm Workshop Date & Read Workshop Planning Doc */}
      {/* ================================================================= */}
      <div className="step-stage">
        {/* STEP 1 */}
        {activeStep === 1 && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Pick the workshop</h2>
              <p>
                Update an existing Spring 2027 slot or add a brand-new workshop date directly to
                the Master Schedule Sheet &amp; <span className="mono">tudev-ops@example.com</span>{" "}
                Calendar.
              </p>
            </div>
            <div className="toolbar">
              <button
                type="button"
                className={`btn btn-sm ${scheduleMode === "existing" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => {
                  setScheduleMode("existing");
                  if (!selectedId && events[0]) handleSelectPreset(events[0].id);
                }}
              >
                Existing Slot
              </button>
              <button
                type="button"
                className={`btn btn-sm ${scheduleMode === "new" ? "btn-primary" : "btn-secondary"}`}
                onClick={handleStartNewWorkshop}
                id="new-workshop-btn"
              >
                + New Date
              </button>
            </div>
          </div>

          <div className="panel-body" style={{ display: "grid", gap: 12 }}>
            {scheduleMode === "existing" && (
              <div>
                <label className="field-label" htmlFor="step1-preset">
                  Select Master Schedule Slot
                </label>
                <select
                  id="step1-preset"
                  className="field-input"
                  value={selectedId}
                  onChange={(e) => handleSelectPreset(e.target.value)}
                >
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.id}: {ev.title.replace(/\s*\[.*?\]/g, "")} ({ev.date}) — {ev.status}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="step1-title">
                  Confirmed Workshop Topic / Title
                </label>
                <input
                  id="step1-title"
                  className="field-input"
                  placeholder="e.g., Build & Deploy Your First REST API"
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="step1-category">
                  Event Type
                </label>
                <select
                  id="step1-category"
                  className="field-input"
                  value={form.category}
                  onChange={(e) => {
                    const cat = e.target.value as AnnouncementCategory;
                    setForm((p) => ({ ...p, category: cat }));
                    setComplexity(cat === "collab" ? "Complex (Food/Large)" : "Simple");
                  }}
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid-3">
              <div>
                <label className="field-label" htmlFor="step1-date">
                  Workshop Date
                </label>
                <input
                  id="step1-date"
                  type="date"
                  className="field-input mono"
                  value={form.date}
                  onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="step1-start">
                  Start Time (ET)
                </label>
                <input
                  id="step1-start"
                  className="field-input"
                  value={form.startTime}
                  onChange={(e) => setForm((p) => ({ ...p, startTime: e.target.value }))}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="step1-end">
                  End Time (ET)
                </label>
                <input
                  id="step1-end"
                  className="field-input"
                  value={form.endTime}
                  onChange={(e) => setForm((p) => ({ ...p, endTime: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="step1-room">
                  SERC Room / Location
                </label>
                <input
                  id="step1-room"
                  className="field-input"
                  value={form.location}
                  onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="step1-speaker">
                  Guest / Notable Speaker (optional)
                </label>
                <input
                  id="step1-speaker"
                  className="field-input"
                  placeholder="Leave blank for standard TUDev workshop"
                  value={form.speaker}
                  onChange={(e) => setForm((p) => ({ ...p, speaker: e.target.value }))}
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div>
                <label className="field-label" htmlFor="step1-partner">
                  Partner Org (if collab/partner event)
                </label>
                <input
                  id="step1-partner"
                  className="field-input"
                  placeholder="Optional (e.g., ACM-W Temple)"
                  value={form.partnerOrg}
                  onChange={(e) => setForm((p) => ({ ...p, partnerOrg: e.target.value }))}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="step1-complexity">
                  25Live Lead-Time Tier
                </label>
                <select
                  id="step1-complexity"
                  className="field-input"
                  value={complexity}
                  onChange={(e) => setComplexity(e.target.value as EventComplexity)}
                >
                  <option value="Simple">Simple (T-14 prep / T-10 cutoff)</option>
                  <option value="Complex (Food/Large)">Complex / Food (T-28 prep)</option>
                </select>
              </div>
            </div>

            <div className="toolbar" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={schedulingCal}
                onClick={handleConfirmAndAddToCalendar}
                id="confirm-add-calendar-btn"
              >
                <CalendarPlus size={15} />
                <span>
                  {schedulingCal
                    ? "Saving to Sheet & Calendar..."
                    : scheduleMode === "new"
                      ? "Add Workshop to Sheet & Calendar"
                      : "Confirm Workshop & Sync Calendar"}
                </span>
              </button>
              {selectedEvent && (
                <span className="badge badge-neutral">
                  25Live: {selectedEvent.status} • Cutoff {selectedEvent.cutoffDate}
                </span>
              )}
            </div>

            {calendarFeedback && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "var(--radius-sm)",
                  background: calendarFeedback.synced ? "var(--ok-bg)" : "var(--info-bg)",
                  border: `1px solid ${calendarFeedback.synced ? "var(--ok-border)" : "var(--info-border)"}`,
                  fontSize: 12.5,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <span>
                  <strong>{calendarFeedback.eventId}:</strong> {calendarFeedback.note}
                </span>
                {calendarFeedback.link && (
                  <a
                    href={calendarFeedback.link}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <span>Open Calendar Event</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            )}
          </div>
        </section>
        )}

        {/* STEP 2 */}
        {activeStep === 2 && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Pull in planning notes</h2>
              <p>
                Select any tab from your multi-tab Google Doc to ground the AI announcement
                drafter in your real outline.
              </p>
            </div>
            <span className={`badge ${planningDoc.mode === "live" ? "badge-ok" : "badge-warn"}`}>
              {planningDoc.mode === "live" ? "Live Google Doc" : "Preview Tabs"}
            </span>
          </div>

          <div className="panel-body" style={{ display: "grid", gap: 12 }}>
            <div>
              <label className="field-label" htmlFor="planning-doc-url">
                Shared Workshop Planning Doc URL or ID
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="planning-doc-url"
                  className="field-input mono"
                  value={docUrlInput}
                  onChange={(e) => setDocUrlInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={loadingDoc}
                  onClick={handleReloadPlanningDoc}
                >
                  <RefreshCw size={13} />
                  <span>{loadingDoc ? "Reading..." : "Load Tabs"}</span>
                </button>
              </div>
            </div>

            {planningDoc.warning && (
              <div
                style={{
                  padding: "8px 11px",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--warn-bg)",
                  border: "1px solid var(--warn-border)",
                  fontSize: 12,
                  color: "var(--warn-text)",
                }}
              >
                {planningDoc.warning}
              </div>
            )}

            <div>
              <span className="field-label">
                Select Document Tab ({planningDoc.tabs.length} tabs in &ldquo;{planningDoc.title}&rdquo;)
              </span>
              <div className="toolbar" style={{ marginTop: 6 }}>
                {planningDoc.tabs.map((tab) => {
                  const active = tab.tabId === selectedTabId;
                  return (
                    <button
                      key={tab.tabId}
                      type="button"
                      className={`btn btn-sm ${active ? "btn-primary" : "btn-secondary"}`}
                      onClick={() => {
                        setSelectedTabId(tab.tabId);
                        setCustomNotesOverride("");
                      }}
                    >
                      {tab.title}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="planning-tab-content">
                Extracted Tab Notes (Editable before generating drafts)
              </label>
              <textarea
                id="planning-tab-content"
                className="field-input"
                rows={7}
                value={effectiveTabContent}
                onChange={(e) => setCustomNotesOverride(e.target.value)}
              />
            </div>

            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary"
                disabled={generatingDrafts}
                onClick={handleGenerateAiDrafts}
                id="craft-ai-drafts-btn"
              >
                <Sparkles size={15} />
                <span>
                  {generatingDrafts
                    ? "Crafting 5 TUDev-Voice Drafts..."
                    : "Craft 5 Announcement Drafts (TUDev Bot Style)"}
                </span>
              </button>
              {draftProvider && <span className="badge badge-info">Engine: {draftProvider}</span>}
            </div>
          </div>
        </section>
        )}
      </div>

      {/* ================================================================= */}
      {/* STEP 3: TUDev-Bot-Style Draft Options + Draft & Feedback Box       */}
      {/* ================================================================= */}
      {activeStep === 3 && (
      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-header">
          <div>
            <h2>Write the post</h2>
            <p>
              Pick one of the 5 calibrated TUDev-voice drafts, edit directly, or leave
              feedback/suggestions to revise with AI before confirming.
            </p>
          </div>
          {copyConfirmed && (
            <span className="badge badge-ok">
              <CheckCircle2 size={12} />
              <span>Copy Confirmed for All Platforms</span>
            </span>
          )}
        </div>

        <div className="panel-body" style={{ display: "grid", gap: 14 }}>
          {draftWarning && (
            <div
              style={{
                padding: "8px 12px",
                borderRadius: "var(--radius-sm)",
                background: "var(--warn-bg)",
                border: "1px solid var(--warn-border)",
                fontSize: 12,
                color: "var(--warn-text)",
              }}
            >
              {draftWarning}
            </div>
          )}

          {/* 5 Clickable Draft Options (Matching TUDev Discord Bot Row 0) */}
          {draftOptions.length > 0 && (
            <div>
              <span className="field-label">Choose a Calibrated Starting Draft</span>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                  gap: 10,
                  marginTop: 6,
                }}
              >
                {draftOptions.map((opt) => {
                  const selected = selectedOptionId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => applyOptionToForm(opt)}
                      style={{
                        textAlign: "left",
                        padding: "11px 13px",
                        borderRadius: "var(--radius-md)",
                        border: selected
                          ? "2px solid var(--cherry)"
                          : "1px solid var(--border-subtle)",
                        background: selected ? "var(--cherry-soft)" : "var(--bg-inset)",
                        cursor: "pointer",
                      }}
                    >
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 13,
                          color: selected ? "var(--cherry)" : "var(--ink-primary)",
                          marginBottom: 4,
                        }}
                      >
                        {opt.label}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--ink-secondary)",
                          display: "-webkit-box",
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {opt.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="split-grid">
            {/* Master Editable Draft Box */}
            <div style={{ display: "grid", gap: 11 }}>
              <div>
                <label className="field-label" htmlFor="draft-template-style">
                  Announcement Format Template (Global Default)
                </label>
                <select
                  id="draft-template-style"
                  className="field-input"
                  value={form.templateStyle ?? "auto"}
                  onChange={(e) => {
                    const nextStyle = e.target.value as AnnouncementTemplateStyle;
                    setCopyConfirmed(false);
                    setForm((p) => ({
                      ...p,
                      templateStyle: nextStyle,
                      channelTemplates: {},
                    }));
                  }}
                >
                  {TEMPLATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="draft-subtitle">
                  Flyer Tagline / Subtitle
                </label>
                <input
                  id="draft-subtitle"
                  className="field-input"
                  value={form.subtitle}
                  onChange={(e) => {
                    setCopyConfirmed(false);
                    setForm((p) => ({ ...p, subtitle: e.target.value }));
                  }}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="draft-description">
                  Master Announcement Copy
                </label>
                <textarea
                  id="draft-description"
                  className="field-input"
                  rows={4}
                  value={form.description}
                  onChange={(e) => {
                    setCopyConfirmed(false);
                    setForm((p) => ({ ...p, description: e.target.value }));
                  }}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="draft-who">
                  Who is it for? (Used in Community Promo &amp; Website)
                </label>
                <input
                  id="draft-who"
                  className="field-input"
                  placeholder="Anyone at Temple University who wants to learn..."
                  value={form.whoIsItFor ?? DEFAULT_WHO_IS_IT_FOR}
                  onChange={(e) => {
                    setCopyConfirmed(false);
                    setForm((p) => ({ ...p, whoIsItFor: e.target.value }));
                  }}
                />
              </div>
              <div className="form-grid-2">
                <div>
                  <label className="field-label" htmlFor="draft-highlights">
                    Key Takeaways / Why Come? (1 per line)
                  </label>
                  <textarea
                    id="draft-highlights"
                    className="field-input"
                    rows={3}
                    value={form.highlights.join("\n")}
                    onChange={(e) => {
                      setCopyConfirmed(false);
                      setForm((p) => ({ ...p, highlights: e.target.value.split("\n") }));
                    }}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="draft-provided">
                    What&apos;s Provided? (1 per line — confirmed items only)
                  </label>
                  <textarea
                    id="draft-provided"
                    className="field-input"
                    rows={3}
                    value={(form.whatsProvided ?? DEFAULT_WHATS_PROVIDED).join("\n")}
                    onChange={(e) => {
                      setCopyConfirmed(false);
                      setForm((p) => ({ ...p, whatsProvided: e.target.value.split("\n") }));
                    }}
                  />
                </div>
              </div>
              <div className="form-grid-2">
                <div>
                  <label className="field-label" htmlFor="draft-notes">
                    Notes / Prerequisites
                  </label>
                  <input
                    id="draft-notes"
                    className="field-input"
                    value={form.foodOrNotes}
                    onChange={(e) => {
                      setCopyConfirmed(false);
                      setForm((p) => ({ ...p, foodOrNotes: e.target.value }));
                    }}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="draft-roles">
                    Discord Role Pings
                  </label>
                  <input
                    id="draft-roles"
                    className="field-input mono"
                    placeholder="undergrad, officers"
                    value={form.roleMentions.join(", ")}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        roleMentions: e.target.value
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }))
                    }
                  />
                </div>
              </div>
              <div className="form-grid-3">
                <div>
                  <label className="field-label" htmlFor="draft-rsvp">
                    RSVP / Event URL
                  </label>
                  <input
                    id="draft-rsvp"
                    className="field-input"
                    value={form.rsvpUrl}
                    onChange={(e) => setForm((p) => ({ ...p, rsvpUrl: e.target.value }))}
                  />
                  <div className="toolbar" style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={creatingRsvpForm}
                      onClick={handleAutoCreateRsvpForm}
                      id="studio-auto-create-rsvp-btn"
                    >
                      <Sparkles size={12} />
                      <span>
                        {creatingRsvpForm ? "Creating Form..." : "Auto-Generate RSVP Form"}
                      </span>
                    </button>
                    {generatedRsvpEditUrl && (
                      <a
                        href={generatedRsvpEditUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary btn-sm"
                      >
                        <span>Edit Form</span>
                        <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                </div>
                <div>
                  <label className="field-label" htmlFor="draft-repo">
                    Repo / Slides URL
                  </label>
                  <input
                    id="draft-repo"
                    className="field-input"
                    value={form.repoUrl}
                    onChange={(e) => setForm((p) => ({ ...p, repoUrl: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="draft-cst">
                    CST Email Recipient(s)
                  </label>
                  <input
                    id="draft-cst"
                    className="field-input mono"
                    value={form.cstRecipients.join(", ")}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        cstRecipients: e.target.value
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }))
                    }
                  />
                </div>
              </div>
            </div>

            {/* Interactive Feedback & Suggestions Box */}
            <div
              style={{
                display: "grid",
                gap: 11,
                alignContent: "start",
                padding: 14,
                borderRadius: "var(--radius-md)",
                background: "var(--bg-inset)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <MessageSquarePlus size={16} style={{ color: "var(--cherry)" }} />
                <h3 style={{ fontSize: 14.5 }}>Feedback &amp; Suggestions Box</h3>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink-secondary)" }}>
                Leave suggestions (e.g., &ldquo;make it shorter&rdquo;, &ldquo;emphasize no Python
                experience needed&rdquo;, &ldquo;mention SERC 306&rdquo;) and apply them directly
                to the draft with AI or log notes for President review.
              </p>
              <textarea
                id="feedback-input"
                className="field-input"
                rows={4}
                placeholder="Type feedback or requested edits here..."
                value={feedbackInput}
                onChange={(e) => setFeedbackInput(e.target.value)}
              />
              <div className="toolbar">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={revisingDraft}
                  onClick={handleApplyFeedbackWithAi}
                  id="apply-feedback-btn"
                >
                  <Wand2 size={13} />
                  <span>{revisingDraft ? "Revising..." : "Apply Feedback with AI"}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={addFeedbackNoteOnly}
                >
                  Save Note Only
                </button>
              </div>

              {feedbackLog.length > 0 && (
                <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
                  <span className="field-label">Feedback History ({feedbackLog.length})</span>
                  {feedbackLog.map((fb) => (
                    <div
                      key={fb.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "var(--radius-sm)",
                        background: "var(--bg-surface)",
                        border: "1px solid var(--border-subtle)",
                        fontSize: 12,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          marginBottom: 3,
                        }}
                      >
                        <strong>{fb.author}</strong>
                        <span className="mono" style={{ color: "var(--ink-muted)" }}>
                          {fb.applied ? "Applied • " : ""}
                          {fb.createdAt}
                        </span>
                      </div>
                      <div style={{ color: "var(--ink-secondary)" }}>{fb.text}</div>
                    </div>
                  ))}
                </div>
              )}

              <div
                style={{
                  borderTop: "1px solid var(--border-subtle)",
                  paddingTop: 10,
                  marginTop: 4,
                  fontSize: 12.5,
                  color: "var(--ink-muted)",
                }}
              >
                When the copy looks right, click <strong>Use this text → Preview channels</strong>{" "}
                in the bar below to format all 5 platforms.
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ================================================================= */}
      {/* STEP 4 + STEP 5: Auto-Formatted Platforms & President Auto-Publish */}
      {/* ================================================================= */}
      <div className="step-stage" id="step-4-platforms">
        {/* STEP 4 */}
        {activeStep === 4 && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Preview every channel</h2>
              <p>Automatically formatted from your confirmed copy across all 5 channels.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={downloadEventJson}
            >
              <Download size={13} />
              <span>event.json</span>
            </button>
          </div>

          <div className="panel-body">
            <div
              className="toolbar"
              role="tablist"
              aria-label="Announcement channels"
              style={{ marginBottom: 12 }}
            >
              {(
                [
                  { id: "discord", label: "Discord", icon: MessageSquare },
                  { id: "instagram", label: "Instagram + Flyer", icon: Camera },
                  { id: "email", label: "Email (CST / Promo)", icon: Mail },
                  { id: "website", label: "Website CMS", icon: Globe },
                  { id: "calendar", label: "Calendar", icon: Calendar },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`btn btn-sm ${active ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setActiveTab(tab.id)}
                  >
                    <Icon size={13} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
                padding: "9px 12px",
                marginBottom: 14,
                borderRadius: "var(--radius-sm)",
                background: "var(--bg-inset)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <label
                className="field-label"
                htmlFor="step4-channel-template"
                style={{ margin: 0 }}
              >
                Template for this channel:
              </label>
              <select
                id="step4-channel-template"
                className="field-input"
                style={{ width: "auto", minWidth: 260, padding: "5px 10px", fontSize: 12.5 }}
                value={form.channelTemplates?.[activeTab] ?? "inherit"}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((p) => {
                    const nextOverrides = { ...(p.channelTemplates ?? {}) };
                    if (val === "inherit") {
                      delete nextOverrides[activeTab];
                    } else {
                      nextOverrides[activeTab] = val as ConcreteTemplateStyle;
                    }
                    return { ...p, channelTemplates: nextOverrides };
                  });
                }}
              >
                <option value="inherit">
                  Follow Global Default (currently{" "}
                  {bundle.resolvedTemplates[activeTab] === "community_promo"
                    ? "Community Promo"
                    : bundle.resolvedTemplates[activeTab] === "cst_formal"
                      ? "CST Formal"
                      : "Short & Direct"}
                  )
                </option>
                {CONCRETE_TEMPLATE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {activeTab === "discord" && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  Auto-posts to <span className="mono">#announcements</span> with attached 1200×630
                  TUDev banner.
                </div>
                <pre className="brief-pre">{bundle.discord.previewText}</pre>
                {bannerFlyerUrl && (
                  <div style={{ minWidth: 0 }}>
                    <img
                      src={bannerFlyerUrl}
                      alt="TUDev Discord and Website Banner Preview"
                      style={{
                        display: "block",
                        width: "100%",
                        maxWidth: "100%",
                        height: "auto",
                        borderRadius: "var(--radius-md)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    />
                  </div>
                )}
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText(bundle.discord.previewText, "Discord copy")}
                  >
                    <ClipboardCopy size={13} />
                    <span>Copy Discord Copy</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      downloadDataUrl(
                        bannerFlyerUrl,
                        `${(form.eventId || "tudev").toLowerCase()}_banner_1200x630.png`
                      )
                    }
                  >
                    <Download size={13} />
                    <span>Download Banner PNG</span>
                  </button>
                  <Link href="/flyers" className="btn btn-secondary btn-sm">
                    <Palette size={13} />
                    <span>Customize in Flyer Studio</span>
                  </Link>
                </div>
              </div>
            )}

            {activeTab === "instagram" && (
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  Account: <span className="mono">{bundle.instagram.handle}</span> • Flyer PNG
                  (with scannable RSVP QR code) is staged into{" "}
                  <span className="mono">#social-media-posts</span> on approval.
                </div>
                {squareFlyerUrl && (
                  <img
                    src={squareFlyerUrl}
                    alt="TUDev Instagram Flyer Preview"
                    style={{
                      display: "block",
                      width: "100%",
                      maxWidth: 420,
                      height: "auto",
                      borderRadius: "var(--radius-md)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  />
                )}
                <pre className="brief-pre">{bundle.instagram.fullCaption}</pre>
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      downloadDataUrl(
                        squareFlyerUrl,
                        `${(form.eventId || "tudev").toLowerCase()}_instagram_flyer.png`
                      )
                    }
                  >
                    <Download size={13} />
                    <span>Download Flyer PNG</span>
                  </button>
                  <Link href="/flyers" className="btn btn-secondary btn-sm">
                    <Palette size={13} />
                    <span>Customize in Flyer Studio</span>
                  </Link>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText(bundle.instagram.fullCaption, "Instagram caption")}
                  >
                    <ClipboardCopy size={13} />
                    <span>Copy Caption</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === "email" && (
              <div style={{ display: "grid", gap: 12 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    fontSize: 12.5,
                  }}
                >
                  <span>
                    From: <span className="mono">{bundle.email.from}</span> (Composio{" "}
                    <span className="mono">{bundle.email.composioAccount}</span>)
                  </span>
                  {bundle.email.hasPlaceholderRecipient && (
                    <span className="badge badge-warn">
                      TBD recipient → will auto-create Gmail Draft safely
                    </span>
                  )}
                </div>
                <pre className="brief-pre">
                  {`To: ${bundle.email.to.join(", ")}\nCC: ${bundle.email.cc.join(", ")}\nSubject: ${bundle.email.subject}\n\n${bundle.email.body}`}
                </pre>
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText(bundle.email.body, "Email body")}
                  >
                    <ClipboardCopy size={13} />
                    <span>Copy Email Body</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === "website" && (
              <div style={{ display: "grid", gap: 12 }}>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  Directus CMS: <span className="mono">POST {bundle.website.cmsUrl}</span> (+
                  banner upload to <span className="mono">/files</span>)
                </div>
                <pre className="brief-pre">{JSON.stringify(bundle.website.payload, null, 2)}</pre>
                <div className="toolbar">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      copyText(JSON.stringify(bundle.website.payload, null, 2), "Directus payload")
                    }
                  >
                    <ClipboardCopy size={13} />
                    <span>Copy Directus JSON</span>
                  </button>
                  <a
                    href="https://cms.example.org/"
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <span>Open cms.example.org</span>
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            )}

            {activeTab === "calendar" && (
              <div style={{ display: "grid", gap: 12 }}>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  Target: <span className="mono">{bundle.calendar.calendarId}</span> (ET,
                  invite-free, mirrors to Temple Outlook &amp; Teams via .ics)
                </div>
                <pre className="brief-pre">
                  {`Summary:  ${bundle.calendar.summary}\nStart:    ${bundle.calendar.startIso ?? "TBD"}\nEnd:      ${bundle.calendar.endIso ?? "TBD"}\nLocation: ${bundle.calendar.location}\n\n${bundle.calendar.description}`}
                </pre>
              </div>
            )}
          </div>
        </section>
        )}

        {/* STEP 5 */}
        {activeStep === 5 && (
        <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <div className="publish-split-grid">
            <section className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-header">
                <div>
                  <h2>Select publish channels</h2>
                  <p>
                    Choose exactly which platforms receive this announcement after President
                    approval.
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span className={`chip ${selectedPublishCount > 0 ? "chip-info" : "chip-neutral"}`}>
                    {selectedPublishCount} of 6 selected
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setPubDiscord(true);
                      setPubSocialKit(true);
                      setPubEmail(true);
                      setPubWebsite(true);
                      setPubCalendar(true);
                      setPubInstagramMeta(true);
                    }}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setPubDiscord(false);
                      setPubSocialKit(false);
                      setPubEmail(false);
                      setPubWebsite(false);
                      setPubCalendar(false);
                      setPubInstagramMeta(false);
                    }}
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="panel-body">
                <div className="publish-channel-list">
                  <label className={`publish-channel-card ${pubDiscord ? "selected" : "unselected"}`}>
                    <input
                      type="checkbox"
                      checked={pubDiscord}
                      onChange={(e) => setPubDiscord(e.target.checked)}
                    />
                    <span className="publish-channel-icon" aria-hidden="true">
                      <MessageSquare size={16} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>Discord #announcements</strong>
                        <span className="chip chip-neutral">
                          {TEMPLATE_STYLE_LABELS[bundle.resolvedTemplates.discord]}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                        Post TUDev embed + banner PNG live via TUDev Bot
                      </div>
                    </div>
                  </label>

                  <label className={`publish-channel-card ${pubSocialKit ? "selected" : "unselected"}`}>
                    <input
                      type="checkbox"
                      checked={pubSocialKit}
                      onChange={(e) => setPubSocialKit(e.target.checked)}
                    />
                    <span className="publish-channel-icon" aria-hidden="true">
                      <Palette size={16} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>Discord #social-media-posts</strong>
                        <span className="chip chip-neutral">Instagram Kit</span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                        Stage @tu.dev caption + 4:5 flyer PNG kit for social officers
                      </div>
                    </div>
                  </label>

                  <div className={`publish-channel-card ${pubEmail ? "selected" : "unselected"}`}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        flex: 1,
                        minWidth: 0,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={pubEmail}
                        onChange={(e) => setPubEmail(e.target.checked)}
                      />
                      <span className="publish-channel-icon" aria-hidden="true">
                        <Mail size={16} />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13.5 }}>Club Gmail</strong>
                          <span className="chip chip-neutral">
                            {TEMPLATE_STYLE_LABELS[bundle.resolvedTemplates.email]}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                          <span className="mono">tudev-ops@example.com</span> (CST &amp; Dept)
                        </div>
                      </div>
                    </label>
                    <select
                      aria-label="Club Gmail publish mode"
                      className="field-input"
                      style={{ width: "auto", padding: "5px 8px", fontSize: 12 }}
                      value={pubEmailMode}
                      onChange={(e) => setPubEmailMode(e.target.value as "draft" | "send")}
                    >
                      <option value="draft">Gmail Draft Only</option>
                      <option value="send">Send Live (Auto-Draft if TBD)</option>
                    </select>
                  </div>

                  <div className={`publish-channel-card ${pubWebsite ? "selected" : "unselected"}`}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        flex: 1,
                        minWidth: 0,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={pubWebsite}
                        onChange={(e) => setPubWebsite(e.target.checked)}
                      />
                      <span className="publish-channel-icon" aria-hidden="true">
                        <Globe size={16} />
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13.5 }}>TUDev Website</strong>
                          <span className="chip chip-neutral">
                            {TEMPLATE_STYLE_LABELS[bundle.resolvedTemplates.website]}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                          Directus CMS (<span className="mono">cms.example.org</span>) + flyer image
                        </div>
                      </div>
                    </label>
                    <select
                      aria-label="TUDev Website publish status"
                      className="field-input"
                      style={{ width: "auto", padding: "5px 8px", fontSize: 12 }}
                      value={pubWebsiteStatus}
                      onChange={(e) => setPubWebsiteStatus(e.target.value as "draft" | "published")}
                    >
                      <option value="published">Publish Live</option>
                      <option value="draft">Save as Draft</option>
                    </select>
                  </div>

                  <label className={`publish-channel-card ${pubCalendar ? "selected" : "unselected"}`}>
                    <input
                      type="checkbox"
                      checked={pubCalendar}
                      onChange={(e) => setPubCalendar(e.target.checked)}
                    />
                    <span className="publish-channel-icon" aria-hidden="true">
                      <Calendar size={16} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>Shared Club Calendar</strong>
                        <span className="chip chip-neutral">
                          {TEMPLATE_STYLE_LABELS[bundle.resolvedTemplates.calendar]}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                        Sync final description to <span className="mono">tudev-ops@example.com</span>
                      </div>
                    </div>
                  </label>

                  <label
                    className={`publish-channel-card ${pubInstagramMeta ? "selected" : "unselected"}`}
                  >
                    <input
                      type="checkbox"
                      checked={pubInstagramMeta}
                      onChange={(e) => setPubInstagramMeta(e.target.checked)}
                    />
                    <span className="publish-channel-icon" aria-hidden="true">
                      <Camera size={16} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5 }}>Instagram Meta Graph API</strong>
                        <span className="chip chip-neutral">Optional Direct</span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                        Publish directly to <span className="mono">@tu.dev</span> when Meta token is configured
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </section>

            <section
              className="panel"
              style={{
                marginBottom: 0,
                borderColor: canApprovePublish ? "var(--cherry-border)" : undefined,
              }}
            >
              <div className="panel-header">
                <div>
                  <h2>Approve &amp; publish</h2>
                  <p>
                    Marks <span className="mono">Events_25Live</span> as Approved &amp; Posted after
                    fan-out.
                  </p>
                </div>
                <ShieldCheck size={18} style={{ color: "var(--cherry)" }} />
              </div>

              <div className="panel-body" style={{ display: "grid", gap: 12 }}>
                <div
                  style={{
                    padding: "12px 14px",
                    borderRadius: "var(--radius-md)",
                    background: "var(--bg-inset)",
                    border: "1px solid var(--border-subtle)",
                    display: "grid",
                    gap: 8,
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ color: "var(--ink-muted)" }}>Workshop</span>
                    <strong style={{ textAlign: "right" }}>{form.title || "Untitled"}</strong>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ color: "var(--ink-muted)" }}>When &amp; where</span>
                    <span>
                      {formatDay(form.date)} · {form.location || "TBD"}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ color: "var(--ink-muted)" }}>Channels</span>
                    <strong>
                      {selectedPublishCount === 0
                        ? "None selected"
                        : `${selectedPublishCount} channel${selectedPublishCount === 1 ? "" : "s"}`}
                    </strong>
                  </div>
                </div>

                {!canApprovePublish ? (
                  <div
                    style={{
                      padding: "11px 13px",
                      borderRadius: "var(--radius-sm)",
                      background: "var(--warn-bg)",
                      border: "1px solid var(--warn-border)",
                      fontSize: 12.5,
                      color: "var(--warn-text)",
                    }}
                  >
                    <strong>Awaiting President Approval:</strong> Signed in as{" "}
                    <span className="mono">{user.email}</span>. Only the TUDev President (per{" "}
                    <span className="mono">Roster_Defaults</span>) or{" "}
                    <span className="mono">tudev-ops@example.com</span> can execute
                    auto-publishing.
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: "100%", justifyContent: "center", padding: "11px 16px" }}
                    disabled={publishing || selectedPublishCount === 0}
                    onClick={handleApproveAndAutoPublish}
                    id="approve-auto-publish-btn"
                  >
                    <Rocket size={15} />
                    <span>
                      {publishing
                        ? "Publishing Across Platforms..."
                        : selectedPublishCount === 0
                          ? "Select at least 1 channel to publish"
                          : `Approve & Publish to ${selectedPublishCount} Selected Channel${selectedPublishCount === 1 ? "" : "s"}`}
                    </span>
                  </button>
                )}

                {publishResults && (
                  <div style={{ display: "grid", gap: 8, marginTop: 4 }}>
                    <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                      Approved by <strong>{publishResults.approvedBy}</strong> at{" "}
                      {new Date(publishResults.approvedAt).toLocaleTimeString()}
                    </div>
                    {publishResults.results.map((r, i) => (
                      <div
                        key={`${r.channel}-${i}`}
                        style={{
                          padding: "9px 11px",
                          borderRadius: "var(--radius-sm)",
                          background: "var(--bg-inset)",
                          border: "1px solid var(--border-subtle)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                          fontSize: 12.5,
                        }}
                      >
                        <div>
                          <span
                            className={`badge ${
                              r.status === "published"
                                ? "badge-ok"
                                : r.status === "staged_draft"
                                  ? "badge-info"
                                  : r.status === "skipped"
                                    ? "badge-warn"
                                    : "badge-danger"
                            }`}
                            style={{ marginRight: 8 }}
                          >
                            {r.channel.toUpperCase()} • {r.status.replace("_", " ")}
                          </span>
                          <span>{r.detail}</span>
                        </div>
                        {r.externalUrl && (
                          <a
                            href={r.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            <span>Open</span>
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Optional CLI Mirror (tudev-announce)</h2>
                <p>Also generate 1080×1920 Stories or publish from terminal if preferred.</p>
              </div>
              <Terminal size={16} style={{ color: "var(--ink-muted)" }} />
            </div>
            <div className="panel-body">
              <pre className="brief-pre" style={{ marginBottom: 10 }}>
                {cliScript}
              </pre>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => copyText(cliScript, "CLI commands")}
              >
                <ClipboardCopy size={13} />
                <span>Copy CLI Commands</span>
              </button>
            </div>
          </section>
        </div>
        )}
      </div>

      {/* Back / next */}
      <div className="step-footer">
        {activeStep > 1 ? (
          <button type="button" className="btn btn-secondary" onClick={() => goToStep((activeStep - 1) as StepId)}>
            ← {STEPS[activeStep - 2].label}
          </button>
        ) : (
          <span />
        )}
        {activeStep === 3 ? (
          <button type="button" className="btn btn-primary" onClick={handleConfirmCopyForAllPlatforms}>
            Use this text → {STEPS[3].label}
          </button>
        ) : activeStep < 5 ? (
          <button type="button" className="btn btn-primary" onClick={() => goToStep((activeStep + 1) as StepId)}>
            Next: {STEPS[activeStep].label} →
          </button>
        ) : (
          <span />
        )}
      </div>

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
