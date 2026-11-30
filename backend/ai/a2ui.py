"""Declarative versioned A2UI v1 schema (F6).

Defines `a2ui.v1` components with strict Pydantic validation, HTTPS URL allow-list,
and legacy block conversion. Compatible with Google A2UI surface/component concepts
(declarative component tree + named action intents, no raw HTML or executable scripts).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse
from pydantic import BaseModel, Field, field_validator

ALLOWED_A2UI_TYPES = (
    "text",
    "key_value_list",
    "table",
    "stat_cards",
    "badge",
    "chart",
    "timeline",
    "citation_list",
    "form",
    "choice_chips",
    "action_button",
    "confirm_card",
    "tabs",
)

ALLOWED_HTTPS_HOSTS = {
    "cyberhub.my",
    "www.cyberhub.my",
    "api.cyberhub.my",
    "docs.cyberhub.my",
    "supabase.co",
}

_SCRIPT_OR_HTML_RE = re.compile(r"<\s*/?\s*(script|iframe|object|embed|style|svg|on\w+\s*=)", re.IGNORECASE)


def sanitize_a2ui_text(val: Any) -> str:
    s = str(val if val is not None else "")
    s = _SCRIPT_OR_HTML_RE.sub("", s)
    return s.replace("<", "&lt;").replace(">", "&gt;") if "<" in s else s


def is_safe_https_url(url: Optional[str]) -> bool:
    if not url:
        return False
    u = url.strip()
    if u.startswith("/"):
        return not u.startswith("//")
    try:
        parsed = urlparse(u)
        if parsed.scheme != "https":
            return False
        host = (parsed.hostname or "").lower()
        return host in ALLOWED_HTTPS_HOSTS or any(host.endswith(f".{h}") for h in ALLOWED_HTTPS_HOSTS)
    except Exception:
        return False


class A2UIAction(BaseModel):
    intent: Literal[
        "open_technician_form",
        "open_order",
        "approve_change",
        "undo_change",
        "send_reply_draft",
        "run_report",
    ]
    label: str
    payload: Dict[str, Any] = Field(default_factory=dict)


class A2UIComponent(BaseModel):
    id: Optional[str] = None
    type: Literal[
        "text",
        "key_value_list",
        "table",
        "stat_cards",
        "badge",
        "chart",
        "timeline",
        "citation_list",
        "form",
        "choice_chips",
        "action_button",
        "confirm_card",
        "tabs",
    ]
    title: Optional[str] = None
    text: Optional[str] = None
    items: List[Dict[str, Any]] = Field(default_factory=list)
    columns: List[str] = Field(default_factory=list)
    rows: List[List[Any]] = Field(default_factory=list)
    tabs: List[Dict[str, Any]] = Field(default_factory=list)
    action: Optional[A2UIAction] = None
    url: Optional[str] = None
    variant: Optional[str] = None

    @field_validator("url")
    @classmethod
    def check_safe_url(cls, v: Optional[str]) -> Optional[str]:
        if v and not is_safe_https_url(v):
            return None
        return v


class A2UIPayload(BaseModel):
    version: Literal["a2ui.v1"] = "a2ui.v1"
    surface_id: str = "copilot"
    components: List[A2UIComponent] = Field(default_factory=list)


def build_a2ui_v1(components: List[Dict[str, Any]], surface_id: str = "copilot") -> Dict[str, Any]:
    """Validate and serialize an `a2ui.v1` payload dict, dropping unknown components."""
    valid_components: List[A2UIComponent] = []
    for raw in components or []:
        if not isinstance(raw, dict):
            continue
        if raw.get("type") not in ALLOWED_A2UI_TYPES:
            continue
        try:
            valid_components.append(A2UIComponent.model_validate(raw))
        except Exception:
            continue
    return A2UIPayload(version="a2ui.v1", surface_id=surface_id, components=valid_components).model_dump()


def from_legacy_a2ui(blocks: List[Dict[str, Any]], surface_id: str = "copilot") -> Dict[str, Any]:
    """Convert legacy Copilot `metric_grid` / `badge_row` / `action_buttons` blocks into `a2ui.v1`."""
    comps: List[Dict[str, Any]] = []
    for b in blocks or []:
        btype = b.get("type")
        if btype == "metric_grid":
            comps.append({
                "type": "stat_cards",
                "items": [
                    {"label": it.get("label", ""), "value": it.get("value", "")}
                    for it in (b.get("items") or [])
                ],
            })
        elif btype == "badge_row":
            for it in b.get("items") or []:
                comps.append({"type": "badge", "text": it.get("label", ""), "variant": it.get("tone", "info")})
        elif btype == "action_buttons":
            for it in b.get("items") or []:
                comps.append({
                    "type": "action_button",
                    "action": {
                        "intent": "open_order" if "order" in str(it.get("prompt", "")).lower() else "run_report",
                        "label": it.get("label", "Open"),
                        "payload": {"prompt": it.get("prompt", "")},
                    },
                })
        elif btype in ALLOWED_A2UI_TYPES:
            comps.append(b)
    return build_a2ui_v1(comps, surface_id=surface_id)
