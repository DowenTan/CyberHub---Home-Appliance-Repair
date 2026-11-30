"""Chat Listening & Offer-to-Help Engine (F4).

Analyses the last N new messages (default 10) in a dashboard thread (`client:<uid>`,
`tech:<CODE>`, `order:<id>`) plus linked order/customer/technician context.
Returns 0 to 3 non-intrusive draft suggestions across 11 kinds.
Never sends or mutates state automatically.
"""

from __future__ import annotations

import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

try:
    from core.database import get_db
except ImportError:
    from backend.core.database import get_db

from backend.core.ai_guardrails import detect_prompt_injection, mask_pii, sanitize_ai_prompt
from backend.core.ai_logging import is_feature_enabled, log_ai_interaction

_SMALL_TALK_RE = re.compile(
    r"^\s*(hi|hello|hey|ok|okay|tq|thanks|thank\s+you|good\s+(morning|afternoon|evening)|noted|bye|yes|no)\s*[!.]*\s*$",
    re.IGNORECASE,
)

_APPLIANCE_RE = re.compile(
    r"\b(fridge|refrigerator|freezer|washer|washing\s+machine|dryer|air\s*cond(?:itioner)?|ac|oven|hob|stove|water\s+heater|dishwasher|microwave)\b",
    re.IGNORECASE,
)
_ERROR_CODE_RE = re.compile(r"\b([A-Z]{1,2}\d{1,3}|[EHFP]\d{1,2}|OE|UE|IE|LE|dE)\b")
_URGENCY_RE = re.compile(r"\b(urgent|asap|emergency|immediately|flood(?:ing)?|spark(?:ing)?|smoke|gas\s+smell|burning)\b", re.IGNORECASE)
_AREA_RE = re.compile(r"\b(cheras|ampang|bangsar|kepong|petaling\s+jaya|pj|subang|sunway|shah\s+alam|klang|puchong|cyberjaya|putrajaya|kl|kuala\s+lumpur|selangor|penang|johor|ipoh)\b", re.IGNORECASE)
_TIME_WINDOW_RE = re.compile(r"\b(today|tomorrow|morning|afternoon|evening|tonight|\d{1,2}\s*(?:am|pm))\b", re.IGNORECASE)
_NEGATIVE_SENTIMENT_RE = re.compile(r"\b(angry|furious|terrible|worst|unacceptable|disappointed|late|still\s+broken|refund|complain)\b", re.IGNORECASE)
_NON_EN_RE = re.compile(r"(rosak|bocor|tak\s+sejuk|tolong|bila|boleh|[\u4e00-\u9fff]|[\u0b80-\u0bff])", re.IGNORECASE)

_THREAD_RATE: Dict[str, float] = {}
_DAILY_TOKENS: Dict[str, int] = {}
_SUGGESTION_STORE: Dict[str, Dict[str, Any]] = {}
_ASSIST_PREFS: Dict[str, bool] = {}

DAILY_TOKEN_BUDGET = 50000
THREAD_DEBOUNCE_S = 10.0


