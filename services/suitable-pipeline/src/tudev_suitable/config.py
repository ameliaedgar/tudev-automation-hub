"""Configuration dataclasses and helpers for the TU Dev Suitable pipeline."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

# Default TUDev Google Drive Resource IDs (from TUDev_Automation_Context.md)
DEFAULT_SUITABLE_FOLDER_ID = "YOUR_SUITABLE_DRIVE_FOLDER_ID"
DEFAULT_ROSTER_EXPORT_FILE_ID = "YOUR_ROSTER_EXPORT_FILE_ID"

VALID_ACCESS_ROLES = {"MANAGER", "LEADER", "MEMBER"}
VALID_MEMBER_ROLES = {"MEMBER", "ADVISOR", "OFFICER", "POINT_OF_CONTACT", "OTHER"}
VALID_SCHEMAS = {"import", "export", "template"}
VALID_ROLE_CASES = {"upper", "title"}
VALID_DUPLICATE_STRATEGIES = {"earliest", "latest"}

_SHEET_ID_URL_RE = re.compile(r"/spreadsheets/d/([a-zA-Z0-9_-]+)")
_DRIVE_ID_URL_RE = re.compile(r"(?:/d/|/folders/|id=)([a-zA-Z0-9_-]+)")


def extract_google_id(value: str | None) -> str | None:
    """Extract a Google Drive or Sheets ID from a full URL or return the raw ID."""
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    for pattern in (_SHEET_ID_URL_RE, _DRIVE_ID_URL_RE):
        match = pattern.search(text)
        if match:
            return match.group(1)
    return text


@dataclass
class GoogleDriveConfig:
    suitable_folder_id: str = DEFAULT_SUITABLE_FOLDER_ID
    roster_export_file_id: str = DEFAULT_ROSTER_EXPORT_FILE_ID


@dataclass
class GoogleSheetsConfig:
    form_sheet_id: str | None = None
    sheet_tab: str | None = None


@dataclass
class ColumnMapping:
    """Optional explicit column header names from the Google Form Sheet.

    Any field left as ``None`` is auto-detected from the header row.
    """

    email: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    full_name: str | None = None
    timestamp: str | None = None
    contact_email: str | None = None
    access_role: str | None = None
    member_role: str | None = None
    member_title: str | None = None


@dataclass
class DefaultsConfig:
    access_role: str = "MEMBER"
    member_role: str = "MEMBER"
    member_title: str = "Member"
    access_update: str = ""  # Leave blank to add; use "DELETE_USER" to remove
    role_case: str = "upper"  # "upper" (Suitable import docs) or "title" (Suitable export format)


@dataclass
class ValidationConfig:
    allowed_domains: list[str] = field(default_factory=lambda: ["temple.edu"])
    normalize_bare_accessnet: bool = True
    quarantine_suspected_aliases: bool = False
    require_names: bool = False
    duplicate_strategy: str = "latest"  # "latest" or "earliest"


@dataclass
class OutputConfig:
    schema: str = "import"  # "import" (5-col), "export" (9-col), or "template"
    template_path: str | None = None
    output_dir: str = "./output"
    csv_prefix: str = "TUDev_Suitable_Import"
    report_prefix: str = "TUDev_Suitable_Report"
    state_file: str | None = None


@dataclass
class PipelineConfig:
    google_drive: GoogleDriveConfig = field(default_factory=GoogleDriveConfig)
    google_sheets: GoogleSheetsConfig = field(default_factory=GoogleSheetsConfig)
    column_mapping: ColumnMapping = field(default_factory=ColumnMapping)
    defaults: DefaultsConfig = field(default_factory=DefaultsConfig)
    validation: ValidationConfig = field(default_factory=ValidationConfig)
    output: OutputConfig = field(default_factory=OutputConfig)

    def validate(self) -> None:
        if self.defaults.access_role.upper() not in VALID_ACCESS_ROLES:
            raise ValueError(
                f"Invalid default access_role '{self.defaults.access_role}'. "
                f"Must be one of {sorted(VALID_ACCESS_ROLES)}."
            )
        if self.defaults.member_role.upper() not in VALID_MEMBER_ROLES:
            raise ValueError(
                f"Invalid default member_role '{self.defaults.member_role}'. "
                f"Must be one of {sorted(VALID_MEMBER_ROLES)}."
            )
        if self.defaults.role_case not in VALID_ROLE_CASES:
            raise ValueError(
                f"Invalid role_case '{self.defaults.role_case}'. "
                f"Must be one of {sorted(VALID_ROLE_CASES)}."
            )
        if self.validation.duplicate_strategy not in VALID_DUPLICATE_STRATEGIES:
            raise ValueError(
                f"Invalid duplicate_strategy '{self.validation.duplicate_strategy}'. "
                f"Must be one of {sorted(VALID_DUPLICATE_STRATEGIES)}."
            )
        if self.output.schema not in VALID_SCHEMAS:
            raise ValueError(
                f"Invalid output schema '{self.output.schema}'. "
                f"Must be one of {sorted(VALID_SCHEMAS)}."
            )
        if self.output.schema == "template" and not self.output.template_path:
            raise ValueError("output.template_path is required when output.schema == 'template'.")

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> PipelineConfig:
        gd_raw = raw.get("google_drive") or {}
        gs_raw = raw.get("google_sheets") or {}
        cm_raw = raw.get("column_mapping") or {}
        def_raw = raw.get("defaults") or {}
        val_raw = raw.get("validation") or {}
        out_raw = raw.get("output") or {}

        cfg = cls(
            google_drive=GoogleDriveConfig(
                suitable_folder_id=extract_google_id(
                    gd_raw.get("suitable_folder_id", DEFAULT_SUITABLE_FOLDER_ID)
                )
                or DEFAULT_SUITABLE_FOLDER_ID,
                roster_export_file_id=extract_google_id(
                    gd_raw.get("roster_export_file_id", DEFAULT_ROSTER_EXPORT_FILE_ID)
                )
                or DEFAULT_ROSTER_EXPORT_FILE_ID,
            ),
            google_sheets=GoogleSheetsConfig(
                form_sheet_id=extract_google_id(gs_raw.get("form_sheet_id")),
                sheet_tab=gs_raw.get("sheet_tab"),
            ),
            column_mapping=ColumnMapping(
                email=cm_raw.get("email"),
                first_name=cm_raw.get("first_name"),
                last_name=cm_raw.get("last_name"),
                full_name=cm_raw.get("full_name"),
                timestamp=cm_raw.get("timestamp"),
                contact_email=cm_raw.get("contact_email"),
                access_role=cm_raw.get("access_role"),
                member_role=cm_raw.get("member_role"),
                member_title=cm_raw.get("member_title"),
            ),
            defaults=DefaultsConfig(
                access_role=def_raw.get("access_role", "MEMBER"),
                member_role=def_raw.get("member_role", "MEMBER"),
                member_title=def_raw.get("member_title", "Member"),
                access_update=def_raw.get("access_update", ""),
                role_case=def_raw.get("role_case", "upper"),
            ),
            validation=ValidationConfig(
                allowed_domains=list(val_raw.get("allowed_domains", ["temple.edu"])),
                normalize_bare_accessnet=bool(val_raw.get("normalize_bare_accessnet", True)),
                quarantine_suspected_aliases=bool(
                    val_raw.get("quarantine_suspected_aliases", False)
                ),
                require_names=bool(val_raw.get("require_names", False)),
                duplicate_strategy=val_raw.get("duplicate_strategy", "latest"),
            ),
            output=OutputConfig(
                schema=out_raw.get("schema", "import"),
                template_path=out_raw.get("template_path"),
                output_dir=out_raw.get("output_dir", "./output"),
                csv_prefix=out_raw.get("csv_prefix", "TUDev_Suitable_Import"),
                report_prefix=out_raw.get("report_prefix", "TUDev_Suitable_Report"),
                state_file=out_raw.get("state_file"),
            ),
        )
        cfg.validate()
        return cfg

    @classmethod
    def from_file(cls, path: str | Path) -> PipelineConfig:
        config_path = Path(path)
        text = config_path.read_text(encoding="utf-8")
        raw = json.loads(text)
        return cls.from_dict(raw)

    def to_dict(self) -> dict[str, Any]:
        return {
            "google_drive": {
                "suitable_folder_id": self.google_drive.suitable_folder_id,
                "roster_export_file_id": self.google_drive.roster_export_file_id,
            },
            "google_sheets": {
                "form_sheet_id": self.google_sheets.form_sheet_id,
                "sheet_tab": self.google_sheets.sheet_tab,
            },
            "column_mapping": {
                "email": self.column_mapping.email,
                "first_name": self.column_mapping.first_name,
                "last_name": self.column_mapping.last_name,
                "full_name": self.column_mapping.full_name,
                "timestamp": self.column_mapping.timestamp,
                "contact_email": self.column_mapping.contact_email,
                "access_role": self.column_mapping.access_role,
                "member_role": self.column_mapping.member_role,
                "member_title": self.column_mapping.member_title,
            },
            "defaults": {
                "access_role": self.defaults.access_role,
                "member_role": self.defaults.member_role,
                "member_title": self.defaults.member_title,
                "access_update": self.defaults.access_update,
                "role_case": self.defaults.role_case,
            },
            "validation": {
                "allowed_domains": self.validation.allowed_domains,
                "normalize_bare_accessnet": self.validation.normalize_bare_accessnet,
                "quarantine_suspected_aliases": self.validation.quarantine_suspected_aliases,
                "require_names": self.validation.require_names,
                "duplicate_strategy": self.validation.duplicate_strategy,
            },
            "output": {
                "schema": self.output.schema,
                "template_path": self.output.template_path,
                "output_dir": self.output.output_dir,
                "csv_prefix": self.output.csv_prefix,
                "report_prefix": self.output.report_prefix,
                "state_file": self.output.state_file,
            },
        }
