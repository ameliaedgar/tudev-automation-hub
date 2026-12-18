"""Tests for DiscordRestClient using httpx.MockTransport (no network needed)."""

from __future__ import annotations

import json

import httpx
import pytest

from tudev_discord.models import DiscordMessagePayload
from tudev_discord.rest_client import DiscordAPIError, DiscordRestClient


def test_rest_client_auth_header_and_post_message() -> None:
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        if request.url.path.endswith("/users/@me"):
            return httpx.Response(200, json={"id": "123", "username": "TUDevBot"})
        if request.url.path.endswith("/channels/555/messages") and request.method == "POST":
            body = json.loads(request.content.decode("utf-8"))
            assert body["content"] == "Hello TUDev!"
            return httpx.Response(200, json={"id": "777", "channel_id": "555"})
        return httpx.Response(404, json={"message": "Not Found"})

    transport = httpx.MockTransport(handler)
    with DiscordRestClient("Bot secret-token", transport=transport) as client:
        me = client.get_current_user()
        assert me["username"] == "TUDevBot"
        posted = client.post_message("555", DiscordMessagePayload(content="Hello TUDev!"))
        assert posted["id"] == "777"

    assert captured[0].headers["Authorization"] == "Bot secret-token"


def test_rest_client_retries_rate_limit() -> None:
    attempts = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        attempts["count"] += 1
        if attempts["count"] == 1:
            return httpx.Response(429, json={"retry_after": 0.01})
        return httpx.Response(200, json=[{"id": "1", "name": "TUDev"}])

    transport = httpx.MockTransport(handler)
    with DiscordRestClient("tok", transport=transport) as client:
        guilds = client.list_guilds()
        assert guilds == [{"id": "1", "name": "TUDev"}]
    assert attempts["count"] == 2


def test_rest_client_raises_on_api_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(403, json={"message": "Missing Permissions"})

    transport = httpx.MockTransport(handler)
    with DiscordRestClient("tok", transport=transport) as client:
        with pytest.raises(DiscordAPIError, match="HTTP 403: Missing Permissions"):
            client.list_channels("123")
