"""Tests for config loading, channel/role resolution, triage rules, and templates."""

from __future__ import annotations

import pytest

from tudev_discord.config import BotConfig
from tudev_discord.models import EventAnnouncement, EventType
from tudev_discord.templates import format_draft_preview, render_announcement, render_reply
from tudev_discord.models import DraftItem, DraftKind


def _sample_config() -> BotConfig:
    return BotConfig(
        guild_id="999000111222333444",
        approver_user_ids=["111111111111111111"],
        approvals_channel_id="222222222222222222",
        channels={
            "announcements": "333333333333333333",
            "partner_events": "444444444444444444",
            "general": "555555555555555555",
            "unconfigured": "000000000000000000",
        },
        roles={
            "workshops": "666666666666666666",
            "members": "777777777777777777",
        },
        monitored_channels=["general"],
    )


def test_channel_and_role_resolution() -> None:
    cfg = _sample_config()

    assert cfg.resolve_channel("announcements", require_configured=True) == (
        "333333333333333333",
        "#announcements",
    )
    assert cfg.resolve_channel("#general", require_configured=True) == (
        "555555555555555555",
        "#general",
    )
    assert cfg.resolve_channel("888888888888888888", require_configured=True) == (
        "888888888888888888",
        "<#888888888888888888>",
    )

    with pytest.raises(ValueError, match="placeholder"):
        cfg.resolve_channel("unconfigured", require_configured=True)

    with pytest.raises(ValueError, match="Unknown channel"):
        cfg.resolve_channel("nonexistent")

    assert cfg.resolve_role_mention("workshops") == (
        "<@&666666666666666666>",
        "666666666666666666",
        False,
    )
    assert cfg.resolve_role_mention("everyone") == ("@everyone", None, True)
    assert cfg.resolve_role_mention("here") == ("@here", None, True)


def test_triage_rules() -> None:
    cfg = _sample_config()

    # Bots and approvers (President) are never triaged
    assert (
        cfg.should_triage_message(
            content="When is the workshop?", author_id="999", author_is_bot=True
        )
        == []
    )
    assert (
        cfg.should_triage_message(
            content="When is the workshop?",
            author_id="111111111111111111",
            author_is_bot=False,
        )
        == []
    )

    # Member question triggers triage
    reasons = cfg.should_triage_message(
        content="Hey, what room is the workshop in today?",
        author_id="555000",
        author_is_bot=False,
    )
    assert reasons and reasons[0].startswith("keyword:")

    # Casual chatter without keywords or mentions is ignored in questions_and_mentions mode
    assert (
        cfg.should_triage_message(
            content="lol nice meme", author_id="555000", author_is_bot=False
        )
        == []
    )

    # Mentioning bot or officer always triggers triage
    reasons_mention = cfg.should_triage_message(
        content="hey there",
        author_id="555000",
        author_is_bot=False,
        mentions_bot=True,
        mentioned_user_ids={"111111111111111111"},
    )
    assert "mentions_bot" in reasons_mention
    assert "mentions_officer" in reasons_mention

    # Per-channel override: club_keywords_and_mentions skips bare '?' casual chatter
    cfg.channel_triage_modes = {
        "general": "club_keywords_and_mentions",
        "announcements": "all",
    }
    assert (
        cfg.should_triage_message(
            content="anyone down for lunch?",
            author_id="555000",
            author_is_bot=False,
            channel_key="#general",
        )
        == []
    )
    assert cfg.should_triage_message(
        content="when is the next workshop?",
        author_id="555000",
        author_is_bot=False,
        channel_key="#general",
    )
    assert cfg.should_triage_message(
        content="draft ready for review",
        author_id="555000",
        author_is_bot=False,
        channel_key="#announcements",
    ) == ["monitored_channel_message"]


def test_render_workshop_announcement_and_limits() -> None:
    cfg = _sample_config()
    event = EventAnnouncement(
        event_type=EventType.WORKSHOP,
        title="FastAPI Workshop",
        description="Learn to build Python APIs!",
        date_time="Wed Feb 18 • 5:30 PM",
        location="SERC 306",
        rsvp_url="https://example.com/rsvp",
        slides_or_repo_url="https://github.com/tudev/fastapi",
        speaker="Jane Doe",
        food_or_notes="Free pizza!",
        role_mentions=["workshops"],
    )
    payload = render_announcement(event, cfg)
    assert payload.validate_discord_limits() == []
    assert payload.content == "<@&666666666666666666>"
    assert payload.allowed_mentions == {
        "parse": [],
        "roles": ["666666666666666666"],
    }
    assert len(payload.embeds) == 1
    embed = payload.embeds[0]
    assert embed["author"]["name"] == "🛠️ TUDev Workshop"
    assert embed["title"] == "FastAPI Workshop"
    assert embed["color"] == 0x9D2235
    field_names = [f["name"] for f in embed["fields"]]
    assert "📅 When" in field_names
    assert "📍 Where" in field_names
    assert "🎤 Guest Speaker" in field_names
    assert "🔗 Links" in field_names

    # Default President presenter is omitted from general TUDev workshop embeds
    default_presenter_event = EventAnnouncement(
        event_type=EventType.WORKSHOP,
        title="Git Workshop",
        description="Learn Git workflows.",
        speaker="Alex Rivera (President)",
    )
    default_payload = render_announcement(default_presenter_event, cfg)
    default_field_names = [f["name"] for f in default_payload.embeds[0]["fields"]]
    assert "🎤 Guest Speaker" not in default_field_names
    assert "🎤 Speaker" not in default_field_names


def test_render_partner_event_and_safe_reply() -> None:
    cfg = _sample_config()
    event = EventAnnouncement(
        event_type=EventType.PARTNER_EVENT,
        title="ACM-W Interview Prep",
        description="Mock interviews with alumni!",
        partner_org="ACM-W",
        channel="partner_events",
    )
    payload = render_announcement(event, cfg)
    assert payload.embeds[0]["fields"][0]["name"] == "🏛️ Hosted By"
    assert payload.embeds[0]["fields"][0]["value"] == "ACM-W"
    assert payload.allowed_mentions == {"parse": []}

    reply_payload = render_reply(
        "It's in SERC 306 at 5:30 PM!", reply_to_message_id="123456"
    )
    assert reply_payload.allowed_mentions == {
        "parse": ["users"],
        "replied_user": True,
    }
    api_body = reply_payload.to_discord_api_body()
    assert api_body["message_reference"]["message_id"] == "123456"

    draft = DraftItem(
        draft_id="ann_test1234",
        kind=DraftKind.ANNOUNCEMENT,
        target_channel_id="444444444444444444",
        target_channel_label="#partner_events",
        payload=payload,
        source_event=event,
    )
    preview = format_draft_preview(draft)
    assert "ACM-W Interview Prep" in preview
    assert "#partner_events" in preview


def test_load_config_from_b64_env(monkeypatch) -> None:
    import base64

    from tudev_discord.config import load_config

    yaml_text = """
guild_id: "111111111111111111"
approver_user_ids:
  - "999000111222333444"
approvals_destination: "dm"
ai:
  model: "gemini-3.5-flash-lite"
  reply_option_count: 5
"""
    encoded = base64.b64encode(yaml_text.encode("utf-8")).decode("ascii")
    monkeypatch.setenv("TUDEV_DISCORD_CONFIG_B64", encoded)
    cfg = load_config()
    assert cfg.guild_id == "111111111111111111"
    assert cfg.is_approver("999000111222333444") is True
    assert cfg.approvals_destination == "dm"
    assert cfg.ai.model == "gemini-3.5-flash-lite"
    assert cfg.ai.reply_option_count == 5

