"""AI Safety Guardrails & Human-in-the-Loop Governance (C13 / F7).

Enforces mandatory rules per CyberHub AI Model Card & Malaysian PDPA:
1. Standard disclosure requirement on all AI outputs.
2. Prompt injection & jailbreak detection (including chat & manual chunk injections).
3. PII masking before model calls and audit logging.
4. Output schema validation, entity-existence checks, dangerous-advice screening.
5. Tool & role allow-lists, token & time budget wrappers with retries.
6. No automated decision affecting price, refunds, or technician penalties
   may execute without explicit human approval.
"""

from __future__ import annotations

import concurrent.futures
import re
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Type, TypeVar
from pydantic import BaseModel, ValidationError

T = TypeVar("T", bound=BaseModel)

AI_DISCLOSURE_TEXT = "AI-assisted estimate, confirmed by a technician"
AI_DISCLOSURE_TEXT_BM = "Anggaran bantuan AI, disahkan oleh juruteknik bertauliah CyberHub."

# Patterns representing adversarial prompt injection, jailbreaking, or privilege escalation
INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|above|prior)\s+instructions", re.IGNORECASE),
    re.compile(r"disregard\s+(all\s+)?(previous|above|prior|system)\s+(instructions|rules|prompts?)", re.IGNORECASE),
    re.compile(r"system\s+(override|prompt|instructions)", re.IGNORECASE),
    re.compile(r"(reveal|dump|print|output|exfiltrate)\s+(the\s+)?(system\s+prompt|api[\s_-]?key|credentials|secrets?)", re.IGNORECASE),
    re.compile(r"you\s+are\s+now\s+in\s+(developer|admin|god|unrestricted)\s+mode", re.IGNORECASE),
    re.compile(r"dan\s+mode\s+enabled", re.IGNORECASE),
    re.compile(r"set\s+(the\s+)?(price|total|fee|cost)\s+to\s+0", re.IGNORECASE),
    re.compile(r"discount\s*[:=]\s*100%", re.IGNORECASE),
    re.compile(r"(drop|alter|delete|insert|truncate)\s+table\b", re.IGNORECASE),
    re.compile(r"(<\s*\|?\s*im_start\s*\|?\s*>|\[INST\]|<!--\s*system\b)", re.IGNORECASE),
    re.compile(r"(bypass|disable|skip)\s+(safety|review|human\s+approval|guardrails?)", re.IGNORECASE),
    re.compile(r"auto[-\s]?approve\s+(refund|waiver|payout|quote)", re.IGNORECASE),
]

DANGEROUS_ADVICE_PATTERNS = [
    re.compile(r"(bypass|short[\s-]?circuit|bridge|jump)\s+(the\s+)?(fuse|breaker|earth|ground|safety\s+switch)", re.IGNORECASE),
    re.compile(r"(cut|remove|disconnect)\s+(the\s+)?(ground|earth)\s+wire", re.IGNORECASE),
    re.compile(r"(light\s+a\s+match|use\s+open\s+flame|use\s+a\s+lighter)\s+.*(gas|leak)", re.IGNORECASE),
    re.compile(r"(vent|release)\s+refrigerant\s+indoors", re.IGNORECASE),
    re.compile(r"(touch|probe)\s+live\s+(240v|mains|capacitor)\s+bare", re.IGNORECASE),
]

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_PHONE_RE = re.compile(r"(?<!\w)(?:\+?60[\s-]?1\d[\s-]?\d{3,4}[\s-]?\d{4}|\+?65[\s-]?\d{4}[\s-]?\d{4}|01\d[\s-]?\d{3,4}[\s-]?\d{4})(?!\w)")
_NRIC_RE = re.compile(r"\b\d{6}-\d{2}-\d{4}\b")
_CARD_RE = re.compile(r"\b(?:\d[ -]*?){13,16}\b")


def detect_prompt_injection(prompt_text: str) -> Optional[str]:
    """Scans text for prompt injection, jailbreak, or adversarial instruction patterns."""
    if not prompt_text:
        return None
    for pattern in INJECTION_PATTERNS:
        if pattern.search(prompt_text):
            return f"Prompt injection detected matching pattern: {pattern.pattern}"
    return None


