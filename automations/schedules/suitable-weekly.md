# Scheduled Automation: Weekly Suitable Roster Sync

- **Cadence:** Every Friday at 4:00 PM ET (`0 16 * * 5`, `America/New_York`)
- **Backed By:** [`services/suitable-pipeline`](../../services/suitable-pipeline)
- **Notification Policy:** Quiet by default — uploads output files and emails a summary **only when new members or validation/quarantine issues are waiting**.

## Workflow

1. Fetch new responses from the club's Google Form response sheet (`YOUR_FORM_RESPONSE_SHEET_ID`).
2. Compare against the latest Suitable / Owl Connect roster export (`YOUR_ROSTER_EXPORT_FILE_ID`).
3. Normalize bare Temple AccessNet IDs, validate `@temple.edu` domains, and deduplicate by `duplicate_strategy` (`latest`).
4. Export:
   - `TUDev_Suitable_Import_YYYY-MM-DD.csv` (exact 5-column Suitable import schema)
   - `TUDev_Suitable_Report_YYYY-MM-DD.md` (summary of added, skipped, and quarantined rows)
5. Upload both artifacts to the club's `Suitable Stuff/` Google Drive folder (`YOUR_SUITABLE_DRIVE_FOLDER_ID`) for one-click upload inside Suitable (behind Temple SSO/Duo).
