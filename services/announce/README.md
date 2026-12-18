# TUDev Multi-Channel Announcement Pipeline (`tudev-announce`)

Single-source-of-truth **Track B** announcement fan-out CLI and branded flyer generator for **TUDev (Temple University)**.

From one event definition (JSON or imported directly from the Master Schedule Sheet `Events_25Live`), `tudev-announce` generates tailored drafts across all 5 TUDev channels under strict **President Draft-and-Approve** governance:

1. **Discord (`#announcements` + `#social-media-posts`)** — Track A (`tudev/tudev-discord-bot`) compatible `EventAnnouncement` JSON + direct REST v10 embed post + optional Instagram kit drop to `#social-media-posts`.
2. **Instagram (`@tu.dev`)** — Ready-to-post branded PNG graphics (`1080×1080` Square, `1080×1920` Story, `1200×630` Web/Discord Banner using official TUDev `#A41E35` Cherry Red branding, Roboto fonts, and the official `tudev/assets` logo) + caption & hashtags, plus an optional Meta Graph API publisher ready when connected.
3. **CST Department & Advisor Email (`tudev-ops@example.com`)** — Connects via Composio Connect Streamable HTTP MCP strictly pinned to `account: "gmail_club-account"` (`tudev-ops@example.com` — personal Gmail is hard-blocked). Defaults to creating a **Gmail Draft** (`GMAIL_CREATE_EMAIL_DRAFT`) for review; live sending requires `--send-email --confirm-approved` and non-placeholder recipients.
4. **TUDev Website (`https://cms.example.org/items/events`)** — Directus CMS API adapter matching `tudev/TudevOfficialWebsite`'s exact `events` schema (`title`, `start_time`, `end_time`, `location`, `description`, `image`, `status`), including automatic banner image upload to `/files`. Defaults to `status: "draft"`; live publishing requires `--publish-website --confirm-approved`.
5. **Shared Club Google Calendar (`tudev-ops@example.com`)** — Creates color-coded Eastern Time (`America/New_York`) events via `gcalendar` with `--send-updates none` by default.

## Quick Start

```bash
pip install -e ".[dev]"
cp config/tudev.example.yaml config/tudev.yaml
```

### 1. Stage a Multi-Channel Draft + Branded PNG Flyers (Never Sends Anything)

From a JSON file:
```bash
tudev-announce draft --from-json examples/spring_kickoff_workshop.json
```

Or pull directly from the Spring 2027 Master Schedule Sheet (`Events_25Live`):
```bash
tudev-announce from-sheet --event-id EVT-01
```

### 2. Review Every Channel Draft

```bash
tudev-announce preview <announcement_id>
```

Each bundle folder under `out/<id>_<slug>/` includes:
- `REVIEW.md` — full cross-channel review sheet
- `flyer_instagram_square_1080x1080.png`
- `flyer_instagram_story_1080x1920.png`
- `flyer_web_discord_banner_1200x630.png`
- `discord_event.json` (ready for `tudev-discord announce draft --from-json`)
- `instagram_caption.txt`
- `cst_email.txt`
- `directus_event_payload.json`

### 3. Explicitly Approve & Fan Out

```bash
# 1. Explicit President sign-off
tudev-announce approve <announcement_id> --by "Alex Rivera"

# 2. Safe dry-run check first
tudev-announce publish <announcement_id>

# 3. Execute fan-out (defaults: Gmail creates a Draft, Directus creates a Draft, Calendar is invite-free)
tudev-announce publish <announcement_id> --confirm-approved

# Optional live flags when ready:
#   --stage-social-kit   Post Instagram PNG + caption kit to #social-media-posts
#   --send-email         Send CST email live (blocked if CST recipient is still TBD)
#   --publish-website    Publish directly to tudev.org (status='published') on cms.example.org
#   --use-meta-api       Publish directly to @tu.dev via Meta Graph API
```

## Running Tests

```bash
pytest -v
```
