"""AI-powered conversation triage and Daily Brief generator (Gemini + OpenAI-compatible).

Uses httpx directly (zero heavy SDK dependencies) so it works cleanly in both:
  - Async 24/7 discord.py bot (`analyze_message_async`, `generate_daily_brief_async`)
  - Synchronous Antigravity CLI (`analyze_message_sync`, `generate_daily_brief_sync`)
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

import httpx
from dotenv import load_dotenv

from tudev_discord.config import AIConfig, BotConfig
from tudev_discord.models import (
    BriefActionItem,
    BriefFyiItem,
    DailyBriefReport,
    ReplyOption,
    TriageAnalysis,
)

logger = logging.getLogger("tudev_discord.analyzer")

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"


def get_ai_api_key(ai_config: AIConfig) -> str | None:
    """Resolve API key for the configured AI provider (returns None if unset)."""
    load_dotenv()
    if ai_config.provider == "gemini":
        return (
            os.getenv("GEMINI_API_KEY", "").strip()
            or os.getenv("GOOGLE_API_KEY", "").strip()
            or None
        )
    return os.getenv("OPENAI_API_KEY", "").strip() or None


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """Extract a JSON object from model output, stripping any markdown code fences."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    return json.loads(cleaned)


def _format_transcript(messages: list[dict[str, Any]]) -> str:
    """Render a chronological Discord message list into a compact prompt transcript."""
    lines: list[str] = []
    for m in messages:
        ts = str(m.get("timestamp", ""))[:19]
        author = str(m.get("author", "unknown"))
        msg_id = str(m.get("id", ""))
        content = str(m.get("content", "")).strip()
        if not content:
            continue
        lines.append(f"[{ts}] (id:{msg_id}) {author}: {content}")
    return "\n".join(lines) if lines else "(no recent messages)"


def _build_voice_block(
    config: BotConfig, live_sent_examples: list[str] | None = None
) -> str:
    """Build voice style rules, anti-caricature restraints, and real President examples."""
    ai = config.ai
    parts: list[str] = [
        "Voice & Writing Style (CRITICAL — sound like the real President, NEVER a generic AI or Discord-mod caricature):",
        f"- Style profile: {ai.voice_profile}",
        "- Hard restraints: NO em-dashes (—). Use plain periods instead of exclamation marks (at most 1 exclamation mark only if truly needed; 0 is usually better). Keep each reply to 1-3 plain sentences. Never use forced hype, melodramatic apologies, PR/corporate phrasing, or fake slang.",
    ]
    if ai.banned_phrases:
        banned_str = ", ".join(f'"{p}"' for p in ai.banned_phrases)
        parts.append(f"- BANNED words/phrases (NEVER use any of these): {banned_str}")

    combined_examples: list[str] = []
    seen: set[str] = set()
    # Put recently approved/sent replies first so live auto-calibration takes highest priority
    for sample in (live_sent_examples or []) + list(ai.voice_examples):
        clean = sample.strip()
        if clean and clean not in seen:
            seen.add(clean)
            combined_examples.append(clean)
    if combined_examples:
        ex_lines = "\n".join(f'  - "{ex}"' for ex in combined_examples[:8])
        parts.append(
            "- Real examples of how the President actually writes on Discord (match this natural register & brevity):\n"
            + ex_lines
        )

    parts.append(
        "- Provide exactly 5 reply options, ALL grounded in the President's authentic voice (strictly obeying "
        "banned phrases and anti-caricature rules — even Warm and Upbeat must sound like a real Temple CS student, "
        "never a peppy corporate bot), covering these 5 distinct moves:\n"
        "  1. Direct & Brief (tone='direct'): concise acknowledgment + straightforward answer/update (1-2 sentences)\n"
        "  2. Context + Input (tone='context_and_ask'): 1 sentence of honest context + a low-key question inviting member input (2-3 sentences)\n"
        "  3. Warm & Empathetic (tone='warm'): leads with genuine care, appreciation, and validation of the member's perspective while staying calm and sincere (2-3 sentences)\n"
        "  4. Upbeat & Enthusiastic (tone='upbeat'): naturally positive, energized, forward-looking note about upcoming TUDev workshops and building together (at most 1 exclamation mark, zero banned slang, 1-3 sentences)\n"
        "  5. Follow-Up / Invite (tone='follow_up') OR Delegate / Loop in Team (tone='delegate'): invite them to DM/get involved as plans solidify, OR if this is something an officer/intern (@tech support intern, @marketing and social media intern, @officers) can own, politely loop them in instead (1-2 sentences)"
    )
    return "\n".join(parts)


