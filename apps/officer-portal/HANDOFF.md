# TUDev Officer Portal — 15-Minute Annual Officer Handoff Playbook

> **Design Principle:** Zero personal accounts, Google Sheets as the database, and zero code changes needed to swap officers. Even if a future board stops using this website, 100% of schedules, 25Live formulas, and calendar feeds continue working natively in Google Workspace.

---

## Ownership Checklist (Who Owns What)

| Resource | Owner Account | Never Owned By |
| :--- | :--- | :--- |
| **Master Ops Google Sheet** | `tudev-ops@example.com` | Personal student Gmail |
| **Master Club Google Calendar** | `tudev-ops@example.com` | Personal student Gmail |
| **Operations Hub Google Doc** | `tudev-ops@example.com` | Personal student Gmail |
| **Google Cloud Project (OAuth + Service Account)** | `tudev-ops@example.com` | Personal student Gmail |
| **GitHub Repository** | **TUDev GitHub Organization** | Personal GitHub profile |
| **Vercel Hosting Project** | Connected to **TUDev GitHub Org** (or `tudev-ops@example.com`) | Personal student account |
| **Website Administration (CMS)** | `https://cms.example.org/` (Directus CMS admin) | Outgoing officers after handoff |
| **Website / Self-Hosted Server** | **Akamai Cloud (Linode)** — ⚠️ *ensure hosting and linked GitHub access are owned by a club account, not an outgoing officer's personal account* | Personal student GitHub long-term |

---

## Annual April Officer Transition (6 Steps — 15 Minutes)

Complete these steps during the **Apr 23 Re-Registration & Officer Handoff** milestone:

### Step 1 — Transfer `tudev-ops@example.com` Credentials & 2FA
1. Sign in to `tudev-ops@example.com` with incoming President & Vice-President present.
2. Change the account password and store it in the officers' shared password manager.
3. Update **2-Step Verification** phone numbers / authenticator codes to the incoming President and VP, and remove outgoing officers.

### Step 2 — Swap TUDev GitHub Organization Owners
1. Go to the **TUDev GitHub Organization** → **People**.
2. Invite the incoming President and VP as **Owners** (this automatically gives them deployment access on Vercel).
3. Demote outgoing officers to Member (or remove them once handoff is verified).

### Step 3 — Transfer Website Admin (`https://cms.example.org/`) & Akamai Cloud Server
1. Open the TUDev website administration page at **`https://cms.example.org/`** (Directus CMS) and grant admin access to the incoming President & VP, then revoke outgoing officers' admin accounts.
2. **Akamai Cloud Server (⚠️ Ownership Check):** Confirm the Akamai Cloud (Linode) server and any linked GitHub access are under a club-owned account rather than an outgoing officer's personal account.
3. Transfer Akamai Cloud server ownership/login access (and any linked GitHub access) off the outgoing President's personal GitHub to a club-owned account or the incoming President & VP, and verify they can sign in to both the Akamai Cloud portal and `https://cms.example.org/`.

### Step 4 — Swap Officer Portal Login Access (2 Minutes, Zero Code!)
1. Open the **Master Schedule & Ops Control Sheet** → **`Roster_Defaults`** tab and replace the President, VP, Treasurer, and CIS Faculty Advisor emails in Column C with the incoming board's emails.
2. In **Google Cloud Console** (signed in as `tudev-ops@example.com`) → **Google Auth Platform → Audience → Test users**, click **+ Add users** to add the incoming officers' Google emails (and remove outgoing officers).
3. Done! Within **60 seconds**, the portal's Google Sign-In allows the new officers and locks out outgoing officers—no code edit or redeploy required. (`tudev-ops@example.com` is always permitted as a fallback super-admin so the club can never lock itself out.)

