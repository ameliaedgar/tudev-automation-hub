"""Suitable CSV writers, Markdown/JSON validation reports, and prior-batch state ledger."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from .config import PipelineConfig
from .models import NewMemberRecord, PipelineResult
from .readers import read_template_headers

# Exact 5-column Suitable Leader/Manager "Import New Members" template headers
# (verified against TuDev Member Sign Up (Responses) -> "Suitable Import" tab)
IMPORT_5COL_HEADERS = [
    "Username",
    "Student Org Access Role\n(i.e. MANAGER, LEADER, or MEMBER)",
    "Student Org Member Role\n(i.e. MEMBER, ADVISOR, OFFICER, POINT_OF_CONTACT, or OTHER)",
    "Member Title",
    "Access Update\n(i.e. DELETE_USER)",
]

# Exact 9-column header strings observed in StudentOrgMembers_Export_TUDev.xlsx
EXPORT_9COL_HEADERS = [
    "Username",
    "Student Org Access Role\n(i.e. MANAGER, LEADER, or MEMBER)",
    "Student Org Member Role\n(i.e. MEMBER, ADVISOR, OFFICER, POINT_OF_CONTACT, or OTHER)",
    "Member Title",
    "RESERVED",
    "First Name",
    "Last Name",
    "Contact Email",
    "Date Added",
]


def _value_for_header(member: NewMemberRecord, header: str) -> str:
    """Map an arbitrary Suitable template header label to the corresponding member field."""
    first_line = header.splitlines()[0].strip().lower()
    if first_line == "username" or "username" in first_line:
        return member.username
    if "access role" in first_line:
        return member.access_role
    if "member role" in first_line:
        return member.member_role
    if "member title" in first_line or first_line == "title":
        return member.member_title
    if "access update" in first_line or first_line == "reserved":
        return member.access_update
    if "first name" in first_line:
        return member.first_name
    if "last name" in first_line:
        return member.last_name
    if "contact email" in first_line:
        return member.contact_email
    if "date added" in first_line:
        return member.date_added
    return ""


def resolve_output_headers(config: PipelineConfig) -> list[str]:
    """Return the exact CSV header row for the configured output schema."""
    schema = config.output.schema
    if schema == "import":
        return list(IMPORT_5COL_HEADERS)
    if schema == "export":
        return list(EXPORT_9COL_HEADERS)
    if schema == "template":
        if not config.output.template_path:
            raise ValueError("template_path is required for schema='template'.")
        return read_template_headers(config.output.template_path)
    raise ValueError(f"Unknown output schema: {schema}")


def write_suitable_csv(
    result: PipelineResult,
    output_path: str | Path,
    config: PipelineConfig,
) -> Path:
    """Write the delta CSV formatted for Suitable Student Organization member import."""
    dest = Path(output_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    headers = resolve_output_headers(config)

    with dest.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh, quoting=csv.QUOTE_MINIMAL)
        writer.writerow(headers)
        for member in result.new_members:
            writer.writerow([_value_for_header(member, h) for h in headers])

    return dest


def _md_escape(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", " ").strip()


def render_markdown_report(
    result: PipelineResult,
    csv_filename: str | None = None,
    schema: str = "import",
) -> str:
    """Render a concise, actionable Markdown validation & audit report for the President."""
    counts = result.summary_counts()
    lines: list[str] = [
        f"# TU Dev Suitable Member Import Report — {result.run_date}",
        "",
        "## Summary",
        "",
        "| Metric | Count |",
        "| :--- | ---: |",
        f"| Google Form sign-up rows scanned | {counts['total_form_rows']} |",
        f"| Existing Suitable roster size | {counts['existing_roster_count']} |",
        f"| **New members ready to import** | **{counts['new_members_ready']}** |",
        f"| Skipped — already on Suitable roster | {counts['already_in_roster']} |",
        f"| Skipped — already in prior batch ledger | {counts['already_in_prior_batch']} |",
        f"| Skipped — duplicate form submissions | {counts['intra_form_duplicates']} |",
        f"| Rejected rows (action needed) | {counts['rejected_rows']} |",
        f"| Warnings (review recommended) | {counts['warning_count']} |",
        f"| Auto-fixes applied (info) | {counts['info_count']} |",
        "",
    ]

    if csv_filename:
        lines.extend(
            [
                f"- **Output CSV:** `{csv_filename}` (schema: `{schema}`)",
                "",
            ]
        )

    # Column mapping table
    lines.extend(
        [
            "## Detected Form Columns",
            "",
            "| Field | Source Column |",
            "| :--- | :--- |",
        ]
    )
    for field_name, col_name in result.resolved_columns.items():
        display_col = f"`{_md_escape(col_name)}`" if col_name else "_(not present / defaulted)_"
        lines.append(f"| `{field_name}` | {display_col} |")
    lines.append("")

    # New members ready to import
    lines.append(f"## New Members Ready to Import ({len(result.new_members)})")
    lines.append("")
    if result.new_members:
        lines.extend(
            [
                "| Row | Username | First Name | Last Name | Access Role | Member Role | Title |",
                "| ---: | :--- | :--- | :--- | :--- | :--- | :--- |",
            ]
        )
        for m in result.new_members:
            lines.append(
                f"| {m.source_row} | `{_md_escape(m.username)}` | {_md_escape(m.first_name)} "
                f"| {_md_escape(m.last_name)} | `{_md_escape(m.access_role)}` "
                f"| `{_md_escape(m.member_role)}` | {_md_escape(m.member_title)} |"
            )
    else:
        lines.append("_No new members to import in this run._")
    lines.append("")

    # Warnings
    if result.warnings:
        lines.extend(
            [
                f"## Warnings ({len(result.warnings)})",
                "",
                "| Row | Code | Email | Name | Details |",
                "| ---: | :--- | :--- | :--- | :--- |",
            ]
        )
        for w in result.warnings:
            lines.append(
                f"| {w.row_number} | `{w.code}` | `{_md_escape(w.raw_email)}` "
                f"| {_md_escape(w.raw_name)} | {_md_escape(w.message)} |"
            )
        lines.append("")

    # Rejected rows
    if result.rejected:
        lines.extend(
            [
                f"## Rejected Rows ({len(result.rejected)})",
                "",
                "| Row | Code | Raw Email | Name | Reason |",
                "| ---: | :--- | :--- | :--- | :--- |",
            ]
        )
        for r in result.rejected:
            lines.append(
                f"| {r.row_number} | `{r.code}` | `{_md_escape(r.raw_email)}` "
                f"| {_md_escape(r.raw_name)} | {_md_escape(r.message)} |"
            )
        lines.append("")

    # Auto-fixes / info
    if result.infos:
        lines.extend(
            [
                f"## Auto-Fixes Applied ({len(result.infos)})",
                "",
                "| Row | Code | Details |",
                "| ---: | :--- | :--- |",
            ]
        )
        for info in result.infos:
            lines.append(f"| {info.row_number} | `{info.code}` | {_md_escape(info.message)} |")
        lines.append("")

    # Duplicates summary
    all_skipped = (
        result.skipped_roster_duplicates
        + result.skipped_state_duplicates
        + result.skipped_form_duplicates
    )
    if all_skipped:
        lines.extend(
            [
                f"## Skipped Duplicates ({len(all_skipped)})",
                "",
                "| Row | Username | Category | Details |",
                "| ---: | :--- | :--- | :--- |",
            ]
        )
        for s in all_skipped:
            lines.append(
                f"| {s.source_row} | `{_md_escape(s.username)}` | `{s.reason_code}` "
                f"| {_md_escape(s.detail)} |"
            )
        lines.append("")

    # Suitable upload instructions (Temple SSO / Duo 2FA manual handoff)
    lines.extend(
        [
            "## Suitable Upload Checklist (Owl Connect)",
            "",
            "1. Sign in to **Suitable / Owl Connect** via Temple SSO + Duo 2FA.",
            "2. Open **Organizations → TU Dev → Manage Student Org → Members**.",
            "3. Click **Select File to Import Members** and choose the generated CSV.",
            "4. Click **Import New Members** and check your Temple email for Suitable's import confirmation.",
            "5. *(Recommended)* Periodically export the updated roster (`StudentOrgMembers_Export_TUDev.xlsx`) back into `TUDev/Suitable Stuff/` on Google Drive.",
            "",
        ]
    )

    return "\n".join(lines)


def write_reports(
    result: PipelineResult,
    md_path: str | Path,
    json_path: str | Path | None = None,
    csv_filename: str | None = None,
    schema: str = "import",
) -> tuple[Path, Path | None]:
    """Write the Markdown validation report and optional JSON audit summary."""
    md_dest = Path(md_path)
    md_dest.parent.mkdir(parents=True, exist_ok=True)
    md_dest.write_text(
        render_markdown_report(result, csv_filename=csv_filename, schema=schema),
        encoding="utf-8",
    )

    json_dest: Path | None = None
    if json_path is not None:
        json_dest = Path(json_path)
        json_dest.parent.mkdir(parents=True, exist_ok=True)
        json_dest.write_text(
            json.dumps(result.to_dict(), indent=2) + "\n",
            encoding="utf-8",
        )

    return md_dest, json_dest


def load_exported_state(state_path: str | Path | None) -> set[str]:
    """Load previously exported usernames from the JSON state ledger."""
    if not state_path:
        return set()
    path = Path(state_path)
    if not path.exists():
        return set()
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    members = data.get("exported_usernames", [])
    return {str(m).strip().lower() for m in members if str(m).strip()}


def save_exported_state(
    state_path: str | Path,
    new_usernames: list[str],
    run_date: str,
    existing_roster_usernames: set[str] | None = None,
) -> Path:
    """Update the JSON ledger of exported usernames (pruning any now present in Suitable export)."""
    path = Path(state_path)
    path.parent.mkdir(parents=True, exist_ok=True)

    current = load_exported_state(path)
    roster_set = {u.strip().lower() for u in (existing_roster_usernames or set())}
    # Prune entries already confirmed in the official Suitable roster export
    merged = (current - roster_set) | {u.strip().lower() for u in new_usernames if u.strip()}

    payload = {
        "last_run_date": run_date,
        "exported_usernames": sorted(merged),
    }
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path
