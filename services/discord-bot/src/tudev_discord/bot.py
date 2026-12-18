"""24/7 TUDev Discord Bot using discord.py with AI triage, Daily Brief, and persistent DM approvals.

Features:
  - Listens to configured monitored channels with per-channel triage rules.
  - Fetches surrounding conversation history and calls AIAnalyzer (Gemini / OpenAI-compatible)
    to filter out casual/already-handled messages, summarize context & WHY it was sent,
    and recommend 2-3 ready-to-send reply options.
  - Delivers interactive DM (or channel) cards with restart-safe persistent buttons:
    Option 1/2/3, Approve & Send, Edit Draft (Modal), and Dismiss.
  - /brief slash command + optional daily scheduled Daily Brief DM across all monitored channels.
  - /announce, /queue, and /health slash commands locked strictly to approver_user_ids.
"""

from __future__ import annotations

import asyncio
import logging
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import click
import discord
from discord import app_commands

from tudev_discord.analyzer import AIAnalyzer
from tudev_discord.config import BotConfig, PLACEHOLDER_ID, get_bot_token, load_config
from tudev_discord.draft_store import DraftStore
from tudev_discord.models import (
    DailyBriefReport,
    DiscordMessagePayload,
    DraftItem,
    DraftKind,
    DraftStatus,
    EventAnnouncement,
    EventType,
    TriageAnalysis,
)
from tudev_discord.templates import render_announcement, render_reply

logger = logging.getLogger("tudev_discord.bot")

UNEDITED_PLACEHOLDER = "[Click 'Edit Draft' or pick an AI Option before approving]"
CUSTOM_ID_PREFIX = "tudev:"
URGENCY_BADGE = {
    "high": "🔴 HIGH",
    "medium": "🟡 MEDIUM",
    "low": "🟢 LOW",
}


def payload_to_discord_kwargs(payload: DiscordMessagePayload) -> dict[str, Any]:
    """Convert a DiscordMessagePayload into kwargs accepted by discord.abc.Messageable.send."""
    embeds = [discord.Embed.from_dict(e) for e in payload.embeds]

    am_cfg = payload.allowed_mentions or {"parse": []}
    parse = set(am_cfg.get("parse") or [])
    role_ids = am_cfg.get("roles")
    if role_ids:
        roles_opt: bool | list[discord.Object] = [
            discord.Object(id=int(rid)) for rid in role_ids
        ]
    else:
        roles_opt = "roles" in parse

    allowed_mentions = discord.AllowedMentions(
        everyone="everyone" in parse,
        users="users" in parse,
        roles=roles_opt,
        replied_user=bool(am_cfg.get("replied_user", False)),
    )

    return {
        "content": payload.content or None,
        "embeds": embeds,
        "allowed_mentions": allowed_mentions,
    }


def build_approval_card_embeds(
    draft: DraftItem, *, status_banner: str | None = None
) -> list[discord.Embed]:
    """Build rich DM/approval embed(s) with AI summary, context, and reply recommendations."""
    color_map = {
        DraftStatus.PENDING: 0xF59E0B,  # amber
        DraftStatus.APPROVED: 0x2563EB,  # blue
        DraftStatus.SENT: 0x16A34A,  # green
        DraftStatus.REJECTED: 0xDC2626,  # red
    }
    heading_icon = "📣" if draft.kind == DraftKind.ANNOUNCEMENT else "💬"
    if draft.status == DraftStatus.PENDING and draft.analysis:
        badge = URGENCY_BADGE.get(draft.analysis.urgency.lower(), "🟡 MEDIUM")
        title = f"{badge} • {draft.target_channel_label} (`{draft.draft_id}`)"
    elif draft.status == DraftStatus.PENDING:
        title = f"{heading_icon} Approval Needed — {draft.kind.value.title()} (`{draft.draft_id}`)"
    else:
        title = f"{status_banner or draft.status.value.upper()} (`{draft.draft_id}`)"

    color = color_map.get(draft.status, 0x6B7280)
    if draft.status == DraftStatus.PENDING and draft.analysis and draft.analysis.urgency == "high":
        color = 0xA41E35  # TUDev Cherry Red for high urgency

    card = discord.Embed(title=title[:256], color=color)
    card.add_field(
        name="Target Channel",
        value=f"<#{draft.target_channel_id}> ({draft.target_channel_label})",
        inline=True,
    )
    card.add_field(name="Status", value=draft.status.value.upper(), inline=True)
    if draft.source_author:
        card.add_field(name="From", value=draft.source_author[:256], inline=True)

    # AI Chief-of-Staff Summary & Context
    if draft.analysis:
        if draft.analysis.summary:
            summary_val = draft.analysis.summary[:900]
            if draft.analysis.conversation_start_jump_url:
                summary_val += (
                    f"\n🔗 [Jump to start of conversation]({draft.analysis.conversation_start_jump_url})"
                )
            card.add_field(
                name="📋 Conversation Summary",
                value=summary_val[:1024],
                inline=False,
            )
        if draft.analysis.context_why:
            card.add_field(
                name="🎯 Why This Needs You",
                value=draft.analysis.context_why[:1000],
                inline=False,
            )
        if draft.analysis.recommended_next_step:
            card.add_field(
                name="🧭 Recommended Next Step",
                value=draft.analysis.recommended_next_step[:1000],
                inline=False,
            )

    if draft.source_excerpt:
        card.add_field(
            name="💬 Triggering Message",
            value=f">>> {draft.source_excerpt[:900]}",
            inline=False,
        )

    # Show numbered AI reply recommendations if present (up to 5 fit on Row 0)
    if draft.analysis and draft.analysis.recommended_replies:
        opt_lines: list[str] = []
        for idx, opt in enumerate(draft.analysis.recommended_replies[:5]):
            marker = "👉 " if draft.selected_option_index == idx else ""
            snippet = opt.text if len(opt.text) <= 155 else opt.text[:152] + "..."
            opt_lines.append(f"{marker}**{idx + 1}. {opt.label}:** {snippet}")
        card.add_field(
            name="✨ Recommended Replies",
            value="\n".join(opt_lines)[:1024],
            inline=False,
        )

    if draft.kind == DraftKind.REPLY:
        reply_preview = draft.payload.content or UNEDITED_PLACEHOLDER
        header = (
            f"📝 Selected Draft Reply (Option {draft.selected_option_index + 1})"
            if draft.selected_option_index is not None
            else "📝 Draft Reply"
        )
        card.add_field(
            name=header,
            value=reply_preview[:1000],
            inline=False,
        )
    elif draft.payload.content:
        card.add_field(
            name="Ping / Content",
            value=draft.payload.content[:1000],
            inline=False,
        )

    if draft.sent_jump_url:
        card.add_field(
            name="Sent Message",
            value=f"[Jump to posted message]({draft.sent_jump_url})",
            inline=False,
        )
    if draft.rejection_reason:
        card.add_field(name="Reason", value=draft.rejection_reason[:500], inline=False)

    if draft.analysis and draft.analysis.provider:
        card.set_footer(text=f"TUDev Bot • AI: {draft.analysis.provider}")
    else:
        card.set_footer(text="TUDev Bot • Draft-and-Approve Guardrail")

    embeds = [card]
    if draft.kind == DraftKind.ANNOUNCEMENT and draft.payload.embeds:
        for embed_dict in draft.payload.embeds[:1]:
            embeds.append(discord.Embed.from_dict(embed_dict))
    return embeds


