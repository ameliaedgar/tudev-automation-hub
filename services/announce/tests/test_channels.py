"""Tests for multi-channel adapters with mocked HTTP transports."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest

from tudev_announce.channels import (
    publish_directus,
    publish_discord,
    publish_gmail,
    publish_instagram,
)
from tudev_announce.config import AnnounceConfig
from tudev_announce.graphics import generate_event_graphics
from tudev_announce.models import AnnouncementEvent, AnnouncementRecord, ApprovalStatus
from tudev_announce.templates import render_all_channels


def _make_record(tmp_path: Path, *, cst_recipients: list[str] | None = None) -> tuple[AnnouncementRecord, AnnounceConfig]:
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(
        event_id="EVT-01",
        title="Spring 2027 Kickoff",
        description="Build your first REST API with TUDev.",
        date="2027-01-20",
        start_time="5:00 PM",
        end_time="6:30 PM",
        location="SERC 306",
        cst_recipients=cst_recipients or [],
    )
    bundle = render_all_channels(ev, cfg)
    gfx = generate_event_graphics(ev, cfg, tmp_path)
    bundle.instagram.square_png_path = str(gfx.square_path)
    bundle.instagram.story_png_path = str(gfx.story_path)
    bundle.instagram.banner_png_path = str(gfx.banner_path)
    bundle.website.image_path = str(gfx.banner_path)

    rec = AnnouncementRecord(
        announcement_id="ann-1234",
        status=ApprovalStatus.APPROVED,
        event=ev,
        bundle=bundle,
        output_dir=str(tmp_path),
    )
    return rec, cfg


def test_gmail_adapter_creates_draft_with_club_account(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    rec, cfg = _make_record(tmp_path)
    monkeypatch.setenv("COMPOSIO_API_KEY", "test-key")
    captured: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode())
        captured.append(body)
        tool = body["params"]["arguments"]["tools"][0]
        assert tool["account"] == "gmail_club-account"
        assert tool["tool_slug"] == "GMAIL_CREATE_EMAIL_DRAFT"
        inner = {
            "successful": True,
            "data": {"results": [{"response": {"data": {"id": "draft_999"}}}]},
        }
        sse = f"event: message\ndata: {json.dumps({'jsonrpc': '2.0', 'id': 1, 'result': {'content': [{'type': 'text', 'text': json.dumps(inner)}]}})}\n\n"
        return httpx.Response(200, text=sse)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        res = publish_gmail(rec, cfg, dry_run=False, send_live=False, http_client=client)

    assert res.status == "staged_draft"
    assert res.external_id == "draft_999"
    assert len(captured) == 1


def test_gmail_adapter_refuses_live_send_to_tbd_recipient(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    rec, cfg = _make_record(tmp_path)
    monkeypatch.setenv("COMPOSIO_API_KEY", "test-key")
    res = publish_gmail(rec, cfg, dry_run=False, send_live=True)
    assert res.status == "error"
    assert "TBD" in res.detail


def test_directus_adapter_uploads_image_and_creates_item(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    rec, cfg = _make_record(tmp_path)
    monkeypatch.setenv("DIRECTUS_API_TOKEN", "directus-test-token")
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(f"{request.method} {request.url.path}")
        assert request.headers["authorization"] == "Bearer directus-test-token"
        if request.url.path == "/files":
            return httpx.Response(200, json={"data": {"id": "file-uuid-123"}})
        if request.url.path == "/items/events":
            payload = json.loads(request.content.decode())
            assert payload["image"] == "file-uuid-123"
            assert payload["status"] == "published"
            return httpx.Response(200, json={"data": {"id": 42}})
        return httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        res = publish_directus(rec, cfg, dry_run=False, publish_live=True, http_client=client)

    assert res.status == "published"
    assert res.external_id == "42"
    assert res.external_url == "https://tudev.org/events/42"
    assert calls == ["POST /files", "POST /items/events"]


def test_discord_adapter_posts_embed_and_social_kit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    rec, cfg = _make_record(tmp_path)
    monkeypatch.setenv("TUDEV_DISCORD_TOKEN", "discord-test-token")
    paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        return httpx.Response(200, json={"id": "987654321"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        res = publish_discord(
            rec,
            cfg,
            dry_run=False,
            stage_social_kit=True,
            http_client=client,
        )

    assert res.status == "published"
    assert res.external_id == "987654321"
    assert len(paths) == 2
    assert cfg.discord.announcements_channel_id in paths[0]
    assert cfg.discord.social_media_channel_id in paths[1]


def test_instagram_adapter_exports_kit(tmp_path: Path):
    rec, cfg = _make_record(tmp_path)
    res = publish_instagram(rec, cfg, dry_run=False, use_meta_api=False)
    assert res.status == "staged_draft"
    assert (tmp_path / "instagram_caption.txt").exists()
    assert (tmp_path / "instagram_kit.json").exists()
