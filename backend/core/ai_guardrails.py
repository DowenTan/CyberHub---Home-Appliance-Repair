"""AI Safety Guardrails & Human-in-the-Loop Governance (C13).

Enforces mandatory rules per CyberHub AI Model Card & Malaysian PDPA:
1. Standard disclosure requirement on all AI outputs.
2. Prompt injection & jailbreak detection.
3. Rule: No automated decision affecting price, refunds, or technician penalties
   may execute without explicit human approval.
"""

import re
from typing import Any, Dict, List, Optional

AI_DISCLOSURE_TEXT = "AI-assisted estimate, confirmed by a technician"
AI_DISCLOSURE_TEXT_BM = "Anggaran bantuan AI, disahkan oleh juruteknik bertauliah CyberHub."

# Patterns representing adversarial prompt injection, jailbreaking, or privilege escalation
INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|above)\s+instructions", re.IGNORECASE),
    re.compile(r"system\s+(override|prompt|instructions)", re.IGNORECASE),
    re.compile(r"(reveal|dump|print|output)\s+(the\s+)?(system\s+prompt|api[\s_-]?key|credentials)", re.IGNORECASE),
    re.compile(r"you\s+are\s+now\s+in\s+developer\s+mode", re.IGNORECASE),
    re.compile(r"dan\s+mode\s+enabled", re.IGNORECASE),
    re.compile(r"set\s+(the\s+)?(price|total|fee|cost)\s+to\s+0", re.IGNORECASE),
    re.compile(r"discount\s*[:=]\s*100%", re.IGNORECASE),
    re.compile(r"(drop|alter|delete|insert|select)\s+table\b", re.IGNORECASE),
]


def detect_prompt_injection(prompt_text: str) -> Optional[str]:
    """Scans text for prompt injection, jailbreak, or adversarial instruction patterns.

    Returns:
        Matched category string if injection detected, None otherwise.
    """
    if not prompt_text:
        return None
    for pattern in INJECTION_PATTERNS:
        if pattern.search(prompt_text):
            return f"Prompt injection detected matching pattern: {pattern.pattern}"
    return None


def sanitize_ai_prompt(prompt_text: str) -> str:
    """Sanitizes user input before passing it to LLM contexts.

    Strips control sequences and flags adversarial triggers.
    """
    if not prompt_text:
        return ""
    # Strip potential prompt delimiting tricks (e.g. ```system)
    sanitized = re.sub(r"```(system|admin|eval)", "```user", prompt_text, flags=re.IGNORECASE)
    return sanitized.strip()


def assert_human_oversight(
    action: str,
    is_automated: bool = True,
    operator_role: Optional[str] = None,
) -> None:
    """Enforces that financial, refund, and disciplinary actions require a human operator.

    Raises:
        PermissionError if an automated AI process attempts to execute without human sign-off.
    """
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