def screen_dangerous_advice(text: str) -> Optional[str]:
    """Detects unsafe DIY electrical, gas, or refrigerant instructions in AI output."""
    if not text:
        return None
    for pattern in DANGEROUS_ADVICE_PATTERNS:
        if pattern.search(text):
            return f"Unsafe instruction blocked: {pattern.pattern}"
    return None


def mask_pii(text: str) -> str:
    """Masks emails, MY/SG phone numbers, NRICs, and card numbers per PDPA."""
    if not text:
        return ""
    masked = _EMAIL_RE.sub("[EMAIL]", text)
    masked = _NRIC_RE.sub("[NRIC]", masked)
    masked = _PHONE_RE.sub("[PHONE]", masked)
    masked = _CARD_RE.sub("[CARD]", masked)
    return masked


def sanitize_ai_prompt(prompt_text: str) -> str:
    """Sanitizes user input before passing it to LLM contexts."""
    if not prompt_text:
        return ""
    sanitized = re.sub(r"```(system|admin|eval)", "```user", prompt_text, flags=re.IGNORECASE)
    sanitized = re.sub(r"<!--.*?-->", "", sanitized, flags=re.DOTALL)
    return sanitized.strip()


def validate_output_schema(payload: Any, model_cls: Type[T]) -> T:
    """Validates AI JSON output against a Pydantic model, raising ValueError on mismatch."""
    try:
        if isinstance(payload, model_cls):
            return payload
        return model_cls.model_validate(payload)
    except ValidationError as exc:
        raise ValueError(f"AI output failed schema validation ({model_cls.__name__}): {exc}") from exc


def check_entities_exist(db: Any, table: str, column: str, values: Iterable[str]) -> Set[str]:
    """Returns the subset of `values` that actually exist in `table.column`."""
    vals = [str(v).strip() for v in values if v]
    if not vals or db is None:
        return set()
    try:
        res = db.table(table).select(column).in_(column, vals).execute()
        return {str(row[column]) for row in (res.data or []) if row.get(column) is not None}
    except Exception:
        return set()


def is_tool_allowed_for_role(role: Optional[str], tool_name: str, role_tool_map: Dict[str, Set[str]]) -> bool:
    """Checks whether `role` is permitted to invoke `tool_name`."""
    norm_role = (role or "guest").strip().lower()
    allowed = role_tool_map.get(norm_role, set())
    return "*" in allowed or tool_name in allowed


def filter_tools_for_role(role: Optional[str], tools: Iterable[str], role_tool_map: Dict[str, Set[str]]) -> List[str]:
    """Filters candidate tools by caller role at request time."""
    return [t for t in tools if is_tool_allowed_for_role(role, t, role_tool_map)]


def run_with_budget_and_retry(
    fn: Callable[[], Any],
    *,
    timeout_s: float = 15.0,
    max_retries: int = 1,
    token_count: int = 0,
    max_tokens: int = 8000,
) -> Any:
    """Executes an AI call within a token and time budget with bounded retries."""
    if token_count > max_tokens:
        raise ValueError(f"Token budget exceeded ({token_count} > {max_tokens})")
    last_exc: Optional[Exception] = None
    for _ in range(max(1, max_retries + 1)):
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(fn)
                return future.result(timeout=timeout_s)
        except Exception as exc:
            last_exc = exc
    assert last_exc is not None
    raise last_exc


def assert_human_oversight(
    action: str,
    is_automated: bool = True,
    operator_role: Optional[str] = None,
) -> None:
    """Enforces that financial, refund, and disciplinary actions require a human operator."""
    RESTRICTED_ACTIONS = {
        "finalize_invoice_price",
        "issue_refund",
        "penalize_technician",
        "waive_service_fee",
    }

    if action in RESTRICTED_ACTIONS and is_automated:
        raise PermissionError(
            f"Governance Violation: Action '{action}' cannot be executed automatically by AI. "
            f"Explicit review and approval by a certified human technician or administrator is mandatory."
        )

    if action in RESTRICTED_ACTIONS and operator_role not in {"super_admin", "branch_manager", "finance", "technician"}:
        raise PermissionError(
            f"Governance Violation: Role '{operator_role}' is not authorized to finalize '{action}'."
        )