def _build_triage_prompts(
    *,
    channel_label: str,
    target_message: dict[str, Any],
    context_messages: list[dict[str, Any]],
    config: BotConfig,
    live_sent_examples: list[str] | None = None,
) -> tuple[str, str]:
    voice_block = _build_voice_block(config, live_sent_examples)
    system_prompt = (
        "You are the Executive Chief-of-Staff AI for the President of TUDev (Temple University).\n"
        f"{config.ai.club_context}\n\n"
        f"{voice_block}\n\n"
        "Your job is to read a flagged Discord message together with its surrounding conversation, "
        "decide whether it genuinely needs the President's attention, summarize the conversation and "
        "WHY it was sent, and recommend 5 concise, ready-to-send reply options.\n\n"
        "Strict rules:\n"
        "1. Set should_notify=false ONLY if the message is clearly casual banter, spam, off-topic chatter, "
        "or if another officer/member in the conversation already answered the question completely.\n"
        "2. Set urgency='high' for urgent workshop logistics (same-day/next-day room/time), partner club "
        "collab outreach (e.g. ACM-W), faculty/CST/sponsor outreach, or officer blockers; 'medium' for "
        "standard club/event/website/social questions; 'low' for minor FYI items.\n"
        "3. Never fabricate room numbers, dates, times, or URLs not present in the context—use [TBD].\n"
        "4. Return STRICT JSON ONLY matching this exact schema:\n"
        '{\n'
        '  "should_notify": true,\n'
        '  "urgency": "high" | "medium" | "low",\n'
        '  "summary": "1-2 sentence summary of the conversation thread",\n'
        '  "context_why": "1-2 sentences explaining why this was sent and what is needed from the President",\n'
        '  "recommended_next_step": "1 concise actionable next step for the President (e.g., reply in channel, delegate to officer, add to meeting agenda)",\n'
        '  "conversation_start_message_id": "exact message id from the transcript where this topic/conversation first started so the President can click it and scroll down",\n'
        '  "recommended_replies": [\n'
        '    {"label": "Direct & Brief", "tone": "direct", "text": "..."},\n'
        '    {"label": "Context + Input", "tone": "context_and_ask", "text": "..."},\n'
        '    {"label": "Warm & Empathetic", "tone": "warm", "text": "..."},\n'
        '    {"label": "Upbeat & Enthusiastic", "tone": "upbeat", "text": "..."},\n'
        '    {"label": "Follow-Up / Invite", "tone": "follow_up", "text": "..."}\n'
        '  ]\n'
        '}'
    )

    transcript = _format_transcript(context_messages)
    user_prompt = (
        f"Channel: {channel_label}\n"
        f"Recent conversation context (oldest to newest):\n{transcript}\n\n"
        f"Flagged message to evaluate:\n"
        f"- Author: {target_message.get('author', 'unknown')}\n"
        f"- Message ID: {target_message.get('id', '')}\n"
        f"- Content: {target_message.get('content', '')}\n"
        f"- Trigger reasons: {', '.join(target_message.get('reasons') or [])}\n\n"
        "Analyze the conversation and return the JSON object."
    )
    return system_prompt, user_prompt


def _build_recommend_prompts(
    *,
    channel_label: str,
    recent_messages: list[dict[str, Any]],
    president_goal: str | None,
    config: BotConfig,
    live_sent_examples: list[str] | None = None,
) -> tuple[str, str]:
    voice_block = _build_voice_block(config, live_sent_examples)
    system_prompt = (
        "You are the Executive Chief-of-Staff AI for the President of TUDev (Temple University).\n"
        f"{config.ai.club_context}\n\n"
        f"{voice_block}\n\n"
        "The President explicitly asked for 'Recommend Next Step / Reply' on a channel after reading "
        "their Daily Brief. Read the recent conversation in that channel (plus any optional angle/goal "
        "from the President) and return:\n"
        "1. A concise summary of what members/officers are discussing.\n"
        "2. Why it matters / what opportunity or decision is here for the President.\n"
        "3. A clear recommended_next_step (what to do: reply now, post a poll, delegate, add to officer agenda).\n"
        "4. conversation_start_message_id: the exact message id from the transcript where this topic began "
        "so the President can click straight to the start and scroll down.\n"
        "5. 5 ready-to-send Discord replies in the President's authentic voice covering Direct & Brief, "
        "Context + Input, Warm & Empathetic, Upbeat & Enthusiastic, and Follow-Up / Invite (or Delegate / Loop in Team when appropriate).\n\n"
        "Never fabricate room numbers, dates, times, or links not present in the context—use [TBD].\n"
        "Return STRICT JSON ONLY matching this exact schema:\n"
        '{\n'
        '  "should_notify": true,\n'
        '  "urgency": "high" | "medium" | "low",\n'
        '  "summary": "1-2 sentence summary of the recent conversation",\n'
        '  "context_why": "1-2 sentences on why this matters or what opportunity/question exists",\n'
        '  "recommended_next_step": "1-2 concise sentences recommending the best next step for the President",\n'
        '  "conversation_start_message_id": "exact message id from transcript where the conversation began",\n'
        '  "recommended_replies": [\n'
        '    {"label": "Direct & Brief", "tone": "direct", "text": "..."},\n'
        '    {"label": "Context + Input", "tone": "context_and_ask", "text": "..."},\n'
        '    {"label": "Warm & Empathetic", "tone": "warm", "text": "..."},\n'
        '    {"label": "Upbeat & Enthusiastic", "tone": "upbeat", "text": "..."},\n'
        '    {"label": "Follow-Up / Invite", "tone": "follow_up", "text": "..."}\n'
        '  ]\n'
        '}'
    )
    transcript = _format_transcript(recent_messages)
    goal_line = (
        f"President's angle / goal: {president_goal.strip()}\n"
        if president_goal and president_goal.strip()
        else "President's angle / goal: (none specified — suggest the strongest next step and replies)\n"
    )
    user_prompt = (
        f"Channel: {channel_label}\n"
        f"{goal_line}\n"
        f"Recent conversation (oldest to newest):\n{transcript}\n\n"
        "Return the JSON recommendation object."
    )
    return system_prompt, user_prompt


