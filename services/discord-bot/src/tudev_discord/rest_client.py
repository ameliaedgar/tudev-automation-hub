"""Discord REST API v10 client for Antigravity CLI and Track B fan-out."""

from __future__ import annotations

import time
from typing import Any
from urllib.parse import quote

import httpx

from tudev_discord.models import DiscordMessagePayload

DISCORD_API_BASE = "https://discord.com/api/v10"
USER_AGENT = "TUDevDiscordBot (https://github.com/ameliaedgar/tudev-automation-hub, 0.1.0)"


class DiscordAPIError(RuntimeError):
    """Raised when Discord REST API returns an error response."""

    def __init__(self, status_code: int, message: str, response_body: Any = None) -> None:
        super().__init__(f"Discord API HTTP {status_code}: {message}")
        self.status_code = status_code
        self.response_body = response_body


class DiscordRestClient:
    """Synchronous Discord REST API v10 client with rate-limit handling."""

    def __init__(
        self,
        token: str,
        *,
        timeout: float = 15.0,
        max_retries: int = 3,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        clean_token = token.strip()
        if clean_token.startswith("Bot "):
            clean_token = clean_token[4:].strip()
        if not clean_token:
            raise ValueError("Discord bot token must not be empty.")

        self._max_retries = max_retries
        self._client = httpx.Client(
            base_url=DISCORD_API_BASE,
            headers={
                "Authorization": f"Bot {clean_token}",
                "User-Agent": USER_AGENT,
            },
            timeout=timeout,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> DiscordRestClient:
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> Any:
        for attempt in range(self._max_retries + 1):
            resp = self._client.request(method, path, params=params, json=json_body)

            if resp.status_code == 429 and attempt < self._max_retries:
                retry_after = 1.0
                try:
                    data = resp.json()
                    retry_after = float(data.get("retry_after", retry_after))
                except ValueError:
                    header_val = resp.headers.get("Retry-After")
                    if header_val:
                        retry_after = float(header_val)
                time.sleep(min(retry_after, 10.0))
                continue

            if resp.status_code == 204:
                return None

            if resp.is_error:
                try:
                    body = resp.json()
                    msg = body.get("message", resp.text)
                except ValueError:
                    body = resp.text
                    msg = resp.text
                raise DiscordAPIError(resp.status_code, str(msg), body)

            return resp.json()

        raise DiscordAPIError(429, "Exceeded maximum retries due to Discord rate limiting.")

    def get_current_user(self) -> dict[str, Any]:
        """Fetch the authenticated bot user (/users/@me)."""
        return self._request("GET", "/users/@me")

    def list_guilds(self) -> list[dict[str, Any]]:
        """List guilds the bot is a member of (/users/@me/guilds)."""
        return self._request("GET", "/users/@me/guilds")

    def get_guild(self, guild_id: str) -> dict[str, Any]:
        """Fetch metadata for a single guild."""
        return self._request("GET", f"/guilds/{guild_id}")

    def list_channels(self, guild_id: str) -> list[dict[str, Any]]:
        """List channels in a guild."""
        return self._request("GET", f"/guilds/{guild_id}/channels")

    def list_roles(self, guild_id: str) -> list[dict[str, Any]]:
        """List roles in a guild."""
        return self._request("GET", f"/guilds/{guild_id}/roles")

    def fetch_messages(
        self,
        channel_id: str,
        *,
        limit: int = 25,
        after: str | None = None,
        before: str | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch recent messages from a Discord channel."""
        clamped_limit = max(1, min(limit, 100))
        params: dict[str, Any] = {"limit": clamped_limit}
        if after:
            params["after"] = after
        if before:
            params["before"] = before
        return self._request("GET", f"/channels/{channel_id}/messages", params=params)

    def post_message(
        self, channel_id: str, payload: DiscordMessagePayload
    ) -> dict[str, Any]:
        """Send a validated message payload to a Discord channel."""
        errors = payload.validate_discord_limits()
        if errors:
            raise ValueError("Invalid Discord payload: " + "; ".join(errors))
        return self._request(
            "POST",
            f"/channels/{channel_id}/messages",
            json_body=payload.to_discord_api_body(),
        )

    def add_reaction(self, channel_id: str, message_id: str, emoji: str) -> None:
        """Add a Unicode or custom emoji reaction to a message."""
        encoded = quote(emoji, safe="")
        self._request(
            "PUT",
            f"/channels/{channel_id}/messages/{message_id}/reactions/{encoded}/@me",
        )

    def open_dm_channel(self, recipient_user_id: str) -> dict[str, Any]:
        """Open (or retrieve) a DM channel with a Discord user (/users/@me/channels)."""
        return self._request(
            "POST",
            "/users/@me/channels",
            json_body={"recipient_id": str(recipient_user_id)},
        )

    def send_dm(
        self, recipient_user_id: str, payload: DiscordMessagePayload
    ) -> dict[str, Any]:
        """Open a DM channel with recipient_user_id and send a message payload."""
        dm = self.open_dm_channel(recipient_user_id)
        return self.post_message(str(dm["id"]), payload)
