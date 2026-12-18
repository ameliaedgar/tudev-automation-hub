"""Tests for 24/7 bot AI cards, Daily Brief embeds, DM/channel routing, and persistent buttons."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import discord
import pytest

from tudev_discord.bot import (
    TUDevBot,
    UNEDITED_PLACEHOLDER,
    build_approval_card_embeds,
    build_approval_view,
    build_daily_brief_embed,
    payload_to_discord_kwargs,
)
from tudev_discord.config import BotConfig
from tudev_discord.draft_store import DraftStore
from tudev_discord.models import (
    BriefActionItem,
    DailyBriefReport,
    DraftKind,
    DraftStatus,
    EventAnnouncement,
    EventType,
    ReplyOption,
    TriageAnalysis,
)
from tudev_discord.templates import render_announcement, render_reply


def _config() -> BotConfig:
    return BotConfig(
        guild_id="999000111222333444",
        approver_user_ids=["111111111111111111"],
        approvals_destination="dm",
        approvals_channel_id="222222222222222222",
        channels={"announcements": "333333333333333333", "general": "555555555555555555"},
        roles={"workshops": "666666666666666666"},
        monitored_channels=["general"],
    )


def test_payload_to_discord_kwargs_and_ai_cards(tmp_path: Path) -> None:
    cfg = _config()
    store = DraftStore(tmp_path / "drafts.json")

    event = EventAnnouncement(
        event_type=EventType.COLLAB,
        title="TUDev x ACM-W Hackathon Prep",
        description="Team formation and API tips!",
        partner_org="ACM-W",
        role_mentions=["workshops"],
    )
    payload = render_announcement(event, cfg)
    kwargs = payload_to_discord_kwargs(payload)

    assert kwargs["content"] == "<@&666666666666666666>"
    assert len(kwargs["embeds"]) == 1
    assert isinstance(kwargs["embeds"][0], discord.Embed)
    assert isinstance(kwargs["allowed_mentions"], discord.AllowedMentions)
    assert kwargs["allowed_mentions"].everyone is False

    draft = store.create_draft(
        kind=DraftKind.ANNOUNCEMENT,
        target_channel_id="333333333333333333",
        target_channel_label="#announcements",
        payload=payload,
        source_event=event,
    )
    embeds = build_approval_card_embeds(draft)
    assert len(embeds) == 2
    assert "Approval Needed" in (embeds[0].title or "")

    # Daily Brief embed formatting
    report = DailyBriefReport(
        lookback_hours=24,
        executive_summary="One workshop question in #general.",
        action_items=[
            BriefActionItem(
                channel_label="#general",
                channel_id="555555555555555555",
                author_name="student1",
                urgency="high",
                summary="Asked for workshop room.",
                context_why="Event is tonight.",
            )
        ],
        handled_or_fyi=["#tech-help: answered by intern"],
        quiet_channels=["#website"],
        provider="gemini:gemini-2.5-flash",
    )
    brief_embed = build_daily_brief_embed(report)
    assert "Daily Brief" in (brief_embed.title or "")
    assert len(brief_embed.fields) == 3


@pytest.mark.asyncio
async def test_persistent_buttons_survive_restart_and_enforce_guards(tmp_path: Path) -> None:
    cfg = _config()
    drafts_file = tmp_path / "drafts.json"
    store = DraftStore(drafts_file)

    analysis = TriageAnalysis(
        should_notify=True,
        urgency="high",
        summary="Student asked about workshop room.",
        context_why="Needs room confirmation.",
        recommended_replies=[
            ReplyOption(label="Confirm SERC", tone="friendly", text="It is in SERC 306!"),
            ReplyOption(label="Check Room", tone="direct", text="Checking the room now!"),
        ],
        provider="gemini:gemini-2.5-flash",
    )
    draft = store.create_draft(
        kind=DraftKind.REPLY,
        target_channel_id="555555555555555555",
        target_channel_label="#general",
        payload=render_reply(UNEDITED_PLACEHOLDER, reply_to_message_id="42"),
        analysis=analysis,
    )
    view = build_approval_view(draft)
    custom_ids = [
        c.custom_id for c in view.children if isinstance(c, discord.ui.Button)
    ]
    assert f"tudev:opt0:{draft.draft_id}" in custom_ids
    assert f"tudev:approve:{draft.draft_id}" in custom_ids

    # Simulate a FULL BOT RESTART by instantiating a brand new TUDevBot on the same DraftStore
    restarted_bot = TUDevBot(config=cfg, store=DraftStore(drafts_file))

    # 1. Unauthorized user blocked
    non_approver = SimpleNamespace(
        type=discord.InteractionType.component,
        data={"custom_id": f"tudev:approve:{draft.draft_id}"},
        user=SimpleNamespace(id=999999999999999999),
        response=SimpleNamespace(send_message=AsyncMock(), edit_message=AsyncMock()),
    )
    await restarted_bot.on_interaction(non_approver)
    non_approver.response.send_message.assert_awaited_once()
    assert "Only authorized" in non_approver.response.send_message.call_args.args[0]

    # 2. President approving unedited placeholder gets prompted to pick an option or edit
    unready_approve = SimpleNamespace(
        type=discord.InteractionType.component,
        data={"custom_id": f"tudev:approve:{draft.draft_id}"},
        user=SimpleNamespace(id=111111111111111111),
        response=SimpleNamespace(send_message=AsyncMock(), edit_message=AsyncMock()),
    )
    await restarted_bot.on_interaction(unready_approve)
    unready_approve.response.send_message.assert_awaited_once()
    assert "Edit Draft" in unready_approve.response.send_message.call_args.args[0]

    # 3. President clicks AI Option 2 -> updates draft payload & selected index
    pick_opt2 = SimpleNamespace(
        type=discord.InteractionType.component,
        data={"custom_id": f"tudev:opt1:{draft.draft_id}"},
        user=SimpleNamespace(id=111111111111111111),
        response=SimpleNamespace(send_message=AsyncMock(), edit_message=AsyncMock()),
    )
    await restarted_bot.on_interaction(pick_opt2)
    pick_opt2.response.edit_message.assert_awaited_once()
    reloaded = store.get(draft.draft_id)
    assert reloaded.payload.content == "Checking the room now!"
    assert reloaded.selected_option_index == 1

    # 4. President clicks Dismiss -> marks draft REJECTED & disables buttons
    dismiss = SimpleNamespace(
        type=discord.InteractionType.component,
        data={"custom_id": f"tudev:dismiss:{draft.draft_id}"},
        user=SimpleNamespace(id=111111111111111111),
        response=SimpleNamespace(send_message=AsyncMock(), edit_message=AsyncMock()),
    )
    await restarted_bot.on_interaction(dismiss)
    dismiss.response.edit_message.assert_awaited_once()
    assert store.get(draft.draft_id).status == DraftStatus.REJECTED


@pytest.mark.asyncio
async def test_approvals_destination_dm_and_personal_server(tmp_path: Path) -> None:
    store = DraftStore(tmp_path / "drafts.json")

    dm_cfg = _config()
    dm_cfg.approvals_destination = "dm"
    dm_bot = TUDevBot(config=dm_cfg, store=store)

    fake_dm_channel = SimpleNamespace(send=AsyncMock())
    fake_user = SimpleNamespace(create_dm=AsyncMock(return_value=fake_dm_channel))
    dm_bot.get_user = lambda uid: fake_user if uid == 111111111111111111 else None  # type: ignore[method-assign]

    dest, label = await dm_bot._get_approvals_destination()
    assert dest is fake_dm_channel
    assert "111111111111111111" in label
    fake_user.create_dm.assert_awaited_once()

    personal_cfg = _config()
    personal_cfg.approvals_destination = "channel"
    personal_cfg.approvals_guild_id = "888888888888888888"
    personal_cfg.approvals_channel_id = "777777777777777777"
    personal_bot = TUDevBot(config=personal_cfg, store=store)

    class _FakeChannel(discord.abc.Messageable):
        mention = "<#777777777777777777>"

        async def _get_channel(self):
            return self

    fake_personal_ch = _FakeChannel()
    personal_bot.get_channel = lambda cid: fake_personal_ch if cid == 777777777777777777 else None  # type: ignore[method-assign]

    dest2, label2 = await personal_bot._get_approvals_destination()
    assert dest2 is fake_personal_ch
    assert label2 == "<#777777777777777777>"


@pytest.mark.asyncio
async def test_daily_brief_recommend_button_opens_modal(tmp_path: Path) -> None:
    from tudev_discord.bot import RecommendModal, build_daily_brief_view

    view = build_daily_brief_view(["#general", "#meeting_plans"])
    ids = [c.custom_id for c in view.children if isinstance(c, discord.ui.Button)]
    assert "tudev:recommend:general" in ids
    assert "tudev:recommend:meeting_plans" in ids
    assert "tudev:recommend:custom" in ids

    bot = TUDevBot(config=_config(), store=DraftStore(tmp_path / "drafts.json"))
    interaction = SimpleNamespace(
        type=discord.InteractionType.component,
        data={"custom_id": "tudev:recommend:general"},
        user=SimpleNamespace(id=111111111111111111),
        response=SimpleNamespace(send_modal=AsyncMock(), send_message=AsyncMock()),
    )
    await bot.on_interaction(interaction)
    interaction.response.send_modal.assert_awaited_once()
    modal_sent = interaction.response.send_modal.call_args.args[0]
    assert isinstance(modal_sent, RecommendModal)
    assert modal_sent.channel_input.default == "general"