def _build_daily_brief_prompts(
    *,
    channel_transcripts: dict[str, dict[str, Any]],
    lookback_hours: int,
    config: BotConfig,
    live_sent_examples: list[str] | None = None,
) -> tuple[str, str]:
    voice_block = _build_voice_block(config, live_sent_examples)
    system_prompt = (
        "You are generating the TUDev President's Discord Daily Brief.\n"
        f"{config.ai.club_context}\n\n"
        f"{voice_block}\n\n"
        "Review the last messages across the monitored TUDev Discord channels and produce a crisp, "
        "executive Daily Brief.\n\n"
        "Rules:\n"
        "1. Only include genuinely actionable items in `action_items` (unanswered questions, approvals "
        "needed for social media/website/meetings, partner club outreach, workshop blockers).\n"
        "2. Put notable discussions that officers/interns already resolved or general chatter into `fyi_items` "
        "(each with the exact `start_message_id` where that conversation started so the President can click and scroll down).\n"
        "3. For every action item, copy the exact `channel_label`, `channel_id`, `message_id`, `start_message_id` "
        "(earliest message id where the topic started), `author_name`, and `jump_url` from the input transcript, "
        "and provide 5 concrete `recommended_replies` in the President's real voice (never invent unknown room numbers or dates—use [TBD]).\n"
        "4. Return STRICT JSON ONLY matching this exact schema:\n"
        '{\n'
        '  "executive_summary": "2-3 sentence high-level overview of club Discord activity",\n'
        '  "action_items": [\n'
        '    {\n'
        '      "channel_label": "#general",\n'
        '      "channel_id": "123",\n'
        '      "message_id": "456",\n'
        '      "start_message_id": "450",\n'
        '      "author_name": "student",\n'
        '      "jump_url": "https://discord.com/channels/...",\n'
        '      "urgency": "high" | "medium" | "low",\n'
        '      "summary": "1-2 sentence conversation summary",\n'
        '      "context_why": "Why this needs the President",\n'
        '      "recommended_replies": [\n'
        '        {"label": "Direct & Brief", "tone": "direct", "text": "..."},\n'
        '        {"label": "Context + Input", "tone": "context_and_ask", "text": "..."},\n'
        '        {"label": "Warm & Empathetic", "tone": "warm", "text": "..."},\n'
        '        {"label": "Upbeat & Enthusiastic", "tone": "upbeat", "text": "..."},\n'
        '        {"label": "Follow-Up / Invite", "tone": "follow_up", "text": "..."}\n'
        '      ]\n'
        '    }\n'
        '  ],\n'
        '  "fyi_items": [\n'
        '    {\n'
        '      "channel_label": "#general",\n'
        '      "start_message_id": "450",\n'
        '      "summary": "Short 1-2 sentence summary of the discussion"\n'
        '    }\n'
        '  ],\n'
        '  "handled_or_fyi": ["Short bullet of already-handled or FYI activity"]\n'
        '}'
    )

    sections: list[str] = []
    for ch_label, info in channel_transcripts.items():
        msgs = info.get("messages") or []
        if not msgs:
            continue
        lines = [f"### {ch_label} (channel_id: {info.get('channel_id')})"]
        for m in msgs:
            jump = m.get("jump_url") or ""
            lines.append(
                f"- [{str(m.get('timestamp', ''))[:19]}] id={m.get('id')} "
                f"author={m.get('author')} jump={jump}: {m.get('content')}"
            )
        sections.append("\n".join(lines))

    user_prompt = (
        f"Lookback window: last {lookback_hours} hour(s).\n\n"
        + ("\n\n".join(sections) if sections else "(No new messages in any monitored channel.)")
        + "\n\nReturn the Daily Brief JSON object."
    )
    return system_prompt, user_prompt