def build_daily_brief_embed(report: DailyBriefReport) -> discord.Embed:
    """Build the executive Daily Brief Discord embed sent to the President's DMs."""
    embed = discord.Embed(
        title=f"🗞️ TUDev Discord Daily Brief (Last {report.lookback_hours}h)",
        description=report.executive_summary[:4000],
        color=0xA41E35,
    )

    if report.action_items:
        lines: list[str] = []
        for idx, item in enumerate(report.action_items[:8], start=1):
            badge = URGENCY_BADGE.get(item.urgency.lower(), "🟡 MEDIUM")
            start_url = item.start_jump_url or item.jump_url
            jump = f" • 🔗 [Start reading here]({start_url})" if start_url else ""
            lines.append(
                f"**{idx}. [{badge}] {item.channel_label}** ({item.author_name}){jump}\n"
                f"{item.summary}\n_Why:_ {item.context_why}"
            )
        embed.add_field(
            name=f"⚡ Needs Your Attention ({len(report.action_items)})",
            value="\n\n".join(lines)[:1024],
            inline=False,
        )
    else:
        embed.add_field(
            name="⚡ Needs Your Attention",
            value="Nothing urgent needs your reply right now!",
            inline=False,
        )

    if report.fyi_items:
        fyi_lines: list[str] = []
        for fyi in report.fyi_items[:8]:
            prefix = f"**{fyi.channel_label}:** " if fyi.channel_label else ""
            link = f" • 🔗 [Start reading here]({fyi.start_jump_url})" if fyi.start_jump_url else ""
            fyi_lines.append(f"• {prefix}{fyi.summary}{link}")
        embed.add_field(
            name="✅ Handled / FYI",
            value="\n".join(fyi_lines)[:1024],
            inline=False,
        )
    elif report.handled_or_fyi:
        embed.add_field(
            name="✅ Handled / FYI",
            value="\n".join(f"• {h}" for h in report.handled_or_fyi[:8])[:1024],
            inline=False,
        )

    if report.quiet_channels:
        embed.add_field(
            name="🔇 Quiet Channels",
            value=", ".join(report.quiet_channels)[:1024],
            inline=False,
        )

    footer = "TUDev Daily Brief"
    if report.provider and report.provider != "none":
        footer += f" • AI: {report.provider}"
    embed.set_footer(text=footer)
    return embed


def build_approval_view(
    draft: DraftItem, *, disabled: bool = False
) -> discord.ui.View:
    """Create a restart-safe declarative View with persistent `tudev:<action>:<draft_id>` IDs.

    Button clicks are handled centrally by `TUDevBot._handle_tudev_button` via `on_interaction`,
    so buttons keep working even after the 24/7 bot restarts.
    """
    view = discord.ui.View(timeout=None)
    is_done = disabled or draft.status != DraftStatus.PENDING

    # Row 0: Quick-select buttons for up to 5 AI-recommended replies (exact Discord row limit)
    if draft.analysis and draft.analysis.recommended_replies:
        for idx, opt in enumerate(draft.analysis.recommended_replies[:5]):
            is_selected = draft.selected_option_index == idx
            short_label = opt.label.split("/")[0].split("&")[0].strip()[:18]
            view.add_item(
                discord.ui.Button(
                    label=f"{idx + 1}. {short_label}",
                    style=(
                        discord.ButtonStyle.primary
                        if is_selected
                        else discord.ButtonStyle.secondary
                    ),
                    custom_id=f"{CUSTOM_ID_PREFIX}opt{idx}:{draft.draft_id}",
                    disabled=is_done,
                    row=0,
                )
            )

    # Row 1: Core Draft-and-Approve controls
    view.add_item(
        discord.ui.Button(
            label="Approve & Send",
            style=discord.ButtonStyle.success,
            emoji="✅",
            custom_id=f"{CUSTOM_ID_PREFIX}approve:{draft.draft_id}",
            disabled=is_done,
            row=1,
        )
    )
    view.add_item(
        discord.ui.Button(
            label="Edit Draft",
            style=discord.ButtonStyle.primary,
            emoji="✏️",
            custom_id=f"{CUSTOM_ID_PREFIX}edit:{draft.draft_id}",
            disabled=is_done,
            row=1,
        )
    )
    view.add_item(
        discord.ui.Button(
            label="Dismiss",
            style=discord.ButtonStyle.danger,
            emoji="❌",
            custom_id=f"{CUSTOM_ID_PREFIX}dismiss:{draft.draft_id}",
            disabled=is_done,
            row=1,
        )
    )
    return view


