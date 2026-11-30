"""Deterministic multilingual safety scanner for CyberHub diagnostics."""

import re
from pathlib import Path

import yaml

from backend.diagnostics.schemas import SafetyFlag, SafetyFlagSeverity, SafetyFlagType

PATTERNS_FILE = Path(__file__).resolve().parent / "data" / "safety_patterns.yaml"

_SEVERITY_ORDER = {
    SafetyFlagSeverity.INFO: 1,
    SafetyFlagSeverity.WARNING: 2,
    SafetyFlagSeverity.CRITICAL: 3,
}

CRITICAL_SAFETY_ADVICE = "Unplug the appliance / turn off the gas and do not use it until a technician arrives."


class SafetyScanner:
    """Scans diagnostic inputs across English, Bahasa Malaysia, Chinese, and Tamil."""

    def __init__(self, config_path: Path | None = None):
        self.config_path = config_path or PATTERNS_FILE
        self.categories: dict[str, dict] = {}
        self._load_patterns()

    def _load_patterns(self) -> None:
        if not self.config_path.exists():
            return
        with open(self.config_path, encoding="utf-8") as f:
            raw_data = yaml.safe_load(f) or {}

        for cat_name, cat_data in raw_data.items():
            compiled_patterns: list[re.Pattern] = []
            patterns_by_lang = cat_data.get("patterns", {})
            for _lang, pat_list in patterns_by_lang.items():
                for pat in pat_list:
                    compiled_patterns.append(re.compile(pat, re.IGNORECASE | re.UNICODE))

            self.categories[cat_name] = {
                "severity": SafetyFlagSeverity(cat_data.get("severity", "info")),
                "message": cat_data.get("message", f"Safety hazard detected: {cat_name}"),
                "compiled": compiled_patterns,
            }

    def scan(self, texts: list[str]) -> list[SafetyFlag]:
        """Scans input strings against all configured safety rules."""
        flags: list[SafetyFlag] = []
        joined_text = "\n".join(t for t in texts if t)
        if not joined_text:
            return flags

        for cat_name, cat_info in self.categories.items():
            for pat in cat_info["compiled"]:
                if pat.search(joined_text):
                    # Flag matched
                    flag_type = SafetyFlagType(cat_name) if cat_name in SafetyFlagType._value2member_map_ else SafetyFlagType.OTHER
                    flags.append(
                        SafetyFlag(
                            type=flag_type,
                            severity=cat_info["severity"],
                            message=cat_info["message"]
                        )
                    )
                    break  # One match per category is sufficient
        return flags


_DEFAULT_SCANNER: SafetyScanner | None = None


def get_safety_scanner() -> SafetyScanner:
    global _DEFAULT_SCANNER
    if _DEFAULT_SCANNER is None:
        _DEFAULT_SCANNER = SafetyScanner()
    return _DEFAULT_SCANNER


def scan_safety(texts: list[str]) -> list[SafetyFlag]:
    """Convenience functional wrapper around the default scanner."""
    return get_safety_scanner().scan(texts)


def merge_safety_flags(llm_flags: list[SafetyFlag], code_flags: list[SafetyFlag]) -> list[SafetyFlag]:
    """Merges LLM safety flags with deterministic code scanner flags.

    Merge rule: Union by flag.type; highest severity wins.
    """
    by_type: dict[SafetyFlagType, SafetyFlag] = {}

    for flag in llm_flags + code_flags:
        if flag.type not in by_type:
            by_type[flag.type] = flag
        else:
            existing = by_type[flag.type]
            if _SEVERITY_ORDER[flag.severity] > _SEVERITY_ORDER[existing.severity]:
                by_type[flag.type] = flag

    return list(by_type.values())


def has_critical_flag(flags: list[SafetyFlag]) -> bool:
    """Checks whether any critical safety flags exist in the list."""
    return any(f.severity == SafetyFlagSeverity.CRITICAL for f in flags)
