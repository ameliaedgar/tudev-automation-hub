"""Column auto-detection, Temple email/alias validation, name parsing, and role normalization."""

from __future__ import annotations

import re

from .config import (
    VALID_ACCESS_ROLES,
    VALID_MEMBER_ROLES,
    ColumnMapping,
    DefaultsConfig,
    ValidationConfig,
)
from .models import ValidationIssue

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# Canonical Temple University AccessNet username pattern (e.g., tua00001, tub00002)
_BARE_ACCESSNET_RE = re.compile(r"^tu[a-z]\d{5}$", re.IGNORECASE)

# Ordered detection heuristics (more specific patterns first)
_EMAIL_PATTERNS = (
    "username",
    "temple email",
    "temple.edu",
    "tuid email",
    "accessnet",
    "school email",
    "university email",
    "email address",
    "email",
)
_CONTACT_EMAIL_PATTERNS = (
    "contact email",
    "personal email",
    "preferred email",
    "secondary email",
    "alternate email",
)
_FIRST_NAME_PATTERNS = ("first name", "firstname", "given name")
_LAST_NAME_PATTERNS = ("last name", "lastname", "surname", "family name")
_FULL_NAME_PATTERNS = ("full name", "your name", "student name", "member name", "name")
_TIMESTAMP_PATTERNS = ("timestamp", "submitted", "submission date", "date added", "date")
_ACCESS_ROLE_PATTERNS = ("student org access role", "access role")
_MEMBER_ROLE_PATTERNS = ("student org member role", "member role")
_MEMBER_TITLE_PATTERNS = ("member title", "officer title", "title", "position")


def _match_header(
    headers: list[str],
    explicit: str | None,
    patterns: tuple[str, ...],
    exclude: set[str] | None = None,
) -> str | None:
    excluded = exclude or set()
    if explicit:
        explicit_norm = explicit.strip().lower()
        for header in headers:
            if header.strip().lower() == explicit_norm:
                return header
        raise ValueError(
            f"Configured column '{explicit}' was not found in headers: {headers}"
        )

    normalized = [(h, h.splitlines()[0].strip().lower()) for h in headers if h not in excluded]
    # Exact matches first
    for pat in patterns:
        for orig, norm in normalized:
            if norm == pat:
                return orig
    # Substring matches next
    for pat in patterns:
        for orig, norm in normalized:
            if pat in norm:
                return orig
    return None


def resolve_form_columns(
    headers: list[str], mapping: ColumnMapping
) -> dict[str, str | None]:
    """Resolve semantic fields against a Google Form Sheet's header row."""
    used: set[str] = set()

    # Detect contact_email first ONLY if explicitly named as personal/contact/alternate,
    # so primary 'email' prefers Temple/Username/Email Address over Personal Email.
    contact_email_col = _match_header(
        headers, mapping.contact_email, _CONTACT_EMAIL_PATTERNS
    )
    if contact_email_col:
        used.add(contact_email_col)

    email_col = _match_header(headers, mapping.email, _EMAIL_PATTERNS, exclude=used)
    if email_col is None and contact_email_col is not None and mapping.email is None:
        # Fallback if the form only has a single "Contact Email" column
        email_col = contact_email_col
        contact_email_col = None
    if email_col:
        used.add(email_col)

    first_name_col = _match_header(
        headers, mapping.first_name, _FIRST_NAME_PATTERNS, exclude=used
    )
    if first_name_col:
        used.add(first_name_col)

    last_name_col = _match_header(
        headers, mapping.last_name, _LAST_NAME_PATTERNS, exclude=used
    )
    if last_name_col:
        used.add(last_name_col)

    full_name_col = _match_header(
        headers, mapping.full_name, _FULL_NAME_PATTERNS, exclude=used
    )
    if full_name_col:
        used.add(full_name_col)

    timestamp_col = _match_header(
        headers, mapping.timestamp, _TIMESTAMP_PATTERNS, exclude=used
    )
    if timestamp_col:
        used.add(timestamp_col)

    access_role_col = _match_header(
        headers, mapping.access_role, _ACCESS_ROLE_PATTERNS, exclude=used
    )
    if access_role_col:
        used.add(access_role_col)

    member_role_col = _match_header(
        headers, mapping.member_role, _MEMBER_ROLE_PATTERNS, exclude=used
    )
    if member_role_col:
        used.add(member_role_col)

    member_title_col = _match_header(
        headers, mapping.member_title, _MEMBER_TITLE_PATTERNS, exclude=used
    )

    return {
        "email": email_col,
        "first_name": first_name_col,
        "last_name": last_name_col,
        "full_name": full_name_col,
        "timestamp": timestamp_col,
        "contact_email": contact_email_col,
        "access_role": access_role_col,
        "member_role": member_role_col,
        "member_title": member_title_col,
    }


