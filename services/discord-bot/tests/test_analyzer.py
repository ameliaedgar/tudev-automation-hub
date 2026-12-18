"""Tests for AIAnalyzer (Gemini + OpenAI-compatible triage and Daily Brief)."""

from __future__ import annotations

import json

import httpx
import pytest

from tudev_discord.analyzer import AIAnalyzer
from tudev_discord.config import AIConfig, BotConfig


def _gemini_config() -> BotConfig:
    return BotConfig(
        ai=AIConfig(
            enabled=True,
            provider="gemini",
            model="gemini-2.5-flash",
            instant_dm_min_urgency="medium",
        )
    )


def test_gemini_triage_analysis_sync_and_noise_filter() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["x-goog-api-key"] == "fake-gemini-key"
        assert "gemini-2.5-flash:generateContent" in str(request.url)
        payload = {
            "should_notify": True,
            "urgency": "high",
            "summary": "A member asked where tonight's FastAPI workshop is being held.",
            "context_why": "Workshop starts in 2 hours and nobody has answered yet.",
            "recommended_replies": [
                {
                    "label": "Confirm Room",
                    "tone": "friendly",
                    "text": "Tonight's workshop is in [room TBD] at 5:30 PM!",
                },
                {
                    "label": "Check & Follow Up",
                    "tone": "direct",
                    "text": "Let me confirm the room right now and update you shortly.",
                },
            ],
        }
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]},
        )

    analyzer = AIAnalyzer(
        _gemini_config(),
        api_key="fake-gemini-key",
        sync_transport=httpx.MockTransport(handler),
    )
    res = analyzer.analyze_message_sync(
        channel_label="#general",
        target_message={
            "id": "555",
            "author": "alex",
            "content": "What room is tonight's workshop in?",
            "reasons": ["keyword:workshop"],
        },
        context_messages=[
            {"id": "554", "author": "sam", "timestamp": "2026-12-10T16:00:00", "content": "Excited for FastAPI today!"}
        ],
    )
    assert res.should_notify is True
    assert res.urgency == "high"
    assert "FastAPI" in res.summary
    assert len(res.recommended_replies) == 2
    assert res.recommended_replies[0].label == "Confirm Room"
    assert res.provider == "gemini:gemini-2.5-flash"


@pytest.mark.asyncio
async def test_gemini_daily_brief_async() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        brief_json = {
            "executive_summary": "ACM-W asked about a Spring collab in #general; #social-media-posts has an Instagram draft ready.",
            "action_items": [
                {
                    "channel_label": "#general",
                    "channel_id": "222222222222222222",
                    "message_id": "9001",
                    "author_name": "acmw_vp",
                    "jump_url": "https://discord.com/channels/1/2/9001",
                    "urgency": "high",
                    "summary": "ACM-W wants to co-host a workshop next month.",
                    "context_why": "Needs President sign-off on dates and 25Live room timing.",
                    "recommended_replies": [
                        {
                            "label": "Enthusiastic Yes",
                            "tone": "friendly",
                            "text": "We'd love to collab! Let's lock in a date at least 2 weeks out so we can reserve a room.",
                        }
                    ],
                }
            ],
            "handled_or_fyi": ["#tech-help: Python venv question resolved by tech support intern."],
        }
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": json.dumps(brief_json)}]}}]},
        )

    analyzer = AIAnalyzer(
        _gemini_config(),
        api_key="fake-gemini-key",
        async_transport=httpx.MockTransport(handler),
    )
    report = await analyzer.generate_daily_brief_async(
        channel_transcripts={
            "#general": {
                "channel_id": "222222222222222222",
                "messages": [
                    {
                        "id": "9001",
                        "author": "acmw_vp",
                        "timestamp": "2026-12-10T15:00:00Z",
                        "content": "Hey TUDev, want to collab on a workshop?",
                        "jump_url": "https://discord.com/channels/1/2/9001",
                    }
                ],
            },
            "#website": {"channel_id": "333333333333333333", "messages": []},
        },
        lookback_hours=24,
    )
    assert len(report.action_items) == 1
    assert report.action_items[0].urgency == "high"
    assert report.quiet_channels == ["#website"]
    assert report.handled_or_fyi


