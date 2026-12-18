# TUDev Officer Portal

Handoff-ready operations web app for **TU Dev (Temple University)** officers—built with **Next.js (App Router)**, **TypeScript**, **Vanilla CSS**, **Auth.js (Google Sign-In)**, and the **Google Sheets & Calendar APIs**.

## Why This Architecture?
- **Sheet-as-Database:** Reads and writes directly to the club's Google Sheet (`TUDev Spring 2027 Master Schedule & Ops Control`) and mirrors `tudev-ops@example.com`. Zero external database to pay for or maintain.
- **Zero-Redeploy Officer Turnover:** Login access is checked dynamically against the `Roster_Defaults` tab in Google Sheets (`tudev-ops@example.com` is always permitted as fallback super-admin).
- **25Live 10-Day Guardrails:** Automatic `T-14` / `T-28` prep windows, `T-11` escalation alerts, `T-10` hard cutoffs, pre-filled SERC classroom briefs, and a client-side **25Live Autofill Bookmarklet** (works cleanly after Temple SSO + Duo 2FA).
- **Strict Draft-and-Approve:** Advisor emails and external announcements are drafted for President review and never sent automatically.

## Features
- **`/` — Mission Control (Default Landing Page After Login):** Executive at-a-glance command center with Next 25Live Hard Cutoff & instant brief drawer, 25Live Readiness breakdown, STARS 1,000-pt progress, Unified Spring 2027 Operations Radar, Next Workshop Spotlight, Immediate Officer Action Items (including Weekly Hangout small-room reminders), Temple Spring 2027 & Constitution guardrails, and Multi-Track Hub status.
- **`/schedule` — Schedule & Calendar:** Full-width embedded `tudev-ops@example.com` Google Calendar (Month / Week / Agenda + clickable Sheet Month Grid) paired with the Spring 2027 25Live booking queue.
- **`/hangouts` — Weekly Hangouts:** Dedicated small-room booking tracker (Charles Library / SERC / TECH Center, 6–15 ppl) for weekly informal club hangouts & study jams, with T-4 booking reminders, 1-click room confirmation, inline hangout creation, and Draft-and-Approve Discord invite copy synced to the `Weekly_Hangouts` sheet tab.
- **`/announcements` — Workshop Launch & Announcements Studio (Track B):** Full 5-step workflow on one page: (1) Confirm workshop topic & date → sync straight to `Events_25Live` and `tudev-ops@example.com` Google Calendar, (2) Read multi-tab `TUDev Spring 2027 Workshop Planning` Google Doc, (3) Craft 5 TUDev-Discord-Bot-style AI drafts (`gemini-3.5-flash-lite`) + refine via an interactive Feedback & Suggestions Box, (4) Auto-format all 5 platforms + live branded TUDev PNG flyers (`1080×1080` & `1200×630`), and (5) President-only **Approve & Auto-Publish** across Discord (`#announcements` + `#social-media-posts`), Club Gmail (`tudev-ops@example.com`), Directus CMS (`cms.example.org`), and Google Calendar.
- **`/ops` — Officer & STARS Ops:** 1,000-point Temple STARS Level 1–4 progress bar with 1-click officer coverage claiming, biweekly officer sync T-3 study room tracker, and Prof. Jordan Ellis office hours / compliance tracker.
- **`/briefs` — 25Live Studio:** Customizable SERC classroom/lab brief builder and live-updating bookmarklet generator.
- **`/health` — Handoff & Health:** Live green/amber/red checks for Auth, Sheets, Calendar, and Multi-Track connectors + interactive 6-step April Officer Handoff checklist.

## Local Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Without Google OAuth credentials in `.env.local`, local development runs in **Preview Mode** (`DEMO_MODE=true`) using the Spring 2027 TUDev schedule snapshot. **Preview Mode is automatically blocked in production (`NODE_ENV=production`)** so a live Vercel deployment always enforces Google Sign-In.

## Running Unit Tests & Production Build

```bash
npm test
npm run build
```

## Docker Backup & Self-Hosted Deployment

A multi-stage standalone Docker setup (`Dockerfile` + `docker-compose.yml`) is included so the portal can be archived offline or spun up on TUDev's Akamai Cloud server (`club-vps-01`) as a backup host alongside `tudev-discord-bot`.

```bash
# 1. Create your runtime env file (never commit .env)
cp .env.example .env

# 2. Build and launch in the background (listens on http://localhost:3000)
docker compose up -d --build

# 3. Verify container health
curl -sf http://localhost:3000/api/healthz
```

To export or restore a portable offline image backup:

```bash
# Save a compressed snapshot of the built image
docker save tudev-officer-portal:latest | gzip > tudev-officer-portal-backup.tar.gz

# Restore on another Docker host (e.g., Akamai Cloud club-vps-01)
gunzip -c tudev-officer-portal-backup.tar.gz | docker load
docker compose up -d --no-build
```

> **Note:** In production (`NODE_ENV=production`), Google Sign-In is always enforced. When hosting behind Nginx Proxy Manager / Cloudflare (e.g., `https://portal.tudev.org`), set `AUTH_URL=https://portal.tudev.org` in `.env` and add `https://portal.tudev.org/api/auth/callback/google` to the Google OAuth Client's Authorized Redirect URIs under `tudev-ops@example.com`.

## Deployment & Annual Handoff
See [`HANDOFF.md`](./HANDOFF.md) for the complete one-time Google Cloud + Vercel setup under `tudev-ops@example.com`, Docker backup restore instructions, and the 15-minute April Officer Transition checklist.
