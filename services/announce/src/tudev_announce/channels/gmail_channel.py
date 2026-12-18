"""Club Gmail adapter via Composio Connect Streamable HTTP MCP.

Strict guardrails:
  - Always pinned to account 'gmail_club-account' (tudev-ops@example.com) — NEVER personal Gmail.
  - Defaults to GMAIL_CREATE_EMAIL_DRAFT so the President can review in Club Gmail Drafts.
  - Sending live requires explicit `send_live=True` AND non-placeholder recipient addresses.
"""

from __future__ import annotations

import json
import os
from typing import Any

import httpx

from tudev_announce.config import AnnounceConfig
from tudev_announce.models import AnnouncementRecord, ChannelName, ChannelPublishResult
from tudev_announce.templates import has_placeholder_address


def _parse_mcp_response(raw_text: str) -> dict[str, Any]:
    """Parse either SSE (`data: {...}`) or direct JSON-RPC responses from Composio Connect."""
    text = raw_text.strip()
    if text.startswith("{"):
        return json.loads(text)
    for line in reversed(text.splitlines()):
        if line.startswith("data: "):
            return json.loads(line[6:])
    raise ValueError(f"Unable to parse Composio MCP response: {text[:240]}")


def _call_composio_gmail(
    config: AnnounceConfig,
    tool_slug: str,
    arguments: dict[str, Any],
    api_key: str,
    http_client: httpx.Client | None = None,
) -> dict[str, Any]:
    config.email.assert_club_account_only()
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {
            "name": "COMPOSIO_MULTI_EXECUTE_TOOL",
            "arguments": {
                "tools": [
                    {
                        "tool_slug": tool_slug,
                        "account": config.email.composio_gmail_account,
                        "arguments": arguments,
                    }
                ]
            },
        },
    }
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "x-consumer-api-key": api_key,
    }
    owns_client = http_client is None
    client = http_client or httpx.Client(timeout=25.0)
    try:
        resp = client.post(config.email.composio_mcp_url, headers=headers, json=payload)
        resp.raise_for_status()
        rpc = _parse_mcp_response(resp.text)
        content_items = rpc.get("result", {}).get("content", [])
        if not content_items:
            raise RuntimeError(f"Empty Composio MCP result: {rpc}")
        inner = json.loads(content_items[0].get("text", "{}"))
        if not inner.get("successful", False):
            raise RuntimeError(f"Composio tool error: {inner}")
        return inner
    finally:
        if owns_client:
            client.close()


def publish_gmail(
    record: AnnouncementRecord,
    config: AnnounceConfig,
    *,
    dry_run: bool = True,
    send_live: bool = False,
    http_client: httpx.Client | None = None,
) -> ChannelPublishResult:
    """Create a Gmail draft (default) or send email from tudev-ops@example.com via Composio."""
    config.email.assert_club_account_only()
    email = record.bundle.email

    if dry_run:
        mode = "GMAIL_SEND_EMAIL" if send_live else "GMAIL_CREATE_EMAIL_DRAFT"
        return ChannelPublishResult(
            channel=ChannelName.EMAIL,
            status="dry_run",
            detail=(
                f"Dry-run ({mode}) on {config.club.club_email} (account={config.email.composio_gmail_account}) "
                f"-> To: {', '.join(email.to)} | Subject: {email.subject}"
            ),
        )

    api_key = os.environ.get("COMPOSIO_API_KEY", "").strip()
    if not api_key:
        return ChannelPublishResult(
            channel=ChannelName.EMAIL,
            status="skipped",
            detail="COMPOSIO_API_KEY not set; email draft saved locally in bundle review file.",
        )

    if send_live and has_placeholder_address(email.to):
        return ChannelPublishResult(
            channel=ChannelName.EMAIL,
            status="error",
            detail=(
                f"Refused to send email live: recipient list contains a TBD/placeholder address ({email.to}). "
                "Update CST department recipients first or create a draft instead."
            ),
        )

    primary_to = email.to[0] if email.to else config.email.advisor_email
    extra_cc = list(email.cc) + email.to[1:]
    # When creating a draft with a placeholder CST address, keep placeholder clearly visible in To
    tool_slug = "GMAIL_SEND_EMAIL" if send_live else "GMAIL_CREATE_EMAIL_DRAFT"
    args: dict[str, Any] = {
        "recipient_email": primary_to,
        "subject": email.subject,
        "body": email.body_text,
        "is_html": False,
    }
    if extra_cc:
        args["cc"] = extra_cc

    try:
        inner = _call_composio_gmail(config, tool_slug, args, api_key, http_client=http_client)
    except Exception as exc:
        return ChannelPublishResult(
            channel=ChannelName.EMAIL,
            status="error",
            detail=f"Composio Gmail call failed: {exc}",
        )

    result_obj = (inner.get("data", {}).get("results") or [{}])[0].get("response", {}).get("data", {})
    ext_id = str(result_obj.get("id") or result_obj.get("message", {}).get("id") or "")

    return ChannelPublishResult(
        channel=ChannelName.EMAIL,
        status="published" if send_live else "staged_draft",
        detail=(
            f"{'Sent email' if send_live else 'Created Gmail draft'} in {config.club.club_email} "
            f"(account={config.email.composio_gmail_account}) for To: {primary_to}"
        ),
        external_id=ext_id or None,
    )
