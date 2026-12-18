# TUDev Automation Hub

> End-to-end operations, communications, and scheduling platform built for **TUDev** (Temple University's student developer organization) — automating club paperwork, 25Live room-booking guardrails, multi-channel announcements, Discord triage, flyer generation, and member roster sync under a strict **human-in-the-loop draft-and-approve** policy.

[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-16.5-000000?logo=nextdotjs&logoColor=white)](apps/officer-portal)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](services/)
[![Gemini API](https://img.shields.io/badge/AI-Gemini%20API-4285F4?logo=googlegemini&logoColor=white)](#where-ai-is-used)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](apps/officer-portal/Dockerfile)
[![License: MIT](https://img.shields.io/badge/License-MIT-A41E35.svg)](LICENSE)

---

## Why This Exists

Running a university developer club involves repetitive operational overhead across half a dozen disconnected systems: Discord, Instagram, Gmail, Google Calendar, Temple Outlook/Teams, Directus CMS, 25Live room reservations (with a strict 10-day advance requirement), and Suitable / Owl Connect roster imports.

**TUDev Automation Hub** consolidates those workflows into one cohesive, handoff-ready platform so club leadership can focus on **building and presenting workshops** instead of copy-pasting announcements and chasing room-booking deadlines.

### Core Design Principles

1. **Strict Draft-and-Approve:** Nothing outward-facing (emails, Discord posts, website publishes, calendar invites, or partner outreach) is sent without explicit President approval.
2. **Single Source of Truth:** One event entry fans out into tailored copy, branded flyers, and scheduled entries across 5 channels.
3. **Zero Personal Account Lock-In:** Operational ownership lives under a dedicated club Google account, Google Sheets acts as the database/allowlist, and annual officer transitions take ~15 minutes with zero code changes (see [HANDOFF.md](apps/officer-portal/HANDOFF.md)).
4. **Resilient Under Real-World Constraints:** Works around Temple SSO / Duo 2FA, university M365 restrictions, and Google AI Studio free-tier rate limits with pragmatic, zero-fragility bridges.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Input["Single Source of Truth"]
        Sheet["Master Ops Google Sheet\n(Events_25Live, Roster_Defaults,\nSTARS, Advisor_Paperwork)"]
        Doc["Workshop Planning Doc\n(Multi-tab Google Doc)"]
        Form["Member Sign-Up Form\n(Google Forms)"]
    end

    subgraph Core["TUDev Automation Hub"]
        Portal["Officer Portal\nNext.js 16.5 / React 19\n(9 pages, 14 API routes)"]
        Bot["Discord Bot & CLI\ndiscord.py + Gemini\n(24/7 Docker Compose)"]
        Announce["Announcement Fan-Out\nPython CLI + Pillow\n(5 channel adapters)"]
        Suitable["Suitable CSV Pipeline\nZero-dependency Python\n(Dedup & schema validation)"]
        Auto["Scheduled Guardrails\n& 25Live Bookmarklet"]
    end

    subgraph Gate["Human Approval Gate"]
        Review["President Review\n(Portal Step 5 / Discord DM Buttons)"]
    end

    subgraph Channels["External Channels & Systems"]
        Discord["Discord\n(#announcements, #social-media-posts)"]
        IG["Instagram\n(PNG Flyer Kit / Meta Graph API)"]
        Gmail["Club Gmail\n(Composio MCP, Draft-First)"]
        CMS["TUDev Website\n(Directus CMS API)"]
        Cal["Google Calendar\n(ICS -> Outlook & Teams)"]
        Campus["25Live & Suitable\n(Behind Temple SSO / Duo)"]
    end

    Sheet <--> Portal
    Doc --> Portal
    Sheet --> Announce
    Sheet --> Auto
    Form --> Suitable

    Portal --> Review
    Bot --> Review
    Announce --> Review

    Review --> Discord
    Review --> IG
    Review --> Gmail
    Review --> CMS
    Review --> Cal
    Auto --> Campus
    Suitable --> Campus
```

For a deeper technical breakdown (approval state machine, account ownership guardrails, free-tier Gemini SVG fallback, and handoff architecture), see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Repository Layout

| Path | Track | Stack | Description |
| :--- | :--- | :--- | :--- |
| [`apps/officer-portal`](apps/officer-portal) | Web UI | Next.js 16.5, React 19, TypeScript, Auth.js v5, Google APIs, Docker | Responsive Officer Operations Portal v2.1: mission control board, 25Live countdowns, shared 3-step booking drawer, 5-step Announcement Studio, 16-theme Flyer & 1-Click RSVP QR Studio, hangouts tracker, STARS/ops board, and `/health` diagnostics. |
| [`services/discord-bot`](services/discord-bot) | Track A | Python 3.11+, `discord.py`, `httpx`, `click`, `pydantic`, Gemini API | 24/7 Discord Gateway bot + REST CLI. Context-aware triage (`on_message`), 6 PM ET executive Daily Brief with verified conversation-start jump links, `/recommend` with 5 reply options, restart-safe persistent DM approval buttons, and auto-calibrated voice. |
| [`services/announce`](services/announce) | Track B | Python 3.11+, `click`, `httpx`, `Pillow`, `pydantic` | Single-source-of-truth announcement fan-out engine. Generates branded PNG flyers (`1080×1080`, `1080×1920`, `1200×630`), enforces copy-exclusion rules & template presets, and adapts payloads for Discord, Instagram, Club Gmail (Composio MCP), Directus CMS, and Google Calendar. |
| [`services/suitable-pipeline`](services/suitable-pipeline) | Track D | Python 3.10+ (stdlib only) | Automated Google Form → Suitable / Owl Connect member CSV pipeline. Normalizes Temple AccessNet IDs, deduplicates against existing rosters, validates domains/fields, and outputs ready-to-upload CSVs plus markdown reconciliation reports. |
| [`automations`](automations) | Track C & E | HTML/JS Bookmarklet, Cron specs | Interactive 25Live autofill bookmarklet (for local browser use behind Temple SSO/Duo), Master Schedule & 8-tab template handbook specifications, and scheduled automation specs (Mon/Thu 25Live guardrails, Fri Suitable roster sync). |

---

## Where AI Is Used

AI is used **selectively** for reading unstructured context, summarizing conversations, drafting copy, and generating visual backgrounds — never to send messages autonomously or replace deterministic club rules. Every AI output passes through strict validation and explicit human approval.

| Feature | Component | Model / Provider | What It Does & Guardrails |
| :--- | :--- | :--- | :--- |
| **Discord Daily Brief & Message Summarization** | `services/discord-bot` (`analyzer.py`) | Gemini (`gemini-3.5-flash-lite`) or OpenAI-compatible | Automatically summarizes the last 24 hours across monitored channels at 6:00 PM ET (or on demand via `/brief`) into an executive summary, *Needs Your Attention*, *Handled / FYI*, and *Quiet Channels*, paired with deterministically resolved jump links to the start of each thread. |
| **Real-Time Discord Message Triage** | `services/discord-bot` (`analyzer.py`) | Gemini / OpenAI-compatible | Reads up to 12 prior messages for thread context on `on_message`, filters out banter and already-answered threads (`should_notify: false`), and ranks urgency (`low` / `medium` / `high`) so only actionable items trigger instant DM alerts. |
| **On-Demand Reply & Next-Step Recommendations** | `services/discord-bot` (`/recommend`) | Gemini / OpenAI-compatible | Produces a thread summary, *Why It Matters*, *Recommended Next Step*, and 5 clickable reply options (`Direct`, `Context`, `Warm`, `Upbeat`, `Follow-Up` / auto-swapped to `Delegate` when an officer can own it). Auto-calibrates tone from the last 6 approved/sent replies and filters out configurable banned phrases. |
| **5-Option Announcement Drafter** | `apps/officer-portal` (`/api/announcements/draft`) | Gemini (`gemini-3.5-flash-lite` / `3.1-flash-lite` / `3.5-flash`) | Reads notes from the multi-tab Workshop Planning Google Doc and generates 5 TUDev-voice announcement drafts with iterative feedback support, auto-filling `Who is it for?` and `What's provided?` while enforcing 4 standard copy-exclusion rules (never inventing unconfirmed rooms, dates, or food). |
| **Flyer Prompt-to-Design Tweaking** | `apps/officer-portal` (`/api/flyers/prompt`) | Gemini | Applies natural-language design edits (e.g., accent colors, layout tweaks, copy adjustments) into the flyer configuration, with strict merging that rejects invalid hex colors and default presenter names. |
| **AI Flyer Background Generation** | `apps/officer-portal` (`/api/flyers/background`, `flyer-svg-bg.ts`) | Gemini Image → Gemini Flash Lite SVG | Tries native Gemini raster image models first; on free-tier HTTP 429 (`limit: 0`) errors, automatically falls back to sanitized, text-free custom SVG vector artwork layered behind deterministic Canvas typography and QR codes (plus a procedural fallback if offline). |

> **Intentionally deterministic (no AI):** `services/announce` (template rendering, Pillow flyers, and channel adapters), `services/suitable-pipeline` (AccessNet normalization, deduplication, and CSV export), 25Live T-28/T-14/T-11/T-10 deadline math, STARS tier scoring, Auth.js officer allowlists, QR code generation, and all publishing/approval gates are 100% deterministic code. The Discord bot also calls the Gemini/OpenAI HTTP APIs directly via `httpx` (no heavy SDK dependency) with 429/503 retries.

---

## Key Engineering Highlights

- **Officer Portal v2.1 (`apps/officer-portal`):**
  - **9 routes & 14 API endpoints** backed by Google Sheets/Docs/Calendar with zero external database to maintain.
  - **5-Step Workshop Launch Studio (`/announcements`):** Reads the multi-tab Workshop Planning Doc, drafts 5 tone options via Gemini, enforces 4 standard copy-exclusion rules (no boilerplate greetings, no default presenter name unless a guest speaker is specified), lets the user toggle individual target channels on Step 5, and writes announcement status back to `Events_25Live`.
  - **16-Theme Flyer & RSVP QR Studio (`/flyers`):** Paginated visual theme gallery (8/page) with favorites (`localStorage`), Smart Match recommendations, 4 export ratios (`4:5`, `1:1`, `9:16`, `1200×630`), high-error-correction scannable QR codes, and a **1-click RSVP Google Form generator**.
  - **Free-Tier Gemini SVG Fallback:** Automatically detects `limit: 0` HTTP 429 responses on paid raster image models and seamlessly falls back to sanitized, text-free custom SVG vector artwork generated by Gemini Flash Lite (plus a deterministic procedural fallback).
  - **Adaptive Foldable & Mobile Shell:** Collapsible `248px` desktop sidebar, `68px` icon rail with hinge-aligned 50/50 split panes for unfolded foldables (`768px–1199px`), 4-tab + More sheet bottom nav on compact screens (`<=767px`), `⌘K` command palette, and flicker-free Light/Dark mode.
  - **Production Auth & Demo Mode:** Auth.js v5 Google OAuth with a dynamic allowlist synced from the `Roster_Defaults` sheet (60-second refresh, zero code edits to swap officers). Ships with a local `DEMO_MODE=true` preview that is blocked in `NODE_ENV=production` unless explicitly overridden.
  - **Dual Deployment:** Auto-deploys to Vercel or runs as a self-hosted multi-stage non-root `node:22-alpine` standalone Docker container with `GET /api/healthz`.

- **24/7 Discord Bot (`services/discord-bot`):**
  - AI-powered message summarization and per-channel noise-filtering triage (`all`, `questions_and_mentions`, `club_keywords_and_mentions`, `mentions_only`) with 12-message thread context windows, 6:00 PM ET Daily Briefs, and `/recommend` reply suggestions.
  - Restart-safe persistent interaction routing (`tudev:<action>:<id>`) so DM approval buttons (`Approve & Send`, `Edit Draft` modal, `Dismiss`, and 5 numbered reply options) survive container restarts.
  - Voice auto-calibration that samples the last 6 approved/sent replies alongside configurable banned-phrase guardrails.
  - Zero open inbound ports in Docker Compose; supports YAML file or base64-encoded cloud env config (`TUDEV_DISCORD_CONFIG_B64`).

- **Multi-Channel Announcement Fan-Out (`services/announce`):**
  - Hard-coded account ownership guardrail preventing personal Gmail accounts from ever sending club email.
  - Defaults to safe modes everywhere: Gmail creates drafts (`GMAIL_CREATE_EMAIL_DRAFT`), Directus CMS creates `status: "draft"` entries, calendar creates events with `send_updates: "none"`, and `--dry-run` is supported end-to-end.
  - Programmatic Pillow flyer renderer using TUDev's brand palette (`#A41E35` Cherry Red, `#621220` Deep Cherry) and logos.

- **Suitable Member CSV Pipeline (`services/suitable-pipeline`):**
  - Zero third-party runtime dependencies (pure Python standard library).
  - Supports 5-column Suitable import, 9-column export, and custom template schemas; handles bare AccessNet ID normalization, duplicate resolution (`earliest`/`latest`), and quarantine reporting.

---

## Quick Start (Local)

Each package is self-contained and can run independently.

### 1. Officer Portal (Demo Mode — No Credentials Required)

```bash
cd apps/officer-portal
cp .env.example .env.local
# Set DEMO_MODE=true in .env.local for instant local preview
npm install
npm test
npm run dev
```

### 2. Discord Bot

```bash
cd services/discord-bot
cp .env.example .env
cp config/tudev.example.yaml config/tudev.yaml
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
pytest -v
```

### 3. Announcement Fan-Out CLI

```bash
cd services/announce
cp .env.example .env
cp config/tudev.example.yaml config/tudev.yaml
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
pytest -v
```

### 4. Suitable CSV Pipeline

```bash
cd services/suitable-pipeline
cp config.example.json config.json
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
pytest -v
```

### 5. 25Live Autofill Bookmarklet

Open `automations/25live-bookmarklet/tudev_25live_bookmarklet.html` in a browser and drag the generated bookmarklet button to your bookmarks bar. When logged into Temple 25Live (after SSO/Duo), click it to pre-fill event metadata from your booking brief.

---

## Privacy & Sanitization Note

This repository is a **sanitized portfolio consolidation** of the four private repositories (`tudev-officer-portal`, `tudev-discord-bot`, `tudev-announce`, `tudev-suitable-pipeline`) and operational automation assets built for TUDev.

All API keys, OAuth credentials, real Discord snowflakes, Google Drive/Sheets/Docs/Forms IDs, personal/officer email addresses, AccessNet IDs, third-party names, live CMS admin endpoints, internal hostnames, and member exports have been removed or replaced with placeholders and synthetic demo fixtures. Git history was initialized cleanly with no prior secrets.

---

## License

Released under the [MIT License](LICENSE). TUDev visual branding and logos belong to TUDev at Temple University.