def split_full_name(full_name: str) -> tuple[str, str]:
    """Split a full name into ``(first_name, last_name)`` cleanly."""
    cleaned = " ".join(full_name.strip().split())
    if not cleaned:
        return "", ""
    if "," in cleaned:
        parts = [p.strip() for p in cleaned.split(",", 1)]
        if parts[0] and parts[1]:
            return parts[1], parts[0]
    parts = cleaned.split(" ")
    if len(parts) == 1:
        return parts[0], ""
    return parts[0], " ".join(parts[1:])


def format_role(value: str, role_case: str) -> str:
    """Format a Suitable role enum according to ``upper`` or ``title`` style."""
    canonical = value.strip().upper().replace(" ", "_").replace("-", "_")
    if role_case == "title":
        return " ".join(part.capitalize() for part in canonical.split("_"))
    return canonical


def normalize_role_value(
    raw_value: str,
    default_value: str,
    valid_set: set[str],
    role_case: str,
    row_number: int,
    field_label: str,
    raw_email: str,
    raw_name: str,
) -> tuple[str, ValidationIssue | None]:
    """Validate and normalize a Suitable role value, falling back to default on invalid input."""
    cleaned = raw_value.strip()
    if not cleaned:
        return format_role(default_value, role_case), None

    canonical = cleaned.upper().replace(" ", "_").replace("-", "_")
    if canonical in valid_set:
        return format_role(canonical, role_case), None

    warning = ValidationIssue(
        row_number=row_number,
        severity="warning",
        code="INVALID_ROLE_FALLBACK",
        message=(
            f"Unrecognized {field_label} '{cleaned}'; defaulted to "
            f"'{format_role(default_value, role_case)}'."
        ),
        raw_email=raw_email,
        raw_name=raw_name,
    )
    return format_role(default_value, role_case), warning


def validate_and_normalize_email(
    raw_email: str,
    row_number: int,
    raw_name: str,
    val_cfg: ValidationConfig,
) -> tuple[str | None, list[ValidationIssue]]:
    """Validate and normalize a student's Suitable username email.

    Returns ``(normalized_email_or_None, issues)``. If an error issue is returned,
    ``normalized_email`` will be ``None`` (row should be rejected).
    """
    issues: list[ValidationIssue] = []
    cleaned = raw_email.strip().lower()

    if not cleaned:
        issues.append(
            ValidationIssue(
                row_number=row_number,
                severity="error",
                code="MISSING_EMAIL",
                message="Email / Username cell is blank.",
                raw_email=raw_email,
                raw_name=raw_name,
            )
        )
        return None, issues

    # Normalize bare Temple AccessNet IDs (e.g., "tua00001" -> "tua00001@temple.edu")
    if "@" not in cleaned and val_cfg.normalize_bare_accessnet:
        if _BARE_ACCESSNET_RE.match(cleaned):
            expanded = f"{cleaned}@temple.edu"
            issues.append(
                ValidationIssue(
                    row_number=row_number,
                    severity="info",
                    code="NORMALIZED_BARE_ACCESSNET",
                    message=f"Expanded bare AccessNet ID '{raw_email.strip()}' to '{expanded}'.",
                    raw_email=raw_email,
                    raw_name=raw_name,
                )
            )
            cleaned = expanded

    if not _EMAIL_RE.match(cleaned):
        issues.append(
            ValidationIssue(
                row_number=row_number,
                severity="error",
                code="INVALID_EMAIL_FORMAT",
                message=f"'{raw_email.strip()}' is not a valid email address.",
                raw_email=raw_email,
                raw_name=raw_name,
            )
        )
        return None, issues

    local_part, domain = cleaned.rsplit("@", 1)
    allowed = {d.strip().lower() for d in val_cfg.allowed_domains if d.strip()}
    if allowed and domain not in allowed:
        issues.append(
            ValidationIssue(
                row_number=row_number,
                severity="error",
                code="NON_TEMPLE_EMAIL",
                message=(
                    f"Domain '@{domain}' is not allowed for Suitable imports "
                    f"(expected {', '.join('@' + d for d in sorted(allowed))})."
                ),
                raw_email=raw_email,
                raw_name=raw_name,
            )
        )
        return None, issues

    # Check for suspected Temple email aliases (Suitable requires non-alias AccessNet usernames)
    if domain == "temple.edu" and not _BARE_ACCESSNET_RE.match(local_part):
        if "." in local_part:
            # Dotted Temple addresses like first.last@temple.edu are almost always aliases
            severity = "error" if val_cfg.quarantine_suspected_aliases else "warning"
            issues.append(
                ValidationIssue(
                    row_number=row_number,
                    severity=severity,
                    code="POSSIBLE_TEMPLE_ALIAS",
                    message=(
                        f"'{cleaned}' looks like a Temple email alias (firstname.lastname@temple.edu). "
                        "Suitable imports require the student's AccessNet username (e.g., tu#####@temple.edu)."
                    ),
                    raw_email=raw_email,
                    raw_name=raw_name,
                )
            )
            if val_cfg.quarantine_suspected_aliases:
                return None, issues
        else:
            # Non-dotted non-tu* Temple emails exist for some students/faculty (e.g., jstudent@temple.edu)
            issues.append(
                ValidationIssue(
                    row_number=row_number,
                    severity="warning",
                    code="NON_STANDARD_ACCESSNET",
                    message=(
                        f"'{cleaned}' does not match standard tuX#####@temple.edu format; "
                        "verify it matches their Suitable username if import skips them."
                    ),
                    raw_email=raw_email,
                    raw_name=raw_name,
                )
            )

    return cleaned, issues


