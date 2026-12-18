"""Click CLI for TUDev Track B multi-channel announcement fan-out.

Strict Draft-and-Approve workflow:
  1. `tudev-announce draft --from-json event.json` (or `from-sheet --event-id EVT-01`)
     Generates tailored drafts for Discord, Instagram (+ 3 branded PNGs), CST Email,
     Directus Website (cms.example.org), and Shared Club Calendar (tudev-ops@example.com).
     NEVER publishes or sends anything!
  2. `tudev-announce preview <id>` — prints full Markdown review packet for the President.
  3. `tudev-announce approve <id> --by "Alex Rivera"` — marks bundle explicitly approved.
  4. `tudev-announce publish <id> --confirm-approved` — fans out across selected channels
     (safe defaults: Gmail creates a Draft, Directus creates a Draft, Calendar is invite-free).
"""

from __future__ import annotations

import json
import re
import secrets
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import click

from tudev_announce.channels import (
    publish_calendar,
    publish_directus,
    publish_discord,
    publish_gmail,
    publish_instagram,
)
from tudev_announce.config import AnnounceConfig, load_config, repo_root
from tudev_announce.graphics import generate_event_graphics
from tudev_announce.models import (
    AnnouncementEvent,
    AnnouncementRecord,
    ApprovalStatus,
    ChannelName,
    EventType,
    TemplateStyle,
)
from tudev_announce.sheet_import import fetch_events_from_master_sheet
from tudev_announce.store import AnnouncementStore
from tudev_announce.templates import format_bundle_review_markdown, render_all_channels


@dataclass
class CLIContext:
    config: AnnounceConfig
    store: AnnouncementStore
    json_output: bool


def _emit_json(data: Any) -> None:
    click.echo(json.dumps(data, indent=2, ensure_ascii=False))


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", value.strip().lower()).strip("-")
    return slug[:40] or "event"


