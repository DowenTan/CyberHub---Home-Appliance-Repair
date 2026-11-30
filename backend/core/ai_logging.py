"""Centralized AI interaction logging, retrieval logging, and DB-backed feature flags."""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

try:
    from core.database import get_db
except ImportError:
    from backend.core.database import get_db

from backend.core.ai_guardrails import mask_pii

DEFAULT_FEATURE_FLAGS: Dict[str, Dict[str, Any]] = {
    "ai_diagnosis": {"flag_key": "ai_diagnosis", "enabled": True, "description": "AI Diagnosis pipeline and technician mobile checklist"},
    "copilot_plans": {"flag_key": "copilot_plans", "enabled": True, "description": "Multi-step Copilot plans and role-gated tools"},
    "chat_assist": {"flag_key": "chat_assist", "enabled": True, "description": "Live chat listening and Offer to Help suggestions"},
    "reports": {"flag_key": "reports", "enabled": True, "description": "Grounded natural-language reports with number verifier"},
}

_FLAG_CACHE: Dict[str, Dict[str, Any]] = {k: dict(v) for k, v in DEFAULT_FEATURE_FLAGS.items()}
_RECENT_INTERACTIONS: List[Dict[str, Any]] = []
_RECENT_RETRIEVALS: List[Dict[str, Any]] = []


def hash_query(query: str) -> str:
    return hashlib.sha256((query or "").strip().lower().encode("utf-8")).hexdigest()


def log_ai_interaction(
    *,
    user_id: Optional[str],
    user_role: str,
    feature: str,
    tools: Optional[List[str]] = None,
    sources: Optional[List[str]] = None,
    latency_ms: int = 0,
    tokens_used: int = 0,
    outcome: str = "ok",
    feedback_status: Optional[str] = None,
    raw_input: Optional[str] = None,
) -> str:
    """Persist an AI interaction row to public.ai_interactions with PII masked."""
    row_id = str(uuid.uuid4())
    record = {
        "id": row_id,
        "user_id": user_id,
        "user_role": user_role or "staff",
        "feature": feature,
        "tools": list(tools or []),
        "sources": list(sources or []),
        "latency_ms": max(0, int(latency_ms)),
        "tokens_used": max(0, int(tokens_used)),
        "outcome": outcome,
        "feedback_status": feedback_status,
        "masked_input": mask_pii(raw_input or "")[:1000],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _RECENT_INTERACTIONS.append(record)
    if len(_RECENT_INTERACTIONS) > 200:
        del _RECENT_INTERACTIONS[:-200]
    try:
        db = get_db()
        db.table("ai_interactions").insert(record).execute()
    except Exception:
        pass
    return row_id


def log_retrieval(
    *,
    query: str,
    sources: List[str],
    user_id: Optional[str],
    search_mode: str,
    latency_ms: int = 0,
) -> str:
    """Log retrieval without storing raw personal data (SHA-256 query hash only)."""
    row_id = str(uuid.uuid4())
    record = {
        "id": row_id,
        "query_hash": hash_query(query),
        "sources": list(sources),
        "user_id": user_id,
        "search_mode": search_mode,
        "latency_ms": max(0, int(latency_ms)),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _RECENT_RETRIEVALS.append(record)
    if len(_RECENT_RETRIEVALS) > 200:
        del _RECENT_RETRIEVALS[:-200]
    try:
        db = get_db()
        db.table("ai_retrieval_log").insert(record).execute()
    except Exception:
        pass
    return row_id


def get_feature_flags() -> List[Dict[str, Any]]:
    try:
        db = get_db()
        rows = db.table("ai_feature_flags").select("flag_key,enabled,description,updated_at").execute().data or []
        for r in rows:
            k = r.get("flag_key")
            if k:
                _FLAG_CACHE[k] = {
                    "flag_key": k,
                    "enabled": bool(r.get("enabled", True)),
                    "description": r.get("description") or DEFAULT_FEATURE_FLAGS.get(k, {}).get("description", ""),
                    "updated_at": r.get("updated_at"),
                }
    except Exception:
        pass
    return [dict(_FLAG_CACHE[k]) for k in sorted(_FLAG_CACHE.keys())]


def is_feature_enabled(flag_key: str) -> bool:
    for item in get_feature_flags():
        if item["flag_key"] == flag_key:
            return bool(item["enabled"])
    return True


def set_feature_flag(flag_key: str, enabled: bool, actor_id: Optional[str] = None) -> Dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    desc = DEFAULT_FEATURE_FLAGS.get(flag_key, {}).get("description", "")
    entry = {
        "flag_key": flag_key,
        "enabled": bool(enabled),
        "description": desc,
        "updated_by": actor_id,
        "updated_at": now,
    }
    _FLAG_CACHE[flag_key] = entry
    try:
        db = get_db()
        db.table("ai_feature_flags").upsert(entry).execute()
    except Exception:
        pass
    return dict(entry)
