"""Antigravity-ready CLI for TUDev Discord operations (REST API v10).

Enforces strict Draft-and-Approve guardrails:
  - `announce draft` and `reply draft` stage drafts locally without posting.
  - `drafts send <id> --confirm-approved` sends only after explicit President sign-off.
  - `inbox` reads and triages incoming Discord messages for President review.
  - `server` inspects guilds, channels, and roles to populate config/tudev.yaml.
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import click

from tudev_discord.analyzer import AIAnalyzer
from tudev_discord.config import BotConfig, PLACEHOLDER_ID, get_bot_token, load_config
from tudev_discord.draft_store import DraftStore
from tudev_discord.models import (
    DiscordMessagePayload,
    DraftKind,
    DraftStatus,
    EventAnnouncement,
    EventType,
    IncomingMessage,
    TriageAnalysis,
)
from tudev_discord.rest_client import DiscordAPIError, DiscordRestClient
from tudev_discord.templates import format_draft_preview, render_announcement, render_reply

TEXT_CHANNEL_TYPES = {0, 5, 10, 11, 12, 15}


@dataclass
class CLIContext:
    config: BotConfig
    store: DraftStore
    json_output: bool


def _emit_json(data: Any) -> None:
    click.echo(json.dumps(data, indent=2, ensure_ascii=False))


def _make_client() -> DiscordRestClient:
    return DiscordRestClient(get_bot_token())


def _resolve_guild_id(ctx_obj: CLIContext, guild_id: str | None) -> str:
    gid = (guild_id or ctx_obj.config.guild_id).strip()
    if not gid or gid == PLACEHOLDER_ID or not gid.isdigit():
        raise click.ClickException(
            "Guild ID is not configured. Pass --guild-id or set guild_id in config/tudev.yaml "
            "(run `tudev-discord server verify` to see joined guild IDs)."
        )
    return gid


@click.group()
@click.option(
    "--config",
    "config_path",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Path to YAML config file (defaults to TUDEV_DISCORD_CONFIG or config/tudev.yaml).",
)
@click.option(
    "--drafts-file",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Path to JSON draft store (defaults to TUDEV_DRAFTS_FILE or data/drafts.json).",
)
@click.option(
    "--json",
    "json_output",
    is_flag=True,
    default=False,
    help="Emit machine-readable JSON output (useful for Track B fan-out and scripts).",
)
@click.pass_context
def main(
    ctx: click.Context,
    config_path: Path | None,
    drafts_file: Path | None,
    json_output: bool,
) -> None:
    """TUDev Discord CLI with strict President draft-and-approve workflows."""
    try:
        config = load_config(config_path)
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc
    store = DraftStore(drafts_file)
    ctx.obj = CLIContext(config=config, store=store, json_output=json_output)


# ---------------------------------------------------------------------------
# Server discovery & verification commands
# ---------------------------------------------------------------------------


@main.group()
def server() -> None:
    """Verify bot credentials and inspect Discord server channels/roles."""


@server.command("verify")
@click.pass_obj
def server_verify(ctx_obj: CLIContext) -> None:
    """Verify DISCORD_BOT_TOKEN and list servers the bot has joined."""
    try:
        with _make_client() as client:
            me = client.get_current_user()
            guilds = client.list_guilds()
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    result = {
        "bot_id": me["id"],
        "username": me["username"],
        "guilds": [{"id": g["id"], "name": g["name"]} for g in guilds],
    }
    if ctx_obj.json_output:
        _emit_json(result)
        return

    click.echo(f"Connected as bot: {me['username']} (ID: {me['id']})")
    if not guilds:
        click.echo("Joined servers: (none yet — invite the bot using the OAuth2 URL)")
    else:
        click.echo("Joined servers:")
        for g in guilds:
            click.echo(f"  - {g['name']} (guild_id: {g['id']})")


@server.command("channels")
@click.option("--guild-id", default=None, help="Discord Guild ID (defaults to config).")
@click.pass_obj
def server_channels(ctx_obj: CLIContext, guild_id: str | None) -> None:
    """List text and announcement channels in the TUDev Discord server."""
    gid = _resolve_guild_id(ctx_obj, guild_id)
    try:
        with _make_client() as client:
            raw_channels = client.list_channels(gid)
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    filtered = [
        {"id": c["id"], "name": c["name"], "type": c.get("type")}
        for c in raw_channels
        if c.get("type") in TEXT_CHANNEL_TYPES
    ]
    filtered.sort(key=lambda c: c["name"].lower())

    if ctx_obj.json_output:
        _emit_json(filtered)
        return

    click.echo(f"Text/Announcement channels in guild {gid}:")
    for ch in filtered:
        click.echo(f"  - #{ch['name']:<24} {ch['id']}")


@server.command("roles")
@click.option("--guild-id", default=None, help="Discord Guild ID (defaults to config).")
@click.pass_obj
def server_roles(ctx_obj: CLIContext, guild_id: str | None) -> None:
    """List roles in the TUDev Discord server."""
    gid = _resolve_guild_id(ctx_obj, guild_id)
    try:
        with _make_client() as client:
            raw_roles = client.list_roles(gid)
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    roles = [
        {"id": r["id"], "name": r["name"], "mentionable": r.get("mentionable", False)}
        for r in raw_roles
    ]
    roles.sort(key=lambda r: r["name"].lower())

    if ctx_obj.json_output:
        _emit_json(roles)
        return

    click.echo(f"Roles in guild {gid}:")
    for role in roles:
        click.echo(f"  - @{role['name']:<24} {role['id']}")


@server.command("test-dm")
@click.option(
    "--user-id",
    default=None,
    help="Discord User ID to DM (defaults to approvals_dm_user_id or first approver).",
)
@click.option(
    "--text",
    default="👋 Hello from **TUDev Bot**! Your DM approval channel is connected and working cleanly.",
    show_default=True,
    help="Private test DM text.",
)
@click.pass_obj
def server_test_dm(ctx_obj: CLIContext, user_id: str | None, text: str) -> None:
    """Send a private 1-line test DM to the President (never posts publicly)."""
    target_uid = (
        (user_id or "").strip()
        or (ctx_obj.config.approvals_dm_user_id or "").strip()
        or (
            ctx_obj.config.approver_user_ids[0].strip()
            if ctx_obj.config.approver_user_ids
            else ""
        )
    )
    if not target_uid or not target_uid.isdigit() or target_uid == PLACEHOLDER_ID:
        raise click.ClickException(
            "No valid approver/DM Discord User ID configured. Set approver_user_ids in config/tudev.yaml or pass --user-id."
        )

    payload = DiscordMessagePayload(content=text, allowed_mentions={"parse": []})
    try:
        with _make_client() as client:
            sent = client.send_dm(target_uid, payload)
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    result = {
        "sent": True,
        "recipient_user_id": target_uid,
        "dm_channel_id": sent.get("channel_id"),
        "message_id": sent.get("id"),
    }
    if ctx_obj.json_output:
        _emit_json(result)
        return

    click.echo(f"✅ Sent private test DM to user {target_uid} (message_id: {sent.get('id')}).")


# ---------------------------------------------------------------------------
# Inbox reading, message triage & Daily Brief
# ---------------------------------------------------------------------------


@main.command("inbox")
@click.option(
    "--channel",
    "channels",
    multiple=True,
    help="Channel alias or numeric ID to inspect (repeatable; defaults to monitored_channels).",
)
@click.option("--limit", default=25, show_default=True, type=int, help="Messages per channel (1-100).")
@click.option("--after", default=None, help="Only fetch messages after this Discord message ID.")
@click.option(
    "--all",
    "include_all",
    is_flag=True,
    default=False,
    help="Return all non-bot messages instead of only triage-flagged messages.",
)
@click.pass_obj
def inbox_cmd(
    ctx_obj: CLIContext,
    channels: tuple[str, ...],
    limit: int,
    after: str | None,
    include_all: bool,
) -> None:
    """Read incoming Discord messages and flag items needing President replies."""
    targets: dict[str, str] = {}
    if channels:
        for ch in channels:
            try:
                ch_id, label = ctx_obj.config.resolve_channel(ch, require_configured=True)
            except ValueError as exc:
                raise click.ClickException(str(exc)) from exc
            targets[ch_id] = label
    else:
        targets = ctx_obj.config.resolve_monitored_channel_ids()

    if not targets:
        raise click.ClickException(
            "No monitored channels configured. Pass --channel <id_or_alias> or update "
            "monitored_channels in config/tudev.yaml."
        )

    guild_id = ctx_obj.config.guild_id
    results: list[IncomingMessage] = []

    try:
        with _make_client() as client:
            bot_id = client.get_current_user()["id"]
            for ch_id, label in targets.items():
                raw_msgs = client.fetch_messages(ch_id, limit=limit, after=after)
                for msg in reversed(raw_msgs):
                    author = msg.get("author") or {}
                    author_id = str(author.get("id", ""))
                    author_is_bot = bool(author.get("bot", False))
                    content = str(msg.get("content") or "")
                    mentioned_ids = {str(u.get("id")) for u in msg.get("mentions") or []}
                    mentions_bot = bot_id in mentioned_ids

                    reasons = ctx_obj.config.should_triage_message(
                        content=content,
                        author_id=author_id,
                        author_is_bot=author_is_bot,
                        mentions_bot=mentions_bot,
                        mentioned_user_ids=mentioned_ids,
                        channel_key=label,
                    )
                    if not include_all and not reasons:
                        continue
                    if include_all and author_is_bot:
                        continue

                    jump_url = (
                        f"https://discord.com/channels/{guild_id}/{ch_id}/{msg['id']}"
                        if guild_id.isdigit() and guild_id != PLACEHOLDER_ID
                        else None
                    )
                    ref = msg.get("message_reference") or {}
                    results.append(
                        IncomingMessage(
                            id=str(msg["id"]),
                            channel_id=ch_id,
                            channel_label=label,
                            author_id=author_id,
                            author_name=author.get("global_name") or author.get("username") or author_id,
                            author_is_bot=author_is_bot,
                            content=content,
                            timestamp=str(msg.get("timestamp", "")),
                            referenced_message_id=ref.get("message_id"),
                            jump_url=jump_url,
                            flagged_reasons=reasons,
                        )
                    )
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    if ctx_obj.json_output:
        _emit_json([m.model_dump(mode="json") for m in results])
        return

    if not results:
        click.echo("No messages requiring triage found.")
        return

    click.echo(f"Found {len(results)} message(s) for review:\n")
    for m in results:
        reason_str = ", ".join(m.flagged_reasons) if m.flagged_reasons else "unfiltered"
        click.echo(f"[{m.channel_label}] {m.author_name} ({m.timestamp}) — flags: {reason_str}")
        click.echo(f"  message_id: {m.id}")
        if m.jump_url:
            click.echo(f"  link: {m.jump_url}")
        click.echo(f"  text: {m.content}\n")


@main.command("brief")
@click.option("--hours", default=24, show_default=True, type=int, help="Lookback window in hours.")
@click.option("--limit", default=40, show_default=True, type=int, help="Max messages fetched per channel.")
@click.option(
    "--no-ai",
    is_flag=True,
    default=False,
    help="Return raw recent transcripts without calling an external AI API (useful when Antigravity summarizes directly).",
)
@click.option(
    "--stage-drafts",
    is_flag=True,
    default=False,
    help="Stage PENDING reply drafts in DraftStore for each AI action item.",
)
@click.option(
    "--dm-me",
    is_flag=True,
    default=False,
    help="Also send the executive Daily Brief embed privately to the President's Discord DM.",
)
@click.pass_obj
def brief_cmd(
    ctx_obj: CLIContext,
    hours: int,
    limit: int,
    no_ai: bool,
    stage_drafts: bool,
    dm_me: bool,
) -> None:
    """Generate a TUDev Discord Daily Brief across all monitored channels."""
    targets = ctx_obj.config.resolve_monitored_channel_ids()
    if not targets:
        raise click.ClickException("No monitored channels configured in config/tudev.yaml.")

    cutoff = datetime.now(timezone.utc) - timedelta(hours=max(1, hours))
    guild_id = ctx_obj.config.guild_id
    transcripts: dict[str, dict[str, Any]] = {}

    try:
        with _make_client() as client:
            for ch_id, label in targets.items():
                raw_msgs = client.fetch_messages(ch_id, limit=limit)
                channel_msgs: list[dict[str, Any]] = []
                for msg in reversed(raw_msgs):
                    author = msg.get("author") or {}
                    if author.get("bot"):
                        continue
                    content = str(msg.get("content") or "").strip()
                    if not content:
                        continue
                    ts_str = str(msg.get("timestamp", ""))
                    try:
                        ts = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
                        if ts < cutoff:
                            continue
                    except ValueError:
                        pass
                    jump_url = (
                        f"https://discord.com/channels/{guild_id}/{ch_id}/{msg['id']}"
                        if guild_id.isdigit() and guild_id != PLACEHOLDER_ID
                        else None
                    )
                    channel_msgs.append(
                        {
                            "id": str(msg["id"]),
                            "author": author.get("global_name") or author.get("username") or str(author.get("id", "")),
                            "timestamp": ts_str,
                            "content": content[:600],
                            "jump_url": jump_url,
                        }
                    )
                transcripts[label] = {"channel_id": ch_id, "messages": channel_msgs}
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    if no_ai:
        if ctx_obj.json_output:
            _emit_json({"lookback_hours": hours, "channels": transcripts})
            return
        click.echo(f"### Raw TUDev Discord Activity (Last {hours}h)\n")
        for label, info in transcripts.items():
            msgs = info["messages"]
            click.echo(f"**{label}** ({len(msgs)} message(s))")
            for m in msgs:
                click.echo(f"  - [{m['timestamp'][:16]}] {m['author']}: {m['content']}")
        return

    analyzer = AIAnalyzer(ctx_obj.config, draft_store=ctx_obj.store)
    report = analyzer.generate_daily_brief_sync(
        channel_transcripts=transcripts, lookback_hours=hours
    )

    staged_ids: list[str] = []
    if stage_drafts:
        for item in report.action_items:
            if not item.channel_id.isdigit():
                continue
            item_analysis = TriageAnalysis(
                should_notify=True,
                urgency=item.urgency,
                summary=item.summary,
                context_why=item.context_why,
                recommended_replies=item.recommended_replies,
                provider=report.provider,
            )
            initial_text = (
                item.recommended_replies[0].text
                if item.recommended_replies
                else "Thanks for reaching out — let me check on that for you!"
            )
            payload = render_reply(initial_text, reply_to_message_id=item.message_id)
            draft = ctx_obj.store.create_draft(
                kind=DraftKind.REPLY,
                target_channel_id=item.channel_id,
                target_channel_label=item.channel_label,
                payload=payload,
                source_message_id=item.message_id,
                source_author=item.author_name,
                source_excerpt=item.summary,
                analysis=item_analysis,
            )
            if item.recommended_replies:
                ctx_obj.store.select_reply_option(draft.draft_id, 0)
            staged_ids.append(draft.draft_id)

    if dm_me:
        target_uid = (
            (ctx_obj.config.approvals_dm_user_id or "").strip()
            or (
                ctx_obj.config.approver_user_ids[0].strip()
                if ctx_obj.config.approver_user_ids
                else ""
            )
        )
        if not target_uid or not target_uid.isdigit() or target_uid == PLACEHOLDER_ID:
            raise click.ClickException(
                "Cannot send DM: approver_user_ids / approvals_dm_user_id is not configured."
            )
        fields: list[dict[str, Any]] = []
        if report.action_items:
            lines = []
            for i, it in enumerate(report.action_items[:6], start=1):
                start_url = it.start_jump_url or it.jump_url
                link = f" • 🔗 [Start reading here]({start_url})" if start_url else ""
                lines.append(
                    f"**{i}. [{it.urgency.upper()}] {it.channel_label}** ({it.author_name}){link}\n"
                    f"{it.summary}\n_Why:_ {it.context_why}"
                )
            fields.append(
                {
                    "name": f"⚡ Needs Your Attention ({len(report.action_items)})",
                    "value": "\n\n".join(lines)[:1024],
                    "inline": False,
                }
            )
        if report.fyi_items:
            fyi_lines = []
            for fyi in report.fyi_items[:6]:
                prefix = f"**{fyi.channel_label}:** " if fyi.channel_label else ""
                link = f" • 🔗 [Start reading here]({fyi.start_jump_url})" if fyi.start_jump_url else ""
                fyi_lines.append(f"• {prefix}{fyi.summary}{link}")
            fields.append(
                {
                    "name": "✅ Handled / FYI",
                    "value": "\n".join(fyi_lines)[:1024],
                    "inline": False,
                }
            )
        elif report.handled_or_fyi:
            fields.append(
                {
                    "name": "✅ Handled / FYI",
                    "value": "\n".join(f"• {h}" for h in report.handled_or_fyi[:6])[:1024],
                    "inline": False,
                }
            )
        if report.quiet_channels:
            fields.append(
                {
                    "name": "🔇 Quiet Channels",
                    "value": ", ".join(report.quiet_channels)[:1024],
                    "inline": False,
                }
            )
        active_channels = [
            label.strip().lstrip("#")
            for label, info in transcripts.items()
            if info.get("messages")
        ]
        btn_rows: list[dict[str, Any]] = []
        if active_channels:
            btn_rows.append(
                {
                    "type": 1,
                    "components": [
                        {
                            "type": 2,
                            "style": 1,
                            "label": f"Recommend for #{ch}"[:80],
                            "emoji": {"name": "💡"},
                            "custom_id": f"tudev:recommend:{ch}",
                        }
                        for ch in active_channels[:3]
                    ],
                }
            )
        btn_rows.append(
            {
                "type": 1,
                "components": [
                    {
                        "type": 2,
                        "style": 2,
                        "label": "Recommend Next Step / Reply",
                        "emoji": {"name": "🧭"},
                        "custom_id": "tudev:recommend:custom",
                    }
                ],
            }
        )
        dm_payload = DiscordMessagePayload(
            embeds=[
                {
                    "title": f"🗞️ TUDev Discord Daily Brief (Last {report.lookback_hours}h)",
                    "description": report.executive_summary[:4000],
                    "color": 0xA41E35,
                    "fields": fields,
                    "footer": {"text": f"TUDev Daily Brief • AI: {report.provider or 'none'}"},
                }
            ],
            components=btn_rows,
            allowed_mentions={"parse": []},
        )
        try:
            with _make_client() as client:
                client.send_dm(target_uid, dm_payload)
        except (RuntimeError, DiscordAPIError) as exc:
            raise click.ClickException(f"Failed to send Daily Brief DM: {exc}") from exc

    if ctx_obj.json_output:
        data = report.model_dump(mode="json")
        if stage_drafts:
            data["staged_draft_ids"] = staged_ids
        _emit_json(data)
        return

    click.echo(f"### 🗞️ TUDev Discord Daily Brief (Last {report.lookback_hours}h)")
    click.echo(report.executive_summary)
    if report.action_items:
        click.echo(f"\n**Needs Your Attention ({len(report.action_items)}):**")
        for idx, item in enumerate(report.action_items, start=1):
            click.echo(f"\n{idx}. [{item.urgency.upper()}] {item.channel_label} — {item.author_name}")
            if item.start_jump_url or item.jump_url:
                click.echo(f"   Start reading: {item.start_jump_url or item.jump_url}")
            click.echo(f"   Summary: {item.summary}")
            click.echo(f"   Why:     {item.context_why}")
            for r_idx, opt in enumerate(item.recommended_replies, start=1):
                click.echo(f"   Option {r_idx} ({opt.label}): {opt.text}")
    if report.fyi_items:
        click.echo("\n**Handled / FYI:**")
        for fyi in report.fyi_items:
            prefix = f"{fyi.channel_label}: " if fyi.channel_label else ""
            link = f" ({fyi.start_jump_url})" if fyi.start_jump_url else ""
            click.echo(f"- {prefix}{fyi.summary}{link}")
    elif report.handled_or_fyi:
        click.echo("\n**Handled / FYI:**")
        for h in report.handled_or_fyi:
            click.echo(f"- {h}")
    if report.quiet_channels:
        click.echo(f"\n**Quiet Channels:** {', '.join(report.quiet_channels)}")
    if staged_ids:
        click.echo(f"\nStaged {len(staged_ids)} draft(s): {', '.join(staged_ids)}")
    if dm_me:
        click.echo("\n✅ Sent Daily Brief embed privately to your Discord DM.")


@main.command("recommend")
@click.option("--channel", default="general", show_default=True, help="TUDev channel alias or ID.")
@click.option("--goal", default=None, help="Optional angle/goal for the AI recommendation.")
@click.option("--limit", default=12, show_default=True, type=int, help="Recent messages to read for context.")
@click.option("--stage-draft", is_flag=True, default=False, help="Stage Option 1 as a PENDING reply draft.")
@click.option("--dm-me", is_flag=True, default=False, help="Send the recommendation card privately to your Discord DM.")
@click.pass_obj
def recommend_cmd(
    ctx_obj: CLIContext,
    channel: str,
    goal: str | None,
    limit: int,
    stage_draft: bool,
    dm_me: bool,
) -> None:
    """Generate an on-demand AI next-step & reply recommendation for a TUDev channel."""
    try:
        ch_id, ch_label = ctx_obj.config.resolve_channel(channel, require_configured=True)
    except ValueError as exc:
        raise click.ClickException(str(exc)) from exc

    guild_id = ctx_obj.config.guild_id
    recent_msgs: list[dict[str, Any]] = []
    latest_msg_id: str | None = None
    latest_author: str | None = None
    latest_excerpt: str | None = None

    try:
        with _make_client() as client:
            raw_msgs = client.fetch_messages(ch_id, limit=max(1, min(limit, 30)))
            for msg in reversed(raw_msgs):
                author = msg.get("author") or {}
                if author.get("bot"):
                    continue
                content = str(msg.get("content") or "").strip()
                if not content:
                    continue
                author_name = author.get("global_name") or author.get("username") or str(author.get("id", ""))
                jump_url = (
                    f"https://discord.com/channels/{guild_id}/{ch_id}/{msg['id']}"
                    if guild_id.isdigit() and guild_id != PLACEHOLDER_ID
                    else None
                )
                recent_msgs.append(
                    {
                        "id": str(msg["id"]),
                        "author": author_name,
                        "timestamp": str(msg.get("timestamp", "")),
                        "content": content[:600],
                        "jump_url": jump_url,
                    }
                )
                latest_msg_id = str(msg["id"])
                latest_author = author_name
                latest_excerpt = content[:300]
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    analyzer = AIAnalyzer(ctx_obj.config, draft_store=ctx_obj.store)
    analysis = analyzer.recommend_next_step_sync(
        channel_label=ch_label,
        recent_messages=recent_msgs,
        president_goal=goal,
    )

    staged_draft_id: str | None = None
    if stage_draft:
        initial_text = (
            analysis.recommended_replies[0].text
            if analysis.recommended_replies
            else "Thanks everyone — following up shortly!"
        )
        payload = render_reply(initial_text, reply_to_message_id=latest_msg_id)
        draft = ctx_obj.store.create_draft(
            kind=DraftKind.REPLY,
            target_channel_id=ch_id,
            target_channel_label=ch_label,
            payload=payload,
            source_message_id=latest_msg_id,
            source_author=latest_author,
            source_excerpt=latest_excerpt,
            analysis=analysis,
        )
        if analysis.recommended_replies:
            ctx_obj.store.select_reply_option(draft.draft_id, 0)
        staged_draft_id = draft.draft_id

    if dm_me:
        target_uid = (
            (ctx_obj.config.approvals_dm_user_id or "").strip()
            or (
                ctx_obj.config.approver_user_ids[0].strip()
                if ctx_obj.config.approver_user_ids
                else ""
            )
        )
        if not target_uid or not target_uid.isdigit() or target_uid == PLACEHOLDER_ID:
            raise click.ClickException("No valid approver/DM user ID configured.")

        fields: list[dict[str, Any]] = []
        if analysis.summary:
            summary_val = analysis.summary[:900]
            if analysis.conversation_start_jump_url:
                summary_val += f"\n🔗 [Jump to start of conversation]({analysis.conversation_start_jump_url})"
            fields.append({"name": "📋 Conversation Summary", "value": summary_val[:1024], "inline": False})
        if analysis.context_why:
            fields.append({"name": "🎯 Why It Matters", "value": analysis.context_why[:1000], "inline": False})
        if analysis.recommended_next_step:
            fields.append({"name": "🧭 Recommended Next Step", "value": analysis.recommended_next_step[:1000], "inline": False})
        if analysis.recommended_replies:
            opt_lines = [
                f"**{i}. {o.label}:** {o.text if len(o.text) <= 155 else o.text[:152] + '...'}"
                for i, o in enumerate(analysis.recommended_replies[:5], start=1)
            ]
            fields.append({"name": "✨ Recommended Replies", "value": "\n".join(opt_lines)[:1024], "inline": False})
        dm_payload = DiscordMessagePayload(
            embeds=[
                {
                    "title": f"💡 AI Recommendation — {ch_label}",
                    "color": 0xA41E35,
                    "fields": fields,
                    "footer": {"text": f"TUDev Bot • AI: {analysis.provider or 'none'}"},
                }
            ],
            allowed_mentions={"parse": []},
        )
        try:
            with _make_client() as client:
                client.send_dm(target_uid, dm_payload)
        except (RuntimeError, DiscordAPIError) as exc:
            raise click.ClickException(f"Failed to send recommendation DM: {exc}") from exc

    if ctx_obj.json_output:
        out = analysis.model_dump(mode="json")
        if staged_draft_id:
            out["staged_draft_id"] = staged_draft_id
        _emit_json(out)
        return

    click.echo(f"### 💡 AI Recommendation for {ch_label} [{analysis.urgency.upper()}]")
    if analysis.conversation_start_jump_url:
        click.echo(f"- **Start reading:** {analysis.conversation_start_jump_url}")
    if analysis.summary:
        click.echo(f"- **Summary:** {analysis.summary}")
    if analysis.context_why:
        click.echo(f"- **Why:** {analysis.context_why}")
    if analysis.recommended_next_step:
        click.echo(f"- **Recommended Next Step:** {analysis.recommended_next_step}")
    if analysis.recommended_replies:
        click.echo("\n**Recommended Replies:**")
        for idx, opt in enumerate(analysis.recommended_replies, start=1):
            click.echo(f"  {idx}. [{opt.label}] ({opt.tone}): {opt.text}")
    if staged_draft_id:
        click.echo(f"\nStaged draft: `{staged_draft_id}` (use `tudev-discord drafts send {staged_draft_id} --confirm-approved` after approval).")
    if dm_me:
        click.echo("\n✅ Sent recommendation card privately to your Discord DM.")


# ---------------------------------------------------------------------------
# Announcement & reply drafting (NEVER posts directly)
# ---------------------------------------------------------------------------


@main.group()
def announce() -> None:
    """Create and preview TUDev Discord announcements."""


@announce.command("draft")
@click.option(
    "--from-json",
    "from_json",
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    default=None,
    help="Load EventAnnouncement JSON file (Track B single-source-of-truth format).",
)
@click.option(
    "--type",
    "event_type",
    type=click.Choice([e.value for e in EventType], case_sensitive=False),
    default=EventType.WORKSHOP.value,
    show_default=True,
)
@click.option("--title", default=None, help="Announcement title.")
@click.option("--description", default=None, help="Announcement body/description.")
@click.option("--date", "date_time", default=None, help="Date & time string.")
@click.option("--location", default=None, help="Room or virtual link.")
@click.option("--rsvp-url", default=None, help="RSVP / Owl Connect / event URL.")
@click.option("--repo-url", "slides_or_repo_url", default=None, help="Slides or GitHub repo URL.")
@click.option("--partner", "partner_org", default=None, help="Partner club name (e.g., ACM-W).")
@click.option("--speaker", default=None, help="Workshop presenter or guest speaker.")
@click.option("--notes", "food_or_notes", default=None, help="Extra details (e.g., pizza, bring laptop).")
@click.option(
    "--role",
    "role_mentions",
    multiple=True,
    help="Role alias, ID, 'here', or 'everyone' (repeatable).",
)
@click.option("--channel", default="announcements", show_default=True, help="Target channel alias or ID.")
@click.option("--image-url", default=None, help="Optional flyer/graphic URL for embed image.")
@click.pass_obj
def announce_draft(
    ctx_obj: CLIContext,
    from_json: Path | None,
    event_type: str,
    title: str | None,
    description: str | None,
    date_time: str | None,
    location: str | None,
    rsvp_url: str | None,
    slides_or_repo_url: str | None,
    partner_org: str | None,
    speaker: str | None,
    food_or_notes: str | None,
    role_mentions: tuple[str, ...],
    channel: str,
    image_url: str | None,
) -> None:
    """Stage a Discord announcement draft for President approval (does NOT post)."""
    try:
        if from_json is not None:
            raw = json.loads(from_json.read_text(encoding="utf-8"))
            event = EventAnnouncement.model_validate(raw)
        else:
            if not title or not description:
                raise click.UsageError(
                    "Provide --from-json FILE or both --title and --description."
                )
            event = EventAnnouncement(
                event_type=EventType(event_type.lower()),
                title=title,
                description=description,
                date_time=date_time,
                location=location,
                rsvp_url=rsvp_url,
                slides_or_repo_url=slides_or_repo_url,
                partner_org=partner_org,
                speaker=speaker,
                food_or_notes=food_or_notes,
                role_mentions=list(role_mentions),
                channel=channel,
                image_url=image_url,
            )

        channel_id, channel_label = ctx_obj.config.resolve_channel(
            event.channel, require_configured=False
        )
        payload = render_announcement(event, ctx_obj.config)
        errors = payload.validate_discord_limits()
        if errors:
            raise click.ClickException("Payload validation failed:\n- " + "\n- ".join(errors))

        draft = ctx_obj.store.create_draft(
            kind=DraftKind.ANNOUNCEMENT,
            target_channel_id=channel_id,
            target_channel_label=channel_label,
            payload=payload,
            source_event=event,
        )
    except click.ClickException:
        raise
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc

    if ctx_obj.json_output:
        _emit_json(draft.model_dump(mode="json"))
        return

    click.echo(format_draft_preview(draft))
    click.echo(
        f"\nStaged for President approval (NOT sent). To send after approval:\n"
        f"  tudev-discord drafts send {draft.draft_id} --confirm-approved"
    )


@main.group()
def reply() -> None:
    """Draft replies to incoming Discord messages."""


@reply.command("draft")
@click.option("--channel", required=True, help="Target channel alias or numeric ID.")
@click.option("--text", required=True, help="Draft reply text.")
@click.option("--reply-to", "reply_to_message_id", default=None, help="Discord message ID to reply to.")
@click.option("--source-author", default=None, help="Original author name (for preview context).")
@click.option("--source-excerpt", default=None, help="Original message excerpt (for preview context).")
@click.pass_obj
def reply_draft(
    ctx_obj: CLIContext,
    channel: str,
    text: str,
    reply_to_message_id: str | None,
    source_author: str | None,
    source_excerpt: str | None,
) -> None:
    """Stage a Discord reply draft for President approval (does NOT post)."""
    try:
        channel_id, channel_label = ctx_obj.config.resolve_channel(
            channel, require_configured=False
        )
        payload = render_reply(text, reply_to_message_id=reply_to_message_id)
        errors = payload.validate_discord_limits()
        if errors:
            raise click.ClickException("Payload validation failed:\n- " + "\n- ".join(errors))

        draft = ctx_obj.store.create_draft(
            kind=DraftKind.REPLY,
            target_channel_id=channel_id,
            target_channel_label=channel_label,
            payload=payload,
            source_message_id=reply_to_message_id,
            source_author=source_author,
            source_excerpt=source_excerpt,
        )
    except click.ClickException:
        raise
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc

    if ctx_obj.json_output:
        _emit_json(draft.model_dump(mode="json"))
        return

    click.echo(format_draft_preview(draft))
    click.echo(
        f"\nStaged for President approval (NOT sent). To send after approval:\n"
        f"  tudev-discord drafts send {draft.draft_id} --confirm-approved"
    )


# ---------------------------------------------------------------------------
# Draft queue review, editing, rejection, and guarded sending
# ---------------------------------------------------------------------------


@main.group()
def drafts() -> None:
    """Inspect, edit, reject, or send President-approved Discord drafts."""


@drafts.command("list")
@click.option(
    "--status",
    type=click.Choice([s.value for s in DraftStatus], case_sensitive=False),
    default=None,
    help="Filter drafts by status.",
)
@click.pass_obj
def drafts_list(ctx_obj: CLIContext, status: str | None) -> None:
    """List staged and historical Discord drafts."""
    status_enum = DraftStatus(status.lower()) if status else None
    items = ctx_obj.store.list_drafts(status=status_enum)

    if ctx_obj.json_output:
        _emit_json([d.model_dump(mode="json") for d in items])
        return

    if not items:
        click.echo("No drafts found.")
        return

    for d in items:
        summary = (
            d.source_event.title
            if d.source_event
            else (d.payload.content[:60].replace("\n", " "))
        )
        click.echo(
            f"{d.draft_id}  [{d.status.value:<8}]  ({d.kind.value:<12})  "
            f"{d.target_channel_label:<18}  {summary}"
        )


@drafts.command("show")
@click.argument("draft_id")
@click.pass_obj
def drafts_show(ctx_obj: CLIContext, draft_id: str) -> None:
    """Show full preview of a staged draft."""
    try:
        draft = ctx_obj.store.get(draft_id)
    except KeyError as exc:
        raise click.ClickException(str(exc)) from exc

    if ctx_obj.json_output:
        _emit_json(draft.model_dump(mode="json"))
        return

    click.echo(format_draft_preview(draft))


@drafts.command("edit")
@click.argument("draft_id")
@click.option("--content", default=None, help="Replace message text content.")
@click.option("--channel", default=None, help="Change target channel alias or ID.")
@click.pass_obj
def drafts_edit(
    ctx_obj: CLIContext, draft_id: str, content: str | None, channel: str | None
) -> None:
    """Update a pending draft's content or target channel before approval."""
    try:
        draft = ctx_obj.store.get(draft_id)
        payload = draft.payload.model_copy(deep=True)
        if content is not None:
            payload.content = content
        errors = payload.validate_discord_limits()
        if errors:
            raise click.ClickException("Payload validation failed:\n- " + "\n- ".join(errors))

        new_ch_id: str | None = None
        new_ch_label: str | None = None
        if channel is not None:
            new_ch_id, new_ch_label = ctx_obj.config.resolve_channel(
                channel, require_configured=False
            )

        updated = ctx_obj.store.update_payload(
            draft_id,
            payload,
            target_channel_id=new_ch_id,
            target_channel_label=new_ch_label,
        )
    except click.ClickException:
        raise
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc

    if ctx_obj.json_output:
        _emit_json(updated.model_dump(mode="json"))
        return

    click.echo(format_draft_preview(updated))


