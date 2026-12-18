"""Tests for pure-stdlib XLSX/CSV readers and Suitable roster loader."""

from __future__ import annotations

import zipfile
from pathlib import Path

from tudev_suitable.readers import (
    load_suitable_roster,
    read_csv_rows,
    read_template_headers,
    read_xlsx_rows,
)


def _create_inline_str_xlsx(path: Path, rows: list[list[tuple[str, str]]]) -> Path:
    """Create a minimal XLSX file using inlineStr (matching Suitable's export format)."""
    row_xml_parts = []
    for r_idx, cells in enumerate(rows, start=1):
        cell_xml = []
        for col_letter, value in cells:
            escaped = (
                value.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
            )
            cell_xml.append(
                f'<c r="{col_letter}{r_idx}" t="inlineStr"><is><t>{escaped}</t></is></c>'
            )
        row_xml_parts.append(f'<row r="{r_idx}">{"".join(cell_xml)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(row_xml_parts)}</sheetData>'
        "</worksheet>"
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Members" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>'
        "</Relationships>"
    )

    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", rels_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return path


def _create_shared_strings_xlsx(path: Path) -> Path:
    """Create a minimal XLSX file using sharedStrings + sparse omitted cells."""
    ss_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<si><t>Username</t></si>"
        "<si><t>First Name</t></si>"
        "<si><t>Contact Email</t></si>"
        "<si><t>tua11111@temple.edu</t></si>"
        "<si><t>Ada</t></si>"
        "<si><t>alt@temple.edu</t></si>"
        "</sst>"
    )
    # Note column B is skipped on row 2 (A2=0, C2=5) to test sparse coordinate handling
    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        "<sheetData>"
        '<row r="1">'
        '<c r="A1" t="s"><v>0</v></c>'
        '<c r="B1" t="s"><v>1</v></c>'
        '<c r="C1" t="s"><v>2</v></c>'
        "</row>"
        '<row r="2">'
        '<c r="A2" t="s"><v>3</v></c>'
        '<c r="C2" t="s"><v>5</v></c>'
        "</row>"
        "</sheetData>"
        "</worksheet>"
    )
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("xl/sharedStrings.xml", ss_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return path


def test_read_inline_str_xlsx_and_load_suitable_roster(tmp_path: Path) -> None:
    xlsx = _create_inline_str_xlsx(
        tmp_path / "StudentOrgMembers_Export_TUDev.xlsx",
        [
            [
                ("A", "Username"),
                ("B", "Student Org Access Role\n(i.e. MANAGER, LEADER, or MEMBER)"),
                (
                    "C",
                    "Student Org Member Role\n"
                    "(i.e. MEMBER, ADVISOR, OFFICER, POINT_OF_CONTACT, or OTHER)",
                ),
                ("D", "Member Title"),
                ("E", "RESERVED"),
                ("F", "First Name"),
                ("G", "Last Name"),
                ("H", "Contact Email"),
                ("I", "Date Added"),
            ],
            [
                ("A", "tua10001@temple.edu"),
                ("B", "Manager"),
                ("C", "Point Of Contact"),
                ("D", "President"),
                ("E", ""),
                ("F", "Jane"),
                ("G", "Doe"),
                ("H", ""),
                ("I", "05/05/2026"),
            ],
            [
                ("A", "tub20002@temple.edu"),
                ("B", "Member"),
                ("C", "Member"),
                ("D", "Member"),
                ("F", "John"),
                ("G", "Smith"),
                ("H", "tub20002@temple.edu"),
                ("I", "07/29/2025"),
            ],
        ],
    )

    members = load_suitable_roster(xlsx)
    assert len(members) == 2
    assert members[0].normalized_username == "tua10001@temple.edu"
    assert members[0].member_title == "President"
    assert members[1].first_name == "John"
    assert members[1].normalized_contact_email == "tub20002@temple.edu"

    raw_headers = read_template_headers(xlsx)
    assert raw_headers[1].startswith("Student Org Access Role\n")


def test_read_shared_strings_sparse_cells(tmp_path: Path) -> None:
    xlsx = _create_shared_strings_xlsx(tmp_path / "sparse.xlsx")
    rows = read_xlsx_rows(xlsx)
    assert rows == [
        ["Username", "First Name", "Contact Email"],
        ["tua11111@temple.edu", "", "alt@temple.edu"],
    ]


def test_read_csv_utf8_bom(tmp_path: Path) -> None:
    csv_file = tmp_path / "bom.csv"
    csv_file.write_bytes("\ufeffEmail Address,First Name,Last Name\ntua12345@temple.edu,Alex,Kim\n".encode("utf-8"))
    rows = read_csv_rows(csv_file)
    assert rows[0][0] == "Email Address"
    assert rows[1] == ["tua12345@temple.edu", "Alex", "Kim"]