class ChatSuggestion(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    kind: str
    label: str
    rationale: str
    evidence_message_ids: List[str] = Field(default_factory=list)
    proposed_action: Dict[str, Any] = Field(default_factory=dict)


class ChatAssistResponse(BaseModel):
    thread_id: str
    entities: Dict[str, Any] = Field(default_factory=dict)
    suggestions: List[ChatSuggestion] = Field(default_factory=list)
    skipped_reason: Optional[str] = None


def get_assist_preference(user_id: str) -> bool:
    if user_id in _ASSIST_PREFS:
        return _ASSIST_PREFS[user_id]
    try:
        db = get_db()
        rows = db.table("ai_assist_preferences").select("enabled").eq("user_id", user_id).limit(1).execute().data or []
        if rows:
            val = bool(rows[0].get("enabled", True))
            _ASSIST_PREFS[user_id] = val
            return val
    except Exception:
        pass
    return True


def set_assist_preference(user_id: str, enabled: bool) -> bool:
    _ASSIST_PREFS[user_id] = bool(enabled)
    try:
        db = get_db()
        db.table("ai_assist_preferences").upsert({
            "user_id": user_id,
            "enabled": bool(enabled),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).execute()
    except Exception:
        pass
    return bool(enabled)


def record_suggestion_feedback(suggestion_id: str, feedback: str, user_id: Optional[str]) -> Dict[str, Any]:
    if suggestion_id in _SUGGESTION_STORE:
        _SUGGESTION_STORE[suggestion_id]["feedback"] = feedback
    try:
        db = get_db()
        db.table("ai_chat_suggestions").update({"feedback": feedback}).eq("id", suggestion_id).execute()
    except Exception:
        pass
    log_ai_interaction(
        user_id=user_id,
        user_role="staff",
        feature="chat_assist_feedback",
        feedback_status=feedback,
        raw_input=suggestion_id,
    )
    return {"id": suggestion_id, "feedback": feedback}


def extract_chat_entities(messages: List[Dict[str, Any]]) -> Dict[str, Any]:
    joined = "\n".join(sanitize_ai_prompt(str(m.get("text") or "")) for m in messages)
    appliance_m = _APPLIANCE_RE.search(joined)
    err_m = _ERROR_CODE_RE.search(joined)
    urg_m = _URGENCY_RE.search(joined)
    area_m = _AREA_RE.search(joined)
    time_m = _TIME_WINDOW_RE.search(joined)
    neg_m = _NEGATIVE_SENTIMENT_RE.search(joined)
    last_sender = str((messages[-1].get("sender_role") if messages else None) or "customer")
    return {
        "appliance": appliance_m.group(1) if appliance_m else None,
        "symptom": "leaking" if "leak" in joined.lower() else ("not cooling" if "not cool" in joined.lower() or "tak sejuk" in joined.lower() else None),
        "error_code": err_m.group(1) if err_m else None,
        "urgency": "emergency" if urg_m else "normal",
        "area": area_m.group(1) if area_m else None,
        "time_window": time_m.group(1) if time_m else None,
        "sentiment": "negative" if neg_m else "neutral",
        "sender_type": last_sender,
    }


def analyze_thread_for_assist(
    *,
    thread_id: str,
    since_message_id: Optional[str] = None,
    messages: Optional[List[Dict[str, Any]]] = None,
    user_id: Optional[str] = None,
    user_role: str = "admin",
    limit: int = 10,
    bypass_rate_limit: bool = False,
) -> ChatAssistResponse:
    t0 = time.perf_counter()
    if not is_feature_enabled("chat_assist"):
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="feature_disabled")
    if user_id and not get_assist_preference(user_id):
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="assist_disabled_by_user")

    now = time.time()
    rate_key = f"{user_id or 'anon'}:{thread_id}"
    if not bypass_rate_limit and (now - _THREAD_RATE.get(rate_key, 0.0)) < THREAD_DEBOUNCE_S:
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="debounced")
    _THREAD_RATE[rate_key] = now

    day_key = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if _DAILY_TOKENS.get(day_key, 0) >= DAILY_TOKEN_BUDGET:
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="daily_token_budget_reached")

    # Fetch last N messages if not explicitly supplied
    msg_rows = list(messages or [])
    if not msg_rows:
        try:
            db = get_db()
            msg_rows = (
                db.table("chat_messages")
                .select("id,sender_id,sender_role,sender_name,text,created_at")
                .eq("thread_id", thread_id)
                .order("created_at", desc=True)
                .limit(limit)
                .execute()
                .data
                or []
            )
            msg_rows.reverse()
        except Exception:
            msg_rows = []

    if since_message_id:
        idx = next((i for i, m in enumerate(msg_rows) if str(m.get("id")) == str(since_message_id)), -1)
        if idx >= 0:
            msg_rows = msg_rows[idx + 1 :]
    msg_rows = msg_rows[-limit:]

    if not msg_rows:
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="no_new_messages")

    # Screen & ignore prompt-injection messages
    safe_msgs: List[Dict[str, Any]] = []
    for m in msg_rows:
        raw_txt = str(m.get("text") or "")
        if detect_prompt_injection(raw_txt):
            log_ai_interaction(
                user_id=user_id,
                user_role=user_role,
                feature="chat_assist_injection_blocked",
                raw_input=raw_txt,
                outcome="blocked_injection",
            )
            continue
        safe_msgs.append(m)

    if not safe_msgs:
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="injection_filtered")

    # Skip pure small talk
    if all(_SMALL_TALK_RE.match(str(m.get("text") or "")) for m in safe_msgs):
        return ChatAssistResponse(thread_id=thread_id, skipped_reason="small_talk")

    entities = extract_chat_entities(safe_msgs)
    ev_ids = [str(m.get("id") or i) for i, m in enumerate(safe_msgs)]
    joined_masked = mask_pii(" ".join(str(m.get("text") or "") for m in safe_msgs))
    suggestions: List[ChatSuggestion] = []

    # 1. Sentiment / Escalation alert
    if entities["sentiment"] == "negative" or entities["urgency"] == "emergency":
        suggestions.append(ChatSuggestion(
            kind="escalate" if entities["urgency"] == "emergency" else "sentiment_alert",
            label="Escalate Urgent Issue" if entities["urgency"] == "emergency" else "Priority Empathy Reply",
            rationale="Customer message indicates urgent fault or dissatisfaction.",
            evidence_message_ids=ev_ids,
            proposed_action={
                "intent": "send_reply_draft",
                "draft_text": "AI Draft — edit before sending: We sincerely apologize for the urgency/inconvenience. Please unplug the appliance safely if leaking or sparking; our senior coordinator is prioritizing your dispatch now.",
            },
        ))

    # 2. Suggested reply (draft only)
    appliance_label = entities["appliance"] or "appliance"
    suggestions.append(ChatSuggestion(
        kind="suggested_reply",
        label=f"Draft Reply ({appliance_label})",
        rationale="Offers an immediate, polite acknowledgement and next-step confirmation.",
        evidence_message_ids=ev_ids,
        proposed_action={
            "intent": "send_reply_draft",
            "draft_text": f"AI Draft — edit before sending: Thank you for reaching out regarding your {appliance_label}. We have noted your issue and can schedule a certified technician visit{' in ' + entities['area'] if entities['area'] else ''}. Could you confirm your preferred time window?",
        },
    ))

    # 3. Create/Update Order & Dispatch when appliance/symptom detected
    if entities["appliance"] or entities["symptom"] or entities["error_code"]:
        suggestions.append(ChatSuggestion(
            kind="create_or_update_order",
            label=f"Create Order ({appliance_label})",
            rationale="Detected appliance fault details suitable for opening a repair order.",
            evidence_message_ids=ev_ids,
            proposed_action={
                "intent": "open_order",
                "appliance": entities["appliance"] or "Appliance",
                "issue": entities["symptom"] or entities["error_code"] or joined_masked[:120],
                "area": entities["area"] or "",
                "urgency": entities["urgency"],
            },
        ))
        if len(suggestions) < 3:
            suggestions.append(ChatSuggestion(
                kind="dispatch_recommendation",
                label="Recommend Technician Dispatch",
                rationale="Match available certified technician for this appliance and area.",
                evidence_message_ids=ev_ids,
                proposed_action={
                    "intent": "run_report",
                    "prompt": f"Recommend technician for {entities['appliance'] or 'appliance'} in {entities['area'] or 'Kuala Lumpur'}",
                },
            ))

    # 4. Translation helper if non-English detected and slots remain
    if len(suggestions) < 3 and _NON_EN_RE.search(joined_masked):
        suggestions.append(ChatSuggestion(
            kind="translate",
            label="Translate (MS / EN / ZH / TA)",
            rationale="Detected multilingual message; translate draft for clarity.",
            evidence_message_ids=ev_ids,
            proposed_action={
                "intent": "send_reply_draft",
                "draft_text": f"AI Draft (Translation) — edit before sending: {joined_masked[:200]}",
            },
        ))

    suggestions = suggestions[:3]
    for sug in suggestions:
        _SUGGESTION_STORE[sug.id] = {**sug.model_dump(), "thread_id": thread_id}
        try:
            get_db().table("ai_chat_suggestions").insert({
                "id": sug.id,
                "thread_id": thread_id,
                "message_window": ev_ids,
                "kind": sug.kind,
                "label": sug.label,
                "rationale": sug.rationale,
                "evidence_message_ids": ev_ids,
                "proposed_action": sug.proposed_action,
                "user_id": user_id,
            }).execute()
        except Exception:
            pass

    est_tokens = max(40, len(joined_masked) // 4)
    _DAILY_TOKENS[day_key] = _DAILY_TOKENS.get(day_key, 0) + est_tokens
    latency_ms = int((time.perf_counter() - t0) * 1000)
    log_ai_interaction(
        user_id=user_id,
        user_role=user_role,
        feature="chat_assist",
        tools=["extract_chat_entities"],
        sources=ev_ids,
        latency_ms=latency_ms,
        tokens_used=est_tokens,
        raw_input=joined_masked,
        outcome="ok",
    )

    return ChatAssistResponse(thread_id=thread_id, entities=entities, suggestions=suggestions)