@drafts.command("reject")
@click.argument("draft_id")
@click.option("--reason", default="Dismissed by President", show_default=True)
@click.pass_obj
def drafts_reject(ctx_obj: CLIContext, draft_id: str, reason: str) -> None:
    """Reject a pending draft so it cannot be sent."""
    try:
        updated = ctx_obj.store.mark_rejected(draft_id, reason=reason)
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc

    if ctx_obj.json_output:
        _emit_json(updated.model_dump(mode="json"))
        return

    click.echo(f"Draft {updated.draft_id} marked REJECTED ({reason}).")


@drafts.command("send")
@click.argument("draft_id")
@click.option(
    "--confirm-approved",
    is_flag=True,
    default=False,
    help="Required safeguard: confirms the President explicitly reviewed and approved this draft.",
)
@click.option("--approved-by", default="President", show_default=True)
@click.option(
    "--dry-run",
    is_flag=True,
    default=False,
    help="Validate and print the exact Discord REST payload without sending.",
)
@click.pass_obj
def drafts_send(
    ctx_obj: CLIContext,
    draft_id: str,
    confirm_approved: bool,
    approved_by: str,
    dry_run: bool,
) -> None:
    """Send a President-approved draft to Discord."""
    try:
        draft = ctx_obj.store.get(draft_id)
    except KeyError as exc:
        raise click.ClickException(str(exc)) from exc

    if draft.status == DraftStatus.SENT:
        raise click.ClickException(
            f"Draft '{draft_id}' was already sent (message_id={draft.sent_message_id})."
        )
    if draft.status == DraftStatus.REJECTED:
        raise click.ClickException(f"Draft '{draft_id}' was rejected and cannot be sent.")

    errors = draft.payload.validate_discord_limits()
    if errors:
        raise click.ClickException("Payload validation failed:\n- " + "\n- ".join(errors))

    if dry_run:
        preview = {
            "dry_run": True,
            "draft_id": draft.draft_id,
            "target_channel_id": draft.target_channel_id,
            "target_channel_label": draft.target_channel_label,
            "api_body": draft.payload.to_discord_api_body(),
        }
        _emit_json(preview)
        return

    if not confirm_approved:
        raise click.ClickException(
            "Refusing to post without explicit President approval. Show the preview first "
            "(`tudev-discord drafts show "
            f"{draft_id}`) and re-run with --confirm-approved once approved."
        )

    if not draft.target_channel_id.isdigit() or draft.target_channel_id == PLACEHOLDER_ID:
        raise click.ClickException(
            f"Target channel ID '{draft.target_channel_id}' is not a valid configured Discord ID. "
            "Update config/tudev.yaml or edit the draft with a real channel ID."
        )

    try:
        with _make_client() as client:
            sent_msg = client.post_message(draft.target_channel_id, draft.payload)
    except (RuntimeError, DiscordAPIError) as exc:
        raise click.ClickException(str(exc)) from exc

    sent_id = str(sent_msg["id"])
    guild_id = ctx_obj.config.guild_id
    jump_url = (
        f"https://discord.com/channels/{guild_id}/{draft.target_channel_id}/{sent_id}"
        if guild_id.isdigit() and guild_id != PLACEHOLDER_ID
        else None
    )
    updated = ctx_obj.store.mark_sent(
        draft_id,
        sent_message_id=sent_id,
        sent_jump_url=jump_url,
        approved_by=approved_by,
    )

    if ctx_obj.json_output:
        _emit_json(updated.model_dump(mode="json"))
        return

    click.echo(f"✅ Sent draft {updated.draft_id} to {updated.target_channel_label}!")
    click.echo(f"   Message ID: {sent_id}")
    if jump_url:
        click.echo(f"   Jump URL:   {jump_url}")


if __name__ == "__main__":
    sys.exit(main())
