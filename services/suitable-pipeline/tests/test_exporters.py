"""Tests for Suitable CSV writers, template matching, reports, and state ledger."""

from __future__ import annotations

import csv
import datetime as dt
import json
from pathlib import Path

from tudev_suitable.config import OutputConfig, PipelineConfig
from tudev_suitable.exporters import (
    EXPORT_9COL_HEADERS,
    IMPORT_5COL_HEADERS,
    load_exported_state,
    save_exported_state,
    write_reports,
    write_suitable_csv,
)
from tudev_suitable.pipeline import run_pipeline


def _sample_result():
    headers = ["Timestamp", "Email Address", "First Name", "Last Name"]
    rows = [
        {
            "Timestamp": "2026-12-10 14:00",
            "Email Address": "tuk12345@temple.edu",
            "First Name": "Alan",
            "Last Name": "Turing",
        },
        {
            "Timestamp": "2026-12-10 14:05",
            "Email Address": "bad@gmail.com",
            "First Name": "Bad",
            "Last Name": "Domain",
        },
    ]
    return run_pipeline(headers, rows, [], PipelineConfig(), run_date=dt.date(2026, 12, 10))


def test_write_suitable_csv_import_5col(tmp_path: Path) -> None:
    cfg = PipelineConfig(output=OutputConfig(schema="import"))
    result = _sample_result()
    out = write_suitable_csv(result, tmp_path / "import.csv", cfg)

    with out.open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.reader(fh))
    assert rows[0] == IMPORT_5COL_HEADERS
    assert rows[1] == ["tuk12345@temple.edu", "MEMBER", "MEMBER", "Member", ""]


def test_write_suitable_csv_export_9col(tmp_path: Path) -> None:
    cfg = PipelineConfig(output=OutputConfig(schema="export"))
    result = _sample_result()
    out = write_suitable_csv(result, tmp_path / "export.csv", cfg)

    with out.open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.reader(fh))
    assert rows[0] == EXPORT_9COL_HEADERS
    assert rows[1] == [
        "tuk12345@temple.edu",
        "MEMBER",
        "MEMBER",
        "Member",
        "",
        "Alan",
        "Turing",
        "",
        "12/10/2026",
    ]


def test_write_suitable_csv_custom_template(tmp_path: Path) -> None:
    tpl = tmp_path / "suitable_template.csv"
    tpl.write_text(
        "Username,Student Org Access Role,Student Org Member Role,Member Title,Access Update\n",
        encoding="utf-8",
    )
    cfg = PipelineConfig(output=OutputConfig(schema="template", template_path=str(tpl)))
    result = _sample_result()
    out = write_suitable_csv(result, tmp_path / "from_template.csv", cfg)

    with out.open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.reader(fh))
    assert rows[0] == [
        "Username",
        "Student Org Access Role",
        "Student Org Member Role",
        "Member Title",
        "Access Update",
    ]
    assert rows[1][0] == "tuk12345@temple.edu"


def test_write_reports_and_state_ledger(tmp_path: Path) -> None:
    result = _sample_result()
    md_path, json_path = write_reports(
        result,
        md_path=tmp_path / "report.md",
        json_path=tmp_path / "report.json",
        csv_filename="TUDev_Suitable_Import_2026-12-10.csv",
    )
    md_text = md_path.read_text(encoding="utf-8")
    assert "# TU Dev Suitable Member Import Report — 2026-12-10" in md_text
    assert "`tuk12345@temple.edu`" in md_text
    assert "`NON_TEMPLE_EMAIL`" in md_text
    assert "Suitable Upload Checklist" in md_text

    assert json_path is not None
    parsed = json.loads(json_path.read_text(encoding="utf-8"))
    assert parsed["summary"]["new_members_ready"] == 1
    assert parsed["summary"]["rejected_rows"] == 1

    # State ledger save + prune test
    state_file = tmp_path / "state.json"
    save_exported_state(state_file, ["tuk12345@temple.edu", "tul99999@temple.edu"], "2026-12-10")
    assert load_exported_state(state_file) == {"tuk12345@temple.edu", "tul99999@temple.edu"}

    # Once tuk12345 appears in a fresh Suitable roster export, it gets pruned from ledger
    save_exported_state(
        state_file,
        ["tum88888@temple.edu"],
        "2026-12-17",
        existing_roster_usernames={"tuk12345@temple.edu"},
    )
    assert load_exported_state(state_file) == {"tul99999@temple.edu", "tum88888@temple.edu"}