def _resolve_start_link(
    candidate_id: str | None, messages: list[dict[str, Any]]
) -> tuple[str | None, str | None]:
    """Deterministically map an AI-chosen message ID to a verified real Discord jump_url."""
    id_to_url: dict[str, str] = {}
    earliest: tuple[str, str] | None = None
    for m in messages:
        mid = str(m.get("id") or "").strip()
        url = str(m.get("jump_url") or "").strip()
        if mid and url:
            id_to_url[mid] = url
            if earliest is None:
                earliest = (mid, url)
    cleaned = str(candidate_id or "").strip()
    if cleaned and cleaned in id_to_url:
        return cleaned, id_to_url[cleaned]
    if earliest is not None:
        return earliest
    return (cleaned or None), None


def _parse_triage_analysis(
    data: dict[str, Any],
    *,
    provider: str,
    messages: list[dict[str, Any]] | None = None,
) -> TriageAnalysis:
    urgency = str(data.get("urgency", "medium")).lower()
    if urgency not in {"high", "medium", "low"}:
        urgency = "medium"

    raw_replies = data.get("recommended_replies") or []
    replies: list[ReplyOption] = []
    for r in raw_replies[:5]:
        if isinstance(r, dict) and str(r.get("text", "")).strip():
            replies.append(
                ReplyOption(
                    label=str(r.get("label") or f"Option {len(replies) + 1}")[:60],
                    text=str(r["text"]).strip()[:1900],
                    tone=str(r.get("tone") or "direct"),
                )
            )

    raw_start_id = (
        str(data["conversation_start_message_id"]).strip()
        if data.get("conversation_start_message_id")
        else None
    )
    start_id, start_url = _resolve_start_link(raw_start_id, messages or [])

    return TriageAnalysis(
        should_notify=bool(data.get("should_notify", True)),
        urgency=urgency,
        summary=str(data.get("summary") or "").strip(),
        context_why=str(data.get("context_why") or "").strip(),
        recommended_next_step=str(data.get("recommended_next_step") or "").strip(),
        conversation_start_message_id=start_id,
        conversation_start_jump_url=start_url,
        recommended_replies=replies,
        provider=provider,
    )


def _fallback_triage(
    target_message: dict[str, Any],
    channel_label: str,
    note: str,
    messages: list[dict[str, Any]] | None = None,
) -> TriageAnalysis:
    author = str(target_message.get("author", "a member"))
    reasons = ", ".join(target_message.get("reasons") or ["monitored channel"])
    start_id, start_url = _resolve_start_link(None, messages or [])
    return TriageAnalysis(
        should_notify=True,
        urgency="medium",
        summary=f"{author} posted a message in {channel_label} ({note}).",
        context_why=f"Flagged by rule ({reasons}). Review the original message and click Edit Draft to reply.",
        conversation_start_message_id=start_id,
        conversation_start_jump_url=start_url,
        recommended_replies=[],
        provider="fallback",
    )