def _stage_bundle(
    ctx_obj: CLIContext,
    event: AnnouncementEvent,
    output_root: Path | None,
    generate_graphics: bool = True,
) -> AnnouncementRecord:
    ann_id = f"ann-{secrets.token_hex(4)}"
    base_out = output_root or (repo_root() / "out")
    bundle_dir = base_out / f"{ann_id}_{_slugify(event.title)}"
    bundle_dir.mkdir(parents=True, exist_ok=True)

    bundle = render_all_channels(event, ctx_obj.config)

    if generate_graphics:
        gfx = generate_event_graphics(event, ctx_obj.config, bundle_dir)
        bundle.instagram.square_png_path = str(gfx.square_path)
        bundle.instagram.story_png_path = str(gfx.story_path)
        bundle.instagram.banner_png_path = str(gfx.banner_path)
        bundle.website.image_path = str(gfx.banner_path)

    # Write ready-to-review artifacts into bundle_dir
    (bundle_dir / "event.json").write_text(
        json.dumps(event.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    (bundle_dir / "discord_event.json").write_text(
        json.dumps(bundle.discord.event_json, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    (bundle_dir / "instagram_caption.txt").write_text(
        bundle.instagram.full_caption + "\n", encoding="utf-8"
    )
    (bundle_dir / "cst_email.txt").write_text(
        f"To: {', '.join(bundle.email.to)}\n"
        f"CC: {', '.join(bundle.email.cc)}\n"
        f"Subject: {bundle.email.subject}\n\n"
        f"{bundle.email.body_text}\n",
        encoding="utf-8",
    )
    (bundle_dir / "directus_event_payload.json").write_text(
        json.dumps(bundle.website.payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    review_md = format_bundle_review_markdown(ann_id, event, bundle, status="draft")
    (bundle_dir / "REVIEW.md").write_text(review_md, encoding="utf-8")

    return ctx_obj.store.create(
        event=event,
        bundle=bundle,
        output_dir=bundle_dir,
        announcement_id=ann_id,
    )


@click.group()
@click.option(
    "--config",
    "config_path",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Path to YAML config (defaults to TUDEV_ANNOUNCE_CONFIG or config/tudev.yaml).",
)
@click.option(
    "--store",
    "store_path",
    type=click.Path(dir_okay=False, path_type=Path),
    default=None,
    help="Path to announcement store JSON (defaults to data/announcements.json).",
)
@click.option(
    "--json",
    "json_output",
    is_flag=True,
    default=False,
    help="Emit machine-readable JSON output.",
)
@click.pass_context
def main(
    ctx: click.Context,
    config_path: Path | None,
    store_path: Path | None,
    json_output: bool,
) -> None:
    """TUDev Track B Multi-Channel Announcement Fan-Out CLI."""
    try:
        cfg = load_config(config_path)
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc
    store = AnnouncementStore(store_path)
    ctx.obj = CLIContext(config=cfg, store=store, json_output=json_output)


@main.command("draft")
@click.option(
    "--from-json",
    "json_file",
    type=click.Path(exists=True, dir_okay=False, path_type=Path),
    default=None,
    help="Load event specification from a JSON file.",
)
@click.option("--event-type", type=click.Choice([e.value for e in EventType]), default="workshop")
@click.option(
    "--template",
    "template_style",
    type=click.Choice([t.value for t in TemplateStyle]),
    default=None,
    help="Format preset (auto, community_promo, cst_formal, short_direct).",
)
@click.option("--title", default=None, help="Event title.")
@click.option("--subtitle", default=None, help="Optional short tagline for flyers.")
@click.option("--description", default=None, help="Event description.")
@click.option("--who-is-it-for", default=None, help="Audience line for Community Promo template.")
@click.option("--date", default=None, help="Event date (YYYY-MM-DD).")
@click.option("--start-time", default=None, help="Start time ET (e.g. '5:00 PM').")
@click.option("--end-time", default=None, help="End time ET (e.g. '6:30 PM').")
@click.option("--location", default=None, help="Room / building location.")
@click.option("--speaker", default=None, help="Optional guest/notable speaker name.")
@click.option("--partner-org", default=None, help="Partner club name for collab/partner events.")
@click.option("--rsvp-url", default=None, help="RSVP or event URL.")
@click.option("--repo-url", default=None, help="Slides or GitHub repo URL.")
@click.option("--notes", default=None, help="Food / laptop / prerequisite notes.")
@click.option(
    "--output-dir",
    type=click.Path(file_okay=False, path_type=Path),
    default=None,
    help="Base output directory for generated bundle & PNG flyers.",
)
@click.option("--no-graphics", is_flag=True, default=False, help="Skip PNG flyer generation.")
@click.pass_obj
def draft_cmd(
    ctx_obj: CLIContext,
    json_file: Path | None,
    event_type: str,
    template_style: str | None,
    title: str | None,
    subtitle: str | None,
    description: str | None,
    who_is_it_for: str | None,
    date: str | None,
    start_time: str | None,
    end_time: str | None,
    location: str | None,
    speaker: str | None,
    partner_org: str | None,
    rsvp_url: str | None,
    repo_url: str | None,
    notes: str | None,
    output_dir: Path | None,
    no_graphics: bool,
) -> None:
    """Create a multi-channel draft bundle + branded PNG flyers (never sends or posts)."""
    if json_file is not None:
        raw = json.loads(json_file.read_text(encoding="utf-8"))
        event = AnnouncementEvent.model_validate(raw)
        if template_style is not None:
            event.template_style = TemplateStyle(template_style)
    else:
        if not title or not description:
            raise click.ClickException("Provide --from-json OR both --title and --description.")
        event = AnnouncementEvent(
            event_type=EventType(event_type),
            template_style=TemplateStyle(template_style or "auto"),
            title=title,
            subtitle=subtitle,
            description=description,
            who_is_it_for=who_is_it_for,
            date=date,
            start_time=start_time,
            end_time=end_time,
            location=location or "SERC Classroom/Lab",
            speaker=speaker,
            partner_org=partner_org,
            rsvp_url=rsvp_url,
            slides_or_repo_url=repo_url,
            food_or_notes=notes,
        )

    record = _stage_bundle(ctx_obj, event, output_dir, generate_graphics=not no_graphics)
    if ctx_obj.json_output:
        _emit_json(record.model_dump(mode="json"))
        return

    click.echo(f"Staged draft bundle: {record.announcement_id}")
    click.echo(f"Output directory:    {record.output_dir}")
    click.echo(f"Review packet:       {Path(record.output_dir) / 'REVIEW.md'}")
    click.echo("")
    click.echo("Next steps (Strict Draft-and-Approve):")
    click.echo(f"  1. Review:  tudev-announce preview {record.announcement_id}")
    click.echo(f"  2. Approve: tudev-announce approve {record.announcement_id} --by \"Alex Rivera\"")
    click.echo(f"  3. Fan-out: tudev-announce publish {record.announcement_id} --confirm-approved")


@main.command("from-sheet")
@click.option("--event-id", required=True, help="Master Sheet Event ID (e.g. EVT-01).")
@click.option(
    "--template",
    "template_style",
    type=click.Choice([t.value for t in TemplateStyle]),
    default="auto",
    help="Format preset (auto, community_promo, cst_formal, short_direct).",
)
@click.option(
    "--output-dir",
    type=click.Path(file_okay=False, path_type=Path),
    default=None,
    help="Base output directory for generated bundle & PNG flyers.",
)
@click.option("--no-graphics", is_flag=True, default=False, help="Skip PNG flyer generation.")
@click.pass_obj
def from_sheet_cmd(
    ctx_obj: CLIContext,
    event_id: str,
    template_style: str,
    output_dir: Path | None,
    no_graphics: bool,
) -> None:
    """Pull an event directly from Master Schedule Sheet (`Events_25Live`) and stage all channel drafts."""
    try:
        matches = fetch_events_from_master_sheet(ctx_obj.config, event_id=event_id)
    except Exception as exc:
        raise click.ClickException(str(exc)) from exc

    if not matches:
        raise click.ClickException(f"No event matching '{event_id}' found in {ctx_obj.config.sheets.events_tab}.")

    event = matches[0]
    event.template_style = TemplateStyle(template_style)
    record = _stage_bundle(ctx_obj, event, output_dir, generate_graphics=not no_graphics)
    if ctx_obj.json_output:
        _emit_json(record.model_dump(mode="json"))
        return

    click.echo(f"Imported {event_id} -> staged draft bundle: {record.announcement_id}")
    click.echo(f"Output directory: {record.output_dir}")


@main.command("preview")
@click.argument("announcement_id")
@click.pass_obj
def preview_cmd(ctx_obj: CLIContext, announcement_id: str) -> None:
    """Display the complete Markdown review sheet for President sign-off."""
    record = ctx_obj.store.get(announcement_id)
    if not record:
        raise click.ClickException(f"Announcement '{announcement_id}' not found.")
    if ctx_obj.json_output:
        _emit_json(record.model_dump(mode="json"))
        return
    click.echo(
        format_bundle_review_markdown(
            record.announcement_id,
            record.event,
            record.bundle,
            status=record.status.value,
        )
    )


@main.command("list")
@click.option(
    "--status",
    type=click.Choice([s.value for s in ApprovalStatus]),
    default=None,
    help="Filter by lifecycle status.",
)
@click.pass_obj
def list_cmd(ctx_obj: CLIContext, status: str | None) -> None:
    """List staged, approved, and published announcement bundles."""
    items = ctx_obj.store.list_all(ApprovalStatus(status) if status else None)
    if ctx_obj.json_output:
        _emit_json([i.model_dump(mode="json") for i in items])
        return
    if not items:
        click.echo("No announcements found.")
        return
    for item in items:
        click.echo(
            f"{item.announcement_id}  [{item.status.value.upper():9}]  "
            f"{item.event.event_type.value:13}  {item.event.date or 'TBD':10}  {item.event.title}"
        )


@main.command("approve")
@click.argument("announcement_id")
@click.option("--by", "approved_by", default="Alex Rivera (President)", help="Approver name.")
@click.pass_obj
def approve_cmd(ctx_obj: CLIContext, announcement_id: str, approved_by: str) -> None:
    """Record explicit President approval for a staged announcement bundle."""
    try:
        record = ctx_obj.store.approve(announcement_id, approved_by)
    except (KeyError, ValueError) as exc:
        raise click.ClickException(str(exc)) from exc
    if ctx_obj.json_output:
        _emit_json(record.model_dump(mode="json"))
        return
    click.echo(f"Approved {record.announcement_id} by {record.approved_by} at {record.approved_at}.")


@main.command("reject")
@click.argument("announcement_id")
@click.option("--reason", default="Rejected during review", help="Rejection reason.")
@click.pass_obj
def reject_cmd(ctx_obj: CLIContext, announcement_id: str, reason: str) -> None:
    """Reject a staged announcement so it cannot be published."""
    try:
        record = ctx_obj.store.reject(announcement_id, reason)
    except KeyError as exc:
        raise click.ClickException(str(exc)) from exc
    if ctx_obj.json_output:
        _emit_json(record.model_dump(mode="json"))
        return
    click.echo(f"Rejected {record.announcement_id}: {record.rejection_reason}")


@main.command("publish")
@click.argument("announcement_id")
@click.option(
    "--channels",
    default="discord,instagram,email,website,calendar",
    help="Comma-separated list of channels to run.",
)
@click.option(
    "--confirm-approved",
    is_flag=True,
    default=False,
    help="Required to execute non-dry-run channel actions after President approval.",
)
@click.option(
    "--dry-run",
    is_flag=True,
    default=False,
    help="Force dry-run preview even if --confirm-approved is set.",
)
@click.option(
    "--stage-discord-bot",
    is_flag=True,
    default=False,
    help="Stage Discord draft into tudev-discord CLI instead of posting directly via REST.",
)
@click.option(
    "--stage-social-kit",
    is_flag=True,
    default=False,
    help="Also post the Instagram flyer + caption kit to #social-media-posts.",
)
@click.option(
    "--send-email",
    is_flag=True,
    default=False,
    help="Send CST email live via Composio (default creates a safe Gmail Draft in tudev-ops@example.com).",
)
@click.option(
    "--publish-website",
    is_flag=True,
    default=False,
    help="Set Directus CMS item status to 'published' (default creates a safe 'draft' item on cms.example.org).",
)
@click.option(
    "--use-meta-api",
    is_flag=True,
    default=False,
    help="Publish directly to @tu.dev via Meta Graph API (requires META_IG_ACCESS_TOKEN & META_IG_USER_ID).",
)
@click.option("--public-image-url", default=None, help="Public HTTPS image URL for Meta Graph API.")
@click.pass_obj
def publish_cmd(
    ctx_obj: CLIContext,
    announcement_id: str,
    channels: str,
    confirm_approved: bool,
    dry_run: bool,
    stage_discord_bot: bool,
    stage_social_kit: bool,
    send_email: bool,
    publish_website: bool,
    use_meta_api: bool,
    public_image_url: str | None,
) -> None:
    """Fan out an approved announcement across Discord, Instagram, CST Email, Website, and Calendar."""
    record = ctx_obj.store.get(announcement_id)
    if not record:
        raise click.ClickException(f"Announcement '{announcement_id}' not found.")

    effective_dry_run = dry_run or not confirm_approved

    if not effective_dry_run and record.status not in {ApprovalStatus.APPROVED, ApprovalStatus.PARTIAL}:
        raise click.ClickException(
            f"Governance gate blocked publish: '{announcement_id}' is in status '{record.status.value}'. "
            f"Run `tudev-announce approve {announcement_id} --by \"Alex Rivera\"` first, or omit --confirm-approved for a dry-run."
        )

    selected = [c.strip().lower() for c in channels.split(",") if c.strip()]
    valid_names = {c.value for c in ChannelName}
    unknown = [c for c in selected if c not in valid_names]
    if unknown:
        raise click.ClickException(f"Unknown channel(s): {', '.join(unknown)}. Choose from: {', '.join(sorted(valid_names))}")

    results = []
    for ch in selected:
        # Prevent accidental double-publishing of already-published channels
        prev = record.channel_results.get(ch)
        if not effective_dry_run and prev and prev.status == "published":
            results.append(prev)
            continue

        if ch == ChannelName.DISCORD.value:
            res = publish_discord(
                record,
                ctx_obj.config,
                dry_run=effective_dry_run,
                stage_via_bot_cli=stage_discord_bot,
                stage_social_kit=stage_social_kit,
            )
        elif ch == ChannelName.INSTAGRAM.value:
            res = publish_instagram(
                record,
                ctx_obj.config,
                dry_run=effective_dry_run,
                use_meta_api=use_meta_api,
                public_image_url=public_image_url,
            )
        elif ch == ChannelName.EMAIL.value:
            res = publish_gmail(
                record,
                ctx_obj.config,
                dry_run=effective_dry_run,
                send_live=send_email,
            )
        elif ch == ChannelName.WEBSITE.value:
            res = publish_directus(
                record,
                ctx_obj.config,
                dry_run=effective_dry_run,
                publish_live=publish_website,
            )
        elif ch == ChannelName.CALENDAR.value:
            res = publish_calendar(
                record,
                ctx_obj.config,
                dry_run=effective_dry_run,
            )
        else:
            continue

        results.append(res)
        if not effective_dry_run:
            record = ctx_obj.store.record_channel_result(announcement_id, res)

    if ctx_obj.json_output:
        _emit_json(
            {
                "announcement_id": announcement_id,
                "dry_run": effective_dry_run,
                "results": [r.model_dump(mode="json") for r in results],
            }
        )
        return

    mode_label = "DRY-RUN" if effective_dry_run else "EXECUTED"
    click.echo(f"Fan-out ({mode_label}) for {announcement_id}:")
    for r in results:
        extra = f" -> {r.external_url}" if r.external_url else ""
        click.echo(f"  - [{r.channel.value:9}] {r.status.upper():12} | {r.detail}{extra}")


if __name__ == "__main__":
    main()
