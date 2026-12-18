# TU Dev Suitable Member CSV Pipeline

Automated **Google Form → Suitable / Owl Connect** member import pipeline for **TU Dev (Temple University)**.

Pulls student sign-ups from the club's Google Form Response Sheet, validates Temple University emails and AccessNet formats, deduplicates against the current Suitable roster (`StudentOrgMembers_Export_TUDev.xlsx`), and outputs:

1. A **new-members-only delta CSV** formatted for Suitable's **Import New Members** tool (`TUDev_Suitable_Import_YYYY-MM-DD.csv`).
2. A **Markdown & JSON Validation Report** (`TUDev_Suitable_Report_YYYY-MM-DD.md`) listing new members, skipped duplicates, rejected non-Temple emails, suspected Temple alias warnings (`first.last@temple.edu`), missing names, and a Suitable upload checklist.

Zero third-party runtime dependencies (pure Python 3.10+ stdlib). Integrates directly with the `gsheets` and `gdrive` CLIs, and also supports local `.csv` / `.xlsx` dry runs.

---

## Quick Start

### 1. Install (editable or standard)

```bash
pip install -e .
```

### 2. Initialize `config.json` with your Google Form Response Sheet

```bash
tudev-suitable init-config --form-sheet "https://docs.google.com/spreadsheets/d/<YOUR_SHEET_ID>/edit"
```

This creates `config.json` (git-ignored) pre-populated with TU Dev's Google Drive IDs:
- `TUDev/Suitable Stuff/` folder: `YOUR_SUITABLE_DRIVE_FOLDER_ID`
- `StudentOrgMembers_Export_TUDev.xlsx`: `YOUR_ROSTER_EXPORT_FILE_ID`

### 3. Run the Pipeline

**Local dry run (downloads latest Suitable roster + exports Form Sheet, writes locally to `./output`):**

```bash
tudev-suitable run --config config.json
```

**Run and upload CSV + Validation Report directly to `TUDev/Suitable Stuff/` on Google Drive:**

```bash
tudev-suitable run --config config.json --upload --update-state
```

**One-off run without a config file:**

```bash
tudev-suitable run \
  --form-sheet "https://docs.google.com/spreadsheets/d/<YOUR_SHEET_ID>/edit" \
  --latest-roster \
  --upload
```

**Inspect the live Suitable roster export on Google Drive:**

```bash
tudev-suitable inspect-roster
```

---

## Validation & Deduplication Rules

| Check | Behavior |
| :--- | :--- |
| **Column auto-detection** | Automatically detects Email/Username, First/Last/Full Name, Timestamp, Contact Email, and optional Role/Title columns (overridable via `config.json` or `--email-col`). |
| **Bare AccessNet auto-fix** | If a student submits `tus12345` without `@temple.edu`, auto-expands to `tus12345@temple.edu` and logs an `INFO` auto-fix. |
| **Domain validation** | Rejects blank, malformed, or non-`@temple.edu` addresses (e.g., `@gmail.com`) into the Rejected table of the report. |
| **Temple alias detection** | Flags dotted addresses like `first.last@temple.edu` as `POSSIBLE_TEMPLE_ALIAS` warnings (Suitable requires non-alias AccessNet usernames). Pass `--quarantine-aliases` to exclude them from the import CSV until verified. |
| **Roster deduplication** | Case-insensitive match against both `Username` and `Contact Email` in `StudentOrgMembers_Export_TUDev.xlsx`. |
| **Intra-form deduplication** | Deduplicates repeat submissions inside the Form Sheet (keeps `latest` by default while preserving non-empty names from earlier submissions). |
| **Prior-batch state ledger** | Optional `--state-file` / `--update-state` prevents re-exporting already-batched students between Suitable roster re-exports, and automatically prunes them once confirmed in a fresh Suitable export. |

---

## Output CSV Schemas

- **`--schema import` (default):** 5-column Leader/Manager Suitable import schema:
  `Username`, `Student Org Access Role`, `Student Org Member Role`, `Member Title`, `Access Update`
- **`--schema export`:** Exact 9-column schema matching `StudentOrgMembers_Export_TUDev.xlsx`.
- **`--schema template --template <file.csv|xlsx>`:** Copies the exact Row 1 headers from the template downloaded directly from Suitable's UI (`Download student org membership import template`).

---

## Privacy & Git Safety

Real student exports (`*.csv`, `*.xlsx`), `./output/`, `./state/`, and `config.json` are strictly excluded in `.gitignore` so student PII is never committed to version control.

---

## Development & Tests

```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
.venv/bin/pytest -v
```