def _parse_daily_brief(
    data: dict[str, Any],
    *,
    lookback_hours: int,
    quiet_channels: list[str],
    provider: str,
    channel_transcripts: dict[str, dict[str, Any]] | None = None,
) -> DailyBriefReport:
    # Build per-channel message lookup so every start_jump_url is 100% verified from real Discord IDs
    transcripts = channel_transcripts or {}
    all_msgs_by_label: dict[str, list[dict[str, Any]]] = {
        lbl.strip().lstrip("#").lower(): list(info.get("messages") or [])
        for lbl, info in transcripts.items()
    }
    all_msgs_flat: list[dict[str, Any]] = [
        m for msgs in all_msgs_by_label.values() for m in msgs
    ]

    def _msgs_for_label(lbl: str) -> list[dict[str, Any]]:
        key = lbl.strip().lstrip("#").lower()
        return all_msgs_by_label.get(key) or all_msgs_flat

    action_items: list[BriefActionItem] = []
    for raw in data.get("action_items") or []:
        if not isinstance(raw, dict):
            continue
        replies: list[ReplyOption] = []
        for r in (raw.get("recommended_replies") or [])[:5]:
            if isinstance(r, dict) and str(r.get("text", "")).strip():
                replies.append(
                    ReplyOption(
                        label=str(r.get("label") or f"Option {len(replies) + 1}")[:60],
                        text=str(r["text"]).strip()[:1900],
                        tone=str(r.get("tone") or "direct"),
                    )
                )
        urgency = str(raw.get("urgency", "medium")).lower()
        if urgency not in {"high", "medium", "low"}:
            urgency = "medium"
        ch_label = str(raw.get("channel_label") or "#unknown")
        ch_msgs = _msgs_for_label(ch_label)
        cand_start = (
            str(raw["start_message_id"]).strip()
            if raw.get("start_message_id")
            else (str(raw["message_id"]).strip() if raw.get("message_id") else None)
        )
        start_id, start_url = _resolve_start_link(cand_start, ch_msgs)
        action_items.append(
            BriefActionItem(
                channel_label=ch_label,
                channel_id=str(raw.get("channel_id") or ""),
                message_id=str(raw["message_id"]) if raw.get("message_id") else None,
                author_name=str(raw.get("author_name") or ""),
                jump_url=str(raw["jump_url"]) if raw.get("jump_url") else start_url,
                start_message_id=start_id,
                start_jump_url=start_url,
                urgency=urgency,
                summary=str(raw.get("summary") or "").strip(),
                context_why=str(raw.get("context_why") or "").strip(),
                recommended_replies=replies,
            )
        )

    fyi_items: list[BriefFyiItem] = []
    for raw_fyi in data.get("fyi_items") or []:
        if not isinstance(raw_fyi, dict):
            continue
        summary = str(raw_fyi.get("summary") or "").strip()
        if not summary:
            continue
        ch_label = str(raw_fyi.get("channel_label") or "").strip()
        cand_start = (
            str(raw_fyi["start_message_id"]).strip()
            if raw_fyi.get("start_message_id")
            else None
        )
        start_id, start_url = _resolve_start_link(cand_start, _msgs_for_label(ch_label))
        fyi_items.append(
            BriefFyiItem(
                channel_label=ch_label,
                summary=summary,
                start_message_id=start_id,
                start_jump_url=start_url,
            )
        )

    handled = [str(x).strip() for x in (data.get("handled_or_fyi") or []) if str(x).strip()]
    # If model only populated handled_or_fyi (backwards-compat), enrich into fyi_items with verified start link
    if not fyi_items and handled:
        for text in handled:
            matched_label = next(
                (lbl for lbl in transcripts if lbl.lower() in text.lower()),
                "",
            )
            start_id, start_url = _resolve_start_link(
                None, _msgs_for_label(matched_label)
            )
            fyi_items.append(
                BriefFyiItem(
                    channel_label=matched_label,
                    summary=text,
                    start_message_id=start_id,
                    start_jump_url=start_url,
                )
            )
    elif fyi_items and not handled:
        handled = [
            f"{it.channel_label}: {it.summary}" if it.channel_label else it.summary
            for it in fyi_items
        ]

    return DailyBriefReport(
        lookback_hours=lookback_hours,
        executive_summary=str(data.get("executive_summary") or "Discord summary generated.").strip(),
        action_items=action_items,
        handled_or_fyi=handled,
        fyi_items=fyi_items,
        quiet_channels=quiet_channels,
        provider=provider,
    )


