"""Tests for atomic JSON announcement store and approval transitions."""

from __future__ import annotations

from pathlib import Path

import pytest

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import (
    AnnouncementEvent,
    ApprovalStatus,
    ChannelName,
    ChannelPublishResult,
)
from tudev_announce.store import AnnouncementStore
from tudev_announce.templates import render_all_channels


def test_store_lifecycle_draft_approve_publish(tmp_path: Path):
    store = AnnouncementStore(tmp_path / "announcements.json")
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(title="Test Workshop", description="Testing lifecycle.")
    bundle = render_all_channels(ev, cfg)

    rec = store.create(ev, bundle, tmp_path / "bundle1", announcement_id="ann-test1")
    assert rec.status == ApprovalStatus.DRAFT

    approved = store.approve("ann-test1", "Alex Rivera")
    assert approved.status == ApprovalStatus.APPROVED
    assert approved.approved_by == "Alex Rivera"

    updated = store.record_channel_result(
        "ann-test1",
        ChannelPublishResult(
            channel=ChannelName.DISCORD,
            status="published",
            detail="Posted",
            external_id="12345",
        ),
    )
    assert updated.status == ApprovalStatus.PUBLISHED
    assert updated.channel_results["discord"].external_id == "12345"


def test_rejected_draft_cannot_be_approved(tmp_path: Path):
    store = AnnouncementStore(tmp_path / "announcements.json")
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(title="Cancelled Event", description="Will be rejected.")
    bundle = render_all_channels(ev, cfg)
    store.create(ev, bundle, tmp_path / "bundle2", announcement_id="ann-rej")

    store.reject("ann-rej", "Moved to next week")
    with pytest.raises(ValueError, match="rejected"):
        store.approve("ann-rej", "Alex Rivera")
