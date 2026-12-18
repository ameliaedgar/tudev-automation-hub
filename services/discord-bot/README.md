# TUDev Discord Bot & Antigravity CLI (Track A)

Unified Python toolkit for **TU Dev (Temple University)** Discord operations — combining:

1. **Antigravity-ready REST CLI (`tudev-discord`)** — works immediately with zero 24/7 hosting! Lets Antigravity chats and Track B multi-channel fan-out scripts inspect channels/roles, triage incoming member questions, stage formatted announcement/reply drafts, and post **only after explicit President approval**.
2. **Always-on 24/7 Bot (`tudev-discord-bot`)** — deployable via Docker (Railway, Render, Fly.io, or VPS). Watches monitored channels in real time, routes member questions & partner club outreach into a private `#bot-approvals` channel with interactive **Approve & Send / Edit Draft / Dismiss** buttons, and provides officer-only `/announce`, `/queue`, and `/health` slash commands.

---

## Strict Draft-and-Approve Guardrails

Per TUDev club operating rules, **no Discord announcement or reply is ever sent automatically**:

- **CLI:** `announce draft` and `reply draft` only stage `PENDING` drafts in `data/drafts.json` and print a full preview. `drafts send <draft_id>` refuses to run unless `--confirm-approved` is explicitly passed, prevents double-sending, and logs the sent Discord message ID and jump URL.
- **24/7 Bot:** Every incoming flagged message and every `/announce` slash command posts a preview card into your private `#bot-approvals` channel. Only Discord User IDs listed in `approver_user_ids` (the President) can click **Approve & Send**, **Edit Draft**, or **Dismiss**.
- **Safe Mentions:** Reply drafts lock `allowed_mentions` so they can never accidentally ping `@everyone` or `@here`. Announcement embeds only ping roles you explicitly request.

---

## Quick Start

### 1. Create the Discord Bot in the Developer Portal

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application** (e.g., `TUDev Bot`).
2. Open the **Bot** tab:
   - Click **Reset Token** and copy your Bot Token (keep it secret!).
   - Under **Privileged Gateway Intents**, enable **Message Content Intent** (required so the bot and CLI can read member messages in monitored channels).
3. Open **OAuth2 → URL Generator**:
   - **Scopes:** check `bot` and `applications.commands`.
   - **Bot Permissions:** check:
     - `View Channels`
     - `Send Messages`
     - `Send Messages in Threads`
     - `Embed Links`
     - `Read Message History`
     - `Add Reactions`
     - `Mention Everyone` *(optional — only if you want announcements to ping `@everyone` or non-mentionable roles)*
   - Open the generated invite URL and add the bot to the **TUDev Discord server**.
4. Choose where you want Mode 2 approval cards delivered (especially useful if you keep the main TUDev server muted):
   - **Personal Server Channel (Recommended):** Invite the bot to your own unmuted personal server, create `#tudev-approvals`, and set `approvals_destination: "channel"`, `approvals_channel_id`, and `approvals_guild_id` in `config/tudev.yaml`. You can approve replies and run `/announce` right from your personal server!
   - **Direct Messages (DMs):** Set `approvals_destination: "dm"` in `config/tudev.yaml` — the bot will DM you interactive approval cards directly (make sure Direct Messages from TUDev server members are enabled in Discord privacy settings).
   - **Private Channel in TUDev Server:** Or create a private `#bot-approvals` channel inside the TUDev server itself.

### 2. Install & Configure

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"

cp .env.example .env
cp config/tudev.example.yaml config/tudev.yaml
```

Add your `DISCORD_BOT_TOKEN` to `.env`, then discover your server/channel/role IDs automatically:

```bash
tudev-discord server verify
tudev-discord server channels --guild-id <YOUR_GUILD_ID>
tudev-discord server roles --guild-id <YOUR_GUILD_ID>
```

Paste the IDs (plus your own Discord User ID under `approver_user_ids`) into `config/tudev.yaml`.

---

## Using the Antigravity CLI (`tudev-discord`)

```bash
# Stage an announcement from a Track B single-source-of-truth JSON file
tudev-discord announce draft --from-json config/sample_workshop_event.json