### Step 5 — Roll Over to the Next Academic Year (Optional)
1. Duplicate the Master Schedule Sheet for the new semester/year (preserving all formulas in `Events_25Live`, `Officer_Meetings`, `STARS_Coverage`, `Advisor_Paperwork`, and `Roster_Defaults`).
2. Share the new Sheet with the Google Service Account email (`client_email` inside `GOOGLE_SERVICE_ACCOUNT_JSON`) as **Editor**.
3. Update `MASTER_SHEET_ID` in **Vercel → Project Settings → Environment Variables** and trigger a redeploy.
4. Have incoming officers subscribe to `tudev-ops@example.com`'s `.ics` feed in Temple Outlook (`outlook.office.com` → *Add calendar → Subscribe from web*).

### Step 6 — Verify Live System Health
1. Log in to the Officer Portal as the incoming President and open **`/health`**.
2. Click **Re-Run Diagnostics** and confirm:
   - **Google Sign-In (Officer Auth):** `OK`
   - **Master Schedule & Ops Control Sheet:** `OK`
   - **Master Club Google Calendar:** `OK`
3. Verify the **Active Login Allowlist** table on `/health` shows only the incoming officer board + `tudev-ops@example.com`.

---

## First-Time Production Setup (One-Time Under `tudev-ops@example.com`)

1. **Google Cloud Console** (signed in as `tudev-ops@example.com`):
   - Create project `tudev-officer-portal`.
   - Enable **Google Sheets API**, **Google Calendar API**, and **Google Docs API**.
   - Create a **Service Account** (`tudev-portal-bot`), generate a JSON key, and share:
     - Master Schedule Sheet (`YOUR_MASTER_SHEET_ID`) → **Editor**
     - `tudev-ops@example.com` Calendar → **Make changes to events** (enables 1-click workshop calendar creation from `/announcements`)
     - Workshop Planning Google Doc (`YOUR_WORKSHOP_PLANNING_DOC_ID`) → **Viewer**
   - Configure **OAuth Consent Screen** (External → Testing or Published) and create a **Web Application OAuth Client ID** with redirect URI `https://<your-vercel-domain>/api/auth/callback/google`.
2. **Vercel Hobby (Free Tier — via GitHub Actions, keeps repo private in `tudev` org):**
   - Sign in to [vercel.com](https://vercel.com) using **`tudev-ops@example.com`** (Hobby — Free).
   - Go to **Account Settings → Tokens → Create** (name: `tudev-github-actions`, scope: Hobby account) and copy the token.
   - In `github.com/tudev/tudev-officer-portal` → **Settings → Secrets and variables → Actions → New repository secret**, create **`VERCEL_TOKEN`** with that token.
   - Open the **Actions** tab in GitHub → **Test & Deploy to Vercel** → click **Run workflow** (auto-creates `tudev-officer-portal` on Vercel and prints your live `https://...vercel.app` URL in the summary).
   - Open the new `tudev-officer-portal` project in Vercel → **Settings → Environment Variables**, add the core variables from `.env.example` (`AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `MASTER_SHEET_ID`) plus optional `/announcements` workflow keys (`WORKSHOP_PLANNING_DOC_ID`, `GEMINI_API_KEY`, `TUDEV_DISCORD_TOKEN`, `COMPOSIO_API_KEY`, `DIRECTUS_API_TOKEN`), then click **Redeploy** (or re-run the GitHub Action). Every future push to `main` auto-deploys for \$0/month!
3. **Self-Hosted Docker Backup (Optional — Akamai Cloud `club-vps-01` or Offline Archive):**
   - Clone `tudev/tudev-officer-portal` (or load an exported `.tar.gz` image via `gunzip -c tudev-officer-portal-backup.tar.gz | docker load`), copy `.env.example` to `.env`, set `AUTH_URL=https://<your-domain>` + the same env vars as Vercel, and run `docker compose up -d --build`.
   - Add `https://<your-domain>/api/auth/callback/google` to the Google OAuth Client's Authorized Redirect URIs under `tudev-ops@example.com`, and verify `GET /api/healthz` returns `{"status":"ok"}`.
