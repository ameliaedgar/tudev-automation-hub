"""Tests for branded TUDev Pillow PNG flyer generation."""

from __future__ import annotations

from pathlib import Path

from PIL import Image

from tudev_announce.config import AnnounceConfig
from tudev_announce.graphics import generate_event_graphics
from tudev_announce.models import AnnouncementEvent, EventType


def test_generate_event_graphics_dimensions(tmp_path: Path):
    cfg = AnnounceConfig()
    ev = AnnouncementEvent(
        event_type=EventType.WORKSHOP,
        title="Spring 2027 Kickoff & Build Your First API Workshop",
        subtitle="Build and deploy a live REST API in 60 minutes.",
        description="Hands-on Spring 2027 kickoff session open to all majors.",
        date="2027-01-20",
        start_time="5:00 PM",
        end_time="6:30 PM",
        location="SERC 306 (1925 N. 12th St.)",
        speaker="Alex Rivera",
        highlights=["Spring 2027 roadmap", "Hands-on REST API build", "Q&A and demos"],
    )

    outputs = generate_event_graphics(ev, cfg, tmp_path)

    with Image.open(outputs.square_path) as sq:
        assert sq.size == (1080, 1080)
        assert sq.mode == "RGB"

    with Image.open(outputs.story_path) as st:
        assert st.size == (1080, 1920)
        assert st.mode == "RGB"

    with Image.open(outputs.banner_path) as bn:
        assert bn.size == (1200, 630)
        assert bn.mode == "RGB"
