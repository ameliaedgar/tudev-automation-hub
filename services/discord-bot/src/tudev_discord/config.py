"""Configuration loading, channel/role resolution, and triage rules."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

import yaml
from dotenv import load_dotenv
from pydantic import BaseModel, Field

PLACEHOLDER_ID = "000000000000000000"


class BrandingConfig(BaseModel):
    """Visual branding defaults for TUDev Discord embeds."""

    club_name: str = "TU Dev"
    footer_text: str = "TU Dev • Temple University"
    accent_color_hex: str = "#9D2235"
    collab_color_hex: str = "#1D4ED8"
    partner_color_hex: str = "#0F766E"
    general_color_hex: str = "#374151"

    @staticmethod
    def hex_to_int(hex_color: str) -> int:
        cleaned = hex_color.strip().lstrip("#")
        return int(cleaned, 16)


TriageMode = Literal[
    "questions_and_mentions",
    "club_keywords_and_mentions",
    "mentions_only",
    "all",
]

URGENCY_RANK: dict[str, int] = {"low": 1, "medium": 2, "high": 3}

DEFAULT_CLUB_CONTEXT = (
    "Organization: TUDev (Temple University's student developer/hacker community). "
    "Role of recipient: Club President, coordinating operations while focusing on building and presenting workshops. "
    "Context: The club is running consistent biweekly technical workshops and weekly casual project/hangout "
    "gatherings, and welcomes new and returning members. "
    "Communication tone rule (CRITICAL): Whenever members ask about club activity or campus tech orgs, "
    "respond with genuine warmth, honesty, and openness—validate their desire for community without sounding "
    "defensive, never overpromise unconfirmed events, and invite them to upcoming workshops and gatherings "
    "while welcoming their topic ideas and participation. "
    "Key facts: Biweekly technical workshops; officers are President, VP, Treasurer; "
    "membership is tracked on Suitable / Owl Connect (no dues); partner clubs include ACM and ACM-W; "
    "room reservations go through Temple 25Live (10-day advance requirement); faculty advisor is Prof. Jordan Ellis (SERC 325). "
    "Rule: Never invent specific room numbers, dates, or links not explicitly stated in the conversation—use "
    "clear placeholders like [room TBD] or [date TBD] when details aren't known."
)


DEFAULT_BANNED_PHRASES: list[str] = [
    "y'all",
    "haha",
    "ghost town",
    "my DMs are wide open",
    "super excited",
    "just wanted to hop in",
    "fair call-outs",
    "awesome question",
    "great question",
    "reach out anytime!",
]


class AIConfig(BaseModel):
    """Configuration for AI-powered conversation triage and Daily Brief generation."""

    enabled: bool = True
    provider: Literal["gemini", "openai_compatible"] = "gemini"
    model: str = "gemini-3.5-flash-lite"
    openai_base_url: str = "https://api.openai.com/v1"
    context_message_limit: int = 12
    instant_dm_min_urgency: Literal["low", "medium", "high"] = "medium"
    daily_brief_hour_et: int | None = 18
    daily_brief_lookback_hours: int = 24
    club_context: str = DEFAULT_CLUB_CONTEXT
    voice_profile: str = (
        "Write like a grounded, straightforward college club president messaging peers on Discord: "
        "natural, concise (1-3 plain sentences), calm, genuine, and direct. Standard capitalization "
        "and normal punctuation—avoid exclamation-mark spam, em-dash spam, performative enthusiasm, "
        "forced slang, or PR/corporate phrasing."
    )
    voice_examples: list[str] = Field(default_factory=list)
    banned_phrases: list[str] = Field(default_factory=lambda: list(DEFAULT_BANNED_PHRASES))
    auto_calibrate_from_sent: bool = True
    auto_calibrate_limit: int = 6
    reply_option_count: int = 5

    def meets_instant_dm_threshold(self, urgency: str) -> bool:
        return URGENCY_RANK.get(urgency.lower(), 2) >= URGENCY_RANK.get(
            self.instant_dm_min_urgency.lower(), 2
        )


class BotConfig(BaseModel):
    """Server topology, approver allowlist, and message triage configuration."""

    guild_id: str = PLACEHOLDER_ID
    approver_user_ids: list[str] = Field(default_factory=list)
    approvals_destination: Literal["channel", "dm"] = "dm"
    approvals_channel_id: str = PLACEHOLDER_ID
    approvals_guild_id: str | None = None
    approvals_dm_user_id: str | None = None
    channels: dict[str, str] = Field(default_factory=dict)
    roles: dict[str, str] = Field(default_factory=dict)
    monitored_channels: list[str] = Field(default_factory=list)
    triage_mode: TriageMode = "questions_and_mentions"
    channel_triage_modes: dict[str, TriageMode] = Field(default_factory=dict)
    triage_keywords: list[str] = Field(
        default_factory=lambda: [
            "?",
            "workshop",
            "meeting",
            "room",
            "collab",
            "partner",
            "acm",
            "acmw",
            "acm-w",
            "suitable",
            "owl connect",
            "sponsor",
            "help",
            "when is",
            "where is",
            "tudev",
            "announcement",
            "instagram",
            "website",
        ]
    )
    branding: BrandingConfig = Field(default_factory=BrandingConfig)
    ai: AIConfig = Field(default_factory=AIConfig)

    def is_approver(self, user_id: int | str) -> bool:
        """Return True only if user_id is explicitly listed in approver_user_ids."""
        normalized = str(user_id).strip()
        if not normalized or normalized == PLACEHOLDER_ID:
            return False
        return normalized in {str(uid).strip() for uid in self.approver_user_ids}

    def resolve_channel(
        self, name_or_id: str, *, require_configured: bool = False
    ) -> tuple[str, str]:
        """Resolve a logical channel alias or raw snowflake to (channel_id, label)."""
        raw = name_or_id.strip().lstrip("#")
        if raw in self.channels:
            channel_id = str(self.channels[raw]).strip()
            label = f"#{raw}"
        elif raw.isdigit():
            channel_id = raw
            alias = next(
                (k for k, v in self.channels.items() if str(v).strip() == raw), None
            )
            label = f"#{alias}" if alias else f"<#{raw}>"
        else:
            known = ", ".join(sorted(self.channels.keys())) or "(none configured)"
            raise ValueError(
                f"Unknown channel '{name_or_id}'. Use a numeric Discord channel ID "
                f"or one of the configured aliases: {known}"
            )

        if require_configured and (not channel_id.isdigit() or channel_id == PLACEHOLDER_ID):
            raise ValueError(
                f"Channel '{name_or_id}' resolves to placeholder/invalid ID '{channel_id}'. "
                "Update config/tudev.yaml with real Discord channel IDs first."
            )

        return channel_id, label

    def resolve_role_mention(self, name_or_id: str) -> tuple[str, str | None, bool]:
        """Resolve a role alias or snowflake.

        Returns:
            (mention_text, role_id_or_none, is_everyone_or_here)
        """
        raw = name_or_id.strip().lstrip("@")
        lowered = raw.lower()
        if lowered == "everyone":
            return "@everyone", None, True
        if lowered == "here":
            return "@here", None, True

        if raw.startswith("<@&") and raw.endswith(">"):
            role_id = raw[3:-1]
            return raw, role_id if role_id.isdigit() else None, False

        if raw in self.roles:
            role_id = str(self.roles[raw]).strip()
            if role_id == PLACEHOLDER_ID or not role_id.isdigit():
                return f"@{raw}", None, False
            return f"<@&{role_id}>", role_id, False

        if raw.isdigit():
            return f"<@&{raw}>", raw, False

        raise ValueError(
            f"Unknown role '{name_or_id}'. Use 'everyone', 'here', a numeric role ID, "
            f"or a configured alias: {', '.join(sorted(self.roles.keys())) or '(none)'}"
        )

    def resolve_monitored_channel_ids(self) -> dict[str, str]:
        """Return mapping of {channel_id: label} for configured monitored channels."""
        resolved: dict[str, str] = {}
        for item in self.monitored_channels:
            channel_id, label = self.resolve_channel(item, require_configured=False)
            if channel_id.isdigit() and channel_id != PLACEHOLDER_ID:
                resolved[channel_id] = label
        return resolved

    def effective_triage_mode(self, channel_label_or_id: str | None = None) -> TriageMode:
        """Resolve per-channel triage mode override if configured, else default triage_mode."""
        if not channel_label_or_id:
            return self.triage_mode
        cleaned = channel_label_or_id.strip().lstrip("#")
        if cleaned in self.channel_triage_modes:
            return self.channel_triage_modes[cleaned]
        # Reverse-lookup alias if a numeric ID was passed
        alias = next(
            (k for k, v in self.channels.items() if str(v).strip() == cleaned), None
        )
        if alias and alias in self.channel_triage_modes:
            return self.channel_triage_modes[alias]
        return self.triage_mode

    def should_triage_message(
        self,
        *,
        content: str,
        author_id: str,
        author_is_bot: bool,
        mentions_bot: bool = False,
        mentioned_user_ids: set[str] | None = None,
        channel_key: str | None = None,
    ) -> list[str]:
        """Determine whether an incoming message should be triaged for President review.

        Returns a non-empty list of human-readable trigger reasons if it should be queued.
        """
        if author_is_bot:
            return []
        if self.is_approver(author_id):
            return []
        if not content.strip():
            return []

        mode = self.effective_triage_mode(channel_key)
        mentioned = mentioned_user_ids or set()
        approvers = {str(uid).strip() for uid in self.approver_user_ids} - {PLACEHOLDER_ID}
        mentions_approver = bool(mentioned & approvers)

        reasons: list[str] = []
        if mentions_bot:
            reasons.append("mentions_bot")
        if mentions_approver:
            reasons.append("mentions_officer")

        if mode == "mentions_only":
            return reasons

        if mode == "all":
            return reasons or ["monitored_channel_message"]

        # questions_and_mentions vs club_keywords_and_mentions (skips bare "?")
        lower_content = content.lower()
        for keyword in self.triage_keywords:
            if mode == "club_keywords_and_mentions" and keyword.strip() == "?":
                continue
            if keyword.lower() in lower_content:
                reasons.append(f"keyword:{keyword}")
                break

        return reasons


def load_config(config_path: str | Path | None = None) -> BotConfig:
    """Load BotConfig from YAML file or cloud env var (B64/YAML) + environment overrides."""
    import base64

    load_dotenv()

    raw_data: dict = {}
    if config_path is not None:
        candidate = Path(config_path)
        if not candidate.exists():
            raise FileNotFoundError(f"Config file not found: {candidate}")
        with candidate.open("r", encoding="utf-8") as fh:
            raw_data = yaml.safe_load(fh) or {}
    elif env_b64 := os.getenv("TUDEV_DISCORD_CONFIG_B64", "").strip():
        decoded = base64.b64decode(env_b64).decode("utf-8")
        raw_data = yaml.safe_load(decoded) or {}
    elif env_yaml := os.getenv("TUDEV_DISCORD_CONFIG_YAML", "").strip():
        raw_data = yaml.safe_load(env_yaml) or {}
    else:
        candidate: Path | None = None
        if os.getenv("TUDEV_DISCORD_CONFIG"):
            candidate = Path(os.environ["TUDEV_DISCORD_CONFIG"])
        else:
            default_path = Path("config/tudev.yaml")
            if default_path.exists():
                candidate = default_path
        if candidate is not None:
            if not candidate.exists():
                raise FileNotFoundError(f"Config file not found: {candidate}")
            with candidate.open("r", encoding="utf-8") as fh:
                raw_data = yaml.safe_load(fh) or {}

    config = BotConfig.model_validate(raw_data)

    # Apply environment variable overrides if present
    if env_guild := os.getenv("DISCORD_GUILD_ID", "").strip():
        config.guild_id = env_guild
    if env_dest := os.getenv("TUDEV_APPROVALS_DESTINATION", "").strip().lower():
        if env_dest in {"channel", "dm"}:
            config.approvals_destination = env_dest  # type: ignore[assignment]
    if env_approvals := os.getenv("TUDEV_APPROVALS_CHANNEL_ID", "").strip():
        config.approvals_channel_id = env_approvals
    if env_approvals_guild := os.getenv("TUDEV_APPROVALS_GUILD_ID", "").strip():
        config.approvals_guild_id = env_approvals_guild
    if env_dm_user := os.getenv("TUDEV_APPROVALS_DM_USER_ID", "").strip():
        config.approvals_dm_user_id = env_dm_user
    if env_approvers := os.getenv("TUDEV_APPROVER_USER_IDS", "").strip():
        config.approver_user_ids = [
            uid.strip() for uid in env_approvers.split(",") if uid.strip()
        ]

    return config


def get_bot_token() -> str:
    """Retrieve and sanitize bot token from TUDEV_DISCORD_TOKEN, TUDEV_DISCORD_BOT_TOKEN, or DISCORD_BOT_TOKEN."""
    load_dotenv()
    token = (
        os.getenv("TUDEV_DISCORD_TOKEN", "").strip()
        or os.getenv("TUDEV_DISCORD_BOT_TOKEN", "").strip()
        or os.getenv("DISCORD_BOT_TOKEN", "").strip()
    )
    if token.startswith("Bot "):
        token = token[4:].strip()
    if not token:
        raise RuntimeError(
            "No Discord bot token found (checked TUDEV_DISCORD_TOKEN, TUDEV_DISCORD_BOT_TOKEN, "
            "and DISCORD_BOT_TOKEN). Set it in your environment or .env file."
        )
    return token
