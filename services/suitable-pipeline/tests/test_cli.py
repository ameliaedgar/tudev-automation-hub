"""End-to-end CLI tests for tudev-suitable."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from tudev_suitable.cli import main


def test_cli_init_config_extracts_sheet_id(tmp_path: Path) -> None:
    cfg_path = tmp_path / "config.json"
    rc = main(
        [
            "init-config",
            "--out",
            str(cfg_path),
            "--form-sheet",
            "https://docs.google.com/spreadsheets/d/1AbC_DeFgHiJkLmNoPqRsTuVwXyZ/edit#gid=0",
        ]
    )
    assert rc == 0
    data = json.loads(cfg_path.read_text(encoding="utf-8"))
    assert data["google_sheets"]["form_sheet_id"] == "1AbC_DeFgHiJkLmNoPqRsTuVwXyZ"


def test_cli_run_local_end_to_end_and_state_persistence(tmp_path: Path, capsys) -> None:
    roster_csv = tmp_path / "roster.csv"
    roster_csv.write_text(
        "Username,Student Org Access Role,Student Org Member Role,Member Title,RESERVED,First Name,Last Name,Contact Email,Date Added\n"
        "tua00001@temple.edu,Manager,Point Of Contact,President,,Alex,Rivera,,05/05/2026\n",
        encoding="utf-8",
    )

    form_csv = tmp_path / "form.csv"
    form_csv.write_text(
        "Timestamp,Temple Email,First Name,Last Name\n"
        "2026-12-10 09:00,tua00001@temple.edu,Alex,Rivera\n"
        "2026-12-10 09:05,tub12345@temple.edu,Jordan,Patel\n"
        "2026-12-10 09:10,person@yahoo.com,Outside,User\n",
        encoding="utf-8",
    )

    out_dir = tmp_path / "out"
    state_file = tmp_path / "state.json"

    # First run
    rc1 = main(
        [
            "run",
            "--form-file",
            str(form_csv),
            "--roster-file",
            str(roster_csv),
            "--output-dir",
            str(out_dir),
            "--state-file",
            str(state_file),
            "--update-state",
            "--run-date",
            "2026-12-10",
            "--json-stdout",
        ]
    )
    assert rc1 == 0
    out1 = json.loads(capsys.readouterr().out)
    assert out1["summary"]["new_members_ready"] == 1
    assert out1["summary"]["already_in_roster"] == 1
    assert out1["summary"]["rejected_rows"] == 1
    assert (out_dir / "TUDev_Suitable_Import_2026-12-10.csv").exists()
    assert (out_dir / "TUDev_Suitable_Report_2026-12-10.md").exists()

    # Second run against same form + state -> 0 new members (skipped via prior batch ledger)
    rc2 = main(
        [
            "run",
            "--form-file",
            str(form_csv),
            "--roster-file",
            str(roster_csv),
            "--output-dir",
            str(out_dir),
            "--state-file",
            str(state_file),
            "--run-date",
            "2026-12-11",
            "--json-stdout",
        ]
    )
    assert rc2 == 0
    out2 = json.loads(capsys.readouterr().out)
    assert out2["summary"]["new_members_ready"] == 0
    assert out2["summary"]["already_in_prior_batch"] == 1


def test_cli_run_upload_calls_drive_adapter(tmp_path: Path) -> None:
    roster_csv = tmp_path / "roster.csv"
    roster_csv.write_text("Username\ntua00001@temple.edu\n", encoding="utf-8")

    form_csv = tmp_path / "form.csv"
    form_csv.write_text("Email,First Name,Last Name\ntuc54321@temple.edu,Devon,Brooks\n", encoding="utf-8")

    with patch("tudev_suitable.cli.upload_or_update_drive_file", return_value=("uploaded", "ok")) as mock_up:
        rc = main(
            [
                "run",
                "--form-file",
                str(form_csv),
                "--roster-file",
                str(roster_csv),
                "--output-dir",
                str(tmp_path / "out"),
                "--run-date",
                "2026-12-10",
                "--upload",
            ]
        )
    assert rc == 0
    assert mock_up.call_count == 2