def extract_names(
    row: dict[str, str],
    resolved_cols: dict[str, str | None],
    row_number: int,
    raw_email: str,
    val_cfg: ValidationConfig,
) -> tuple[str, str, list[ValidationIssue]]:
    """Extract first and last names and emit missing-name warnings/errors if configured."""
    issues: list[ValidationIssue] = []
    first_col = resolved_cols.get("first_name")
    last_col = resolved_cols.get("last_name")
    full_col = resolved_cols.get("full_name")

    first = row.get(first_col, "").strip() if first_col else ""
    last = row.get(last_col, "").strip() if last_col else ""

    if (not first or not last) and full_col:
        full_val = row.get(full_col, "").strip()
        if full_val:
            parsed_first, parsed_last = split_full_name(full_val)
            first = first or parsed_first
            last = last or parsed_last

    missing_parts: list[str] = []
    if not first:
        missing_parts.append("First Name")
    if not last:
        missing_parts.append("Last Name")

    if missing_parts:
        severity = "error" if val_cfg.require_names else "warning"
        issues.append(
            ValidationIssue(
                row_number=row_number,
                severity=severity,
                code="MISSING_NAME",
                message=f"Missing {' and '.join(missing_parts)}.",
                raw_email=raw_email,
                raw_name=f"{first} {last}".strip(),
            )
        )

    return first, last, issues


def build_roles(
    row: dict[str, str],
    resolved_cols: dict[str, str | None],
    defaults: DefaultsConfig,
    row_number: int,
    raw_email: str,
    raw_name: str,
) -> tuple[str, str, str, list[ValidationIssue]]:
    """Resolve Access Role, Member Role, and Member Title for a form row."""
    issues: list[ValidationIssue] = []

    raw_access = row.get(resolved_cols["access_role"], "") if resolved_cols.get("access_role") else ""
    access_role, warn1 = normalize_role_value(
        raw_access,
        defaults.access_role,
        VALID_ACCESS_ROLES,
        defaults.role_case,
        row_number,
        "Access Role",
        raw_email,
        raw_name,
    )
    if warn1:
        issues.append(warn1)

    raw_member = row.get(resolved_cols["member_role"], "") if resolved_cols.get("member_role") else ""
    member_role, warn2 = normalize_role_value(
        raw_member,
        defaults.member_role,
        VALID_MEMBER_ROLES,
        defaults.role_case,
        row_number,
        "Member Role",
        raw_email,
        raw_name,
    )
    if warn2:
        issues.append(warn2)

    raw_title = (
        row.get(resolved_cols["member_title"], "").strip()
        if resolved_cols.get("member_title")
        else ""
    )
    member_title = raw_title or defaults.member_title

    return access_role, member_role, member_title, issues
