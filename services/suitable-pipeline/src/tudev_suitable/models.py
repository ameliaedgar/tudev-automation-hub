"""Data models for roster records, form sign-ups, validation issues, and pipeline outputs."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class RosterMember:
    """An existing member loaded from Suitable's StudentOrgMembers_Export_TUDev.xlsx."""

    username: str
    access_role: str = "Member"
    member_role: str = "Member"
    member_title: str = "Member"
    reserved: str = ""
    first_name: str = ""
    last_name: str = ""
    contact_email: str = ""
    date_added: str = ""

    @property
    def normalized_username(self) -> str:
        return self.username.strip().lower()

    @property
    def normalized_contact_email(self) -> str:
        return self.contact_email.strip().lower()


@dataclass
class ValidationIssue:
    """A structured error, warning, or info notice recorded for a specific input row."""

    row_number: int
    severity: str  # "error" | "warning" | "info"
    code: str
    message: str
    raw_email: str = ""
    raw_name: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "row_number": self.row_number,
            "severity": self.severity,
            "code": self.code,
            "message": self.message,
            "raw_email": self.raw_email,
            "raw_name": self.raw_name,
        }


@dataclass
class NewMemberRecord:
    """A validated, deduplicated new member ready for Suitable CSV import."""

    source_row: int
    username: str
    access_role: str
    member_role: str
    member_title: str
    first_name: str = ""
    last_name: str = ""
    contact_email: str = ""
    date_added: str = ""
    access_update: str = ""
    source_timestamp: str = ""
    warnings: list[ValidationIssue] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_row": self.source_row,
            "username": self.username,
            "access_role": self.access_role,
            "member_role": self.member_role,
            "member_title": self.member_title,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "contact_email": self.contact_email,
            "date_added": self.date_added,
            "access_update": self.access_update,
            "source_timestamp": self.source_timestamp,
            "warnings": [w.to_dict() for w in self.warnings],
        }


@dataclass
class SkippedRecord:
    """A form row skipped because it is already on the roster, previously exported, or duplicate."""

    source_row: int
    username: str
    reason_code: str  # "ALREADY_IN_ROSTER" | "ALREADY_EXPORTED" | "INTRA_FORM_DUPLICATE"
    detail: str
    raw_name: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_row": self.source_row,
            "username": self.username,
            "reason_code": self.reason_code,
            "detail": self.detail,
            "raw_name": self.raw_name,
        }


@dataclass
class PipelineResult:
    """Complete outcome of a single pipeline execution."""

    run_date: str
    total_form_rows: int
    existing_roster_count: int
    resolved_columns: dict[str, str | None]
    new_members: list[NewMemberRecord] = field(default_factory=list)
    skipped_roster_duplicates: list[SkippedRecord] = field(default_factory=list)
    skipped_state_duplicates: list[SkippedRecord] = field(default_factory=list)
    skipped_form_duplicates: list[SkippedRecord] = field(default_factory=list)
    rejected: list[ValidationIssue] = field(default_factory=list)
    warnings: list[ValidationIssue] = field(default_factory=list)
    infos: list[ValidationIssue] = field(default_factory=list)

    def summary_counts(self) -> dict[str, int]:
        return {
            "total_form_rows": self.total_form_rows,
            "existing_roster_count": self.existing_roster_count,
            "new_members_ready": len(self.new_members),
            "already_in_roster": len(self.skipped_roster_duplicates),
            "already_in_prior_batch": len(self.skipped_state_duplicates),
            "intra_form_duplicates": len(self.skipped_form_duplicates),
            "rejected_rows": len(self.rejected),
            "warning_count": len(self.warnings),
            "info_count": len(self.infos),
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "run_date": self.run_date,
            "summary": self.summary_counts(),
            "resolved_columns": self.resolved_columns,
            "new_members": [m.to_dict() for m in self.new_members],
            "skipped_roster_duplicates": [s.to_dict() for s in self.skipped_roster_duplicates],
            "skipped_state_duplicates": [s.to_dict() for s in self.skipped_state_duplicates],
            "skipped_form_duplicates": [s.to_dict() for s in self.skipped_form_duplicates],
            "rejected": [r.to_dict() for r in self.rejected],
            "warnings": [w.to_dict() for w in self.warnings],
            "infos": [i.to_dict() for i in self.infos],
        }
