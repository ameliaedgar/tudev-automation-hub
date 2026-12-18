"""Reusable multi-channel announcement renderers for TUDev.

Generates tailored, authentic-voice drafts for:
  1. Discord (#announcements embed + EventAnnouncement JSON compatible with tudev-discord-bot)
  2. Instagram (@tu.dev caption + hashtags + graphic paths)
  3. CST Department & Faculty Advisor Email (from tudev-ops@example.com)
  4. TUDev Website (Directus CMS cms.example.org/items/events payload)
  5. Shared Club Google Calendar (tudev-ops@example.com, America/New_York)
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import (
    DEFAULT_WHATS_PROVIDED,
    DEFAULT_WHO_IS_IT_FOR,
    AnnouncementEvent,
    CalendarDraft,
    ChannelBundle,
    DiscordDraft,
    EmailDraft,
    EventType,
    InstagramDraft,
    TemplateStyle,
    WebsiteDraft,
)

ET_ZONE = ZoneInfo("America/New_York")

SMART_CHANNEL_DEFAULTS: dict[str, TemplateStyle] = {
    "discord": TemplateStyle.COMMUNITY_PROMO,
    "instagram": TemplateStyle.COMMUNITY_PROMO,
    "email": TemplateStyle.CST_FORMAL,
    "website": TemplateStyle.CST_FORMAL,
    "calendar": TemplateStyle.SHORT_DIRECT,
}

EVENT_TYPE_BADGES: dict[EventType, tuple[str, str]] = {
    EventType.WORKSHOP: ("TUDev Workshop", "WORKSHOP"),
    EventType.COLLAB: ("Club Collaboration", "COLLAB EVENT"),
    EventType.PARTNER_EVENT: ("Partner Club Event", "PARTNER EVENT"),
    EventType.GENERAL: ("TUDev Announcement", "ANNOUNCEMENT"),
    EventType.RECAP: ("Workshop Recap", "RECAP & RESOURCES"),
}

DEFAULT_HASHTAGS: dict[EventType, list[str]] = {
    EventType.WORKSHOP: [
        "#TUDev",
        "#TempleUniversity",
        "#TempleCST",
        "#TempleCIS",
        "#StudentDevelopers",
        "#TechWorkshop",
    ],
    EventType.COLLAB: [
        "#TUDev",
        "#TempleUniversity",
        "#TempleCST",
        "#TempleTech",
        "#CampusCollab",
    ],
    EventType.PARTNER_EVENT: [
        "#TUDev",
        "#TempleUniversity",
        "#TempleCST",
        "#TempleTech",
    ],
    EventType.GENERAL: [
        "#TUDev",
        "#TempleUniversity",
        "#TempleCST",
        "#StudentOrgs",
    ],
    EventType.RECAP: [
        "#TUDev",
        "#TempleUniversity",
        "#TempleCST",
        "#StudentDevelopers",
    ],
}

CALENDAR_COLOR_BY_TYPE: dict[EventType, str] = {
    EventType.WORKSHOP: "11",       # Tomato / Temple Cherry
    EventType.COLLAB: "3",          # Grape
    EventType.PARTNER_EVENT: "7",   # Peacock
    EventType.GENERAL: "9",         # Blueberry
    EventType.RECAP: "8",           # Graphite
}


def resolve_channel_template(event: AnnouncementEvent, channel: str) -> TemplateStyle:
    override = event.channel_templates.get(channel)
    if override and override != TemplateStyle.AUTO:
        return override
    if event.template_style != TemplateStyle.AUTO:
        return event.template_style
    return SMART_CHANNEL_DEFAULTS[channel]


def _ordinal(day: int) -> str:
    if 11 <= day <= 13:
        return f"{day}th"
    return f"{day}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(day % 10, 'th') }"


def format_long_date(date_str: str | None) -> str:
    if not date_str:
        return "TBD"
    try:
        dt = datetime.strptime(date_str.strip(), "%Y-%m-%d")
        return f"{dt.strftime('%A')}, {dt.strftime('%B')} {_ordinal(dt.day)}"
    except ValueError:
        return date_str


def format_time_range(start_time: str | None, end_time: str | None) -> str:
    s = (start_time or "").strip()
    e = (end_time or "").strip()
    if s and e:
        return f"{s} - {e} ET"
    if s:
        return f"{s} ET"
    return "TBD"


def parse_et_datetime(date_str: str | None, time_str: str | None) -> str | None:
    """Parse YYYY-MM-DD + time ('5:00 PM' or '17:00') into an America/New_York RFC3339 string."""
    if not date_str or not time_str:
        return None
    cleaned_time = time_str.strip().upper().replace(" ET", "").replace(" EST", "").replace(" EDT", "")
    parsed_time: datetime | None = None
    for fmt in ("%I:%M %p", "%I:%M%p", "%I %p", "%I%p", "%H:%M", "%H:%M:%S"):
        try:
            parsed_time = datetime.strptime(cleaned_time, fmt)
            break
        except ValueError:
            continue
    if parsed_time is None:
        return None

    date_part = datetime.strptime(date_str.strip(), "%Y-%m-%d")
    combined = datetime(
        year=date_part.year,
        month=date_part.month,
        day=date_part.day,
        hour=parsed_time.hour,
        minute=parsed_time.minute,
        tzinfo=ET_ZONE,
    )
    return combined.isoformat()


def default_end_iso(start_iso: str | None, duration_minutes: int = 90) -> str | None:
    if not start_iso:
        return None
    dt = datetime.fromisoformat(start_iso)
    return (dt + timedelta(minutes=duration_minutes)).isoformat()


def has_placeholder_address(addresses: list[str]) -> bool:
    """Return True if any email address still contains TBD or placeholder markers."""
    for addr in addresses:
        lowered = addr.strip().lower()
        if not lowered or "tbd" in lowered or "placeholder" in lowered or "<" in lowered:
            return True
    return len(addresses) == 0


def _build_community_promo_body(
    event: AnnouncementEvent,
    config: AnnounceConfig,
    *,
    include_links: bool = True,
    include_signature: bool = False,
    max_bullets: int | None = None,
) -> str:
    public_speaker = event.public_speaker()
    who = (event.who_is_it_for or "").strip() or DEFAULT_WHO_IS_IT_FOR
    provided = [p.strip() for p in (event.whats_provided or DEFAULT_WHATS_PROVIDED) if p.strip()]
    highlights = [h.strip() for h in event.highlights if h.strip()]
    if max_bullets is not None:
        highlights = highlights[:max_bullets]
        provided = provided[:max_bullets]

    lines: list[str] = ["Hello Everyone! 🥳", ""]
    if event.event_type == EventType.COLLAB and event.partner_org:
        lines.append(
            f"{event.partner_org} is collaborating with TUDev to host {event.title}! {event.description.strip()} 🙌"
        )
    elif event.event_type == EventType.PARTNER_EVENT and event.partner_org:
        lines.append(f"{event.partner_org} is hosting {event.title}! {event.description.strip()} 🙌")
    elif event.event_type == EventType.RECAP:
        lines.append(f"Thanks to everyone who came out to {event.title}! {event.description.strip()} 🙌")
    else:
        lines.append(f"{event.description.strip()} 🙌")

    if who:
        lines.extend(["", "Who is it for?", f"🏠 {who}"])

    if event.event_type != EventType.RECAP:
        lines.extend(
            [
                "",
                "When & Where?",
                f"🗓 Date: {format_long_date(event.date)}",
                f"⏱ Time: {format_time_range(event.start_time, event.end_time)}",
                f"📍 Location: {event.location or 'SERC (Room TBD)'}",
            ]
        )

    if public_speaker:
        lines.append(f"🎤 Guest Speaker: {public_speaker}")

    if highlights:
        lines.extend(
            [
                "",
                "What we covered:" if event.event_type == EventType.RECAP else "Why should you come?",
                *[f"★ {item}" for item in highlights],
            ]
        )

    if provided and event.event_type != EventType.RECAP:
        lines.extend(["", "What's provided?", *[f"✅ {item}" for item in provided]])

    if event.food_or_notes and event.food_or_notes.strip():
        lines.extend(["", f"Notes: {event.food_or_notes.strip()}"])

    if include_links:
        link_lines: list[str] = []
        if event.rsvp_url:
            link_lines.append(f"Event Page: {event.rsvp_url}")
        if event.slides_or_repo_url:
            link_lines.append(f"Slides / Repo: {event.slides_or_repo_url}")
        if link_lines:
            lines.extend(["", *link_lines])

    if include_signature:
        lines.extend(
            [
                "",
                config.club.president_name,
                f"President, {config.club.name} | {config.club.university}",
                f"{config.club.club_email} | {config.club.website_url}",
            ]
        )

    return "\n".join(lines).strip()


def _build_short_direct_body(
    event: AnnouncementEvent,
    config: AnnounceConfig,
    *,
    markdown_bold: bool = False,
    include_signature: bool = False,
) -> str:
    label, _ = EVENT_TYPE_BADGES[event.event_type]
    public_speaker = event.public_speaker()
    b = (lambda s: f"**{s}**") if markdown_bold else (lambda s: s)
    lines: list[str] = [
        f"**[{label}] {event.title}**" if markdown_bold else event.title,
        "",
        event.description.strip(),
    ]
    if event.highlights:
        lines.append("")
        for item in event.highlights[:3]:
            lines.append(f"- {item}")
    lines.append("")
    if event.event_type != EventType.RECAP:
        lines.append(f"{b('When:')} {event.formatted_date_time()}")
        if event.location:
            lines.append(f"{b('Where:')} {event.location}")
    if event.partner_org:
        prefix = "Co-hosted with:" if event.event_type == EventType.COLLAB else "Hosted by:"
        lines.append(f"{b(prefix)} {event.partner_org}")
    if public_speaker:
        lines.append(f"{b('Guest Speaker:')} {public_speaker}")
    if event.food_or_notes and event.food_or_notes.strip():
        lines.append(f"{b('Notes:')} {event.food_or_notes.strip()}")
    if event.rsvp_url:
        lines.append(f"{b('Event Page:')} {event.rsvp_url}")
    if event.slides_or_repo_url:
        lines.append(f"{b('Slides / Repo:')} {event.slides_or_repo_url}")
    if include_signature:
        lines.extend(
            [
                "",
                config.club.president_name,
                f"President, {config.club.name} | {config.club.university}",
                f"{config.club.club_email} | {config.club.website_url}",
            ]
        )
    return "\n".join(lines).strip()


def render_discord_draft(event: AnnouncementEvent, config: AnnounceConfig) -> DiscordDraft:
    """Render Discord announcement preview and Track A EventAnnouncement JSON."""
    label, _ = EVENT_TYPE_BADGES[event.event_type]
    channel_id = config.discord.resolve_channel_id(event.discord_channel)
    style = resolve_channel_template(event, "discord")
    public_speaker = event.public_speaker()

    if style == TemplateStyle.COMMUNITY_PROMO:
        body = _build_community_promo_body(event, config, include_links=True, include_signature=False)
    elif style == TemplateStyle.SHORT_DIRECT:
        body = _build_short_direct_body(event, config, markdown_bold=True, include_signature=False)
    else:
        lines: list[str] = [f"**[{label}] {event.title}**"]
        if event.subtitle:
            lines.append(f"*{event.subtitle}*")
        lines.append("")
        lines.append(event.description.strip())

        if event.highlights:
            lines.append("")
            lines.append(
                "**What we'll cover:**" if event.event_type != EventType.RECAP else "**Resources & Highlights:**"
            )
            for item in event.highlights:
                lines.append(f"- {item}")

        lines.append("")
        if event.event_type != EventType.RECAP:
            lines.append(f"**When:** {event.formatted_date_time()}")
            if event.location:
                lines.append(f"**Where:** {event.location}")
        if event.partner_org:
            prefix = "Co-hosted with" if event.event_type == EventType.COLLAB else "Hosted by"
            lines.append(f"**{prefix}:** {event.partner_org}")
        if public_speaker:
            lines.append(f"**Guest Speaker:** {public_speaker}")
        if event.food_or_notes:
            lines.append(f"**Notes:** {event.food_or_notes}")
        if event.rsvp_url:
            lines.append(f"**RSVP / Details:** {event.rsvp_url}")
        if event.slides_or_repo_url:
            lines.append(f"**Slides / Repo:** {event.slides_or_repo_url}")
        body = "\n".join(lines).strip()

    event_json = event.to_discord_bot_event_json()
    if style == TemplateStyle.COMMUNITY_PROMO:
        event_json["description"] = body

    preview = body
    if event.role_mentions:
        pings = " ".join(f"@{r.lstrip('@')}" for r in event.role_mentions)
        preview = f"Pings: {pings}\n{body}"

    return DiscordDraft(
        channel=event.discord_channel,
        channel_id=channel_id,
        template_used=style,
        event_json=event_json,
        preview_markdown=preview.strip(),
        embed_description=body,
        social_kit_channel_id=config.discord.social_media_channel_id,
    )


def render_instagram_draft(event: AnnouncementEvent, config: AnnounceConfig) -> InstagramDraft:
    """Render concise, authentic Instagram caption + hashtags for @tu.dev."""
    style = resolve_channel_template(event, "instagram")
    public_speaker = event.public_speaker()

    if event.rsvp_url:
        cta = "RSVP link in bio (tudev.org/events)"
    elif event.slides_or_repo_url:
        cta = "Slides and starter repo are linked in our Discord"
    else:
        cta = "Details and Discord invite in bio (tudev.org)"
    footer_cta = f"{cta}. Questions? Drop into our Discord or DM {config.club.instagram_handle}."

    if style == TemplateStyle.COMMUNITY_PROMO:
        promo = _build_community_promo_body(
            event, config, include_links=False, include_signature=False, max_bullets=4
        )
        caption = f"{promo}\n\n{footer_cta}".strip()
    elif style == TemplateStyle.SHORT_DIRECT:
        compact = _build_short_direct_body(event, config, markdown_bold=False, include_signature=False)
        caption = f"{compact}\n\n{footer_cta}".strip()
    else:
        lines: list[str] = []
        if event.event_type == EventType.WORKSHOP:
            lines.append(f"Join TUDev for {event.title}.")
        elif event.event_type == EventType.COLLAB:
            partner = event.partner_org or "our campus partners"
            lines.append(f"TUDev x {partner}: {event.title}.")
        elif event.event_type == EventType.PARTNER_EVENT:
            partner = event.partner_org or "a Temple student org"
            lines.append(f"Sharing an upcoming event from {partner}: {event.title}.")
        elif event.event_type == EventType.RECAP:
            lines.append(f"Thanks to everyone who came out to {event.title}.")
        else:
            lines.append(f"{event.title}")

        lines.append("")
        lines.append(event.description.strip())

        if event.highlights:
            lines.append("")
            for item in event.highlights[:4]:
                lines.append(f"- {item}")

        if event.event_type != EventType.RECAP:
            lines.append("")
            lines.append(f"When: {event.formatted_date_time()}")
            if event.location:
                lines.append(f"Where: {event.location}")
            if public_speaker:
                lines.append(f"Guest Speaker: {public_speaker}")
            if event.food_or_notes:
                lines.append(f"Note: {event.food_or_notes}")

        lines.extend(["", footer_cta])
        caption = "\n".join(lines).strip()

    tags = list(event.hashtags) if event.hashtags else list(DEFAULT_HASHTAGS[event.event_type])
    if event.partner_org:
        slug = re.sub(r"[^A-Za-z0-9]", "", event.partner_org)
        if slug:
            partner_tag = f"#{slug}"
            if partner_tag not in tags:
                tags.append(partner_tag)

    full_caption = f"{caption}\n\n{' '.join(tags)}"
    return InstagramDraft(
        handle=config.club.instagram_handle,
        template_used=style,
        caption=caption,
        hashtags=tags,
        full_caption=full_caption,
    )


def render_email_draft(event: AnnouncementEvent, config: AnnounceConfig) -> EmailDraft:
    """Render CST Department / CIS newsletter or Community Promo email draft."""
    config.email.assert_club_account_only()
    style = resolve_channel_template(event, "email")
    public_speaker = event.public_speaker()
    recipients = list(event.cst_recipients) if event.cst_recipients else list(config.email.cst_department_recipients)
    cc = list(event.cst_cc) if event.cst_cc else list(config.email.cst_cc_recipients)

    if style == TemplateStyle.COMMUNITY_PROMO:
        if event.event_type == EventType.COLLAB and event.partner_org:
            subject = f"{event.partner_org} x TUDev: {event.title}"
        else:
            subject = f"TUDev: {event.title} ({format_long_date(event.date)})"
        body_text = _build_community_promo_body(event, config, include_links=True, include_signature=True)
    elif style == TemplateStyle.SHORT_DIRECT:
        subject = f"TUDev: {event.title} ({event.date or 'Upcoming'})"
        body_text = _build_short_direct_body(event, config, markdown_bold=False, include_signature=True)
    else:
        if event.event_type == EventType.COLLAB and event.partner_org:
            subject = f"CST Student Event Share: TUDev x {event.partner_org} - {event.title}"
            opener = (
                f"We are reaching out to share an upcoming Temple student event co-hosted by TUDev and "
                f"{event.partner_org}, and would appreciate if this could be included in the CST/CIS student "
                f"announcements or weekly digest."
            )
        elif event.event_type == EventType.PARTNER_EVENT:
            partner = event.partner_org or "our partner student organization"
            subject = f"CST Event Share: {partner} - {event.title}"
            opener = (
                f"Sharing an upcoming technical student event hosted by {partner} that may be relevant "
                f"to CST and CIS students."
            )
        elif event.event_type == EventType.RECAP:
            subject = f"TUDev Recap & Resources: {event.title}"
            opener = (
                f"Thank you for helping us share {event.title} with CST students. Below are the workshop "
                f"resources and slides in case any students who could not attend would like to follow along."
            )
        else:
            subject = f"CST Student Event Share: TUDev - {event.title} ({event.date or 'Upcoming'})"
            opener = (
                "We are writing from TUDev to share our upcoming student event and kindly ask if it can "
                "be included in the CST/CIS student newsletter or department announcements."
            )

        lines: list[str] = [
            opener,
            "",
            f"Event: {event.title}",
            f"Organization: {config.club.name}" + (f" & {event.partner_org}" if event.partner_org else ""),
            f"Date & Time: {event.formatted_date_time()}",
            f"Location: {event.location or 'SERC (Room TBD)'}",
        ]
        if public_speaker:
            lines.append(f"Guest Speaker: {public_speaker}")
        if event.rsvp_url:
            lines.append(f"Event Page: {event.rsvp_url}")
        else:
            lines.append(f"Event Page: {config.club.website_url}/events")
        if event.slides_or_repo_url:
            lines.append(f"Workshop Repo / Slides: {event.slides_or_repo_url}")

        lines.extend(["", "Description:", event.description.strip()])

        if event.highlights:
            lines.append("")
            lines.append("Key Topics:")
            for item in event.highlights:
                lines.append(f"- {item}")

        if event.food_or_notes:
            lines.extend(["", f"Additional Notes: {event.food_or_notes}"])

        lines.extend(
            [
                "",
                "Open to all Temple students across majors and experience levels.",
                "",
                "Thank you for your support,",
                config.club.president_name,
                f"President, {config.club.name} | {config.club.university}",
                f"{config.club.club_email} | {config.club.website_url}",
            ]
        )
        body_text = "\n".join(lines)

    return EmailDraft(
        from_account=config.club.club_email,
        composio_account=config.email.composio_gmail_account,
        template_used=style,
        to=recipients,
        cc=cc,
        subject=subject,
        body_text=body_text,
        has_placeholder_recipient=has_placeholder_address(recipients),
    )


def render_website_draft(event: AnnouncementEvent, config: AnnounceConfig) -> WebsiteDraft:
    """Render Directus CMS (`https://cms.example.org/items/events`) payload matching `tudev.org` frontend."""
    start_iso = parse_et_datetime(event.date, event.start_time)
    end_iso = parse_et_datetime(event.date, event.end_time) or default_end_iso(start_iso)
    style = resolve_channel_template(event, "website")
    public_speaker = event.public_speaker()

    if style == TemplateStyle.COMMUNITY_PROMO:
        description_str = _build_community_promo_body(event, config, include_links=True, include_signature=False)
    else:
        desc_blocks: list[str] = [event.description.strip()]
        if event.highlights:
            desc_blocks.append("\n".join(f"- {h}" for h in event.highlights))
        who = (event.who_is_it_for or "").strip()
        if style == TemplateStyle.CST_FORMAL and who:
            desc_blocks.append(f"Who is it for: {who}")
        meta_lines: list[str] = []
        if event.partner_org:
            meta_lines.append(f"Partner Organization: {event.partner_org}")
        if public_speaker:
            meta_lines.append(f"Guest Speaker: {public_speaker}")
        if event.food_or_notes:
            meta_lines.append(f"Notes: {event.food_or_notes}")
        if event.rsvp_url:
            meta_lines.append(f"RSVP: {event.rsvp_url}")
        if event.slides_or_repo_url:
            meta_lines.append(f"Slides / Repo: {event.slides_or_repo_url}")
        if meta_lines:
            desc_blocks.append("\n".join(meta_lines))
        description_str = "\n\n".join(desc_blocks)

    payload = {
        "title": event.title,
        "start_time": start_iso,
        "end_time": end_iso,
        "location": event.location or "SERC (Room TBD)",
        "description": description_str,
        "status": config.directus.default_status,
        "image": None,
    }

    return WebsiteDraft(
        cms_url=config.directus.base_url.rstrip("/"),
        collection=config.directus.events_collection,
        payload=payload,
    )


def render_calendar_draft(event: AnnouncementEvent, config: AnnounceConfig) -> CalendarDraft:
    """Render shared Google Calendar (`tudev-ops@example.com`) event payload."""
    start_iso = parse_et_datetime(event.date, event.start_time)
    end_iso = parse_et_datetime(event.date, event.end_time) or default_end_iso(start_iso)
    style = resolve_channel_template(event, "calendar")
    public_speaker = event.public_speaker()

    prefix = f"[{event.event_id}] " if event.event_id else ""
    summary = f"{prefix}{event.title}"

    if style == TemplateStyle.COMMUNITY_PROMO:
        desc_text = (
            _build_community_promo_body(event, config, include_links=True, include_signature=False)
            + f"\n\nDiscord: {config.club.discord_invite_url}"
        )
    else:
        desc_lines = [event.description.strip(), ""]
        if public_speaker:
            desc_lines.append(f"Guest Speaker: {public_speaker}")
        if event.partner_org:
            desc_lines.append(f"Partner Org: {event.partner_org}")
        if event.food_or_notes:
            desc_lines.append(f"Notes: {event.food_or_notes}")
        if event.rsvp_url:
            desc_lines.append(f"RSVP: {event.rsvp_url}")
        if event.slides_or_repo_url:
            desc_lines.append(f"Slides / Repo: {event.slides_or_repo_url}")
        desc_lines.append(f"Website: {config.club.website_url}/events")
        desc_lines.append(f"Discord: {config.club.discord_invite_url}")
        desc_text = "\n".join(desc_lines).strip()

    return CalendarDraft(
        calendar_id=config.calendar.calendar_id,
        summary=summary,
        description=desc_text,
        location=event.location,
        start_iso=start_iso,
        end_iso=end_iso,
        timezone=config.calendar.timezone,
        color_id=CALENDAR_COLOR_BY_TYPE.get(event.event_type, config.calendar.default_color_id),
        send_updates=config.calendar.send_updates,
    )


def render_all_channels(event: AnnouncementEvent, config: AnnounceConfig) -> ChannelBundle:
    """Generate a complete multi-channel announcement bundle from one AnnouncementEvent."""
    return ChannelBundle(
        discord=render_discord_draft(event, config),
        instagram=render_instagram_draft(event, config),
        email=render_email_draft(event, config),
        website=render_website_draft(event, config),
        calendar=render_calendar_draft(event, config),
    )


def format_bundle_review_markdown(
    announcement_id: str,
    event: AnnouncementEvent,
    bundle: ChannelBundle,
    status: str = "draft",
) -> str:
    """Format a clear, scannable Markdown review sheet for explicit President approval."""
    lines: list[str] = [
        f"# Announcement Bundle `{announcement_id}` ({status.upper()})",
        "",
        f"- **Event:** {event.title} (`{event.event_type.value}`)",
        f"- **When:** {event.formatted_date_time()}",
        f"- **Where:** {event.location or 'TBD'}",
        f"- **Approval Gate:** Draft-and-Approve enforced. Nothing is sent or published until approved.",
        "",
        "---",
        "",
        f"## 1. Discord (`#{bundle.discord.channel}`)",
        "",
        bundle.discord.preview_markdown,
        "",
        "---",
        "",
        f"## 2. Instagram ({bundle.instagram.handle})",
        "",
        bundle.instagram.full_caption,
        "",
    ]
    if bundle.instagram.square_png_path:
        lines.append(f"- **Square Flyer (1080x1080):** `{bundle.instagram.square_png_path}`")
    if bundle.instagram.story_png_path:
        lines.append(f"- **Story Flyer (1080x1920):** `{bundle.instagram.story_png_path}`")
    if bundle.instagram.banner_png_path:
        lines.append(f"- **Web/Discord Banner (1200x630):** `{bundle.instagram.banner_png_path}`")

    lines.extend(
        [
            "",
            "---",
            "",
            f"## 3. CST Department Email (From `{bundle.email.from_account}` via `{bundle.email.composio_account}`)",
            "",
            f"- **To:** {', '.join(bundle.email.to)}",
            f"- **CC:** {', '.join(bundle.email.cc) if bundle.email.cc else '(none)'}",
            f"- **Subject:** {bundle.email.subject}",
        ]
    )
    if bundle.email.has_placeholder_recipient:
        lines.append(
            "- **Action Needed:** Replace placeholder CST recipient before sending (Gmail draft creation still works safely)."
        )
    lines.extend(["", "```text", bundle.email.body_text, "```", "", "---", ""])

    lines.extend(
        [
            f"## 4. TUDev Website (`{bundle.website.cms_url}/items/{bundle.website.collection}`)",
            "",
            f"- **CMS Status:** `{bundle.website.payload.get('status')}`",
            f"- **Start:** `{bundle.website.payload.get('start_time')}`",
            f"- **End:** `{bundle.website.payload.get('end_time')}`",
            f"- **Location:** `{bundle.website.payload.get('location')}`",
            "",
            "---",
            "",
            f"## 5. Shared Club Calendar (`{bundle.calendar.calendar_id}`)",
            "",
            f"- **Summary:** {bundle.calendar.summary}",
            f"- **Start:** `{bundle.calendar.start_iso}`",
            f"- **End:** `{bundle.calendar.end_iso}`",
            f"- **Send Updates:** `{bundle.calendar.send_updates}`",
        ]
    )

    return "\n".join(lines).strip() + "\n"
