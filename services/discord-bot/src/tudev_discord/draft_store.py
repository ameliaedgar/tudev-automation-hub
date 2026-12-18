"""JSON-backed draft queue enforcing the President draft-and-approve workflow."""

from __future__ import annotations

import json
import os
import secrets
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any

from tudev_discord.models import (
    DiscordMessagePayload,
    DraftItem,
    DraftKind,
    DraftStatus,
    EventAnnouncement,
    utc_now_iso,
)


def default_drafts_path() -> Path:
    """Resolve the default path to the local JSON draft store."""
    return Path(os.getenv("TUDEV_DRAFTS_FILE", "data/drafts.json"))


class DraftStore:
    """Persistent store of staged announcements and replies with audit history."""

    def __init__(self, path: str | Path | None = None) -> None:
        self.path = Path(path) if path is not None else default_drafts_path()

    def _load_all(self) -> dict[str, DraftItem]:
        if not self.path.exists():
            return {}
        raw = json.loads(self.path.read_text(encoding="utf-8"))
        return {
            draft_id: DraftItem.model_validate(item)
            for draft_id, item in raw.items()
        }

    def _save_all(self, drafts: dict[str, DraftItem]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        serialized = {
            draft_id: item.model_dump(mode="json")
            for draft_id, item in drafts.items()
        }
        with NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=self.path.parent,
            prefix=".drafts_",
            suffix=".tmp",
            delete=False,
        ) as tmp:
            json.dump(serialized, tmp, indent=2, ensure_ascii=False)
            tmp.write("\n")
            tmp_path = Path(tmp.name)
        tmp_path.replace(self.path)

    def create_draft(
        self,
        *,
        kind: DraftKind,
        target_channel_id: str,
        target_channel_label: str,
        payload: DiscordMessagePayload,
        source_event: EventAnnouncement | None = None,
        source_message_id: str | None = None,
        source_author: str | None = None,
        source_excerpt: str | None = None,
        analysis: Any = None,
    ) -> DraftItem:
        """Stage a new draft in PENDING status."""
        drafts = self._load_all()
        prefix = "ann" if kind == DraftKind.ANNOUNCEMENT else "rep"
        draft_id = f"{prefix}_{secrets.token_hex(4)}"
        while draft_id in drafts:
            draft_id = f"{prefix}_{secrets.token_hex(4)}"

        item = DraftItem(
            draft_id=draft_id,
            kind=kind,
            status=DraftStatus.PENDING,
            target_channel_id=target_channel_id,
            target_channel_label=target_channel_label,
            payload=payload,
            source_event=source_event,
            source_message_id=source_message_id,
            source_author=source_author,
            source_excerpt=source_excerpt,
            analysis=analysis,
        )
        drafts[draft_id] = item
        self._save_all(drafts)
        return item

    def get(self, draft_id: str) -> DraftItem:
        """Retrieve a single draft by ID or raise KeyError."""
        drafts = self._load_all()
        if draft_id not in drafts:
            raise KeyError(f"Draft '{draft_id}' not found.")
        return drafts[draft_id]

    def list_drafts(
        self,
        *,
        status: DraftStatus | None = None,
        kind: DraftKind | None = None,
    ) -> list[DraftItem]:
        """List drafts sorted newest-first, optionally filtered by status and kind."""
        items = list(self._load_all().values())
        if status is not None:
            items = [d for d in items if d.status == status]
        if kind is not None:
            items = [d for d in items if d.kind == kind]
        items.sort(key=lambda d: d.created_at, reverse=True)
        return items

    def get_recent_sent_replies(self, limit: int = 6) -> list[str]:
        """Return text of the President's most recently approved/sent Discord replies for voice calibration."""
        if limit <= 0:
            return []
        sent_replies = self.list_drafts(status=DraftStatus.SENT, kind=DraftKind.REPLY)
        sent_replies.sort(key=lambda d: d.sent_at or d.updated_at, reverse=True)
        samples: list[str] = []
        seen: set[str] = set()
        for item in sent_replies:
            text = (item.payload.content or "").strip()
            if text and text not in seen:
                seen.add(text)
                samples.append(text[:400])
                if len(samples) >= limit:
                    break
        return samples

    def update_payload(
        self,
        draft_id: str,
        payload: DiscordMessagePayload,
        *,
        target_channel_id: str | None = None,
        target_channel_label: str | None = None,
        selected_option_index: int | None = None,
    ) -> DraftItem:
        """Update a pending/approved draft's content before sending."""
        drafts = self._load_all()
        if draft_id not in drafts:
            raise KeyError(f"Draft '{draft_id}' not found.")
        item = drafts[draft_id]
        if item.status in {DraftStatus.SENT, DraftStatus.REJECTED}:
            raise ValueError(
                f"Cannot edit draft '{draft_id}' because its status is '{item.status.value}'."
            )
        item.payload = payload
        if target_channel_id is not None:
            item.target_channel_id = target_channel_id
        if target_channel_label is not None:
            item.target_channel_label = target_channel_label
        item.selected_option_index = selected_option_index
        item.status = DraftStatus.PENDING
        item.updated_at = utc_now_iso()
        drafts[draft_id] = item
        self._save_all(drafts)
        return item

    def select_reply_option(self, draft_id: str, option_index: int) -> DraftItem:
        """Load one of the AI-recommended reply options into the draft's active payload."""
        draft = self.get(draft_id)
        if not draft.analysis or not draft.analysis.recommended_replies:
            raise ValueError(f"Draft '{draft_id}' has no AI-recommended reply options.")
        if option_index < 0 or option_index >= len(draft.analysis.recommended_replies):
            raise IndexError(f"Reply option index {option_index} out of range.")
        chosen = draft.analysis.recommended_replies[option_index]
        payload = draft.payload.model_copy(deep=True)
        payload.content = chosen.text
        return self.update_payload(
            draft_id,
            payload,
            selected_option_index=option_index,
        )

    def mark_sent(
        self,
        draft_id: str,
        *,
        sent_message_id: str,
        sent_jump_url: str | None,
        approved_by: str,
    ) -> DraftItem:
        """Mark a draft as sent and record audit metadata."""
        drafts = self._load_all()
        if draft_id not in drafts:
            raise KeyError(f"Draft '{draft_id}' not found.")
        item = drafts[draft_id]
        if item.status == DraftStatus.SENT:
            raise ValueError(f"Draft '{draft_id}' was already sent.")
        if item.status == DraftStatus.REJECTED:
            raise ValueError(f"Draft '{draft_id}' was rejected and cannot be sent.")
        now = utc_now_iso()
        item.status = DraftStatus.SENT
        item.approved_by = approved_by
        item.sent_at = now
        item.updated_at = now
        item.sent_message_id = sent_message_id
        item.sent_jump_url = sent_jump_url
        drafts[draft_id] = item
        self._save_all(drafts)
        return item

    def mark_rejected(
        self,
        draft_id: str,
        *,
        reason: str = "Dismissed by President",
        rejected_by: str = "president",
    ) -> DraftItem:
        """Mark a pending draft as rejected so it can never be sent."""
        drafts = self._load_all()
        if draft_id not in drafts:
            raise KeyError(f"Draft '{draft_id}' not found.")
        item = drafts[draft_id]
        if item.status == DraftStatus.SENT:
            raise ValueError(f"Draft '{draft_id}' was already sent and cannot be rejected.")
        item.status = DraftStatus.REJECTED
        item.rejection_reason = reason
        item.approved_by = rejected_by
        item.updated_at = utc_now_iso()
        drafts[draft_id] = item
        self._save_all(drafts)
        return item
