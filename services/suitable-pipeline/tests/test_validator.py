"""Tests for column detection, Temple email/alias validation, name parsing, and roles."""

from __future__ import annotations

from tudev_suitable.config import ColumnMapping, DefaultsConfig, ValidationConfig
from tudev_suitable.validator import (
    build_roles,
    extract_names,
    resolve_form_columns,
    split_full_name,
    validate_and_normalize_email,
)


def test_resolve_form_columns_standard_google_form() -> None:
    headers = [
        "Timestamp",
        "Temple Email Address (tu#####@temple.edu)",
        "First Name",
        "Last Name",
        "Personal Email (optional)",
    ]
    resolved = resolve_form_columns(headers, ColumnMapping())
    assert resolved["timestamp"] == "Timestamp"
    assert resolved["email"] == "Temple Email Address (tu#####@temple.edu)"
    assert resolved["first_name"] == "First Name"
    assert resolved["last_name"] == "Last Name"
    assert resolved["contact_email"] == "Personal Email (optional)"


def test_resolve_form_columns_combined_full_name() -> None:
    headers = ["Submitted", "Full Name", "AccessNet Email"]
    resolved = resolve_form_columns(headers, ColumnMapping())
    assert resolved["email"] == "AccessNet Email"
    assert resolved["full_name"] == "Full Name"
    assert resolved["first_name"] is None
    assert resolved["last_name"] is None


def test_split_full_name() -> None:
    assert split_full_name("Ada Lovelace") == ("Ada", "Lovelace")
    assert split_full_name("Mary Jane Watson") == ("Mary", "Jane Watson")
    assert split_full_name("Lovelace, Ada") == ("Ada", "Lovelace")
    assert split_full_name("Cher") == ("Cher", "")


def test_validate_email_bare_accessnet_expansion() -> None:
    email, issues = validate_and_normalize_email(
        "  TUS98765 ", 2, "Alex Lee", ValidationConfig()
    )
    assert email == "tus98765@temple.edu"
    assert len(issues) == 1
    assert issues[0].severity == "info"
    assert issues[0].code == "NORMALIZED_BARE_ACCESSNET"


def test_validate_email_rejects_non_temple_and_invalid() -> None:
    email, issues = validate_and_normalize_email(
        "student@gmail.com", 3, "Bob", ValidationConfig()
    )
    assert email is None
    assert issues[0].code == "NON_TEMPLE_EMAIL"
    assert issues[0].severity == "error"

    email2, issues2 = validate_and_normalize_email(
        "not-an-email", 4, "Bob", ValidationConfig()
    )
    assert email2 is None
    assert issues2[0].code == "INVALID_EMAIL_FORMAT"


def test_validate_email_temple_alias_warning_vs_quarantine() -> None:
    # Default: include with warning
    email, issues = validate_and_normalize_email(
        "jane.doe@temple.edu", 5, "Jane Doe", ValidationConfig(quarantine_suspected_aliases=False)
    )
    assert email == "jane.doe@temple.edu"
    assert issues[0].code == "POSSIBLE_TEMPLE_ALIAS"
    assert issues[0].severity == "warning"

    # Quarantine mode: reject
    email_q, issues_q = validate_and_normalize_email(
        "jane.doe@temple.edu", 5, "Jane Doe", ValidationConfig(quarantine_suspected_aliases=True)
    )
    assert email_q is None
    assert issues_q[0].code == "POSSIBLE_TEMPLE_ALIAS"
    assert issues_q[0].severity == "error"


def test_validate_non_dotted_non_tu_temple_email() -> None:
    email, issues = validate_and_normalize_email(
        "jstudent@temple.edu", 6, "J Student", ValidationConfig()
    )
    assert email == "jstudent@temple.edu"
    assert issues[0].code == "NON_STANDARD_ACCESSNET"
    assert issues[0].severity == "warning"


def test_extract_names_and_roles() -> None:
    resolved = {
        "first_name": None,
        "last_name": None,
        "full_name": "Full Name",
        "access_role": "Access Role",
        "member_role": "Member Role",
        "member_title": "Title",
    }
    first, last, n_issues = extract_names(
        {"Full Name": "Grace Hopper"}, resolved, 2, "tug11111@temple.edu", ValidationConfig()
    )
    assert (first, last) == ("Grace", "Hopper")
    assert n_issues == []

    access, member, title, r_issues = build_roles(
        {"Access Role": "leader", "Member Role": "Point Of Contact", "Title": "Treasurer"},
        resolved,
        DefaultsConfig(role_case="upper"),
        2,
        "tug11111@temple.edu",
        "Grace Hopper",
    )
    assert (access, member, title) == ("LEADER", "POINT_OF_CONTACT", "Treasurer")
    assert r_issues == []

    access_t, member_t, _, _ = build_roles(
        {"Access Role": "leader", "Member Role": "point_of_contact", "Title": ""},
        resolved,
        DefaultsConfig(role_case="title"),
        2,
        "tug11111@temple.edu",
        "Grace Hopper",
    )
    assert (access_t, member_t) == ("Leader", "Point Of Contact")
