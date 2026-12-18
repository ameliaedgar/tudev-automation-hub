"""Tests for the Antigravity CLI (tudev-discord) draft-and-approve workflow."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock, patch

from click.testing import CliRunner

from tudev_discord.cli import main


def _write_test_config(tmp_path: Path) -> Path:
    cfg = tmp_path / "tudev.yaml"
    cfg.write_text(
        """
guild_id: "999000111222333444"
approver_user_ids:
  - "111111111111111111"
approvals_channel_id: "222222222222222222"
channels:
  announcements: "333333333333333333"
  general: "555555555555555555"
roles:
  workshops: "666666666666666666"
monitored_channels:
  - "general"
""".strip()
        + "\n",
        encoding="utf-8",
    )
    return cfg


def test_cli_announce_draft_requires_confirm_approved(tmp_path: Path) -> None:
    cfg = _write_test_config(tmp_path)
    drafts_file = tmp_path / "drafts.json"
    runner = CliRunner()

    # 1. Stage announcement draft
    res_draft = runner.invoke(
        main,
        [
            "--config",
            str(cfg),
            "--drafts-file",
            str(drafts_file),
            "--json",
            "announce",
            "draft",
            "--type",
            "workshop",
            "--title",
            "Docker 101",
            "--description",
            "Containerize your projects!",
            "--role",
            "workshops",
        ],
    )
    assert res_draft.exit_code == 0, res_draft.output
    staged = json.loads(res_draft.output)
    draft_id = staged["draft_id"]
    assert staged["status"] == "pending"

    # 2. Dry-run succeeds without token or approval flag
    res_dry = runner.invoke(
        main,
        [
            "--config",
            str(cfg),
            "--drafts-file",
            str(drafts_file),
            "drafts",
            "send",
            draft_id,
            "--dry-run",
        ],
    )
    assert res_dry.exit_code == 0, res_dry.output
    dry_data = json.loads(res_dry.output)
    assert dry_data["dry_run"] is True
    assert dry_data["target_channel_id"] == "333333333333333333"

    # 3. Sending without --confirm-approved MUST fail
    res_blocked = runner.invoke(
        main,
        [
            "--config",
            str(cfg),
            "--drafts-file",
            str(drafts_file),
            "drafts",
            "send",
            draft_id,
        ],
    )
    assert res_blocked.exit_code != 0
    assert "--confirm-approved" in res_blocked.output

    # 4. Sending WITH --confirm-approved calls REST client and marks draft SENT
    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post_message.return_value = {"id": "888888"}

    with patch("tudev_discord.cli._make_client", return_value=mock_client):
        res_send = runner.invoke(
            main,
            [
                "--config",
                str(cfg),
                "--drafts-file",
                str(drafts_file),
                "--json",
                "drafts",
                "send",
                draft_id,
                "--confirm-approved",
            ],
        )

    assert res_send.exit_code == 0, res_send.output
    sent_data = json.loads(res_send.output)
    assert sent_data["status"] == "sent"
    assert sent_data["sent_message_id"] == "888888"
    assert sent_data["sent_jump_url"].endswith("/333333333333333333/888888")


def test_cli_inbox_triages_questions(tmp_path: Path) -> None:
    cfg = _write_test_config(tmp_path)
    drafts_file = tmp_path / "drafts.json"
    runner = CliRunner()

    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.get_current_user.return_value = {"id": "999999"}
    mock_client.fetch_messages.return_value = [
        {
            "id": "202",
            "author": {"id": "777", "username": "student1", "bot": False},
            "content": "What room is the workshop in?",
            "timestamp": "2026-12-10T18:00:00+00:00",
            "mentions": [],
        },
        {
            "id": "201",
            "author": {"id": "778", "username": "student2", "bot": False},
            "content": "nice!",
            "timestamp": "2026-12-10T17:59:00+00:00",
            "mentions": [],
        },
    ]

    with patch("tudev_discord.cli._make_client", return_value=mock_client):
        res = runner.invoke(
            main,
            [
                "--config",
                str(cfg),
                "--drafts-file",
                str(drafts_file),
                "--json",
                "inbox",
            ],
        )

    assert res.exit_code == 0, res.output
    msgs = json.loads(res.output)
    assert len(msgs) == 1
    assert msgs[0]["id"] == "202"
    assert msgs[0]["flagged_reasons"]
