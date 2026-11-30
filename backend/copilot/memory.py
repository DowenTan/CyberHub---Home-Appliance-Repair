"""Per-user Copilot conversation memory (30-day TTL, user-deletable) (F3)."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

try:
    from core.database import get_db
except ImportError:
    from backend.core.database import get_db

from backend.core.ai_guardrails import mask_pii

_MEMORY_CACHE: Dict[str, List[Dict[str, Any]]] = {}


def load_memory(user_id: str, limit: int = 20) -> List[Dict[str, Any]]:
    now = datetime.now(timezone.utc)
    try:
        db = get_db()
        rows = (
            db.table("ai_copilot_memory")
            .select("id, role, message, metadata, expires_at, created_at")
            .eq("user_id", user_id)
            .gt("expires_at", now.isoformat())
            .order("created_at", desc=True)
            .limit(limit)
            .execute()
            .data
            or []
        )
        rows.reverse()
        return rows
    except Exception:
        items = _MEMORY_CACHE.get(user_id, [])
        active = [it for it in items if it.get("expires_at", "") > now.isoformat()]
        return active[-limit:]


def append_memory(user_id: str, role: str, message: str, metadata: Dict[str, Any] | None = None) -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    expires = now + timedelta(days=30)
    entry = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "role": role,
        "message": mask_pii(message)[:1500],
        "metadata": metadata or {},
        "expires_at": expires.isoformat(),
        "created_at": now.isoformat(),
    }
    _MEMORY_CACHE.setdefault(user_id, []).append(entry)
    try:
        db = get_db()
        db.table("ai_copilot_memory").insert(entry).execute()
    except Exception:
        pass
    return entry


def clear_memory(user_id: str) -> int:
    count = len(_MEMORY_CACHE.pop(user_id, []))
    try:
        db = get_db()
        res = db.table("ai_copilot_memory").delete().eq("user_id", user_id).execute()
        if isinstance(res.data, list):
            count = max(count, len(res.data))
    except Exception:
        pass
    return count
