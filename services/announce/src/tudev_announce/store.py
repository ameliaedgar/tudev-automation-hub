"""Atomic JSON draft & approval audit store for TUDev announcements."""

from __future__ import annotations

import json
import os
import secrets
from pathlib import Path

from tudev_announce.config import repo_root
from tudev_announce.models import (
    AnnouncementEvent,
    AnnouncementRecord,
    ApprovalStatus,
    ChannelBundle,
    ChannelPublishResult,
    utc_now_iso,
)


def default_store_path() -> Path:
    env = os.environ.get("TUDEV_ANNOUNCE_STORE")
    if env:
        return Path(env)
    return repo_root() / "data" / "announcements.json"


class AnnouncementStore:
    """File-backed atomic JSON store enforcing strict Draft-and-Approve state transitions."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or default_store_path()

    def _read_all(self) -> dict[str, dict]:
        if not self.path.exists():
            return {}
        raw = self.path.read_text(encoding="utf-8").strip()
        if not raw:
            return {}
        data = json.loads(raw)
        if not isinstance(data, dict):
            return {}
        return data

    def _write_all(self, data: dict[str, dict]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        os.replace(tmp, self.path)

    def create(
        self,
        event: AnnouncementEvent,
        bundle: ChannelBundle,
        output_dir: Path,
        announcement_id: str | None = None,
    ) -> AnnouncementRecord:
        records = self._read_all()
        ann_id = announcement_id or f"ann-{secrets.token_hex(4)}"
        record = AnnouncementRecord(
            announcement_id=ann_id,
            status=ApprovalStatus.DRAFT,
            event=event,
            bundle=bundle,
            output_dir=str(output_dir),
        )
        records[ann_id] = record.model_dump(mode="json")
        self._write_all(records)
        return record

    def get(self, announcement_id: str) -> AnnouncementRecord | None:
        records = self._read_all()
        raw = records.get(announcement_id)
        if not raw:
            return None
        return AnnouncementRecord.model_validate(raw)

    def list_all(self, status: ApprovalStatus | None = None) -> list[AnnouncementRecord]:
        records = self._read_all()
        items = [AnnouncementRecord.model_validate(v) for v in records.values()]
        if status is not None:
            items = [i for i in items if i.status == status]
        items.sort(key=lambda r: r.created_at, reverse=True)
        return items

    def approve(self, announcement_id: str, approved_by: str) -> AnnouncementRecord:
        records = self._read_all()
        raw = records.get(announcement_id)
        if not raw:
            raise KeyError(f"Announcement '{announcement_id}' not found.")
        record = AnnouncementRecord.model_validate(raw)
        if record.status == ApprovalStatus.REJECTED:
            raise ValueError(f"Announcement '{announcement_id}' was rejected and cannot be approved.")
        if record.status == ApprovalStatus.PUBLISHED:
            return record
        record.status = ApprovalStatus.APPROVED
        record.approved_by = approved_by.strip() or "President"
        record.approved_at = utc_now_iso()
        record.updated_at = utc_now_iso()
        records[announcement_id] = record.model_dump(mode="json")
        self._write_all(records)
        return record

    def reject(self, announcement_id: str, reason: str = "") -> AnnouncementRecord:
        records = self._read_all()
        raw = records.get(announcement_id)
        if not raw:
            raise KeyError(f"Announcement '{announcement_id}' not found.")
        record = AnnouncementRecord.model_validate(raw)
        record.status = ApprovalStatus.REJECTED
        record.rejection_reason = reason.strip() or "Rejected during review"
        record.updated_at = utc_now_iso()
        records[announcement_id] = record.model_dump(mode="json")
        self._write_all(records)
        return record

    def record_channel_result(
        self,
        announcement_id: str,
        result: ChannelPublishResult,
    ) -> AnnouncementRecord:
        records = self._read_all()
        raw = records.get(announcement_id)
        if not raw:
            raise KeyError(f"Announcement '{announcement_id}' not found.")
        record = AnnouncementRecord.model_validate(raw)
        record.channel_results[result.channel.value] = result
        record.updated_at = utc_now_iso()

        statuses = {r.status for r in record.channel_results.values()}
        if "published" in statuses:
            if statuses.issubset({"published", "staged_draft", "skipped"}):
                record.status = ApprovalStatus.PUBLISHED
            else:
                record.status = ApprovalStatus.PARTIAL

        records[announcement_id] = record.model_dump(mode="json")
        self._write_all(records)
        return record
