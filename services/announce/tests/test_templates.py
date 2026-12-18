"""Tests for multi-channel template rendering and club guardrails."""

from __future__ import annotations

import pytest

from tudev_announce.config import AnnounceConfig, EmailConfig
from tudev_announce.models import AnnouncementEvent, EventType, TemplateStyle
from tudev_announce.sheet_import import row_to_event
from tudev_announce.templates import parse_et_datetime, render_all_channels


def test_parse_et_datetime_est_and_edt():
    # January is EST (-05:00)
    jan = parse_et_datetime("2027-01-20", "5:00 PM")
    assert jan == "2027-01-20T17:00:00-05:00"

    # April is EDT (-04:00)
    apr = parse_et_datetime("2027-04-02", "5:00 PM")
    assert apr == "2027-04-02T17:00:00-04:00"


def test_account_ownership_guardrail_blocks_personal_gmail():
    with pytest.raises(ValueError, match="Account ownership guardrail violation"):
        EmailConfig(composio_gmail_account="gmail_personal-blocked").assert_club_account_only()

    with pytest.raises(ValueError, match="Account ownership guardrail violation"):
        EmailConfig(composio_gmail_account="personal").assert_club_account_only()

    # Club account passes cleanly
    EmailConfig(composio_gmail_account="gmail_club-account").assert_club_account_only()


def test_render_all_channels_workshop():
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(
        event_id="EVT-01",
        event_type=EventType.WORKSHOP,
        title="Spring 2027 Kickoff Workshop",
        description="Build and deploy your first REST API with TUDev.",
        date="2027-01-20",
        start_time="5:00 PM",
        end_time="6:30 PM",
        location="SERC 306",
        speaker="Alex Rivera",
        rsvp_url="https://tudev.org/events",
        highlights=["API basics", "Live deployment"],
    )
    bundle = render_all_channels(ev, cfg)

    assert bundle.discord.channel_id == cfg.discord.announcements_channel_id
    assert bundle.discord.template_used == TemplateStyle.COMMUNITY_PROMO
    assert bundle.discord.event_json["event_type"] == "workshop"
    assert bundle.discord.event_json["title"] == "Spring 2027 Kickoff Workshop"
    # Default President presenter is omitted from public copy
    assert bundle.discord.event_json["speaker"] is None
    assert "Hello Everyone! 🥳" in bundle.discord.preview_markdown
    assert "Who is it for?" in bundle.discord.preview_markdown
    assert "When & Where?" in bundle.discord.preview_markdown
    assert "Why should you come?" in bundle.discord.preview_markdown
    assert "What's provided?" in bundle.discord.preview_markdown
    assert "Presenter:" not in bundle.discord.preview_markdown

    assert bundle.instagram.handle == "@tu.dev"
    assert bundle.instagram.template_used == TemplateStyle.COMMUNITY_PROMO
    assert "#TUDev" in bundle.instagram.hashtags
    assert "SERC 306" in bundle.instagram.full_caption

    # CST Formal email enforces all 4 standard exclusion rules
    assert bundle.email.template_used == TemplateStyle.CST_FORMAL
    assert bundle.email.composio_account == "gmail_club-account"
    assert bundle.email.from_account == "tudev-ops@example.com"
    assert bundle.email.has_placeholder_recipient is True
    assert "Spring 2027 Kickoff Workshop" in bundle.email.subject
    assert "Hello CST Communications Team," not in bundle.email.body_text
    assert "Temple University's student developer organization" not in bundle.email.body_text
    assert "Presenter:" not in bundle.email.body_text
    assert "square flyer graphic is ready to attach" not in bundle.email.body_text
    assert "We are writing from TUDev to share" in bundle.email.body_text

    assert bundle.website.payload["status"] == "draft"
    assert bundle.website.payload["start_time"] == "2027-01-20T17:00:00-05:00"
    assert bundle.website.payload["end_time"] == "2027-01-20T18:30:00-05:00"
    assert bundle.website.payload["location"] == "SERC 306"

    assert bundle.calendar.calendar_id == "tudev-ops@example.com"
    assert bundle.calendar.send_updates == "none"
    assert bundle.calendar.summary == "[EVT-01] Spring 2027 Kickoff Workshop"


def test_render_collab_includes_partner_hashtag_and_subject():
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(
        event_type=EventType.COLLAB,
        title="Spring Build Night",
        description="Joint build night in SERC.",
        date="2027-04-02",
        start_time="5:00 PM",
        end_time="7:00 PM",
        partner_org="ACM-W Temple",
        cst_recipients=["cst-news@temple.edu"],
    )
    bundle = render_all_channels(ev, cfg)
    assert "#ACMWTemple" in bundle.instagram.hashtags
    assert "TUDev x ACM-W Temple" in bundle.email.subject
    assert bundle.email.has_placeholder_recipient is False


def test_channel_template_override_and_guest_speaker():
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(
        event_type=EventType.COLLAB,
        template_style=TemplateStyle.AUTO,
        channel_templates={"email": TemplateStyle.COMMUNITY_PROMO},
        title="SQL Workshop",
        description="Build relational database skills in a fun way.",
        who_is_it_for="Anyone at Temple University who wants to learn SQL!",
        whats_provided=["On-site tech help", "A great community of learners"],
        date="2027-10-22",
        start_time="5:00 PM",
        end_time="7:00 PM",
        location="SERC 306",
        partner_org="Temple DataScience Club",
        speaker="Dr. Ada Lovelace (Guest Speaker)",
        highlights=["Gain practical tech skills", "Meet the TUDev & TUDSC teams"],
    )
    bundle = render_all_channels(ev, cfg)
    assert bundle.email.template_used == TemplateStyle.COMMUNITY_PROMO
    assert "Hello Everyone! 🥳" in bundle.email.body_text
    assert "🏠 Anyone at Temple University who wants to learn SQL!" in bundle.email.body_text
    assert "🎤 Guest Speaker: Dr. Ada Lovelace (Guest Speaker)" in bundle.email.body_text
    assert "★ Gain practical tech skills" in bundle.email.body_text
    assert "✅ On-site tech help" in bundle.email.body_text


def test_render_recap_maps_cleanly_to_discord_general():
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(
        event_type=EventType.RECAP,
        title="Kickoff Workshop",
        description="Slides and starter repo are live.",
        slides_or_repo_url="https://github.com/tudev",
    )
    bundle = render_all_channels(ev, cfg)
    assert bundle.discord.event_json["event_type"] == "general"
    assert bundle.calendar.start_iso is None


def test_sheet_row_to_event():
    headers = [
        "Event ID",
        "Event Title",
        "Type",
        "Event Date",
        "Start Time (ET)",
        "End Time (ET)",
        "Lead Presenter",
        "Preferred Room",
        "Confirmed Room",
        "Notes",
    ]
    row = [
        "EVT-02",
        "Biweekly Workshop #2 [Tentative Slot]",
        "Workshop",
        "2027-02-03",
        "5:00 PM",
        "6:30 PM",
        "Alex Rivera (President)",
        "SERC Classroom/Lab",
        "SERC 358",
        "Hands-on Git and CI/CD workflow workshop for all Temple students.",
    ]
    ev = row_to_event(headers, row)
    assert ev.event_id == "EVT-02"
    assert ev.title == "Biweekly Workshop #2"
    assert ev.location == "SERC 358"
    assert ev.speaker is None
    assert ev.event_type == EventType.WORKSHOP