# Or stage directly via CLI flags (workshop, collab, partner_event, general)
tudev-discord announce draft \
  --type partner_event \
  --title "ACM-W Technical Interview Prep Night" \
  --description "Check out ACM-W's mock interview session this Thursday!" \
  --partner "ACM-W" \
  --date "Thursday, Feb 19 • 6:00 PM" \
  --location "SERC 204" \
  --channel partner_events

# Scan monitored channels for questions or partner outreach
tudev-discord inbox --limit 25

# Generate an AI Daily Brief across all monitored channels (and optionally DM it to you!)
tudev-discord brief --hours 24
tudev-discord brief --hours 24 --stage-drafts --dm-me

# Or fetch raw transcripts with --no-ai (zero external AI API key needed when Antigravity summarizes)
tudev-discord brief --hours 24 --no-ai

# Verify private DM delivery from TUDev Bot to your Discord account
tudev-discord server test-dm

# Stage a reply to a specific message
tudev-discord reply draft \
  --channel general \
  --reply-to 123456789012345678 \
  --text "Great question! Our next workshop is Wednesday at 5:30 PM in SERC 306."

# Inspect pending drafts, dry-run, or send after President approval
tudev-discord drafts list --status pending
tudev-discord drafts show ann_1234abcd
tudev-discord drafts send ann_1234abcd --dry-run
tudev-discord drafts send ann_1234abcd --confirm-approved
```

### AI Summaries, Reply Recommendations & Daily Brief

Set `GEMINI_API_KEY` (recommended — free tier via [Google AI Studio](https://aistudio.google.com/apikey) with `gemini-3.5-flash-lite`) or `OPENAI_API_KEY` (`ai.provider: "openai_compatible"`) in `.env` so the bot:
- Reads the surrounding ~12 messages for conversation context instead of forwarding isolated messages, and attaches a verified **`🔗 Jump to start of conversation`** Discord link so you can click straight to the start of the thread and scroll down.
- Filters out casual banter and already-answered threads (`should_notify: false`).
- DMs you an executive card with **Urgency**, **Conversation Summary**, **Why This Needs You**, **Recommended Next Step**, and **5 clickable Recommended Reply options** (`Direct & Brief`, `Context + Input`, `Warm & Empathetic`, `Upbeat & Enthusiastic`, `Follow-Up / Invite` or `Delegate`) grounded in your real `voice_profile`, `banned_phrases`, and auto-calibrated from your recently approved/sent replies — plus persistent **Approve & Send / Edit Draft / Dismiss** buttons.
- Delivers an automatic **Daily Brief** DM at `ai.daily_brief_hour_et` (6:00 PM ET by default) or on demand via `/brief`, with clickable **`💡 Recommend`** buttons and a `/recommend` DM command.

Pass `--json` before any subcommand (e.g., `tudev-discord --json inbox`) for structured output consumed by Antigravity or Track B scripts.

---

## Running the 24/7 Bot (Mode 2)

Because the bot uses Discord's outbound WebSocket Gateway, it needs **no open ports or public URL**.

### Option A: TUDev's Self-Hosted Docker Server ($0/mo — Recommended)

TUDev already runs a Docker Compose stack (`tudev/TudevOfficialWebsite`). On that server (or any VPS / Raspberry Pi):

```bash
git clone https://github.com/tudev/tudev-discord-bot.git
cd tudev-discord-bot
cp .env.example .env          # add TUDEV_DISCORD_TOKEN + GEMINI_API_KEY
# Place your config/tudev.yaml in ./config/tudev.yaml
docker compose up -d --build
```

### Option B: Cloud PaaS (Railway or Render — ~2 minutes, no SSH needed)

1. Connect the private GitHub repo **`tudev/tudev-discord-bot`** in [Railway](https://railway.com) (`railway.toml` included) or [Render](https://render.com) (`render.yaml` Background Worker included).
2. Set 3 environment variables in the dashboard:
   - `TUDEV_DISCORD_TOKEN` — your Discord Bot Token
   - `GEMINI_API_KEY` — your Google AI Studio key (`gemini-3.5-flash-lite`)
   - `TUDEV_DISCORD_CONFIG_B64` — base64-encoded `config/tudev.yaml` (generate locally with `base64 -w0 config/tudev.yaml`)
3. *(Optional)* Attach a small persistent volume mounted at `/app/data` so your draft history & voice auto-calibration survive redeployments.

### Option C: Local Machine

```bash
tudev-discord-bot
```

---

## Running Tests

```bash
pytest
```
