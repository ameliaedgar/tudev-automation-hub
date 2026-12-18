"""Instagram (@tu.dev) ready-to-post kit exporter + optional Meta Graph API publisher."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import httpx

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import AnnouncementRecord, ChannelName, ChannelPublishResult


def publish_instagram(
    record: AnnouncementRecord,
    config: AnnounceConfig,
    *,
    dry_run: bool = True,
    use_meta_api: bool = False,
    public_image_url: str | None = None,
    http_client: httpx.Client | None = None,
) -> ChannelPublishResult:
    """Export ready-to-post Instagram kit (PNGs + caption) and optionally publish via Meta Graph API."""
    out_dir = Path(record.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    ig = record.bundle.instagram

    caption_path = out_dir / "instagram_caption.txt"
    caption_path.write_text(ig.full_caption + "\n", encoding="utf-8")

    kit_manifest = {
        "handle": ig.handle,
        "instagram_url": config.club.instagram_url,
        "caption_file": str(caption_path),
        "square_flyer_1080x1080": ig.square_png_path,
        "story_flyer_1080x1920": ig.story_png_path,
        "banner_1200x630": ig.banner_png_path,
        "hashtags": ig.hashtags,
    }
    manifest_path = out_dir / "instagram_kit.json"
    manifest_path.write_text(json.dumps(kit_manifest, indent=2) + "\n", encoding="utf-8")

    if dry_run or not use_meta_api:
        return ChannelPublishResult(
            channel=ChannelName.INSTAGRAM,
            status="dry_run" if dry_run else "staged_draft",
            detail=(
                f"Ready-to-post kit exported for {ig.handle}: "
                f"{caption_path.name} + Square/Story PNGs in {out_dir}"
            ),
            external_url=config.club.instagram_url,
        )

    access_token = os.environ.get("META_IG_ACCESS_TOKEN", "").strip()
    ig_user_id = os.environ.get("META_IG_USER_ID", "").strip()
    img_url = public_image_url or record.event.image_url

    if not access_token or not ig_user_id:
        return ChannelPublishResult(
            channel=ChannelName.INSTAGRAM,
            status="staged_draft",
            detail=(
                f"Meta Graph API credentials not configured (META_IG_ACCESS_TOKEN / META_IG_USER_ID). "
                f"Ready-to-post kit exported to {out_dir}."
            ),
            external_url=config.club.instagram_url,
        )

    if not img_url:
        return ChannelPublishResult(
            channel=ChannelName.INSTAGRAM,
            status="error",
            detail="Meta Graph API requires a publicly reachable HTTPS image_url (pass --public-image-url or upload to Directus first).",
        )

    owns_client = http_client is None
    client = http_client or httpx.Client(timeout=25.0)
    try:
        container_resp = client.post(
            f"https://graph.facebook.com/v21.0/{ig_user_id}/media",
            data={
                "image_url": img_url,
                "caption": ig.full_caption,
                "access_token": access_token,
            },
        )
        if container_resp.status_code >= 400:
            return ChannelPublishResult(
                channel=ChannelName.INSTAGRAM,
                status="error",
                detail=f"Meta media container error HTTP {container_resp.status_code}: {container_resp.text[:250]}",
            )
        creation_id = container_resp.json().get("id")
        pub_resp = client.post(
            f"https://graph.facebook.com/v21.0/{ig_user_id}/media_publish",
            data={
                "creation_id": creation_id,
                "access_token": access_token,
            },
        )
        if pub_resp.status_code >= 400:
            return ChannelPublishResult(
                channel=ChannelName.INSTAGRAM,
                status="error",
                detail=f"Meta media_publish error HTTP {pub_resp.status_code}: {pub_resp.text[:250]}",
            )
        media_id: Any = pub_resp.json().get("id")
        return ChannelPublishResult(
            channel=ChannelName.INSTAGRAM,
            status="published",
            detail=f"Published to Instagram {ig.handle} via Meta Graph API.",
            external_id=str(media_id) if media_id else None,
            external_url=config.club.instagram_url,
        )
    finally:
        if owns_client:
            client.close()
