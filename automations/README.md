# Automations & Operational Assets (Tracks C & E)

This directory contains the non-service automation assets that bridge TUDev's code repositories with university platforms protected by SSO/Duo 2FA and recurring semester schedules.

## Contents

- [`25live-bookmarklet/tudev_25live_bookmarklet.html`](25live-bookmarklet/tudev_25live_bookmarklet.html) — Self-contained HTML generator for a local browser bookmarklet that autofills Temple University's 25Live room reservation form after the user signs in via SSO + Duo.
- [`schedules/25live-guardrail.md`](schedules/25live-guardrail.md) — Specification for the recurring Mon/Thu 9:00 AM ET guardrail automation (T-28/T-14 booking briefs, T-11 escalation, T-3 study room check, T-7 STARS/advisor reminders).
- [`schedules/suitable-weekly.md`](schedules/suitable-weekly.md) — Specification for the recurring Friday 4:00 PM ET Suitable roster sync automation.

## Track E — Reusable Operations Handbook (8-Tab Google Doc)

Operational copy templates live in a single tabbed Google Doc owned by the club Google account and are mirrored in `services/announce`:

1. `25Live Booking Brief`
2. `Officer Meeting Notes`
3. `Advisor & Officer Emails`
4. `Outlook & Teams .ics Bridge`
5. `Workshop Announcements`
6. `Collab & Partner Events`
7. `CST Dept & Newsletter Email`
8. `Post-Workshop Recap`
