"""Single-source-of-truth Pydantic models for TUDev multi-channel announcements."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field, field_validator


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


class EventType(str, Enum):
    """Supported TUDev announcement categories (superset of Track A Discord bot)."""

    WORKSHOP = "workshop"
    COLLAB = "collab"
    PARTNER_EVENT = "partner_event"
    GENERAL = "general"
    RECAP = "recap"


class ApprovalStatus(str, Enum):
    """Strict draft-and-approve lifecycle states."""

    DRAFT = "draft"
    APPROVED = "approved"
    PUBLISHED = "published"
    PARTIAL = "partial"
    REJECTED = "rejected"


class ChannelName(str, Enum):
    """Target fan-out channels."""

    DISCORD = "discord"
    INSTAGRAM = "instagram"
    EMAIL = "email"
    WEBSITE = "website"
    CALENDAR = "calendar"


class TemplateStyle(str, Enum):
    """Supported announcement format presets."""

    AUTO = "auto"
    COMMUNITY_PROMO = "community_promo"
    CST_FORMAL = "cst_formal"
    SHORT_DIRECT = "short_direct"


DEFAULT_WHO_IS_IT_FOR = (
    "Anyone at Temple University across majors and experience levels who wants to learn and build together."
)

DEFAULT_WHATS_PROVIDED = [
    "On-site tech help during the session",
    "Starter repo and setup guide",
    "A great community of learners just like you",
]


def resolve_public_speaker(raw_speaker: str | None) -> str | None:
    """Omit default President presenter from public copy unless a notable/guest speaker is named."""
    cleaned = (raw_speaker or "").strip()
    if not cleaned:
        return None
    low = cleaned.lower()
    if (
        "alex rivera" in low
        or low in {"president", "tudev president", "tudev officers", "tudev", "tudev + partner club"}
    ):
        return None
    return cleaned


class AnnouncementEvent(BaseModel):
    """Single-source-of-truth event specification for Track B fan-out.

    Compatible with `tudev-discord-bot` (`EventAnnouncement`), `Events_25Live`
    rows from the Master Schedule Sheet, and Directus CMS (`cms.example.org/items/events`).
    """

    event_id: str | None = Field(
        default=None, description="Optional Master Sheet Event ID (e.g. EVT-01)"
    )
    event_type: EventType = EventType.WORKSHOP
    template_style: TemplateStyle = Field(
        default=TemplateStyle.AUTO,
        description="Global format template (auto, community_promo, cst_formal, short_direct)",
    )
    channel_templates: dict[str, TemplateStyle] = Field(
        default_factory=dict,
        description="Optional per-channel template overrides (discord, instagram, email, website, calendar)",
    )
    title: str = Field(..., min_length=1, max_length=240)
    subtitle: str | None = Field(
        default=None,
        max_length=160,
        description="Short tagline shown on flyers and email headers",
    )
    description: str = Field(..., min_length=1, max_length=3800)
    who_is_it_for: str | None = Field(
        default=None,
        max_length=400,
        description="Audience line rendered in Community Promo & Website formats",
    )
    whats_provided: list[str] = Field(
        default_factory=list,
        description="Confirmed items provided at the session (never promise unconfirmed food/drinks)",
    )
    date: str | None = Field(
        default=None,
        description="ISO date YYYY-MM-DD (America/New_York)",
    )
    start_time: str | None = Field(
        default=None,
        description="Start time in ET (e.g. '5:00 PM' or '17:00')",
    )
    end_time: str | None = Field(
        default=None,
        description="End time in ET (e.g. '6:30 PM' or '18:30')",
    )
    date_time_display: str | None = Field(
        default=None,
        description="Optional human-readable date/time override (e.g. 'Wed, Jan 20 • 5:00–6:30 PM ET')",
    )
    location: str | None = Field(
        default="SERC Classroom/Lab",
        max_length=200,
    )
    speaker: str | None = None
    partner_org: str | None = None
    rsvp_url: str | None = None
    slides_or_repo_url: str | None = None
    food_or_notes: str | None = None
    highlights: list[str] = Field(
        default_factory=list,
        description="Optional 2-4 bullet takeaways rendered on flyers, emails, and recaps",
    )
    role_mentions: list[str] = Field(default_factory=list)
    discord_channel: str = "announcements"
    image_url: str | None = None
    cst_recipients: list[str] = Field(default_factory=list)
    cst_cc: list[str] = Field(default_factory=list)
    hashtags: list[str] = Field(default_factory=list)

    @field_validator("date")
    @classmethod
    def _validate_iso_date(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        cleaned = value.strip()
        datetime.strptime(cleaned, "%Y-%m-%d")
        return cleaned

    def public_speaker(self) -> str | None:
        """Return speaker only when it is a notable/guest speaker (not default President)."""
        return resolve_public_speaker(self.speaker)

    def formatted_date_time(self) -> str:
        """Return a clean human-readable date/time string."""
        if self.date_time_display and self.date_time_display.strip():
            return self.date_time_display.strip()
        parts: list[str] = []
        if self.date:
            dt = datetime.strptime(self.date, "%Y-%m-%d")
            parts.append(dt.strftime("%a, %b %-d, %Y"))
        if self.start_time and self.end_time:
            parts.append(f"{self.start_time} - {self.end_time} ET")
        elif self.start_time:
            parts.append(f"{self.start_time} ET")
        return " | ".join(parts) if parts else "Date & Time TBD"

    def to_discord_bot_event_json(self) -> dict[str, Any]:
        """Convert to `tudev-discord-bot` EventAnnouncement JSON schema."""
        discord_type = (
            "general" if self.event_type == EventType.RECAP else self.event_type.value
        )
        return {
            "event_type": discord_type,
            "title": self.title,
            "description": self.description,
            "date_time": self.formatted_date_time(),
            "location": self.location,
            "rsvp_url": self.rsvp_url,
            "slides_or_repo_url": self.slides_or_repo_url,
            "partner_org": self.partner_org,
            "speaker": self.public_speaker(),
            "food_or_notes": self.food_or_notes,
            "role_mentions": self.role_mentions,
            "channel": self.discord_channel,
            "image_url": self.image_url,
        }


class DiscordDraft(BaseModel):
    channel: str
    channel_id: str
    template_used: TemplateStyle = TemplateStyle.COMMUNITY_PROMO
    event_json: dict[str, Any]
    preview_markdown: str
    embed_description: str = ""
    social_kit_channel_id: str | None = None


class InstagramDraft(BaseModel):
    handle: str
    template_used: TemplateStyle = TemplateStyle.COMMUNITY_PROMO
    caption: str
    hashtags: list[str]
    full_caption: str
    square_png_path: str | None = None
    story_png_path: str | None = None
    banner_png_path: str | None = None


class EmailDraft(BaseModel):
    from_account: str = "tudev-ops@example.com"
    composio_account: str = "gmail_club-account"
    template_used: TemplateStyle = TemplateStyle.CST_FORMAL
    to: list[str]
    cc: list[str] = Field(default_factory=list)
    subject: str
    body_text: str
    has_placeholder_recipient: bool = False


class WebsiteDraft(BaseModel):
    cms_url: str
    collection: str = "events"
    payload: dict[str, Any]
    image_path: str | None = None


class CalendarDraft(BaseModel):
    calendar_id: str
    summary: str
    description: str
    location: str | None = None
    start_iso: str | None = None
    end_iso: str | None = None
    timezone: str = "America/New_York"
    color_id: str = "11"
    send_updates: str = "none"


class ChannelBundle(BaseModel):
    """Rendered channel-specific drafts generated from one AnnouncementEvent."""

    discord: DiscordDraft
    instagram: InstagramDraft
    email: EmailDraft
    website: WebsiteDraft
    calendar: CalendarDraft


class ChannelPublishResult(BaseModel):
    """Audit record for one channel execution (dry-run, draft, or published)."""

    channel: ChannelName
    status: str  # "dry_run" | "staged_draft" | "published" | "skipped" | "error"
    detail: str
    external_id: str | None = None
    external_url: str | None = None
    updated_at: str = Field(default_factory=utc_now_iso)


class AnnouncementRecord(BaseModel):
    """Persisted multi-channel announcement record with strict approval audit trail."""

    announcement_id: str
    status: ApprovalStatus = ApprovalStatus.DRAFT
    event: AnnouncementEvent
    bundle: ChannelBundle
    output_dir: str
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)
    approved_by: str | None = None
    approved_at: str | None = None
    rejection_reason: str | None = None
    channel_results: dict[str, ChannelPublishResult] = Field(default_factory=dict)