def test_openai_compatible_and_fallback_when_no_key() -> None:
    cfg = BotConfig(
        ai=AIConfig(
            enabled=True,
            provider="openai_compatible",
            model="gpt-4o-mini",
            openai_base_url="https://api.example.com/v1",
        )
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer sk-test"
        assert str(request.url) == "https://api.example.com/v1/chat/completions"
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "should_notify": False,
                                    "urgency": "low",
                                    "summary": "Casual banter about coffee.",
                                    "context_why": "No action required.",
                                    "recommended_replies": [],
                                }
                            )
                        }
                    }
                ]
            },
        )

    analyzer = AIAnalyzer(
        cfg,
        api_key="sk-test",
        sync_transport=httpx.MockTransport(handler),
    )
    res = analyzer.analyze_message_sync(
        channel_label="#general",
        target_message={"id": "1", "author": "u", "content": "coffee?", "reasons": ["keyword:?"]},
        context_messages=[],
    )
    assert res.should_notify is False

    # Missing API key falls back cleanly without raising
    no_key = AIAnalyzer(cfg, api_key="")
    fb = no_key.analyze_message_sync(
        channel_label="#general",
        target_message={"id": "2", "author": "u", "content": "workshop?", "reasons": ["keyword:workshop"]},
        context_messages=[],
    )
    assert fb.provider == "fallback"
    assert fb.should_notify is True


def test_voice_profile_auto_calibration_and_banned_phrases(tmp_path) -> None:
    from tudev_discord.draft_store import DraftStore
    from tudev_discord.models import DiscordMessagePayload, DraftKind

    store = DraftStore(tmp_path / "drafts.json")
    d = store.create_draft(
        kind=DraftKind.REPLY,
        target_channel_id="555",
        target_channel_label="#general",
        payload=DiscordMessagePayload(content="I'll ping everyone once the room is confirmed"),
    )
    store.mark_sent(d.draft_id, sent_message_id="99", sent_jump_url=None, approved_by="President")

    captured_system: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_system["text"] = body["system_instruction"]["parts"][0]["text"]
        resp_obj = {
            "should_notify": True,
            "urgency": "medium",
            "summary": "Members discussed club activity.",
            "context_why": "Good moment to share Spring plans.",
            "recommended_next_step": "Reply briefly and ask what topics they want.",
            "conversation_start_message_id": "101",
            "recommended_replies": [
                {"label": "Direct & Brief", "tone": "direct", "text": "Fall was quiet on our end, working on getting Spring workshops lined up now."},
                {"label": "Context + Input", "tone": "context_and_ask", "text": "Yea Fall was pretty quiet for us. We're getting biweekly workshops set up for Spring, what topics would you want to see?"},
                {"label": "Warm & Empathetic", "tone": "warm", "text": "I completely understand wanting an active CS community on campus. We're putting real work into bringing consistent workshops back this spring."},
                {"label": "Upbeat & Enthusiastic", "tone": "upbeat", "text": "Looking forward to getting TUDev workshops and weekly meetups rolling again this spring!"},
                {"label": "Follow-Up / Invite", "tone": "follow_up", "text": "I like the weekly hangout idea. Feel free to DM me if you want to help shape plans for next semester."},
            ],
        }
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": json.dumps(resp_obj)}]}}]},
        )

    cfg = _gemini_config()
    cfg.ai.voice_examples = ["Need help w/ anything?"]
    analyzer = AIAnalyzer(
        cfg,
        draft_store=store,
        api_key="fake-key",
        sync_transport=httpx.MockTransport(handler),
    )
    res = analyzer.recommend_next_step_sync(
        channel_label="#general",
        recent_messages=[
            {
                "id": "101",
                "author": "u1",
                "timestamp": "2026-12-10T18:00:00",
                "content": "any active clubs?",
                "jump_url": "https://discord.com/channels/1/555/101",
            },
            {
                "id": "102",
                "author": "u2",
                "timestamp": "2026-12-10T18:05:00",
                "content": "yeah weekly hangouts would be nice",
                "jump_url": "https://discord.com/channels/1/555/102",
            },
        ],
    )
    assert len(res.recommended_replies) == 5
    assert res.conversation_start_message_id == "101"
    assert res.conversation_start_jump_url == "https://discord.com/channels/1/555/101"
    assert "I'll ping everyone once the room is confirmed" in captured_system["text"]
    assert "Need help w/ anything?" in captured_system["text"]
    assert "BANNED words/phrases" in captured_system["text"]
    assert "Warm & Empathetic" in captured_system["text"]
    assert "Upbeat & Enthusiastic" in captured_system["text"]

