"""End-to-end Click CLI tests enforcing Draft-and-Approve governance."""

from __future__ import annotations

import json
from pathlib import Path

from click.testing import CliRunner

from tudev_announce.cli import main


def test_cli_draft_approve_and_governance_gate(tmp_path: Path):
    runner = CliRunner()
    store_file = tmp_path / "store.json"
    out_dir = tmp_path / "out"
    event_file = tmp_path / "event.json"
    event_file.write_text(
        json.dumps(
            {
                "event_id": "EVT-01",
                "event_type": "workshop",
                "title": "CLI Test Workshop",
                "description": "End-to-end test of multi-channel drafting.",
                "date": "2027-01-20",
                "start_time": "5:00 PM",
                "end_time": "6:30 PM",
                "location": "SERC 306",
            }
        ),
        encoding="utf-8",
    )

    # 1. Draft
    res = runner.invoke(
        main,
        [
            "--store",
            str(store_file),
            "--json",
            "draft",
            "--from-json",
            str(event_file),
            "--output-dir",
            str(out_dir),
            "--no-graphics",
        ],
    )
    assert res.exit_code == 0, res.output
    data = json.loads(res.output)
    ann_id = data["announcement_id"]
    assert data["status"] == "draft"
    assert (Path(data["output_dir"]) / "REVIEW.md").exists()

    # 2. Publishing live before approval MUST be blocked
    blocked = runner.invoke(
        main,
        [
            "--store",
            str(store_file),
            "publish",
            ann_id,
            "--confirm-approved",
        ],
    )
    assert blocked.exit_code != 0
    assert "Governance gate blocked" in blocked.output

    # 3. Preview works cleanly
    prev = runner.invoke(main, ["--store", str(store_file), "preview", ann_id])
    assert prev.exit_code == 0
    assert "CLI Test Workshop" in prev.output

    # 4. Approve
    appr = runner.invoke(
        main,
        ["--store", str(store_file), "approve", ann_id, "--by", "Alex Rivera"],
    )
    assert appr.exit_code == 0
    assert "Approved" in appr.output

    # 5. Dry-run publish succeeds across all 5 channels
    dry = runner.invoke(
        main,
        ["--store", str(store_file), "--json", "publish", ann_id, "--dry-run"],
    )
    assert dry.exit_code == 0, dry.output
    dry_data = json.loads(dry.output)
    assert dry_data["dry_run"] is True
    assert len(dry_data["results"]) == 5
    assert all(r["status"] == "dry_run" for r in dry_data["results"])
