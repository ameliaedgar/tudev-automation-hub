"""Core deduplication and delta-generation pipeline for TU Dev Suitable imports."""

from __future__ import annotations

import datetime as dt

from .config import PipelineConfig
from .models import (
    NewMemberRecord,
    PipelineResult,
    RosterMember,
    SkippedRecord,
    ValidationIssue,
)
from .validator import (
    build_roles,
    extract_names,
    resolve_form_columns,
    validate_and_normalize_email,
)


def _format_date_added(run_date: dt.date) -> str:
    """Format date as MM/DD/YYYY matching Suitable's StudentOrgMembers export."""
    return run_date.strftime("%m/%d/%Y")


def run_pipeline(
    form_headers: list[str],
    form_rows: list[dict[str, str]],
    existing_roster: list[RosterMember],
    config: PipelineConfig,
    previously_exported: set[str] | None = None,
    run_date: dt.date | None = None,
) -> PipelineResult:
    """Validate, normalize, and deduplicate form sign-ups against the Suitable roster."""
    config.validate()
    effective_date = run_date or dt.date.today()
    run_date_iso = effective_date.isoformat()
    date_added_str = _format_date_added(effective_date)

    resolved_cols = resolve_form_columns(form_headers, config.column_mapping)
    if resolved_cols.get("email") is None:
        raise ValueError(
            "Could not detect an Email / Username column in the Google Form Sheet. "
            f"Available headers: {form_headers}. "
            "Set 'column_mapping.email' in config.json or pass --email-col."
        )

    # Index existing roster by both Username and Contact Email (case-insensitive)
    roster_lookup: dict[str, RosterMember] = {}
    for member in existing_roster:
        if member.normalized_username:
            roster_lookup[member.normalized_username] = member
        if member.normalized_contact_email:
            roster_lookup.setdefault(member.normalized_contact_email, member)

    prior_exported_norm = {e.strip().lower() for e in (previously_exported or set()) if e.strip()}

    result = PipelineResult(
        run_date=run_date_iso,
        total_form_rows=len(form_rows),
        existing_roster_count=len(existing_roster),
        resolved_columns=resolved_cols,
    )

    email_col = resolved_cols["email"]
    ts_col = resolved_cols.get("timestamp")
    contact_col = resolved_cols.get("contact_email")

    # Track unique new members seen within this Google Form run
    seen_in_form: dict[str, NewMemberRecord] = {}
    ordered_usernames: list[str] = []

    for idx, row in enumerate(form_rows, start=2):  # Spreadsheet row 2 = first data row
        # Skip completely empty trailing rows quietly
        if not any(v.strip() for v in row.values()):
            continue

        raw_email = row.get(email_col, "") if email_col else ""
        # Pre-extract raw name string for clearer diagnostic messages
        first_preview = (
            row.get(resolved_cols["first_name"], "").strip()
            if resolved_cols.get("first_name")
            else ""
        )
        last_preview = (
            row.get(resolved_cols["last_name"], "").strip()
            if resolved_cols.get("last_name")
            else ""
        )
        full_preview = (
            row.get(resolved_cols["full_name"], "").strip()
            if resolved_cols.get("full_name")
            else ""
        )
        raw_name_preview = f"{first_preview} {last_preview}".strip() or full_preview

        normalized_email, email_issues = validate_and_normalize_email(
            raw_email=raw_email,
            row_number=idx,
            raw_name=raw_name_preview,
            val_cfg=config.validation,
        )

        # Record info issues immediately
        for issue in email_issues:
            if issue.severity == "info":
                result.infos.append(issue)

        if normalized_email is None:
            for issue in email_issues:
                if issue.severity == "error":
                    result.rejected.append(issue)
            continue

        # 1. Check against existing Suitable roster
        if normalized_email in roster_lookup:
            existing = roster_lookup[normalized_email]
            existing_name = f"{existing.first_name} {existing.last_name}".strip()
            detail = (
                f"Already on Suitable roster as '{existing.username}'"
                + (f" ({existing_name})" if existing_name else "")
                + (f", added {existing.date_added}" if existing.date_added else "")
                + "."
            )
            result.skipped_roster_duplicates.append(
                SkippedRecord(
                    source_row=idx,
                    username=normalized_email,
                    reason_code="ALREADY_IN_ROSTER",
                    detail=detail,
                    raw_name=raw_name_preview,
                )
            )
            continue

        # 2. Check against previously exported batch state ledger
        if normalized_email in prior_exported_norm:
            result.skipped_state_duplicates.append(
                SkippedRecord(
                    source_row=idx,
                    username=normalized_email,
                    reason_code="ALREADY_EXPORTED",
                    detail="Already included in a previous delta CSV batch (pending fresh Suitable export).",
                    raw_name=raw_name_preview,
                )
            )
            continue

        # 3. Extract names & roles
        first_name, last_name, name_issues = extract_names(
            row=row,
            resolved_cols=resolved_cols,
            row_number=idx,
            raw_email=raw_email,
            val_cfg=config.validation,
        )
        if any(i.severity == "error" for i in name_issues):
            for issue in name_issues:
                if issue.severity == "error":
                    result.rejected.append(issue)
            continue

        access_role, member_role, member_title, role_issues = build_roles(
            row=row,
            resolved_cols=resolved_cols,
            defaults=config.defaults,
            row_number=idx,
            raw_email=raw_email,
            raw_name=f"{first_name} {last_name}".strip(),
        )

        row_warnings: list[ValidationIssue] = [
            i for i in (*email_issues, *name_issues, *role_issues) if i.severity == "warning"
        ]

        contact_email = row.get(contact_col, "").strip().lower() if contact_col else ""
        source_ts = row.get(ts_col, "").strip() if ts_col else ""

        candidate = NewMemberRecord(
            source_row=idx,
            username=normalized_email,
            access_role=access_role,
            member_role=member_role,
            member_title=member_title,
            first_name=first_name,
            last_name=last_name,
            contact_email=contact_email,
            date_added=date_added_str,
            access_update=config.defaults.access_update,
            source_timestamp=source_ts,
            warnings=row_warnings,
        )

        # 4. Deduplicate within the Google Form itself
        if normalized_email in seen_in_form:
            prev = seen_in_form[normalized_email]
            if config.validation.duplicate_strategy == "latest":
                # Preserve non-empty names/contact email from earlier row if newer row left them blank
                if not candidate.first_name and prev.first_name:
                    candidate.first_name = prev.first_name
                if not candidate.last_name and prev.last_name:
                    candidate.last_name = prev.last_name
                if not candidate.contact_email and prev.contact_email:
                    candidate.contact_email = prev.contact_email
                # Re-filter missing-name warning if earlier row supplied the missing name
                if candidate.first_name and candidate.last_name:
                    candidate.warnings = [
                        w for w in candidate.warnings if w.code != "MISSING_NAME"
                    ]
                seen_in_form[normalized_email] = candidate
                result.skipped_form_duplicates.append(
                    SkippedRecord(
                        source_row=prev.source_row,
                        username=normalized_email,
                        reason_code="INTRA_FORM_DUPLICATE",
                        detail=f"Superseded by later form submission at row {idx}.",
                        raw_name=f"{prev.first_name} {prev.last_name}".strip(),
                    )
                )
            else:
                # Keep earliest submission, fill blank names from later submission if helpful
                if not prev.first_name and candidate.first_name:
                    prev.first_name = candidate.first_name
                if not prev.last_name and candidate.last_name:
                    prev.last_name = candidate.last_name
                if not prev.contact_email and candidate.contact_email:
                    prev.contact_email = candidate.contact_email
                if prev.first_name and prev.last_name:
                    prev.warnings = [w for w in prev.warnings if w.code != "MISSING_NAME"]
                result.skipped_form_duplicates.append(
                    SkippedRecord(
                        source_row=idx,
                        username=normalized_email,
                        reason_code="INTRA_FORM_DUPLICATE",
                        detail=f"Duplicate of earlier form submission at row {prev.source_row}.",
                        raw_name=raw_name_preview,
                    )
                )
            continue

        seen_in_form[normalized_email] = candidate
        ordered_usernames.append(normalized_email)

    # Finalize ordered new members & aggregate active warnings
    for uname in ordered_usernames:
        member = seen_in_form[uname]
        result.new_members.append(member)
        result.warnings.extend(member.warnings)

    return result
