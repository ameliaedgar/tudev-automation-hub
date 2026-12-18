"""Tests for core deduplication and delta-generation pipeline."""

from __future__ import annotations

import datetime as dt

from tudev_suitable.config import PipelineConfig, ValidationConfig
from tudev_suitable.models import RosterMember
from tudev_suitable.pipeline import run_pipeline


def _sample_roster() -> list[RosterMember]:
    return [
        RosterMember(
            username="tus11111@temple.edu",
            access_role="Manager",
            member_role="Point Of Contact",
            member_title="President",
            first_name="Existing",
            last_name="Leader",
            date_added="05/05/2026",
        ),
        RosterMember(
            username="tup22222@temple.edu",
            access_role="Member",
            member_role="Member",
            member_title="Member",
            first_name="Riley",
            last_name="Test",
            contact_email="riley.alt@temple.edu",
            date_added="07/29/2025",
        ),
    ]


def test_pipeline_dedup_validation_and_intra_form_merge() -> None:
    headers = ["Timestamp", "Temple Email", "First Name", "Last Name"]
    rows = [
        # Row 2: Already on roster (case-insensitive)
        {
            "Timestamp": "2026-12-01 10:00",
            "Temple Email": "TUS11111@TEMPLE.EDU",
            "First Name": "Existing",
            "Last Name": "Leader",
        },
        # Row 3: Already on roster via Contact Email
        {
            "Timestamp": "2026-12-01 10:05",
            "Temple Email": "riley.alt@temple.edu",
            "First Name": "Riley",
            "Last Name": "Test",
        },
        # Row 4: Already in prior batch ledger
        {
            "Timestamp": "2026-12-01 10:10",
            "Temple Email": "tul33333@temple.edu",
            "First Name": "Prior",
            "Last Name": "Batch",
        },
        # Row 5: New member (first submission with name)
        {
            "Timestamp": "2026-12-01 10:15",
            "Temple Email": "tuq44444",  # bare AccessNet -> auto-expanded!
            "First Name": "Maya",
            "Last Name": "Lin",
        },
        # Row 6: Duplicate intra-form submission (later, missing last name -> should preserve 'Lin')
        {
            "Timestamp": "2026-12-02 12:00",
            "Temple Email": "tuq44444@temple.edu",
            "First Name": "Maya",
            "Last Name": "",
        },
        # Row 7: Non-Temple email -> rejected
        {
            "Timestamp": "2026-12-02 12:05",
            "Temple Email": "someone@gmail.com",
            "First Name": "Non",
            "Last Name": "Temple",
        },
        # Row 8: Suspected Temple alias -> included with warning
        {
            "Timestamp": "2026-12-02 12:10",
            "Temple Email": "sam.taylor@temple.edu",
            "First Name": "Sam",
            "Last Name": "Taylor",
        },
        # Row 9: Blank trailing row -> ignored
        {
            "Timestamp": "",
            "Temple Email": "",
            "First Name": "",
            "Last Name": "",
        },
    ]

    result = run_pipeline(
        form_headers=headers,
        form_rows=rows,
        existing_roster=_sample_roster(),
        config=PipelineConfig(),
        previously_exported={"tul33333@temple.edu"},
        run_date=dt.date(2026, 12, 10),
    )

    assert [m.username for m in result.new_members] == [
        "tuq44444@temple.edu",
        "sam.taylor@temple.edu",
    ]
    # Intra-form merge preserved Maya's Last Name from row 5 when taking latest row 6
    maya = result.new_members[0]
    assert (maya.first_name, maya.last_name) == ("Maya", "Lin")
    assert maya.date_added == "12/10/2026"
    assert maya.warnings == []

    assert len(result.skipped_roster_duplicates) == 2
    assert len(result.skipped_state_duplicates) == 1
    assert len(result.skipped_form_duplicates) == 1
    assert len(result.rejected) == 1
    assert result.rejected[0].code == "NON_TEMPLE_EMAIL"
    assert len(result.warnings) == 1
    assert result.warnings[0].code == "POSSIBLE_TEMPLE_ALIAS"
    assert len(result.infos) == 1
    assert result.infos[0].code == "NORMALIZED_BARE_ACCESSNET"


def test_pipeline_earliest_duplicate_strategy() -> None:
    headers = ["Email", "First Name", "Last Name"]
    rows = [
        {"Email": "tun55555@temple.edu", "First Name": "FirstEntry", "Last Name": ""},
        {"Email": "tun55555@temple.edu", "First Name": "SecondEntry", "Last Name": "Filled"},
    ]
    cfg = PipelineConfig(validation=ValidationConfig(duplicate_strategy="earliest"))
    result = run_pipeline(headers, rows, [], cfg, run_date=dt.date(2026, 12, 10))
    assert len(result.new_members) == 1
    assert result.new_members[0].first_name == "FirstEntry"
    assert result.new_members[0].last_name == "Filled"
    assert result.new_members[0].source_row == 2
    assert len(result.skipped_form_duplicates) == 1
    assert result.skipped_form_duplicates[0].source_row == 3
