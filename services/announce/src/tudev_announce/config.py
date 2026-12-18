"""Configuration loader for TUDev multi-channel announcement fan-out."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field

REQUIRED_COMPOSIO_ACCOUNT = "gmail_club-account"
FORBIDDEN_PERSONAL_ACCOUNTS = {"gmail_personal-blocked", "personal", "personal-account@example.com"}


class ClubConfig(BaseModel):
    name: str = "TUDev"
    university: str = "Temple University"
    website_url: str = "https://tudev.org"
    cms_url: str = "https://cms.example.org"
    discord_invite_url: str = "https://discord.gg/your-invite-code"
    owlconnect_url: str = "https://temple.campuslabs.com/engage/organization/tudev"
    instagram_handle: str = "@tu.dev"
    instagram_url: str = "https://www.instagram.com/tu.dev/"
    club_email: str = "tudev-ops@example.com"
    club_email_alias: str = "tudev@temple.edu"
    president_name: str = "Alex Rivera"
    president_email: str = "tua00001@temple.edu"
    timezone: str = "America/New_York"


class BrandingConfig(BaseModel):
    cherry_red: str = "#A41E35"
    deep_cherry: str = "#621220"
    charcoal: str = "#222222"
    slate_grey: str = "#899197"
    off_white: str = "#F8F9FA"
    white: str = "#FFFFFF"
    footer_text: str = "TUDev • Temple University • tudev.org"


class DiscordConfig(BaseModel):
    guild_id: str = "000000000000000000"
    announcements_channel_id: str = "000000000000000000"
    social_media_channel_id: str = "000000000000000000"
    meeting_plans_channel_id: str = "000000000000000000"
    default_role_mentions: list[str] = Field(default_factory=list)
    roles: dict[str, str] = Field(
        default_factory=lambda: {
            "officers": "000000000000000000",
            "interns": "000000000000000000",
            "undergrad": "000000000000000000",
            "faculty": "000000000000000000",
            "alumni": "000000000000000000",
        }
    )

    def resolve_channel_id(self, channel_ref: str) -> str:
        cleaned = channel_ref.strip().lstrip("#").lower()
        if cleaned.isdigit():
            return cleaned
        if cleaned in {"announcements", "announcement"}:
            return self.announcements_channel_id
        if cleaned in {"social-media-posts", "social", "instagram"}:
            return self.social_media_channel_id
        if cleaned in {"meeting-plans", "meetings"}:
            return self.meeting_plans_channel_id
        return self.announcements_channel_id


class EmailConfig(BaseModel):
    composio_mcp_url: str = "https://connect.composio.dev/mcp"
    composio_gmail_account: str = REQUIRED_COMPOSIO_ACCOUNT
    advisor_name: str = "Prof. Jordan Ellis"
    advisor_email: str = "tuf00001@temple.edu"
    cst_department_recipients: list[str] = Field(
        default_factory=lambda: ["CST_COMMUNICATIONS_TBD@temple.edu"]
    )
    cst_cc_recipients: list[str] = Field(default_factory=lambda: ["tuf00001@temple.edu"])

    def assert_club_account_only(self) -> None:
        """Hard guardrail: never allow personal Gmail account to send club email."""
        acct = self.composio_gmail_account.strip().lower()
        if acct in FORBIDDEN_PERSONAL_ACCOUNTS or acct != REQUIRED_COMPOSIO_ACCOUNT:
            raise ValueError(
                f"Account ownership guardrail violation: email.composio_gmail_account must be "
                f"'{REQUIRED_COMPOSIO_ACCOUNT}' (tudev-ops@example.com), got '{self.composio_gmail_account}'."
            )


class DirectusConfig(BaseModel):
    base_url: str = "https://cms.example.org"
    events_collection: str = "events"
    default_status: str = "draft"


class CalendarConfig(BaseModel):
    calendar_id: str = "tudev-ops@example.com"
    timezone: str = "America/New_York"
    default_color_id: str = "11"
    send_updates: str = "none"


class SheetsConfig(BaseModel):
    master_sheet_id: str = "YOUR_MASTER_SHEET_ID"
    events_tab: str = "Events_25Live"


class AnnounceConfig(BaseModel):
    club: ClubConfig = Field(default_factory=ClubConfig)
    branding: BrandingConfig = Field(default_factory=BrandingConfig)
    discord: DiscordConfig = Field(default_factory=DiscordConfig)
    email: EmailConfig = Field(default_factory=EmailConfig)
    directus: DirectusConfig = Field(default_factory=DirectusConfig)
    calendar: CalendarConfig = Field(default_factory=CalendarConfig)
    sheets: SheetsConfig = Field(default_factory=SheetsConfig)


def repo_root() -> Path:
    """Return the root directory of the tudev-announce repository."""
    return Path(__file__).resolve().parents[2]


def load_config(config_path: Path | None = None) -> AnnounceConfig:
    """Load AnnounceConfig from YAML if present, falling back to club-safe defaults."""
    candidate = config_path
    if candidate is None:
        env_path = os.environ.get("TUDEV_ANNOUNCE_CONFIG")
        if env_path:
            candidate = Path(env_path)
        else:
            default_local = repo_root() / "config" / "tudev.yaml"
            example_local = repo_root() / "config" / "tudev.example.yaml"
            if default_local.exists():
                candidate = default_local
            elif example_local.exists():
                candidate = example_local

    raw: dict[str, Any] = {}
    if candidate and candidate.exists():
        loaded = yaml.safe_load(candidate.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            raw = loaded

    cfg = AnnounceConfig.model_validate(raw)

    # Allow clean env overrides for Directus URL without mutating config files
    if env_directus_url := os.environ.get("DIRECTUS_URL"):
        cfg.directus.base_url = env_directus_url.rstrip("/")

    cfg.email.assert_club_account_only()
    return cfg
