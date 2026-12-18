"""Shared Club Google Calendar adapter (`tudev-ops@example.com`)."""

from __future__ import annotations

import re
import shutil
import subprocess

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import AnnouncementRecord, ChannelName, ChannelPublishResult


def publish_calendar(
    record: AnnouncementRecord,
    config: AnnounceConfig,
    *,
    dry_run: bool = True,
) -> ChannelPublishResult:
    """Create the approved event on the shared TUDev Google Calendar (invite-free by default)."""
    cal = record.bundle.calendar
    if not cal.start_iso or not cal.end_iso:
        return ChannelPublishResult(
            channel=ChannelName.CALENDAR,
            status="skipped",
            detail="Skipped calendar creation: event is missing date/start_time (e.g., recap or TBD slot).",
        )

    cmd = [
        "gcalendar",
        "mutate",
        "create",
        "--calendar",
        cal.calendar_id,
        "--summary",
        cal.summary,
        "--start",
        cal.start_iso,
        "--end",
        cal.end_iso,
        "--timezone",
        cal.timezone,
        "--description",
        cal.description,
        "--color",
        cal.color_id,
        "--send-updates",
        cal.send_updates,
    ]
    if cal.location:
        cmd.extend(["--location", cal.location])

    if dry_run:
        return ChannelPublishResult(
            channel=ChannelName.CALENDAR,
            status="dry_run",
            detail=(
                f"Dry-run: would create '{cal.summary}' on {cal.calendar_id} "
                f"({cal.start_iso} -> {cal.end_iso}, send_updates={cal.send_updates})."
            ),
        )

    if not shutil.which("gcalendar"):
        return ChannelPublishResult(
            channel=ChannelName.CALENDAR,
            status="skipped",
            detail="gcalendar CLI not found on PATH; calendar event payload saved in review bundle.",
        )

    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        return ChannelPublishResult(
            channel=ChannelName.CALENDAR,
            status="error",
            detail=f"gcalendar mutate create failed: {proc.stderr.strip() or proc.stdout.strip()}",
        )

    output = proc.stdout
    link_match = re.search(r"Link:\s*(\S+)", output)
    id_match = re.search(r"ID:\s*(\S+)", output)
    return ChannelPublishResult(
        channel=ChannelName.CALENDAR,
        status="published",
        detail=f"Created event '{cal.summary}' on {cal.calendar_id} (send_updates={cal.send_updates}).",
        external_id=id_match.group(1) if id_match else None,
        external_url=link_match.group(1) if link_match else None,
    )
