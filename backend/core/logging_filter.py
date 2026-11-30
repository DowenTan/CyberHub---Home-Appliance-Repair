"""Logging Redaction Filter for CyberHub (C5).

Ensures sensitive values never leak into log files or console streams:
- Authorization Bearer tokens & JWTs
- API keys & passwords
- Email addresses
- Phone numbers
"""

import logging
import re
from typing import Pattern

# Compiled regex patterns for sensitive data
REDACTION_PATTERNS = [
    # Authorization header / Bearer token
    (re.compile(r"(Bearer\s+)[A-Za-z0-9-_=]+\.[A-Za-z0-9-_=]+\.[A-Za-z0-9-_.+/=]+", re.IGNORECASE), r"\1[TOKEN_REDACTED]"),
    (re.compile(r"(Bearer\s+)[A-Za-z0-9-_]{20,}", re.IGNORECASE), r"\1[TOKEN_REDACTED]"),
    # API Keys (ch_..., cyb_..., sb_..., sk_...)
    (re.compile(r"\b(?:ch|cyb|sb|sk)_[A-Za-z0-9-_]{10,}\b", re.IGNORECASE), "[API_KEY_REDACTED]"),
    # Passwords in JSON or query params
    (re.compile(r'("(?:password|secret|key|token|service_role)"\s*:\s*)"[^"]*"', re.IGNORECASE), r'\1"[REDACTED]"'),
    (re.compile(r"(password=)[^&\s]+", re.IGNORECASE), r"\1[REDACTED]"),
    # Email addresses
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[EMAIL_REDACTED]"),
    # Phone numbers (international and Malaysian local e.g. +60 12-345 6789)
    (re.compile(r"(?:\+?60|0)[1-9][0-9]?[-\s]?[0-9]{3,4}[-\s]?[0-9]{3,4}\b"), "[PHONE_REDACTED]"),
]


def redact_sensitive_string(message: str) -> str:
    """Apply all redaction rules to a string message."""
    redacted = message
    for pattern, replacement in REDACTION_PATTERNS:
        redacted = pattern.sub(replacement, redacted)
    return redacted


class RedactingFilter(logging.Filter):
    """Logging filter that scrubs sensitive strings from all log records."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_sensitive_string(record.msg)
        if record.args:
            if isinstance(record.args, dict):
                record.args = {
                    k: (redact_sensitive_string(v) if isinstance(v, str) else v)
                    for k, v in record.args.items()
                }
            elif isinstance(record.args, (list, tuple)):
                record.args = tuple(
                    (redact_sensitive_string(a) if isinstance(a, str) else a)
                    for a in record.args
                )
        return True


def setup_secure_logging():
    """Attach the RedactingFilter to the root logger."""
    root_logger = logging.getLogger()
    for handler in root_logger.handlers:
        handler.addFilter(RedactingFilter())
    root_logger.addFilter(RedactingFilter())
