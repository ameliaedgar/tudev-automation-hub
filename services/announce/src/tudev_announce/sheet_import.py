"""Import single-source-of-truth events from the TUDev Master Schedule Sheet."""

from __future__ import annotations

import json
import subprocess
from typing import Any

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import AnnouncementEvent, EventType, resolve_public_speaker

SHEET_TYPE_MAP: dict[str, EventType] = {
    "workshop": EventType.WORKSHOP,
    "club collab": EventType.COLLAB,
    "collab": EventType.COLLAB,
    "partner event": EventType.PARTNER_EVENT,
    "partner": EventType.PARTNER_EVENT,
    "special event": EventType.GENERAL,
}


def row_to_event(headers: list[str], row: list[str]) -> AnnouncementEvent:
    """Convert one `Events_25Live` spreadsheet row into an AnnouncementEvent."""
    record: dict[str, str] = {}
    for idx, header in enumerate(headers):
        record[header.strip()] = row[idx].strip() if idx < len(row) else ""

    event_id = record.get("Event ID") or None
    raw_title = record.get("Event Title", "").replace("[Tentative Slot]", "").replace("[Placeholder]", "").strip()
    raw_type = record.get("Type", "Workshop").strip().lower()
    event_type = SHEET_TYPE_MAP.get(raw_type, EventType.WORKSHOP)

    confirmed_room = record.get("Confirmed Room", "")
    preferred_room = record.get("Preferred Room", "")
    location = confirmed_room or preferred_room or "SERC Classroom/Lab"

    lead = resolve_public_speaker(record.get("Lead Presenter", ""))
    notes = record.get("Notes", "") or None

    description = (
        notes
        if notes and len(notes) >= 24
        else (
            f"Join TUDev for {raw_title}. Open to all Temple students across majors and experience levels. "
            f"Bring your laptop and questions."
        )
    )

    partner_org = "Partner Club (TBD)" if event_type == EventType.COLLAB else None

    return AnnouncementEvent(
        event_id=event_id,
        event_type=event_type,
        title=raw_title or "TUDev Upcoming Event",
        description=description,
        date=record.get("Event Date") or None,
        start_time=record.get("Start Time (ET)") or None,
        end_time=record.get("End Time (ET)") or None,
        location=location,
        speaker=lead,
        partner_org=partner_org,
        food_or_notes=notes if notes and notes != description else None,
    )


def fetch_events_from_master_sheet(
    config: AnnounceConfig,
    event_id: str | None = None,
) -> list[AnnouncementEvent]:
    """Read `Events_25Live` from the TUDev Master Schedule Sheet via `gsheets` CLI."""
    sheet_range = f"{config.sheets.events_tab}!A1:V50"
    cmd = [
        "gsheets",
        "readonly",
        "read",
        config.sheets.master_sheet_id,
        sheet_range,
        "--json",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"gsheets read failed: {proc.stderr.strip() or proc.stdout.strip()}")

    payload: Any = json.loads(proc.stdout)
    rows: list[list[str]] = payload.get("values", []) if isinstance(payload, dict) else payload
    if len(rows) < 2:
        return []

    headers = [str(c) for c in rows[0]]
    events: list[AnnouncementEvent] = []
    for raw_row in rows[1:]:
        if not raw_row or not str(raw_row[0]).strip():
            continue
        ev = row_to_event(headers, [str(c) for c in raw_row])
        if event_id is None or (ev.event_id and ev.event_id.lower() == event_id.strip().lower()):
            events.append(ev)
    return events