class EditDraftModal(discord.ui.Modal):
    """Discord modal allowing the President to edit draft text before sending."""

    def __init__(
        self,
        bot: TUDevBot,
        draft_id: str,
        initial_text: str,
        is_announcement: bool,
    ) -> None:
        super().__init__(
            title=f"Edit {'Announcement' if is_announcement else 'Reply'} ({draft_id})"
        )
        self.bot = bot
        self.draft_id = draft_id
        self.is_announcement = is_announcement

        default_val = "" if initial_text == UNEDITED_PLACEHOLDER else initial_text
        self.text_input = discord.ui.TextInput(
            label="Announcement Description" if is_announcement else "Reply Message",
            style=discord.TextStyle.paragraph,
            default=default_val[:4000],
            required=True,
            max_length=2000 if not is_announcement else 3800,
        )
        self.add_item(self.text_input)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if not self.bot.config.is_approver(interaction.user.id):
            await interaction.response.send_message(
                "⛔ Only authorized TUDev approvers can edit drafts.", ephemeral=True
            )
            return

        new_text = str(self.text_input.value).strip()
        try:
            draft = self.bot.store.get(self.draft_id)
            payload = draft.payload.model_copy(deep=True)
            if self.is_announcement and payload.embeds:
                payload.embeds[0]["description"] = new_text
            else:
                payload.content = new_text
            updated = self.bot.store.update_payload(
                self.draft_id,
                payload,
                selected_option_index=None,
            )
        except Exception as exc:
            await interaction.response.send_message(
                f"Could not update draft: {exc}", ephemeral=True
            )
            return

        embeds = build_approval_card_embeds(updated)
        view = build_approval_view(updated)
        await interaction.response.edit_message(embeds=embeds, view=view)


def build_daily_brief_view(active_channels: list[str]) -> discord.ui.View:
    """Attach persistent on-demand 'Recommend Next Step / Reply' buttons to a Daily Brief DM."""
    view = discord.ui.View(timeout=None)
    for label in active_channels[:3]:
        clean = label.strip().lstrip("#")
        view.add_item(
            discord.ui.Button(
                label=f"Recommend for #{clean}"[:80],
                style=discord.ButtonStyle.primary,
                emoji="💡",
                custom_id=f"{CUSTOM_ID_PREFIX}recommend:{clean}",
                row=0,
            )
        )
    view.add_item(
        discord.ui.Button(
            label="Recommend Next Step / Reply",
            style=discord.ButtonStyle.secondary,
            emoji="🧭",
            custom_id=f"{CUSTOM_ID_PREFIX}recommend:custom",
            row=1 if active_channels else 0,
        )
    )
    return view


class RecommendModal(discord.ui.Modal):
    """Modal letting the President ask for an AI next-step & reply recommendation on demand."""

    def __init__(self, bot: TUDevBot, default_channel: str = "general") -> None:
        super().__init__(title="AI Next Step & Reply Recommendation")
        self.bot = bot
        self.channel_input = discord.ui.TextInput(
            label="TUDev Channel (alias or ID)",
            placeholder="general, meeting_plans, social_media_posts, website, tech_help",
            default=default_channel if default_channel != "custom" else "general",
            required=True,
            max_length=80,
        )
        self.goal_input = discord.ui.TextInput(
            label="Your Angle / Goal (optional)",
            style=discord.TextStyle.paragraph,
            placeholder="e.g., Mention our Spring 2027 workshops and ask what days work best for weekly hangouts",
            required=False,
            max_length=500,
        )
        self.add_item(self.channel_input)
        self.add_item(self.goal_input)

    async def on_submit(self, interaction: discord.Interaction) -> None:
        if not self.bot.config.is_approver(interaction.user.id):
            await interaction.response.send_message(
                "⛔ Only authorized TUDev approvers can request recommendations.",
                ephemeral=True,
            )
            return

        await interaction.response.defer()
        channel_ref = str(self.channel_input.value).strip()
        goal = str(self.goal_input.value or "").strip() or None
        try:
            draft = await self.bot.generate_recommendation_draft(
                channel_ref=channel_ref,
                president_goal=goal,
            )
        except Exception as exc:
            await interaction.followup.send(
                f"Could not generate recommendation for `{channel_ref}`: {exc}",
                ephemeral=True,
            )
            return

        await interaction.followup.send(
            embeds=build_approval_card_embeds(draft),
            view=build_approval_view(draft),
        )


