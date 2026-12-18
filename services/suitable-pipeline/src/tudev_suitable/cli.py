"""Command-line interface for the TU Dev Suitable Member CSV Pipeline."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import tempfile
from collections import Counter
from pathlib import Path

from . import __version__
from .config import (
    DEFAULT_ROSTER_EXPORT_FILE_ID,
    DEFAULT_SUITABLE_FOLDER_ID,
    PipelineConfig,
    extract_google_id,
)
from .exporters import (
    load_exported_state,
    save_exported_state,
    write_reports,
    write_suitable_csv,
)
from .google_io import (
    download_drive_file,
    export_google_sheet_csv,
    find_latest_roster_export,
    upload_or_update_drive_file,
)
from .pipeline import run_pipeline
from .readers import load_suitable_roster, read_tabular_file


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="tudev-suitable",
        description="TU Dev Google Form -> Suitable Student Organization member CSV pipeline.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    # --- run ---
    p_run = sub.add_parser(
        "run",
        help="Run the deduplication & validation pipeline and generate a Suitable import CSV + report.",
    )
    p_run.add_argument("--config", type=Path, help="Path to JSON config file.")
    p_run.add_argument(
        "--form-sheet",
        help="Google Form Response Sheet ID or URL (overrides config).",
    )
    p_run.add_argument(
        "--sheet-tab",
        help="Specific Google Sheet tab name to export (default: first tab).",
    )
    p_run.add_argument(
        "--form-file",
        type=Path,
        help="Local CSV/XLSX form response file (bypasses Google Sheets fetch).",
    )
    p_run.add_argument(
        "--roster-file",
        type=Path,
        help="Local Suitable roster export (.xlsx/.csv) (bypasses Google Drive download).",
    )
    p_run.add_argument(
        "--roster-drive-id",
        help=(
            "Google Drive file ID or URL for StudentOrgMembers_Export_TUDev.xlsx "
            f"(default: {DEFAULT_ROSTER_EXPORT_FILE_ID})."
        ),
    )
    p_run.add_argument(
        "--latest-roster",
        action="store_true",
        help="Auto-select the most recently modified StudentOrgMembers export in TUDev/Suitable Stuff/.",
    )
    p_run.add_argument(
        "--drive-folder-id",
        help=f"Google Drive destination folder ID (default: {DEFAULT_SUITABLE_FOLDER_ID}).",
    )
    p_run.add_argument(
        "--schema",
        choices=["import", "export", "template"],
        help="CSV column schema: 'import' (5-col Suitable template), 'export' (9-col), or 'template'.",
    )
    p_run.add_argument(
        "--template",
        type=Path,
        help="Path to downloaded Suitable import template (.csv/.xlsx) when using --schema template.",
    )
    p_run.add_argument(
        "--role-case",
        choices=["upper", "title"],
        help="Casing for Suitable role enums (default: upper).",
    )
    p_run.add_argument(
        "--email-col",
        help="Explicit Google Form column header for student Temple email/username.",
    )
    p_run.add_argument(
        "--quarantine-aliases",
        action="store_true",
        help="Reject dotted Temple aliases (first.last@temple.edu) instead of warning-only.",
    )
    p_run.add_argument(
        "--require-names",
        action="store_true",
        help="Reject rows missing First Name or Last Name instead of warning-only.",
    )
    p_run.add_argument(
        "--output-dir",
        type=Path,
        help="Local directory for output CSV and reports (default: ./output).",
    )
    p_run.add_argument(
        "--state-file",
        type=Path,
        help="Optional JSON ledger of previously exported usernames to prevent repeat exports between Suitable roster refreshes.",
    )
    p_run.add_argument(
        "--update-state",
        action="store_true",
        help="Record newly exported members into --state-file after writing CSV.",
    )
    p_run.add_argument(
        "--run-date",
        help="Override run date (YYYY-MM-DD) used in filenames and Date Added.",
    )
    p_run.add_argument(
        "--upload",
        action="store_true",
        help="Upload generated CSV and Markdown validation report to TUDev/Suitable Stuff/ on Google Drive.",
    )
    p_run.add_argument(
        "--json-stdout",
        action="store_true",
        help="Print full JSON result summary to stdout instead of human-readable summary.",
    )

    # --- inspect-roster ---
    p_inspect = sub.add_parser(
        "inspect-roster",
        help="Inspect the current Suitable roster export (.xlsx/.csv) from local disk or Google Drive.",
    )
    p_inspect.add_argument("--roster-file", type=Path, help="Local Suitable roster file.")
    p_inspect.add_argument(
        "--roster-drive-id",
        default=DEFAULT_ROSTER_EXPORT_FILE_ID,
        help=f"Google Drive file ID for roster export (default: {DEFAULT_ROSTER_EXPORT_FILE_ID}).",
    )
    p_inspect.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Output summary as JSON.",
    )

    # --- init-config ---
    p_init = sub.add_parser(
        "init-config",
        help="Generate a starter config.json pre-filled with TU Dev Google Drive IDs.",
    )
    p_init.add_argument(
        "--out",
        type=Path,
        default=Path("config.json"),
        help="Target path for config.json (default: ./config.json).",
    )
    p_init.add_argument(
        "--form-sheet",
        help="Optional Google Form Response Sheet URL or ID to store in config.json.",
    )
    p_init.add_argument(
        "--force",
        action="store_true",
        help="Overwrite existing config file.",
    )

    return parser


def _load_config_with_overrides(args: argparse.Namespace) -> PipelineConfig:
    cfg = PipelineConfig.from_file(args.config) if args.config else PipelineConfig()

    if args.form_sheet:
        cfg.google_sheets.form_sheet_id = extract_google_id(args.form_sheet)
    if args.sheet_tab:
        cfg.google_sheets.sheet_tab = args.sheet_tab
    if args.roster_drive_id:
        cfg.google_drive.roster_export_file_id = (
            extract_google_id(args.roster_drive_id) or cfg.google_drive.roster_export_file_id
        )
    if args.drive_folder_id:
        cfg.google_drive.suitable_folder_id = (
            extract_google_id(args.drive_folder_id) or cfg.google_drive.suitable_folder_id
        )
    if args.schema:
        cfg.output.schema = args.schema
    if args.template:
        cfg.output.template_path = str(args.template)
        if not args.schema:
            cfg.output.schema = "template"
    if args.role_case:
        cfg.defaults.role_case = args.role_case
    if args.email_col:
        cfg.column_mapping.email = args.email_col
    if args.quarantine_aliases:
        cfg.validation.quarantine_suspected_aliases = True
    if args.require_names:
        cfg.validation.require_names = True
    if args.output_dir:
        cfg.output.output_dir = str(args.output_dir)
    if args.state_file:
        cfg.output.state_file = str(args.state_file)

    cfg.validate()
    return cfg


def _cmd_init_config(args: argparse.Namespace) -> int:
    target: Path = args.out
    if target.exists() and not args.force:
        print(f"Error: {target} already exists. Pass --force to overwrite.", file=sys.stderr)
        return 1

    cfg = PipelineConfig()
    if args.form_sheet:
        cfg.google_sheets.form_sheet_id = extract_google_id(args.form_sheet)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(cfg.to_dict(), indent=2) + "\n", encoding="utf-8")
    print(f"Wrote config to {target}")
    return 0


def _cmd_inspect_roster(args: argparse.Namespace) -> int:
    with tempfile.TemporaryDirectory(prefix="tudev_roster_") as tmpdir:
        if args.roster_file:
            roster_path = args.roster_file
            source = str(roster_path)
        else:
            file_id = extract_google_id(args.roster_drive_id) or DEFAULT_ROSTER_EXPORT_FILE_ID
            roster_path = download_drive_file(file_id, Path(tmpdir) / "roster.xlsx")
            source = f"gdrive:{file_id}"

        members = load_suitable_roster(roster_path)

    domains = Counter(
        m.normalized_username.split("@")[-1] if "@" in m.normalized_username else "NO_DOMAIN"
        for m in members
    )
    access_roles = Counter(m.access_role or "(blank)" for m in members)
    member_roles = Counter(m.member_role or "(blank)" for m in members)
    titles = Counter(m.member_title or "(blank)" for m in members)

    summary = {
        "source": source,
        "total_members": len(members),
        "domains": dict(domains),
        "access_roles": dict(access_roles),
        "member_roles": dict(member_roles),
        "member_titles": dict(titles),
    }

    if args.as_json:
        print(json.dumps(summary, indent=2))
    else:
        print(f"Suitable Roster Inspection ({source})")
        print(f"  Total members : {len(members)}")
        print(f"  Domains       : {dict(domains)}")
        print(f"  Access roles  : {dict(access_roles)}")
        print(f"  Member roles  : {dict(member_roles)}")
        print(f"  Member titles : {dict(titles)}")
    return 0


def _cmd_run(args: argparse.Namespace) -> int:
    cfg = _load_config_with_overrides(args)
    run_date = dt.date.fromisoformat(args.run_date) if args.run_date else dt.date.today()

    with tempfile.TemporaryDirectory(prefix="tudev_suitable_") as tmpdir:
        tmp = Path(tmpdir)

        # 1. Load Google Form responses (local file or Google Sheets export)
        if args.form_file:
            form_path = args.form_file
        else:
            sheet_id = cfg.google_sheets.form_sheet_id
            if not sheet_id or sheet_id.startswith("REPLACE_WITH_"):
                print(
                    "Error: No Google Form Response Sheet configured. "
                    "Pass --form-sheet <SHEET_URL_OR_ID>, --form-file <LOCAL_CSV>, "
                    "or set google_sheets.form_sheet_id in config.json.",
                    file=sys.stderr,
                )
                return 2
            form_path = export_google_sheet_csv(
                sheet_id=sheet_id,
                dest=tmp / "form_responses.csv",
                sheet_tab=cfg.google_sheets.sheet_tab,
            )

        form_headers, form_rows = read_tabular_file(form_path)

        # 2. Load existing Suitable roster (local file or Google Drive download)
        if args.roster_file:
            roster_path = args.roster_file
        else:
            roster_id = cfg.google_drive.roster_export_file_id
            if args.latest_roster:
                latest = find_latest_roster_export(cfg.google_drive.suitable_folder_id)
                if latest is not None:
                    roster_id = latest.file_id
            roster_path = download_drive_file(roster_id, tmp / "suitable_roster.xlsx")

        existing_roster = load_suitable_roster(roster_path)

    # 3. Load optional state ledger
    prior_exported = load_exported_state(cfg.output.state_file)

    # 4. Run deduplication & validation pipeline
    result = run_pipeline(
        form_headers=form_headers,
        form_rows=form_rows,
        existing_roster=existing_roster,
        config=cfg,
        previously_exported=prior_exported,
        run_date=run_date,
    )

    # 5. Write output CSV & reports
    out_dir = Path(cfg.output.output_dir)
    csv_filename = f"{cfg.output.csv_prefix}_{result.run_date}.csv"
    md_filename = f"{cfg.output.report_prefix}_{result.run_date}.md"
    json_filename = f"{cfg.output.report_prefix}_{result.run_date}.json"

    csv_path = write_suitable_csv(result, out_dir / csv_filename, cfg)
    md_path, json_path = write_reports(
        result,
        md_path=out_dir / md_filename,
        json_path=out_dir / json_filename,
        csv_filename=csv_filename,
        schema=cfg.output.schema,
    )

    if args.update_state and cfg.output.state_file:
        save_exported_state(
            state_path=cfg.output.state_file,
            new_usernames=[m.username for m in result.new_members],
            run_date=result.run_date,
            existing_roster_usernames={m.normalized_username for m in existing_roster},
        )

    uploads: dict[str, str] = {}
    if args.upload:
        folder_id = cfg.google_drive.suitable_folder_id
        csv_action, _ = upload_or_update_drive_file(
            csv_path, folder_id, mime_type="text/csv"
        )
        md_action, _ = upload_or_update_drive_file(
            md_path, folder_id, mime_type="text/markdown"
        )
        uploads = {
            csv_filename: csv_action,
            md_filename: md_action,
        }

    if args.json_stdout:
        payload = result.to_dict()
        payload["artifacts"] = {
            "csv": str(csv_path),
            "report_md": str(md_path),
            "report_json": str(json_path) if json_path else None,
            "drive_uploads": uploads,
        }
        print(json.dumps(payload, indent=2))
    else:
        counts = result.summary_counts()
        print(f"TU Dev Suitable CSV Pipeline — {result.run_date}")
        print(f"  Form rows scanned       : {counts['total_form_rows']}")
        print(f"  Existing Suitable roster: {counts['existing_roster_count']}")
        print(f"  New members ready       : {counts['new_members_ready']}")
        print(f"  Already in roster       : {counts['already_in_roster']}")
        print(f"  Already in prior batch  : {counts['already_in_prior_batch']}")
        print(f"  Intra-form duplicates   : {counts['intra_form_duplicates']}")
        print(f"  Rejected rows           : {counts['rejected_rows']}")
        print(f"  Warnings                : {counts['warning_count']}")
        print(f"  CSV written             : {csv_path}")
        print(f"  Report written          : {md_path}")
        if uploads:
            print(f"  Google Drive sync       : {uploads} (folder {cfg.google_drive.suitable_folder_id})")

    return 0


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)

    if args.command == "init-config":
        return _cmd_init_config(args)
    if args.command == "inspect-roster":
        return _cmd_inspect_roster(args)
    if args.command == "run":
        return _cmd_run(args)
    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