class AIAnalyzer:
    """Provider-agnostic LLM analyzer supporting Gemini and OpenAI-compatible APIs."""

    def __init__(
        self,
        config: BotConfig,
        *,
        draft_store: Any = None,
        api_key: str | None = None,
        timeout: float = 25.0,
        sync_transport: httpx.BaseTransport | None = None,
        async_transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.config = config
        self.ai_config = config.ai
        self.draft_store = draft_store
        self.api_key = api_key if api_key is not None else get_ai_api_key(config.ai)
        self.timeout = timeout
        self._sync_transport = sync_transport
        self._async_transport = async_transport

    def _live_voice_examples(self) -> list[str]:
        """Pull the President's most recently sent replies from DraftStore for auto-calibration."""
        if (
            not self.ai_config.auto_calibrate_from_sent
            or self.draft_store is None
            or not hasattr(self.draft_store, "get_recent_sent_replies")
        ):
            return []
        try:
            return list(
                self.draft_store.get_recent_sent_replies(
                    limit=self.ai_config.auto_calibrate_limit
                )
            )
        except Exception:
            logger.debug("Could not read recent sent replies for voice calibration")
            return []

    @property
    def is_configured(self) -> bool:
        return bool(self.ai_config.enabled and self.api_key)

    def _build_request(
        self, system_prompt: str, user_prompt: str
    ) -> tuple[str, dict[str, str], dict[str, Any]]:
        if not self.api_key:
            raise RuntimeError("AI API key is not configured.")

        if self.ai_config.provider == "gemini":
            url = f"{GEMINI_API_BASE}/models/{self.ai_config.model}:generateContent"
            headers = {
                "x-goog-api-key": self.api_key,
                "Content-Type": "application/json",
            }
            body = {
                "system_instruction": {"parts": [{"text": system_prompt}]},
                "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                "generationConfig": {
                    "temperature": 0.2,
                    "responseMimeType": "application/json",
                },
            }
            return url, headers, body

        # OpenAI-compatible endpoint (OpenAI, OpenRouter, Groq, Ollama, etc.)
        base = self.ai_config.openai_base_url.rstrip("/")
        url = f"{base}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        body = {
            "model": self.ai_config.model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        return url, headers, body

    def _extract_response_text(self, resp_json: dict[str, Any]) -> str:
        if self.ai_config.provider == "gemini":
            candidates = resp_json.get("candidates") or []
            if not candidates:
                raise ValueError("Gemini response contained no candidates.")
            parts = (candidates[0].get("content") or {}).get("parts") or []
            return "".join(str(p.get("text", "")) for p in parts)

        choices = resp_json.get("choices") or []
        if not choices:
            raise ValueError("OpenAI-compatible response contained no choices.")
        return str((choices[0].get("message") or {}).get("content") or "")

    def _call_json_sync(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        import time

        url, headers, body = self._build_request(system_prompt, user_prompt)
        with httpx.Client(timeout=self.timeout, transport=self._sync_transport) as client:
            for attempt in range(3):
                resp = client.post(url, headers=headers, json=body)
                if resp.status_code in {429, 503} and attempt < 2:
                    time.sleep(1.5 * (attempt + 1))
                    continue
                resp.raise_for_status()
                text = self._extract_response_text(resp.json())
                return _extract_json_object(text)
        raise RuntimeError("AI request failed after retries.")

    async def _call_json_async(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        import asyncio

        url, headers, body = self._build_request(system_prompt, user_prompt)
        async with httpx.AsyncClient(
            timeout=self.timeout, transport=self._async_transport
        ) as client:
            for attempt in range(3):
                resp = await client.post(url, headers=headers, json=body)
                if resp.status_code in {429, 503} and attempt < 2:
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                resp.raise_for_status()
                text = self._extract_response_text(resp.json())
                return _extract_json_object(text)
        raise RuntimeError("AI request failed after retries.")

    def analyze_message_sync(
        self,
        *,
        channel_label: str,
        target_message: dict[str, Any],
        context_messages: list[dict[str, Any]],
    ) -> TriageAnalysis:
        """Synchronously analyze a flagged message with surrounding channel context."""
        all_ctx = list(context_messages) + [target_message]
        if not self.is_configured:
            return _fallback_triage(
                target_message, channel_label, "AI key not configured", messages=all_ctx
            )
        system_prompt, user_prompt = _build_triage_prompts(
            channel_label=channel_label,
            target_message=target_message,
            context_messages=context_messages,
            config=self.config,
            live_sent_examples=self._live_voice_examples(),
        )
        try:
            parsed = self._call_json_sync(system_prompt, user_prompt)
            return _parse_triage_analysis(
                parsed,
                provider=f"{self.ai_config.provider}:{self.ai_config.model}",
                messages=all_ctx,
            )
        except Exception as exc:
            logger.warning("AI triage analysis failed; using fallback: %s", exc)
            return _fallback_triage(
                target_message, channel_label, "AI analysis unavailable", messages=all_ctx
            )

    async def analyze_message_async(
        self,
        *,
        channel_label: str,
        target_message: dict[str, Any],
        context_messages: list[dict[str, Any]],
    ) -> TriageAnalysis:
        """Asynchronously analyze a flagged message with surrounding channel context."""
        all_ctx = list(context_messages) + [target_message]
        if not self.is_configured:
            return _fallback_triage(
                target_message, channel_label, "AI key not configured", messages=all_ctx
            )
        system_prompt, user_prompt = _build_triage_prompts(
            channel_label=channel_label,
            target_message=target_message,
            context_messages=context_messages,
            config=self.config,
            live_sent_examples=self._live_voice_examples(),
        )
        try:
            parsed = await self._call_json_async(system_prompt, user_prompt)
            return _parse_triage_analysis(
                parsed,
                provider=f"{self.ai_config.provider}:{self.ai_config.model}",
                messages=all_ctx,
            )
        except Exception as exc:
            logger.warning("Async AI triage analysis failed; using fallback: %s", exc)
            return _fallback_triage(
                target_message, channel_label, "AI analysis unavailable", messages=all_ctx
            )

    def _fallback_daily_brief(
        self,
        channel_transcripts: dict[str, dict[str, Any]],
        lookback_hours: int,
        note: str,
    ) -> DailyBriefReport:
        quiet = [
            label for label, info in channel_transcripts.items() if not info.get("messages")
        ]
        active = [
            f"{label}: {len(info.get('messages') or [])} message(s)"
            for label, info in channel_transcripts.items()
            if info.get("messages")
        ]
        fyi_items: list[BriefFyiItem] = []
        for label, info in channel_transcripts.items():
            msgs = info.get("messages") or []
            if not msgs:
                continue
            start_id, start_url = _resolve_start_link(None, msgs)
            fyi_items.append(
                BriefFyiItem(
                    channel_label=label,
                    summary=f"{len(msgs)} message(s) in {label}",
                    start_message_id=start_id,
                    start_jump_url=start_url,
                )
            )
        if not active:
            summary = f"All monitored TUDev channels were quiet over the last {lookback_hours} hour(s)."
        else:
            summary = (
                f"Activity in the last {lookback_hours}h ({note}): "
                + ", ".join(active)
                + "."
            )
        return DailyBriefReport(
            lookback_hours=lookback_hours,
            executive_summary=summary,
            action_items=[],
            handled_or_fyi=active,
            fyi_items=fyi_items,
            quiet_channels=quiet,
            provider="fallback",
        )

    def generate_daily_brief_sync(
        self,
        *,
        channel_transcripts: dict[str, dict[str, Any]],
        lookback_hours: int = 24,
    ) -> DailyBriefReport:
        """Synchronously build an executive Daily Brief across monitored channels."""
        quiet = [
            label for label, info in channel_transcripts.items() if not info.get("messages")
        ]
        total_msgs = sum(len(info.get("messages") or []) for info in channel_transcripts.values())
        if total_msgs == 0:
            return DailyBriefReport(
                lookback_hours=lookback_hours,
                executive_summary=f"All quiet! No new member messages across your monitored TUDev channels in the last {lookback_hours} hour(s).",
                action_items=[],
                handled_or_fyi=[],
                quiet_channels=quiet,
                provider="none",
            )
        if not self.is_configured:
            return self._fallback_daily_brief(
                channel_transcripts, lookback_hours, "AI API key not configured"
            )

        system_prompt, user_prompt = _build_daily_brief_prompts(
            channel_transcripts=channel_transcripts,
            lookback_hours=lookback_hours,
            config=self.config,
            live_sent_examples=self._live_voice_examples(),
        )
        try:
            parsed = self._call_json_sync(system_prompt, user_prompt)
            return _parse_daily_brief(
                parsed,
                lookback_hours=lookback_hours,
                quiet_channels=quiet,
                provider=f"{self.ai_config.provider}:{self.ai_config.model}",
                channel_transcripts=channel_transcripts,
            )
        except Exception as exc:
            logger.warning("Daily Brief AI call failed; using fallback: %s", exc)
            return self._fallback_daily_brief(
                channel_transcripts, lookback_hours, "AI unavailable"
            )

    async def generate_daily_brief_async(
        self,
        *,
        channel_transcripts: dict[str, dict[str, Any]],
        lookback_hours: int = 24,
    ) -> DailyBriefReport:
        """Asynchronously build an executive Daily Brief across monitored channels."""
        quiet = [
            label for label, info in channel_transcripts.items() if not info.get("messages")
        ]
        total_msgs = sum(len(info.get("messages") or []) for info in channel_transcripts.values())
        if total_msgs == 0:
            return DailyBriefReport(
                lookback_hours=lookback_hours,
                executive_summary=f"All quiet! No new member messages across your monitored TUDev channels in the last {lookback_hours} hour(s).",
                action_items=[],
                handled_or_fyi=[],
                quiet_channels=quiet,
                provider="none",
            )
        if not self.is_configured:
            return self._fallback_daily_brief(
                channel_transcripts, lookback_hours, "AI API key not configured"
            )

        system_prompt, user_prompt = _build_daily_brief_prompts(
            channel_transcripts=channel_transcripts,
            lookback_hours=lookback_hours,
            config=self.config,
            live_sent_examples=self._live_voice_examples(),
        )
        try:
            parsed = await self._call_json_async(system_prompt, user_prompt)
            return _parse_daily_brief(
                parsed,
                lookback_hours=lookback_hours,
                quiet_channels=quiet,
                provider=f"{self.ai_config.provider}:{self.ai_config.model}",
                channel_transcripts=channel_transcripts,
            )
        except Exception as exc:
            logger.warning("Async Daily Brief AI call failed; using fallback: %s", exc)
            return self._fallback_daily_brief(
                channel_transcripts, lookback_hours, "AI unavailable"
            )

    def recommend_next_step_sync(
        self,
        *,
        channel_label: str,
        recent_messages: list[dict[str, Any]],
        president_goal: str | None = None,
    ) -> TriageAnalysis:
        """On-demand sync AI recommendation of next steps and replies for a channel."""
        if not recent_messages:
            return TriageAnalysis(
                should_notify=True,
                urgency="low",
                summary=f"No recent messages found in {channel_label}.",
                context_why="The channel has been quiet.",
                recommended_next_step="No reply needed right now—or post a fresh update via /announce.",
                recommended_replies=[],
                provider="none",
            )
        start_id, start_url = _resolve_start_link(None, recent_messages)
        if not self.is_configured:
            return TriageAnalysis(
                should_notify=True,
                urgency="medium",
                summary=f"Found {len(recent_messages)} recent message(s) in {channel_label} (AI key not configured).",
                context_why="Set GEMINI_API_KEY or OPENAI_API_KEY to enable AI reply recommendations.",
                recommended_next_step="Review the recent messages and draft a reply manually.",
                conversation_start_message_id=start_id,
                conversation_start_jump_url=start_url,
                recommended_replies=[],
                provider="fallback",
            )
        system_prompt, user_prompt = _build_recommend_prompts(
            channel_label=channel_label,
            recent_messages=recent_messages,
            president_goal=president_goal,
            config=self.config,
            live_sent_examples=self._live_voice_examples(),
        )
        try:
            parsed = self._call_json_sync(system_prompt, user_prompt)
            return _parse_triage_analysis(
                parsed,
                provider=f"{self.ai_config.provider}:{self.ai_config.model}",
                messages=recent_messages,
            )
        except Exception as exc:
            logger.warning("On-demand recommendation failed; using fallback: %s", exc)
            return TriageAnalysis(
                should_notify=True,
                urgency="medium",
                summary=f"Read {len(recent_messages)} recent message(s) in {channel_label} (AI temporarily unavailable).",
                context_why="AI provider call failed—try again in a moment or edit a reply manually.",
                recommended_next_step="Click Edit Draft to write a custom reply.",
                conversation_start_message_id=start_id,
                conversation_start_jump_url=start_url,
                recommended_replies=[],
                provider="fallback",
            )

    async def recommend_next_step_async(
        self,
        *,
        channel_label: str,
        recent_messages: list[dict[str, Any]],
        president_goal: str | None = None,
    ) -> TriageAnalysis:
        """On-demand async AI recommendation of next steps and replies for a channel."""
        if not recent_messages:
            return TriageAnalysis(
                should_notify=True,
                urgency="low",
                summary=f"No recent messages found in {channel_label}.",
                context_why="The channel has been quiet.",
                recommended_next_step="No reply needed right now—or post a fresh update via /announce.",
                recommended_replies=[],
                provider="none",
            )
        start_id, start_url = _resolve_start_link(None, recent_messages)
        if not self.is_configured:
            return TriageAnalysis(
                should_notify=True,
                urgency="medium",
                summary=f"Found {len(recent_messages)} recent message(s) in {channel_label} (AI key not configured).",
                context_why="Set GEMINI_API_KEY or OPENAI_API_KEY to enable AI reply recommendations.",
                recommended_next_step="Review the recent messages and draft a reply manually.",
                conversation_start_message_id=start_id,
                conversation_start_jump_url=start_url,
                recommended_replies=[],
                provider="fallback",
            )
        system_prompt, user_prompt = _build_recommend_prompts(
            channel_label=channel_label,
            recent_messages=recent_messages,
            president_goal=president_goal,
            config=self.config,
            live_sent_examples=self._live_voice_examples(),
        )
        try:
            parsed = await self._call_json_async(system_prompt, user_prompt)
            return _parse_triage_analysis(
                parsed,
                provider=f"{self.ai_config.provider}:{self.ai_config.model}",
                messages=recent_messages,
            )
        except Exception as exc:
            logger.warning("Async on-demand recommendation failed; using fallback: %s", exc)
            return TriageAnalysis(
                should_notify=True,
                urgency="medium",
                summary=f"Read {len(recent_messages)} recent message(s) in {channel_label} (AI temporarily unavailable).",
                context_why="AI provider call failed—try again in a moment or edit a reply manually.",
                recommended_next_step="Click Edit Draft to write a custom reply.",
                conversation_start_message_id=start_id,
                conversation_start_jump_url=start_url,
                recommended_replies=[],
                provider="fallback",
            )
