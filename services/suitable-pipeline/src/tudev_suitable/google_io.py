"""Google Drive & Google Sheets CLI adapters (`gdrive` and `gsheets`)."""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any


class GoogleCLIError(RuntimeError):
    """Raised when a `gdrive` or `gsheets` CLI invocation fails."""


@dataclass
class DriveFileInfo:
    file_id: str
    name: str
    mime_type: str = ""
    modified_time: str = ""


def _run_cli(cmd: list[str]) -> str:
    try:
        proc = subprocess.run(
            cmd,
            check=False,
            capture_output=True,
            text=True,
        )
    except FileNotFoundError as exc:
        raise GoogleCLIError(
            f"Required CLI '{cmd[0]}' was not found on PATH. "
            "Ensure the Google Drive / Google Sheets plugin CLIs are installed, "
            "or pass local files via --form-file / --roster-file."
        ) from exc

    if proc.returncode != 0:
        err_msg = (proc.stderr or proc.stdout).strip()
        raise GoogleCLIError(f"Command failed ({proc.returncode}): {' '.join(cmd)}\n{err_msg}")
    return proc.stdout


def list_drive_folder(folder_id: str) -> list[DriveFileInfo]:
    """List files inside a Google Drive folder using `gdrive readonly ls --json`."""
    raw_out = _run_cli(["gdrive", "readonly", "ls", folder_id, "--json"])
    items: list[dict[str, Any]] = json.loads(raw_out or "[]")
    return [
        DriveFileInfo(
            file_id=str(item.get("id", "")),
            name=str(item.get("name", "")),
            mime_type=str(item.get("mimeType", "")),
            modified_time=str(item.get("modifiedTime", "")),
        )
        for item in items
        if item.get("id")
    ]


def find_latest_roster_export(folder_id: str) -> DriveFileInfo | None:
    """Find the most recently modified Suitable roster export (.xlsx/.csv) in a Drive folder."""
    files = list_drive_folder(folder_id)
    candidates = [
        f
        for f in files
        if "studentorgmembers" in f.name.lower()
        and (f.name.lower().endswith(".xlsx") or f.name.lower().endswith(".csv"))
    ]
    if not candidates:
        return None
    candidates.sort(key=lambda f: f.modified_time, reverse=True)
    return candidates[0]


def download_drive_file(file_id: str, dest: str | Path) -> Path:
    """Download a binary/raw file from Google Drive using `gdrive readonly download`."""
    dest_path = Path(dest)
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    _run_cli(["gdrive", "readonly", "download", file_id, "--out", str(dest_path)])
    return dest_path


def export_google_sheet_csv(
    sheet_id: str, dest: str | Path, sheet_tab: str | None = None
) -> Path:
    """Export a Google Sheet (or specific tab) to CSV using `gsheets readonly export`."""
    dest_path = Path(dest)
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["gsheets", "readonly", "export", sheet_id, str(dest_path), "--format", "csv"]
    if sheet_tab:
        cmd.extend(["--sheet", sheet_tab])
    _run_cli(cmd)
    return dest_path


def upload_or_update_drive_file(
    local_path: str | Path,
    parent_folder_id: str,
    mime_type: str | None = None,
    update_existing_same_name: bool = True,
) -> tuple[str, str]:
    """Upload a file into a Google Drive folder, updating in-place if same filename exists.

    Returns ``(action, output_text)`` where ``action`` is ``"updated"`` or ``"uploaded"``.
    """
    src = Path(local_path)
    if not src.exists():
        raise FileNotFoundError(f"Cannot upload missing file: {src}")

    if update_existing_same_name:
        existing_files = list_drive_folder(parent_folder_id)
        for existing in existing_files:
            if existing.name == src.name:
                cmd = ["gdrive", "mutate", "update", existing.file_id, str(src)]
                if mime_type:
                    cmd.extend(["--mime-type", mime_type])
                out = _run_cli(cmd)
                return "updated", out.strip()

    cmd = ["gdrive", "mutate", "upload", str(src), "--parent", parent_folder_id]
    if mime_type:
        cmd.extend(["--mime-type", mime_type])
    out = _run_cli(cmd)
    return "uploaded", out.strip()
