"""Pure-stdlib readers for XLSX (inlineStr & sharedStrings), CSV, and Suitable roster exports."""

from __future__ import annotations

import csv
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from .models import RosterMember

_MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
_CELL_REF_RE = re.compile(r"^([A-Za-z]+)(\d+)$")


def _col_letters_to_index(col_letters: str) -> int:
    """Convert Excel column letters (A -> 0, Z -> 25, AA -> 26) to a 0-based index."""
    result = 0
    for ch in col_letters.upper():
        result = result * 26 + (ord(ch) - ord("A") + 1)
    return result - 1


def _resolve_worksheet_path(zf: zipfile.ZipFile, sheet_name: str | None) -> str:
    """Resolve the XML path of the first (or named) worksheet inside an XLSX archive."""
    names = set(zf.namelist())
    if "xl/workbook.xml" not in names:
        if "xl/worksheets/sheet1.xml" in names:
            return "xl/worksheets/sheet1.xml"
        raise ValueError("Invalid XLSX archive: missing xl/workbook.xml and sheet1.xml.")

    wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
    sheets = wb_root.findall(f".//{{{_MAIN_NS}}}sheet")
    if not sheets:
        raise ValueError("XLSX workbook contains no worksheets.")

    target_sheet = None
    if sheet_name is None:
        target_sheet = sheets[0]
    else:
        for sheet in sheets:
            if sheet.attrib.get("name", "").strip().lower() == sheet_name.strip().lower():
                target_sheet = sheet
                break
        if target_sheet is None:
            available = [s.attrib.get("name", "") for s in sheets]
            raise ValueError(f"Worksheet '{sheet_name}' not found. Available sheets: {available}")

    rel_id = target_sheet.attrib.get(f"{{{_REL_NS}}}id")
    if rel_id and "xl/_rels/workbook.xml.rels" in names:
        rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        for rel in rels_root.findall(f".//{{{_PKG_REL_NS}}}Relationship"):
            if rel.attrib.get("Id") == rel_id:
                target = rel.attrib.get("Target", "").lstrip("/")
                if not target.startswith("xl/"):
                    target = f"xl/{target}"
                if target in names:
                    return target

    if "xl/worksheets/sheet1.xml" in names:
        return "xl/worksheets/sheet1.xml"
    raise ValueError("Could not resolve worksheet XML path inside XLSX archive.")


def read_xlsx_rows(path: str | Path, sheet_name: str | None = None) -> list[list[str]]:
    """Read all rows from an XLSX file as lists of strings without external dependencies.

    Properly handles both ``inlineStr`` (used by Suitable exports) and ``sharedStrings``,
    as well as sparse cell coordinates (e.g., omitted empty cells).
    """
    xlsx_path = Path(path)
    if not xlsx_path.exists():
        raise FileNotFoundError(f"XLSX file not found: {xlsx_path}")

    with zipfile.ZipFile(xlsx_path, "r") as zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(f"{{{_MAIN_NS}}}si"):
                text = "".join(t.text or "" for t in si.iter(f"{{{_MAIN_NS}}}t"))
                shared_strings.append(text)

        ws_path = _resolve_worksheet_path(zf, sheet_name)
        ws_root = ET.fromstring(zf.read(ws_path))

        rows: list[list[str]] = []
        for row_el in ws_root.findall(f".//{{{_MAIN_NS}}}row"):
            row_values: list[str] = []
            for cell_el in row_el.findall(f"{{{_MAIN_NS}}}c"):
                ref = cell_el.attrib.get("r", "")
                match = _CELL_REF_RE.match(ref)
                if match:
                    col_idx = _col_letters_to_index(match.group(1))
                else:
                    col_idx = len(row_values)

                while len(row_values) <= col_idx:
                    row_values.append("")

                cell_type = cell_el.attrib.get("t", "")
                if cell_type == "inlineStr":
                    val = "".join(t.text or "" for t in cell_el.iter(f"{{{_MAIN_NS}}}t"))
                elif cell_type == "s":
                    v_el = cell_el.find(f"{{{_MAIN_NS}}}v")
                    if v_el is not None and v_el.text is not None:
                        idx = int(v_el.text)
                        val = shared_strings[idx] if 0 <= idx < len(shared_strings) else ""
                    else:
                        val = ""
                elif cell_type == "b":
                    v_el = cell_el.find(f"{{{_MAIN_NS}}}v")
                    val = "TRUE" if (v_el is not None and v_el.text == "1") else "FALSE"
                else:
                    v_el = cell_el.find(f"{{{_MAIN_NS}}}v")
                    val = v_el.text if (v_el is not None and v_el.text is not None) else ""

                row_values[col_idx] = val
            rows.append(row_values)

    return rows


