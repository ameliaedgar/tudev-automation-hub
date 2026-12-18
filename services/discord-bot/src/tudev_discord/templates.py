"""Reusable Discord announcement and reply formatters for TUDev."""

from __future__ import annotations

from tudev_discord.config import BotConfig
from tudev_discord.models import (
    DiscordMessagePayload,
    DraftItem,
    EventAnnouncement,
    EventType,
)

EVENT_TYPE_META: dict[EventType, tuple[str, str]] = {
    EventType.WORKSHOP: ("🛠️", "TUDev Workshop"),
    EventType.COLLAB: ("🤝", "Club Collaboration Event"),
    EventType.PARTNER_EVENT: ("📣", "Partner Club Event"),
    EventType.GENERAL: ("📌", "TUDev Announcement"),
}


def _resolve_public_speaker(raw_speaker: str | None) -> str | None:
    """Omit default President presenter from public copy unless a notable/guest speaker is provided."""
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


def _accent_color_for_event(event_type: EventType, config: BotConfig) -> int:
    b = config.branding
    if event_type == EventType.WORKSHOP:
        return b.hex_to_int(b.accent_color_hex)
    if event_type == EventType.COLLAB:
        return b.hex_to_int(b.collab_color_hex)
    if event_type == EventType.PARTNER_EVENT:
        return b.hex_to_int(b.partner_color_hex)
    return b.hex_to_int(b.general_color_hex)


def render_announcement(
    event: EventAnnouncement, config: BotConfig
) -> DiscordMessagePayload:
    """Render an EventAnnouncement into a formatted Discord embed + safe role pings."""
    emoji, header_label = EVENT_TYPE_META[event.event_type]

    mention_tokens: list[str] = []
    allowed_role_ids: list[str] = []
    allow_everyone = False

    for role_ref in event.role_mentions:
        mention_text, role_id, is_everyone = config.resolve_role_mention(role_ref)
        mention_tokens.append(mention_text)
        if role_id:
            allowed_role_ids.append(role_id)
        if is_everyone:
            allow_everyone = True

    allowed_parse: list[str] = []
    if allow_everyone:
        allowed_parse.append("everyone")

    allowed_mentions: dict[str, list[str]] = {"parse": allowed_parse}
    if allowed_role_ids:
        allowed_mentions["roles"] = allowed_role_ids

    fields: list[dict[str, object]] = []
    if event.date_time:
        fields.append({"name": "📅 When", "value": event.date_time, "inline": True})
    if event.location:
        fields.append({"name": "📍 Where", "value": event.location, "inline": True})
    if event.partner_org:
        partner_label = (
            "🤝 Co-Hosted With"
            if event.event_type == EventType.COLLAB
            else "🏛️ Hosted By"
        )
        fields.append({"name": partner_label, "value": event.partner_org, "inline": True})
    public_speaker = _resolve_public_speaker(event.speaker)
    if public_speaker:
        fields.append({"name": "🎤 Guest Speaker", "value": public_speaker, "inline": True})

    links_lines: list[str] = []
    if event.rsvp_url:
        links_lines.append(f"• [RSVP / Event Details]({event.rsvp_url})")
    if event.slides_or_repo_url:
        links_lines.append(f"• [Workshop Repo / Slides]({event.slides_or_repo_url})")
    if links_lines:
        fields.append(
            {"name": "🔗 Links", "value": "\n".join(links_lines), "inline": False}
        )

    if event.food_or_notes:
        fields.append(
            {"name": "📝 Good to Know", "value": event.food_or_notes, "inline": False}
        )

    embed: dict[str, object] = {
        "author": {"name": f"{emoji} {header_label}"},
        "title": event.title,
        "description": event.description,
        "color": _accent_color_for_event(event.event_type, config),
        "fields": fields,
        "footer": {"text": config.branding.footer_text},
    }
    if event.rsvp_url:
        embed["url"] = event.rsvp_url
    if event.image_url:
        embed["image"] = {"url": event.image_url}

    content = " ".join(mention_tokens)
    return DiscordMessagePayload(
        content=content,
        embeds=[embed],
        allowed_mentions=allowed_mentions,
    )


def render_reply(
    text: str, *, reply_to_message_id: str | None = None
) -> DiscordMessagePayload:
    """Render a reply payload with safe allowed_mentions (no accidental @everyone)."""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("Reply text cannot be empty.")

    return DiscordMessagePayload(
        content=cleaned,
        embeds=[],
        reply_to_message_id=reply_to_message_id,
        allowed_mentions={
            "parse": ["users"],
            "replied_user": True,
        },
    )


def format_draft_preview(draft: DraftItem) -> str:
    """Produce a clear Markdown preview for President review before approval."""
    lines: list[str] = [
        f"### Draft `{draft.draft_id}` ({draft.kind.value.upper()} — {draft.status.value.upper()})",
        f"- **Target Channel:** {draft.target_channel_label} (`{draft.target_channel_id}`)",
    ]
    if draft.source_message_id:
        lines.append(f"- **Replying To Message:** `{draft.source_message_id}`")
    if draft.source_author:
        lines.append(f"- **Original Author:** {draft.source_author}")
    if draft.source_excerpt:
        lines.append(f"- **Original Message:** > {draft.source_excerpt}")
    if draft.sent_jump_url:
        lines.append(f"- **Sent Link:** {draft.sent_jump_url}")

    if draft.payload.content:
        lines.append("")
        lines.append("**Message Content:**")
        lines.append(draft.payload.content)

    for embed in draft.payload.embeds:
        lines.append("")
        author = (embed.get("author") or {}).get("name")
        if author:
            lines.append(f"**[{author}]**")
        if title := embed.get("title"):
            lines.append(f"**{title}**")
        if desc := embed.get("description"):
            lines.append(str(desc))
        for field in embed.get("fields") or []:
            lines.append(f"- **{field['name']}:** {field['value']}")
        footer = (embed.get("footer") or {}).get("text")
        if footer:
            lines.append(f"_{footer}_")

    validation_errors = draft.payload.validate_discord_limits()
    if validation_errors:
        lines.append("")
        lines.append("**⚠️ Validation Warnings:**")
        for err in validation_errors:
            lines.append(f"- {err}")

    return "\n".join(lines)
