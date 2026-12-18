"""Directus CMS adapter for tudev.org (https://cms.example.org/items/events).

Matches the live schema consumed by `tudev/TudevOfficialWebsite`:
  - GET /items/events?fields=*&filter[status][_eq]=published
  - Fields: title, start_time, end_time, location, description, image (Directus file UUID), status
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import httpx

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import AnnouncementRecord, ChannelName, ChannelPublishResult


def publish_directus(
    record: AnnouncementRecord,
    config: AnnounceConfig,
    *,
    dry_run: bool = True,
    publish_live: bool = False,
    http_client: httpx.Client | None = None,
) -> ChannelPublishResult:
    """Upload flyer image (if present) and create event item in Directus CMS (`cms.example.org`)."""
    out_dir = Path(record.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    payload = dict(record.bundle.website.payload)
    payload["status"] = "published" if publish_live else "draft"

    payload_path = out_dir / "directus_event_payload.json"
    payload_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    base_url = record.bundle.website.cms_url.rstrip("/")
    collection = record.bundle.website.collection

    if dry_run:
        return ChannelPublishResult(
            channel=ChannelName.WEBSITE,
            status="dry_run",
            detail=(
                f"Dry-run: wrote Directus payload (status='{payload['status']}') to {payload_path}. "
                f"Endpoint: POST {base_url}/items/{collection}"
            ),
        )

    token = os.environ.get("DIRECTUS_API_TOKEN", "").strip()
    if not token:
        return ChannelPublishResult(
            channel=ChannelName.WEBSITE,
            status="skipped",
            detail=(
                f"DIRECTUS_API_TOKEN not set; saved ready-to-import Directus payload to {payload_path} "
                f"for {base_url}/admin/content/{collection}."
            ),
        )

    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
    }

    owns_client = http_client is None
    client = http_client or httpx.Client(timeout=25.0)
    try:
        # 1. Optional banner image upload to Directus /files
        image_path_str = record.bundle.website.image_path or record.bundle.instagram.banner_png_path
        if image_path_str and Path(image_path_str).exists():
            img_path = Path(image_path_str)
            with img_path.open("rb") as fh:
                upload_resp = client.post(
                    f"{base_url}/files",
                    headers=headers,
                    data={"title": f"{record.event.title} Flyer"},
                    files={"file": (img_path.name, fh.read(), "image/png")},
                )
            if upload_resp.status_code >= 400:
                return ChannelPublishResult(
                    channel=ChannelName.WEBSITE,
                    status="error",
                    detail=f"Directus image upload HTTP {upload_resp.status_code}: {upload_resp.text[:250]}",
                )
            file_id = (upload_resp.json().get("data") or {}).get("id")
            if file_id:
                payload["image"] = file_id

        # 2. Create item in /items/events
        create_resp = client.post(
            f"{base_url}/items/{collection}",
            headers={**headers, "Content-Type": "application/json"},
            json=payload,
        )
        if create_resp.status_code >= 400:
            return ChannelPublishResult(
                channel=ChannelName.WEBSITE,
                status="error",
                detail=f"Directus item create HTTP {create_resp.status_code}: {create_resp.text[:250]}",
            )
        item_data: dict[str, Any] = create_resp.json().get("data") or {}
        item_id = str(item_data.get("id", ""))
        item_url = (
            f"{config.club.website_url.rstrip('/')}/events/{item_id}"
            if publish_live and item_id
            else f"{base_url}/admin/content/{collection}/{item_id}"
            if item_id
            else base_url
        )

        return ChannelPublishResult(
            channel=ChannelName.WEBSITE,
            status="published" if publish_live else "staged_draft",
            detail=f"Created Directus {collection} item (status='{payload['status']}') at {base_url}.",
            external_id=item_id or None,
            external_url=item_url,
        )
    finally:
        if owns_client:
            client.close()