def read_csv_rows(path: str | Path) -> list[list[str]]:
    """Read all rows from a UTF-8 (or UTF-8-SIG BOM) CSV file."""
    csv_path = Path(path)
    if not csv_path.exists():
        raise FileNotFoundError(f"CSV file not found: {csv_path}")

    with csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        return [list(row) for row in csv.reader(fh)]


def read_tabular_file(
    path: str | Path, sheet_name: str | None = None
) -> tuple[list[str], list[dict[str, str]]]:
    """Read a CSV or XLSX file into ``(headers, list_of_row_dicts)``."""
    file_path = Path(path)
    suffix = file_path.suffix.lower()
    if suffix == ".xlsx":
        raw_rows = read_xlsx_rows(file_path, sheet_name=sheet_name)
    elif suffix in {".csv", ".tsv", ".txt"}:
        raw_rows = read_csv_rows(file_path)
    else:
        raise ValueError(f"Unsupported tabular file format '{suffix}' for {file_path}.")

    if not raw_rows:
        return [], []

    headers = [h.strip() for h in raw_rows[0]]
    records: list[dict[str, str]] = []
    for raw_row in raw_rows[1:]:
        row_dict: dict[str, str] = {}
        for idx, header in enumerate(headers):
            if not header:
                continue
            row_dict[header] = raw_row[idx].strip() if idx < len(raw_row) else ""
        records.append(row_dict)
    return headers, records


def read_template_headers(path: str | Path, sheet_name: str | None = None) -> list[str]:
    """Return the exact raw Row 1 header strings from a Suitable CSV/XLSX template."""
    file_path = Path(path)
    suffix = file_path.suffix.lower()
    if suffix == ".xlsx":
        rows = read_xlsx_rows(file_path, sheet_name=sheet_name)
    elif suffix == ".csv":
        rows = read_csv_rows(file_path)
    else:
        raise ValueError(f"Unsupported template file format '{suffix}'. Use .csv or .xlsx.")
    if not rows or not any(cell.strip() for cell in rows[0]):
        raise ValueError(f"Template file {file_path} has an empty header row.")
    return rows[0]


def _find_roster_header(headers: list[str], prefix: str) -> str | None:
    target = prefix.lower()
    for header in headers:
        first_line = header.splitlines()[0].strip().lower() if header else ""
        if first_line == target or first_line.startswith(target):
            return header
    return None


def load_suitable_roster(
    path: str | Path, sheet_name: str | None = None
) -> list[RosterMember]:
    """Load existing TU Dev members from a Suitable export (.xlsx or .csv)."""
    headers, rows = read_tabular_file(path, sheet_name=sheet_name)
    if not headers:
        return []

    username_col = _find_roster_header(headers, "username")
    if username_col is None:
        raise ValueError(
            f"Suitable roster file {path} is missing a 'Username' column. Found: {headers}"
        )

    access_col = _find_roster_header(headers, "student org access role")
    member_role_col = _find_roster_header(headers, "student org member role")
    title_col = _find_roster_header(headers, "member title")
    reserved_col = _find_roster_header(headers, "reserved") or _find_roster_header(
        headers, "access update"
    )
    first_col = _find_roster_header(headers, "first name")
    last_col = _find_roster_header(headers, "last name")
    contact_col = _find_roster_header(headers, "contact email")
    date_col = _find_roster_header(headers, "date added")

    members: list[RosterMember] = []
    for row in rows:
        username = row.get(username_col, "").strip()
        if not username:
            continue
        members.append(
            RosterMember(
                username=username,
                access_role=row.get(access_col, "").strip() if access_col else "",
                member_role=row.get(member_role_col, "").strip() if member_role_col else "",
                member_title=row.get(title_col, "").strip() if title_col else "",
                reserved=row.get(reserved_col, "").strip() if reserved_col else "",
                first_name=row.get(first_col, "").strip() if first_col else "",
                last_name=row.get(last_col, "").strip() if last_col else "",
                contact_email=row.get(contact_col, "").strip() if contact_col else "",
                date_added=row.get(date_col, "").strip() if date_col else "",
            )
        )
    return members
