"""Discord channel adapter bridging Track B to Track A (tudev-discord-bot)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import httpx

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import AnnouncementRecord, ChannelName, ChannelPublishResult, TemplateStyle
from tudev_announce.templates import EVENT_TYPE_BADGES


def _build_discord_embed(record: AnnouncementRecord, config: AnnounceConfig) -> dict[str, Any]:
    event = record.event
    label, _ = EVENT_TYPE_BADGES[event.event_type]
    cherry_int = int(config.branding.cherry_red.lstrip("#"), 16)
    is_promo = record.bundle.discord.template_used == TemplateStyle.COMMUNITY_PROMO
    public_speaker = event.public_speaker()

    fields: list[dict[str, Any]] = []
    if not is_promo:
        if event.event_type.value != "recap":
            fields.append({"name": "When", "value": event.formatted_date_time(), "inline": True})
            if event.location:
                fields.append({"name": "Where", "value": event.location, "inline": True})
        if event.partner_org:
            fields.append({"name": "Partner", "value": event.partner_org, "inline": True})
        if public_speaker:
            fields.append({"name": "Guest Speaker", "value": public_speaker, "inline": True})
        if event.highlights:
            fields.append(
                {
                    "name": "Highlights",
                    "value": "\n".join(f"• {h}" for h in event.highlights[:5]),
                    "inline": False,
                }
            )
        links: list[str] = []
        if event.rsvp_url:
            links.append(f"• [RSVP / Details]({event.rsvp_url})")
        if event.slides_or_repo_url:
            links.append(f"• [Slides / Repo]({event.slides_or_repo_url})")
        if links:
            fields.append({"name": "Links", "value": "\n".join(links), "inline": False})
        if event.food_or_notes:
            fields.append({"name": "Notes", "value": event.food_or_notes, "inline": False})

    embed: dict[str, Any] = {
        "author": {"name": label},
        "title": event.title,
        "description": (
            (record.bundle.discord.embed_description or event.description)[:4000]
            if is_promo
            else event.description
        ),
        "color": cherry_int,
        "fields": fields,
        "footer": {"text": config.branding.footer_text},
    }
    if event.rsvp_url:
        embed["url"] = event.rsvp_url
    if event.image_url:
        embed["image"] = {"url": event.image_url}
    return embed


def _resolve_mentions(role_mentions: list[str], config: AnnounceConfig) -> tuple[str, dict[str, Any]]:
    tokens: list[str] = []
    role_ids: list[str] = []
    allow_everyone = False
    for raw in role_mentions:
        cleaned = raw.strip().lstrip("@").lower()
        if cleaned in {"everyone", "here"}:
            tokens.append(f"@{cleaned}")
            allow_everyone = True
        elif cleaned.isdigit():
            tokens.append(f"<@&{cleaned}>")
            role_ids.append(cleaned)
        elif cleaned in config.discord.roles:
            rid = config.discord.roles[cleaned]
            tokens.append(f"<@&{rid}>")
            role_ids.append(rid)

    allowed: dict[str, Any] = {"parse": ["everyone"] if allow_everyone else []}
    if role_ids:
        allowed["roles"] = role_ids
    return " ".join(tokens), allowed


def publish_discord(
    record: AnnouncementRecord,
    config: AnnounceConfig,
    *,
    dry_run: bool = True,
    stage_via_bot_cli: bool = False,
    stage_social_kit: bool = False,
    http_client: httpx.Client | None = None,
) -> ChannelPublishResult:
    """Publish approved announcement to Discord or stage it into `tudev-discord-bot`."""
    out_dir = Path(record.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    event_json_path = out_dir / "discord_event.json"
    event_json_path.write_text(
        json.dumps(record.bundle.discord.event_json, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    if dry_run:
        return ChannelPublishResult(
            channel=ChannelName.DISCORD,
            status="dry_run",
            detail=(
                f"Dry-run: wrote Track A compatible JSON to {event_json_path}. "
                f"Target channel #{record.bundle.discord.channel} ({record.bundle.discord.channel_id})."
            ),
        )

    if stage_via_bot_cli:
        bot_cli = shutil.which("tudev-discord")
        if not bot_cli:
            return ChannelPublishResult(
                channel=ChannelName.DISCORD,
                status="staged_draft",
                detail=(
                    f"Wrote {event_json_path}; `tudev-discord` CLI not on PATH. "
                    f"Run: tudev-discord announce draft --from-json {event_json_path}"
                ),
            )
        proc = subprocess.run(
            [bot_cli, "--json", "announce", "draft", "--from-json", str(event_json_path)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            return ChannelPublishResult(
                channel=ChannelName.DISCORD,
                status="error",
                detail=f"tudev-discord draft failed: {proc.stderr.strip() or proc.stdout.strip()}",
            )
        return ChannelPublishResult(
            channel=ChannelName.DISCORD,
            status="staged_draft",
            detail=f"Staged draft via tudev-discord CLI from {event_json_path}.",
        )

    token = os.environ.get("TUDEV_DISCORD_TOKEN") or os.environ.get("DISCORD_BOT_TOKEN")
    if not token:
        return ChannelPublishResult(
            channel=ChannelName.DISCORD,
            status="skipped",
            detail=(
                f"No Discord bot token set (TUDEV_DISCORD_TOKEN / DISCORD_BOT_TOKEN). "
                f"Event JSON saved to {event_json_path} for `tudev-discord announce draft`."
            ),
        )

    content, allowed_mentions = _resolve_mentions(record.event.role_mentions, config)
    embed = _build_discord_embed(record, config)
    body: dict[str, Any] = {
        "embeds": [embed],
        "allowed_mentions": allowed_mentions,
    }
    if content:
        body["content"] = content

    channel_id = record.bundle.discord.channel_id
    url = f"https://discord.com/api/v10/channels/{channel_id}/messages"
    headers = {
        "Authorization": f"Bot {token}",
        "Content-Type": "application/json",
        "User-Agent": "TUDevAnnounce/0.1",
    }

    owns_client = http_client is None
    client = http_client or httpx.Client(timeout=20.0)
    try:
        resp = client.post(url, headers=headers, json=body)
        if resp.status_code >= 400:
            return ChannelPublishResult(
                channel=ChannelName.DISCORD,
                status="error",
                detail=f"Discord API HTTP {resp.status_code}: {resp.text[:300]}",
            )
        data = resp.json()
        msg_id = str(data.get("id", ""))
        jump_url = f"https://discord.com/channels/{config.discord.guild_id}/{channel_id}/{msg_id}"

        extra_note = ""
        if stage_social_kit and record.bundle.discord.social_kit_channel_id:
            kit_url = f"https://discord.com/api/v10/channels/{record.bundle.discord.social_kit_channel_id}/messages"
            kit_text = (
                f"**Instagram Kit Ready ({record.bundle.instagram.handle}) — {record.event.title}**\n\n"
                f"{record.bundle.instagram.full_caption[:1700]}"
            )
            files_payload: dict[str, Any] = {}
            sq = record.bundle.instagram.square_png_path
            if sq and Path(sq).exists():
                with Path(sq).open("rb") as fh:
                    files_payload["files[0]"] = (Path(sq).name, fh.read(), "image/png")
                kit_headers = {"Authorization": f"Bot {token}", "User-Agent": "TUDevAnnounce/0.1"}
                kit_resp = client.post(
                    kit_url,
                    headers=kit_headers,
                    data={"payload_json": json.dumps({"content": kit_text, "allowed_mentions": {"parse": []}})},
                    files=files_payload,
                )
            else:
                kit_resp = client.post(
                    kit_url,
                    headers=headers,
                    json={"content": kit_text, "allowed_mentions": {"parse": []}},
                )
            if kit_resp.status_code < 400:
                extra_note = " + staged IG kit to #social-media-posts"

        return ChannelPublishResult(
            channel=ChannelName.DISCORD,
            status="published",
            detail=f"Posted to #{record.bundle.discord.channel}{extra_note}.",
            external_id=msg_id or None,
            external_url=jump_url if msg_id else None,
        )
    finally:
        if owns_client:
            client.close()
