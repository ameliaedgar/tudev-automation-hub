"""Data models for TUDev Discord announcements, drafts, and message triage."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


class EventType(str, Enum):
    """Supported TUDev announcement categories (shared with Track B fan-out)."""

    WORKSHOP = "workshop"
    COLLAB = "collab"
    PARTNER_EVENT = "partner_event"
    GENERAL = "general"


class DraftKind(str, Enum):
    """Type of outgoing Discord communication staged for President approval."""

    ANNOUNCEMENT = "announcement"
    REPLY = "reply"


class DraftStatus(str, Enum):
    """Lifecycle states enforcing strict draft-and-approve governance."""

    PENDING = "pending"
    APPROVED = "approved"
    SENT = "sent"
    REJECTED = "rejected"


class EventAnnouncement(BaseModel):
    """Single-source-of-truth event schema compatible with Track B multi-channel fan-out."""

    event_type: EventType = EventType.WORKSHOP
    title: str = Field(..., min_length=1, max_length=240)
    description: str = Field(..., min_length=1, max_length=3800)
    date_time: str | None = None
    location: str | None = None
    rsvp_url: str | None = None
    slides_or_repo_url: str | None = None
    partner_org: str | None = None
    speaker: str | None = None
    food_or_notes: str | None = None
    role_mentions: list[str] = Field(default_factory=list)
    channel: str = "announcements"
    image_url: str | None = None


class DiscordMessagePayload(BaseModel):
    """Serialized Discord REST/Gateway message payload."""

    content: str = ""
    embeds: list[dict[str, Any]] = Field(default_factory=list)
    components: list[dict[str, Any]] = Field(default_factory=list)
    reply_to_message_id: str | None = None
    allowed_mentions: dict[str, Any] = Field(
        default_factory=lambda: {"parse": []}
    )

    def validate_discord_limits(self) -> list[str]:
        """Validate payload against Discord API v10 length and structural limits."""
        errors: list[str] = []

        if not self.content.strip() and not self.embeds:
            errors.append("Message must contain non-empty content or at least one embed.")

        if len(self.content) > 2000:
            errors.append(f"Message content exceeds 2000 chars ({len(self.content)}).")

        if len(self.embeds) > 10:
            errors.append(f"Discord allows at most 10 embeds per message ({len(self.embeds)}).")

        for idx, embed in enumerate(self.embeds):
            total_chars = 0
            title = str(embed.get("title") or "")
            if len(title) > 256:
                errors.append(f"Embed[{idx}] title exceeds 256 chars ({len(title)}).")
            total_chars += len(title)

            desc = str(embed.get("description") or "")
            if len(desc) > 4096:
                errors.append(f"Embed[{idx}] description exceeds 4096 chars ({len(desc)}).")
            total_chars += len(desc)

            footer_text = str((embed.get("footer") or {}).get("text") or "")
            if len(footer_text) > 2048:
                errors.append(f"Embed[{idx}] footer exceeds 2048 chars ({len(footer_text)}).")
            total_chars += len(footer_text)

            author_name = str((embed.get("author") or {}).get("name") or "")
            if len(author_name) > 256:
                errors.append(f"Embed[{idx}] author name exceeds 256 chars ({len(author_name)}).")
            total_chars += len(author_name)

            fields = embed.get("fields") or []
            if len(fields) > 25:
                errors.append(f"Embed[{idx}] exceeds 25 fields ({len(fields)}).")
            for f_idx, field in enumerate(fields):
                f_name = str(field.get("name") or "")
                f_val = str(field.get("value") or "")
                if len(f_name) > 256:
                    errors.append(f"Embed[{idx}].fields[{f_idx}] name exceeds 256 chars.")
                if len(f_val) > 1024:
                    errors.append(f"Embed[{idx}].fields[{f_idx}] value exceeds 1024 chars.")
                total_chars += len(f_name) + len(f_val)

            if total_chars > 6000:
                errors.append(f"Embed[{idx}] total characters exceed 6000 ({total_chars}).")

        return errors

    def to_discord_api_body(self) -> dict[str, Any]:
        """Convert payload to Discord REST API v10 POST /messages JSON body."""
        body: dict[str, Any] = {
            "allowed_mentions": self.allowed_mentions,
        }
        if self.content:
            body["content"] = self.content
        if self.embeds:
            body["embeds"] = self.embeds
        if self.components:
            body["components"] = self.components
        if self.reply_to_message_id:
            body["message_reference"] = {
                "message_id": self.reply_to_message_id,
                "fail_if_not_exists": False,
            }
        return body


class ReplyOption(BaseModel):
    """A single AI-recommended reply option for the President."""

    label: str = Field(..., min_length=1, max_length=60)
    text: str = Field(..., min_length=1, max_length=1900)
    tone: str = "friendly"


class TriageAnalysis(BaseModel):
    """Context-aware AI analysis of a flagged Discord conversation."""

    should_notify: bool = True
    urgency: str = "medium"  # "high" | "medium" | "low"
    summary: str = ""
    context_why: str = ""
    recommended_next_step: str = ""
    conversation_start_message_id: str | None = None
    conversation_start_jump_url: str | None = None
    recommended_replies: list[ReplyOption] = Field(default_factory=list)
    provider: str | None = None


class BriefActionItem(BaseModel):
    """One actionable item surfaced in a Daily Brief rollup."""

    channel_label: str
    channel_id: str
    message_id: str | None = None
    author_name: str = ""
    jump_url: str | None = None
    start_message_id: str | None = None
    start_jump_url: str | None = None
    urgency: str = "medium"
    summary: str
    context_why: str
    recommended_replies: list[ReplyOption] = Field(default_factory=list)


class BriefFyiItem(BaseModel):
    """A non-urgent FYI / handled discussion item with a direct conversation-start jump link."""

    channel_label: str = ""
    summary: str
    start_message_id: str | None = None
    start_jump_url: str | None = None


class DailyBriefReport(BaseModel):
    """Executive Daily Brief across all monitored TUDev Discord channels."""

    generated_at: str = Field(default_factory=utc_now_iso)
    lookback_hours: int = 24
    executive_summary: str
    action_items: list[BriefActionItem] = Field(default_factory=list)
    handled_or_fyi: list[str] = Field(default_factory=list)
    fyi_items: list[BriefFyiItem] = Field(default_factory=list)
    quiet_channels: list[str] = Field(default_factory=list)
    provider: str | None = None


class DraftItem(BaseModel):
    """A staged Discord announcement or reply awaiting explicit President approval."""

    draft_id: str
    kind: DraftKind
    status: DraftStatus = DraftStatus.PENDING
    target_channel_id: str
    target_channel_label: str
    payload: DiscordMessagePayload
    source_event: EventAnnouncement | None = None
    source_message_id: str | None = None
    source_author: str | None = None
    source_excerpt: str | None = None
    analysis: TriageAnalysis | None = None
    selected_option_index: int | None = None
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)
    approved_by: str | None = None
    sent_at: str | None = None
    sent_message_id: str | None = None
    sent_jump_url: str | None = None
    rejection_reason: str | None = None


class IncomingMessage(BaseModel):
    """Normalized incoming Discord message returned by inbox triage."""

    id: str
    channel_id: str
    channel_label: str
    author_id: str
    author_name: str
    author_is_bot: bool = False
    content: str
    timestamp: str
    referenced_message_id: str | None = None
    jump_url: str | None = None
    flagged_reasons: list[str] = Field(default_factory=list)
