"""Tests for DraftStore persistence and double-send / rejection guards."""

from __future__ import annotations

from pathlib import Path

import pytest

from tudev_discord.draft_store import DraftStore
from tudev_discord.models import DiscordMessagePayload, DraftKind, DraftStatus


def test_draft_lifecycle_and_guards(tmp_path: Path) -> None:
    store = DraftStore(tmp_path / "drafts.json")

    draft = store.create_draft(
        kind=DraftKind.REPLY,
        target_channel_id="555555555555555555",
        target_channel_label="#general",
        payload=DiscordMessagePayload(content="Initial draft"),
        source_message_id="1001",
    )
    assert draft.status == DraftStatus.PENDING
    assert draft.draft_id.startswith("rep_")

    # Edit pending draft
    edited = store.update_payload(
        draft.draft_id,
        DiscordMessagePayload(content="Polished draft"),
    )
    assert edited.payload.content == "Polished draft"

    # Mark sent
    sent = store.mark_sent(
        draft.draft_id,
        sent_message_id="9009",
        sent_jump_url="https://discord.com/channels/1/555/9009",
        approved_by="President",
    )
    assert sent.status == DraftStatus.SENT
    assert sent.sent_message_id == "9009"

    # Guard: cannot double-send, edit, or reject a sent draft
    with pytest.raises(ValueError, match="already sent"):
        store.mark_sent(
            draft.draft_id,
            sent_message_id="9010",
            sent_jump_url=None,
            approved_by="President",
        )
    with pytest.raises(ValueError, match="Cannot edit"):
        store.update_payload(
            draft.draft_id, DiscordMessagePayload(content="Too late")
        )
    with pytest.raises(ValueError, match="already sent"):
        store.mark_rejected(draft.draft_id)


def test_rejected_draft_cannot_be_sent(tmp_path: Path) -> None:
    store = DraftStore(tmp_path / "drafts.json")
    draft = store.create_draft(
        kind=DraftKind.ANNOUNCEMENT,
        target_channel_id="333333333333333333",
        target_channel_label="#announcements",
        payload=DiscordMessagePayload(content="Test announcement"),
    )
    rejected = store.mark_rejected(draft.draft_id, reason="Postponed")
    assert rejected.status == DraftStatus.REJECTED
    assert rejected.rejection_reason == "Postponed"

    with pytest.raises(ValueError, match="rejected"):
        store.mark_sent(
            draft.draft_id,
            sent_message_id="1",
            sent_jump_url=None,
            approved_by="President",
        )
