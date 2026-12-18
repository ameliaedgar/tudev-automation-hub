# Scheduled Automation: 25Live Room-Booking Guardrail

- **Cadence:** Every Monday and Thursday at 9:00 AM ET (`0 9 * * 1,4`, `America/New_York`)
- **Active Window:** Academic semester (e.g., Jan – May)
- **Notification Policy:** Quiet by default — sends a digest email (from the club Gmail account via Composio MCP) **only when action items exist**.

## Checks Performed

1. **T-28 Days (Collab / Large Events):** Flag upcoming collaborations or large workshops to confirm partner details, space requirements, and guest speakers.
2. **T-14 Days (Standard Workshop Warning):** Temple University's 25Live requires at least **10 days advance notice** for room reservations. At T-14, generate a pre-filled 25Live booking brief (room preferences, headcount, A/V, setup/teardown buffer, description) for any unbooked event in `Events_25Live`.
3. **T-11 Days (Escalation):** Escalate any still-unbooked event 24 hours before the hard 10-day cutoff.
4. **T-3 Days (Officer Meetings & Hangouts):** Remind officers to book a small study room / SERC room if not yet reserved.
5. **T-7 Days (STARS & Advisor):** Surface unassigned STARS coverage items and upcoming faculty advisor check-in or compliance deadlines from `Advisor_Paperwork`.

## Data Sources
- Master Schedule & Ops Control Sheet (`YOUR_MASTER_SHEET_ID`): `Events_25Live`, `Officer_Meetings`, `STARS_Coverage`, `Advisor_Paperwork`
- Shared Club Google Calendar (`tudev-ops@example.com`)