class TUDevBot(discord.Client):
    """Main discord.py client handling AI message triage, Daily Brief, and slash commands."""

    def __init__(
        self,
        config: BotConfig,
        store: DraftStore,
        *,
        analyzer: AIAnalyzer | None = None,
    ) -> None:
        intents = discord.Intents.default()
        intents.message_content = True
        intents.guilds = True
        intents.messages = True
        super().__init__(intents=intents)

        self.config = config
        self.store = store
        self.analyzer = analyzer or AIAnalyzer(config, draft_store=store)
        self.tree = app_commands.CommandTree(self)
        self._daily_brief_task: asyncio.Task[None] | None = None
        self._register_commands()

    def _register_commands(self) -> None:
        @self.tree.command(
            name="announce",
            description="Stage a formatted TUDev announcement for preview & approval before posting.",
        )
        @app_commands.allowed_contexts(guilds=True, dms=True, private_channels=True)
        @app_commands.describe(
            event_type="Category of announcement",
            title="Announcement headline",
            description="Main details of the workshop or event",
            target_channel="TUDev channel alias (announcements, workshops, partner_events, general) or raw ID",
            channel="Optional direct Discord channel picker (when running inside the TUDev server)",
            date_time="When the event happens (e.g., Wed Feb 18 • 5:30 PM)",
            location="Room or link (e.g., SERC 306)",
            rsvp_url="RSVP / Owl Connect URL",
            repo_url="Workshop GitHub repo or slides URL",
            partner_org="Partner club name (e.g., ACM-W)",
            speaker="Presenter or guest speaker",
            notes="Extra notes (e.g., Free pizza, bring your laptop)",
            role_alias="TUDev role alias (e.g., officers, interns) or raw role ID (works from DMs)",
            role_ping="Optional direct Discord role picker (when running inside the TUDev server)",
        )
        @app_commands.choices(
            event_type=[
                app_commands.Choice(name="TUDev Workshop", value="workshop"),
                app_commands.Choice(name="Club Collaboration", value="collab"),
                app_commands.Choice(name="Partner Club Event", value="partner_event"),
                app_commands.Choice(name="General Announcement", value="general"),
            ]
        )
        async def announce_cmd(
            interaction: discord.Interaction,
            event_type: app_commands.Choice[str],
            title: str,
            description: str,
            target_channel: str | None = None,
            channel: discord.TextChannel | None = None,
            date_time: str | None = None,
            location: str | None = None,
            rsvp_url: str | None = None,
            repo_url: str | None = None,
            partner_org: str | None = None,
            speaker: str | None = None,
            notes: str | None = None,
            role_alias: str | None = None,
            role_ping: discord.Role | None = None,
        ) -> None:
            if not self.config.is_approver(interaction.user.id):
                await interaction.response.send_message(
                    "⛔ Only authorized TUDev approvers can create announcements.",
                    ephemeral=True,
                )
                return

            if target_channel is not None:
                try:
                    target_id, target_label = self.config.resolve_channel(
                        target_channel, require_configured=True
                    )
                except ValueError as exc:
                    await interaction.response.send_message(str(exc), ephemeral=True)
                    return
            elif channel is not None:
                target_id = str(channel.id)
                target_label = f"#{channel.name}"
            else:
                try:
                    target_id, target_label = self.config.resolve_channel(
                        "announcements", require_configured=True
                    )
                except ValueError as exc:
                    await interaction.response.send_message(str(exc), ephemeral=True)
                    return

            role_mentions: list[str] = []
            if role_alias:
                role_mentions.append(role_alias)
            if role_ping:
                role_mentions.append(str(role_ping.id))

            event = EventAnnouncement(
                event_type=EventType(event_type.value),
                title=title,
                description=description,
                date_time=date_time,
                location=location,
                rsvp_url=rsvp_url,
                slides_or_repo_url=repo_url,
                partner_org=partner_org,
                speaker=speaker,
                food_or_notes=notes,
                role_mentions=role_mentions,
                channel=target_id,
            )
            try:
                payload = render_announcement(event, self.config)
            except ValueError as exc:
                await interaction.response.send_message(str(exc), ephemeral=True)
                return

            errors = payload.validate_discord_limits()
            if errors:
                await interaction.response.send_message(
                    "Announcement validation failed:\n- " + "\n- ".join(errors),
                    ephemeral=True,
                )
                return

            draft = self.store.create_draft(
                kind=DraftKind.ANNOUNCEMENT,
                target_channel_id=target_id,
                target_channel_label=target_label,
                payload=payload,
                source_event=event,
            )
            embeds = build_approval_card_embeds(draft)
            view = build_approval_view(draft)

            approvals_dest, dest_label = await self._get_approvals_destination()
            if approvals_dest is not None:
                try:
                    msg = await approvals_dest.send(embeds=embeds, view=view)
                    await interaction.response.send_message(
                        f"📝 Staged announcement `{draft.draft_id}` for approval in {dest_label}: {msg.jump_url}",
                        ephemeral=True,
                    )
                    return
                except discord.Forbidden:
                    logger.warning(
                        "Permission error sending approval card to %s; falling back to ephemeral preview.",
                        dest_label,
                    )

            await interaction.response.send_message(
                embeds=embeds, view=view, ephemeral=True
            )

        @self.tree.command(
            name="brief",
            description="Generate an on-demand AI Daily Brief across all monitored TUDev channels.",
        )
        @app_commands.allowed_contexts(guilds=True, dms=True, private_channels=True)
        @app_commands.describe(hours="How many hours back to summarize (default: 24)")
        async def brief_cmd(
            interaction: discord.Interaction,
            hours: app_commands.Range[int, 1, 168] = 24,
        ) -> None:
            if not self.config.is_approver(interaction.user.id):
                await interaction.response.send_message(
                    "⛔ Only authorized TUDev approvers can run `/brief`.",
                    ephemeral=True,
                )
                return

            await interaction.response.defer(ephemeral=True)
            report, active_count = await self.send_daily_brief(lookback_hours=hours)
            await interaction.followup.send(
                f"🗞️ Sent Daily Brief (last {hours}h) to your approvals destination "
                f"({active_count} active channel(s)). Click **Recommend** on the brief or run `/recommend` anytime for suggested next steps & replies.",
                ephemeral=True,
            )

        @self.tree.command(
            name="recommend",
            description="Generate an AI next-step & reply recommendation card for any TUDev channel.",
        )
        @app_commands.allowed_contexts(guilds=True, dms=True, private_channels=True)
        @app_commands.describe(
            channel="TUDev channel alias (general, meeting_plans, social_media_posts, website, tech_help) or ID",
            goal="Optional angle or goal (e.g., 'mention Spring workshops and ask for hangout times')",
            limit="How many recent messages to read for context (default: 12)",
        )
        async def recommend_cmd(
            interaction: discord.Interaction,
            channel: str = "general",
            goal: str | None = None,
            limit: app_commands.Range[int, 1, 30] = 12,
        ) -> None:
            if not self.config.is_approver(interaction.user.id):
                await interaction.response.send_message(
                    "⛔ Only authorized TUDev approvers can run `/recommend`.",
                    ephemeral=True,
                )
                return

            await interaction.response.defer()
            try:
                draft = await self.generate_recommendation_draft(
                    channel_ref=channel,
                    president_goal=goal,
                    limit=limit,
                )
            except Exception as exc:
                await interaction.followup.send(
                    f"Could not generate recommendation for `{channel}`: {exc}",
                    ephemeral=True,
                )
                return

            await interaction.followup.send(
                embeds=build_approval_card_embeds(draft),
                view=build_approval_view(draft),
            )

        @self.tree.command(
            name="queue",
            description="View pending TUDev Discord drafts awaiting approval.",
        )
        @app_commands.allowed_contexts(guilds=True, dms=True, private_channels=True)
        async def queue_cmd(interaction: discord.Interaction) -> None:
            if not self.config.is_approver(interaction.user.id):
                await interaction.response.send_message(
                    "⛔ Only authorized TUDev approvers can view the draft queue.",
                    ephemeral=True,
                )
                return

            pending = self.store.list_drafts(status=DraftStatus.PENDING)
            if not pending:
                await interaction.response.send_message(
                    "✅ No pending drafts in the queue.", ephemeral=True
                )
                return

            lines = []
            for d in pending[:15]:
                label = (
                    d.source_event.title
                    if d.source_event
                    else (
                        d.analysis.summary[:60]
                        if d.analysis and d.analysis.summary
                        else d.payload.content[:50].replace("\n", " ")
                    )
                )
                lines.append(
                    f"• `{d.draft_id}` ({d.kind.value}) → {d.target_channel_label}: {label}"
                )
            await interaction.response.send_message(
                f"**Pending Drafts ({len(pending)}):**\n" + "\n".join(lines),
                ephemeral=True,
            )

        @self.tree.command(
            name="health",
            description="Check TUDev Discord bot status, AI analyzer, and approval routing.",
        )
        @app_commands.allowed_contexts(guilds=True, dms=True, private_channels=True)
        async def health_cmd(interaction: discord.Interaction) -> None:
            if not self.config.is_approver(interaction.user.id):
                await interaction.response.send_message(
                    "⛔ Only authorized TUDev approvers can run `/health`.",
                    ephemeral=True,
                )
                return

            monitored = self.config.resolve_monitored_channel_ids()
            pending_count = len(self.store.list_drafts(status=DraftStatus.PENDING))
            latency_ms = round(self.latency * 1000)

            if self.config.approvals_destination == "dm":
                dm_uid = self._resolve_dm_user_id()
                approvals_info = (
                    f"Direct Messages (<@{dm_uid}>)"
                    if dm_uid
                    else "Direct Messages (unconfigured)"
                )
            else:
                approvals_info = f"Channel (<#{self.config.approvals_channel_id}>)"
                if (
                    self.config.approvals_guild_id
                    and self.config.approvals_guild_id != self.config.guild_id
                ):
                    approvals_info += f" in personal server `{self.config.approvals_guild_id}`"

            ai_status = (
                f"{self.config.ai.provider}:{self.config.ai.model} (active)"
                if self.analyzer.is_configured
                else "fallback (no AI API key set)"
            )
            brief_sched = (
                f"{self.config.ai.daily_brief_hour_et}:00 ET daily"
                if self.config.ai.daily_brief_hour_et is not None
                else "on-demand only"
            )

            await interaction.response.send_message(
                f"🟢 **TUDev Bot Online**\n"
                f"• Latency: `{latency_ms} ms`\n"
                f"• Monitored channels ({len(monitored)}): {', '.join(monitored.values()) or 'none'}\n"
                f"• Approvals routing: {approvals_info}\n"
                f"• AI analyzer: `{ai_status}` (instant DM min urgency: `{self.config.ai.instant_dm_min_urgency}`)\n"
                f"• Daily Brief schedule: `{brief_sched}`\n"
                f"• Pending drafts: `{pending_count}`",
                ephemeral=True,
            )

    async def setup_hook(self) -> None:
        sync_guild_ids: list[str] = []
        for candidate in (self.config.guild_id, self.config.approvals_guild_id):
            if not candidate:
                continue
            cleaned = candidate.strip()
            if (
                cleaned.isdigit()
                and cleaned != PLACEHOLDER_ID
                and cleaned not in sync_guild_ids
            ):
                sync_guild_ids.append(cleaned)

        for gid in sync_guild_ids:
            guild_obj = discord.Object(id=int(gid))
            self.tree.copy_global_to(guild=guild_obj)
            synced = await self.tree.sync(guild=guild_obj)
            logger.info("Synced %d slash command(s) to guild %s", len(synced), gid)

        if self.config.approvals_destination == "dm":
            synced_global = await self.tree.sync()
            logger.info(
                "Synced %d global slash command(s) for DM usage", len(synced_global)
            )
        elif not sync_guild_ids:
            logger.warning(
                "No valid guild_id configured; skipping immediate guild slash-command sync."
            )

        if self.config.ai.daily_brief_hour_et is not None:
            self._daily_brief_task = asyncio.create_task(self._daily_brief_loop())

    async def close(self) -> None:
        if self._daily_brief_task is not None:
            self._daily_brief_task.cancel()
        await super().close()

    async def on_ready(self) -> None:
        logger.info("Logged in as %s (ID: %s)", self.user, getattr(self.user, "id", "?"))

    def _resolve_dm_user_id(self) -> str | None:
        """Return target Discord User ID for DM approvals, or None if unconfigured."""
        candidates: list[str] = []
        if self.config.approvals_dm_user_id:
            candidates.append(self.config.approvals_dm_user_id)
        candidates.extend(self.config.approver_user_ids)
        for uid in candidates:
            cleaned = str(uid).strip()
            if cleaned.isdigit() and cleaned != PLACEHOLDER_ID:
                return cleaned
        return None

    async def _get_approvals_destination(
        self,
    ) -> tuple[discord.abc.Messageable | None, str]:
        """Resolve the approval target (either President DMs or a server channel)."""
        if self.config.approvals_destination == "dm":
            uid_str = self._resolve_dm_user_id()
            if not uid_str:
                logger.warning(
                    "approvals_destination is 'dm' but no valid approver/DM user ID is configured."
                )
                return None, "your DMs"
            uid = int(uid_str)
            user = self.get_user(uid)
            if user is None:
                try:
                    user = await self.fetch_user(uid)
                except Exception:
                    logger.exception("Failed to fetch DM recipient user %s", uid_str)
                    return None, f"<@{uid_str}> DMs"
            try:
                dm_channel = await user.create_dm()
                return dm_channel, f"your DMs (<@{uid_str}>)"
            except Exception:
                logger.exception("Failed to open DM channel with user %s", uid_str)
                return None, f"<@{uid_str}> DMs"

        cid = self.config.approvals_channel_id.strip()
        if not cid.isdigit() or cid == PLACEHOLDER_ID:
            return None, "approvals channel"
        ch = self.get_channel(int(cid))
        if ch is None:
            try:
                ch = await self.fetch_channel(int(cid))
            except Exception:
                logger.exception("Failed to fetch approvals channel %s", cid)
                return None, f"<#{cid}>"
        if isinstance(ch, discord.abc.Messageable):
            mention = getattr(ch, "mention", f"<#{cid}>")
            return ch, str(mention)
        return None, f"<#{cid}>"

    # -----------------------------------------------------------------------
    # Persistent restart-safe button router (on_interaction)
    # -----------------------------------------------------------------------

    async def on_interaction(self, interaction: discord.Interaction) -> None:
        """Route persistent `tudev:<action>:<draft_id>` component buttons across restarts."""
        if interaction.type != discord.InteractionType.component:
            return
        data = interaction.data or {}
        custom_id = str(data.get("custom_id") or "")
        if not custom_id.startswith(CUSTOM_ID_PREFIX):
            return

        parts = custom_id[len(CUSTOM_ID_PREFIX) :].split(":", 1)
        if len(parts) != 2:
            return
        action, draft_id = parts
        await self._handle_tudev_button(interaction, action, draft_id)

    async def _handle_tudev_button(
        self, interaction: discord.Interaction, action: str, draft_id: str
    ) -> None:
        if not self.config.is_approver(interaction.user.id):
            await interaction.response.send_message(
                "⛔ Only authorized TUDev approvers (President) can approve, edit, or dismiss drafts.",
                ephemeral=True,
            )
            return

        # On-demand Daily Brief button: opens RecommendModal without needing an existing draft
        if action == "recommend":
            modal = RecommendModal(bot=self, default_channel=draft_id)
            await interaction.response.send_modal(modal)
            return

        try:
            draft = self.store.get(draft_id)
        except KeyError:
            await interaction.response.send_message(
                f"Draft `{draft_id}` was not found in the queue.", ephemeral=True
            )
            return

        if draft.status != DraftStatus.PENDING:
            await interaction.response.send_message(
                f"Draft `{draft_id}` is already `{draft.status.value}`.",
                ephemeral=True,
            )
            return

        # Quick-select AI recommended reply option (opt0, opt1, opt2)
        if action.startswith("opt") and action[3:].isdigit():
            opt_idx = int(action[3:])
            try:
                updated = self.store.select_reply_option(draft_id, opt_idx)
            except Exception as exc:
                await interaction.response.send_message(str(exc), ephemeral=True)
                return
            embeds = build_approval_card_embeds(updated)
            view = build_approval_view(updated)
            await interaction.response.edit_message(embeds=embeds, view=view)
            return

        if action == "edit":
            is_announcement = draft.kind == DraftKind.ANNOUNCEMENT
            if is_announcement and draft.payload.embeds:
                initial = str(draft.payload.embeds[0].get("description") or "")
            else:
                initial = draft.payload.content
            modal = EditDraftModal(
                bot=self,
                draft_id=draft_id,
                initial_text=initial,
                is_announcement=is_announcement,
            )
            await interaction.response.send_modal(modal)
            return

        if action == "dismiss":
            try:
                updated = self.store.mark_rejected(
                    draft_id,
                    reason=f"Dismissed by {interaction.user}",
                    rejected_by=f"{interaction.user} ({interaction.user.id})",
                )
            except Exception as exc:
                await interaction.response.send_message(str(exc), ephemeral=True)
                return
            embeds = build_approval_card_embeds(updated, status_banner="❌ Dismissed")
            view = build_approval_view(updated, disabled=True)
            await interaction.response.edit_message(embeds=embeds, view=view)
            return

        if action == "approve":
            if draft.kind == DraftKind.REPLY and (
                not draft.payload.content.strip()
                or draft.payload.content.strip() == UNEDITED_PLACEHOLDER
            ):
                await interaction.response.send_message(
                    "Pick one of the **AI Reply Options** or click **Edit Draft** before approving.",
                    ephemeral=True,
                )
                return

            errors = draft.payload.validate_discord_limits()
            if errors:
                await interaction.response.send_message(
                    "Cannot send — validation errors:\n- " + "\n- ".join(errors),
                    ephemeral=True,
                )
                return

            target_channel = self.get_channel(int(draft.target_channel_id))
            if target_channel is None:
                try:
                    target_channel = await self.fetch_channel(int(draft.target_channel_id))
                except Exception as exc:
                    await interaction.response.send_message(
                        f"Could not find target channel `{draft.target_channel_id}`: {exc}",
                        ephemeral=True,
                    )
                    return

            if not isinstance(target_channel, discord.abc.Messageable):
                await interaction.response.send_message(
                    f"Target channel `{draft.target_channel_id}` is not messageable.",
                    ephemeral=True,
                )
                return

            send_kwargs = payload_to_discord_kwargs(draft.payload)
            if draft.payload.reply_to_message_id:
                send_kwargs["reference"] = discord.MessageReference(
                    message_id=int(draft.payload.reply_to_message_id),
                    channel_id=int(draft.target_channel_id),
                    fail_if_not_exists=False,
                )

            try:
                sent_msg = await target_channel.send(**send_kwargs)
            except Exception as exc:
                await interaction.response.send_message(
                    f"Failed to send message to Discord: {exc}", ephemeral=True
                )
                return

            updated = self.store.mark_sent(
                draft_id,
                sent_message_id=str(sent_msg.id),
                sent_jump_url=sent_msg.jump_url,
                approved_by=f"{interaction.user} ({interaction.user.id})",
            )
            embeds = build_approval_card_embeds(
                updated, status_banner="✅ Approved & Sent"
            )
            view = build_approval_view(updated, disabled=True)
            await interaction.response.edit_message(embeds=embeds, view=view)

    # -----------------------------------------------------------------------
    # Real-time AI context triage (on_message)
    # -----------------------------------------------------------------------

    async def on_message(self, message: discord.Message) -> None:
        if message.author.bot:
            return
        if self.user and message.author.id == self.user.id:
            return

        monitored = self.config.resolve_monitored_channel_ids()
        channel_id_str = str(message.channel.id)
        if channel_id_str not in monitored:
            return

        channel_label = monitored[channel_id_str]
        mentioned_ids = {str(u.id) for u in message.mentions}
        mentions_bot = bool(self.user and str(self.user.id) in mentioned_ids)
        reasons = self.config.should_triage_message(
            content=message.content,
            author_id=str(message.author.id),
            author_is_bot=message.author.bot,
            mentions_bot=mentions_bot,
            mentioned_user_ids=mentioned_ids,
            channel_key=channel_label,
        )
        if not reasons:
            return

        # Fetch surrounding channel history for rich AI conversation context
        context_messages: list[dict[str, Any]] = []
        try:
            history_limit = max(1, min(self.config.ai.context_message_limit, 30))
            raw_history = [
                m
                async for m in message.channel.history(
                    limit=history_limit, before=message
                )
            ]
            for hist in reversed(raw_history):
                if not hist.content.strip():
                    continue
                context_messages.append(
                    {
                        "id": str(hist.id),
                        "author": f"{hist.author.display_name} (@{hist.author.name})",
                        "timestamp": hist.created_at.isoformat(),
                        "content": hist.content[:500],
                        "jump_url": hist.jump_url,
                    }
                )
        except Exception:
            logger.debug("Could not fetch channel history for %s", channel_label)

        target_author = f"{message.author.display_name} (@{message.author.name})"
        target_info = {
            "id": str(message.id),
            "author": target_author,
            "timestamp": message.created_at.isoformat(),
            "content": message.content,
            "jump_url": message.jump_url,
            "reasons": reasons,
        }

        analysis: TriageAnalysis | None = None
        if self.config.ai.enabled:
            analysis = await self.analyzer.analyze_message_async(
                channel_label=channel_label,
                target_message=target_info,
                context_messages=context_messages,
            )
            # Smart AI noise filter: skip casual chatter or already-answered threads
            if not analysis.should_notify:
                logger.info(
                    "AI filtered out message %s in %s (casual/already handled)",
                    message.id,
                    channel_label,
                )
                return
            # Defer low-urgency items to the Daily Brief unless threshold is 'low'
            if not self.config.ai.meets_instant_dm_threshold(analysis.urgency):
                logger.info(
                    "Deferring %s-urgency message %s in %s to Daily Brief",
                    analysis.urgency,
                    message.id,
                    channel_label,
                )
                return

        approvals_dest, dest_label = await self._get_approvals_destination()
        if approvals_dest is None:
            logger.warning(
                "Message %s flagged (%s) but approvals destination (%s) is not configured.",
                message.id,
                ", ".join(reasons),
                self.config.approvals_destination,
            )
            return

        # Pre-load Option 1 if AI recommended replies, else placeholder
        initial_reply = (
            analysis.recommended_replies[0].text
            if analysis and analysis.recommended_replies
            else UNEDITED_PLACEHOLDER
        )
        payload = render_reply(initial_reply, reply_to_message_id=str(message.id))
        draft = self.store.create_draft(
            kind=DraftKind.REPLY,
            target_channel_id=channel_id_str,
            target_channel_label=channel_label,
            payload=payload,
            source_message_id=str(message.id),
            source_author=target_author,
            source_excerpt=f"{message.content[:600]}\n[Jump to message]({message.jump_url})",
            analysis=analysis,
        )
        if analysis and analysis.recommended_replies:
            draft = self.store.select_reply_option(draft.draft_id, 0)

        embeds = build_approval_card_embeds(draft)
        view = build_approval_view(draft)
        try:
            await approvals_dest.send(embeds=embeds, view=view)
        except discord.Forbidden:
            logger.error(
                "Blocked from sending approval card to %s (if using DM mode, ensure 'Direct Messages' "
                "from TUDev server members is enabled in your Discord privacy settings).",
                dest_label,
            )
            return
        logger.info(
            "Sent AI triage card %s for message %s (%s) -> %s",
            draft.draft_id,
            message.id,
            analysis.urgency if analysis else "rule",
            dest_label,
        )

    # -----------------------------------------------------------------------
    # Daily Brief generator & daily scheduler
    # -----------------------------------------------------------------------

    async def send_daily_brief(
        self, *, lookback_hours: int | None = None
    ) -> tuple[DailyBriefReport, int]:
        """Collect recent messages across monitored channels, run AI Daily Brief, and DM President."""
        hours = lookback_hours or self.config.ai.daily_brief_lookback_hours
        cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)
        monitored = self.config.resolve_monitored_channel_ids()

        transcripts: dict[str, dict[str, Any]] = {}
        for ch_id, label in monitored.items():
            channel = self.get_channel(int(ch_id))
            if channel is None:
                try:
                    channel = await self.fetch_channel(int(ch_id))
                except Exception:
                    logger.warning("Daily Brief: could not fetch channel %s (%s)", label, ch_id)
                    continue
            if not isinstance(channel, discord.abc.Messageable):
                continue

            msgs: list[dict[str, Any]] = []
            try:
                async for m in channel.history(limit=50, after=cutoff, oldest_first=True):
                    if m.author.bot or not m.content.strip():
                        continue
                    msgs.append(
                        {
                            "id": str(m.id),
                            "author": f"{m.author.display_name} (@{m.author.name})",
                            "timestamp": m.created_at.isoformat(),
                            "content": m.content[:600],
                            "jump_url": m.jump_url,
                        }
                    )
            except Exception:
                logger.warning("Daily Brief: failed reading history for %s", label)
            transcripts[label] = {"channel_id": ch_id, "messages": msgs}

        report = await self.analyzer.generate_daily_brief_async(
            channel_transcripts=transcripts,
            lookback_hours=hours,
        )

        approvals_dest, dest_label = await self._get_approvals_destination()
        active_channels = [
            label for label, info in transcripts.items() if info.get("messages")
        ]
        if approvals_dest is not None:
            try:
                await approvals_dest.send(
                    embed=build_daily_brief_embed(report),
                    view=build_daily_brief_view(active_channels),
                )
            except discord.Forbidden:
                logger.error("Daily Brief blocked from DMing %s", dest_label)

        return report, len(active_channels)

    async def generate_recommendation_draft(
        self,
        *,
        channel_ref: str,
        president_goal: str | None = None,
        limit: int | None = None,
    ) -> DraftItem:
        """Read recent messages from a TUDev channel, run AI next-step analysis, and stage a draft."""
        ch_id, ch_label = self.config.resolve_channel(
            channel_ref, require_configured=True
        )
        channel = self.get_channel(int(ch_id))
        if channel is None:
            channel = await self.fetch_channel(int(ch_id))
        if not isinstance(channel, discord.abc.Messageable):
            raise ValueError(f"Channel {ch_label} ({ch_id}) is not messageable.")

        fetch_limit = max(1, min(limit or self.config.ai.context_message_limit, 30))
        recent_messages: list[dict[str, Any]] = []
        latest_msg: discord.Message | None = None
        async for m in channel.history(limit=fetch_limit):
            if m.author.bot or not m.content.strip():
                continue
            if latest_msg is None:
                latest_msg = m
            recent_messages.append(
                {
                    "id": str(m.id),
                    "author": f"{m.author.display_name} (@{m.author.name})",
                    "timestamp": m.created_at.isoformat(),
                    "content": m.content[:600],
                    "jump_url": m.jump_url,
                }
            )
        recent_messages.reverse()

        analysis = await self.analyzer.recommend_next_step_async(
            channel_label=ch_label,
            recent_messages=recent_messages,
            president_goal=president_goal,
        )
        initial_text = (
            analysis.recommended_replies[0].text
            if analysis.recommended_replies
            else UNEDITED_PLACEHOLDER
        )
        reply_to_id = str(latest_msg.id) if latest_msg is not None else None
        payload = render_reply(initial_text, reply_to_message_id=reply_to_id)
        excerpt = (
            f"{latest_msg.content[:400]}\n[Jump to latest message]({latest_msg.jump_url})"
            if latest_msg is not None
            else "No recent messages in channel."
        )
        draft = self.store.create_draft(
            kind=DraftKind.REPLY,
            target_channel_id=ch_id,
            target_channel_label=ch_label,
            payload=payload,
            source_message_id=reply_to_id,
            source_author=(
                f"{latest_msg.author.display_name} (@{latest_msg.author.name})"
                if latest_msg is not None
                else None
            ),
            source_excerpt=excerpt,
            analysis=analysis,
        )
        if analysis.recommended_replies:
            draft = self.store.select_reply_option(draft.draft_id, 0)
        return draft

    async def _daily_brief_loop(self) -> None:
        """Background loop sending the Daily Brief once per day at `daily_brief_hour_et`."""
        await self.wait_until_ready()
        tz = ZoneInfo("America/New_York")
        while not self.is_closed():
            target_hour = self.config.ai.daily_brief_hour_et
            if target_hour is None:
                return
            now = datetime.now(tz)
            next_run = now.replace(hour=target_hour, minute=0, second=0, microsecond=0)
            if next_run <= now:
                next_run += timedelta(days=1)
            sleep_secs = (next_run - now).total_seconds()
            logger.info("Next scheduled Daily Brief at %s (in %.0fs)", next_run.isoformat(), sleep_secs)
            await asyncio.sleep(sleep_secs)
            try:
                await self.send_daily_brief()
            except Exception:
                logger.exception("Scheduled Daily Brief failed")


@click.command()
@click.option(
    "--config",
    "config_path",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Path to YAML config file.",
)
@click.option(
    "--drafts-file",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Path to JSON draft store.",
)
@click.option("--log-level", default="INFO", show_default=True)
def main(
    config_path: Path | None, drafts_file: Path | None, log_level: str
) -> None:
    """Run the 24/7 TUDev Discord Bot."""
    logging.basicConfig(
        level=getattr(logging, log_level.upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    config = load_config(config_path)
    store = DraftStore(drafts_file)
    token = get_bot_token()

    bot = TUDevBot(config=config, store=store)
    bot.run(token, log_handler=None)


if __name__ == "__main__":
    sys.exit(main())
