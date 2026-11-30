"""Number-faithfulness verifier for grounded natural-language reports (F5).

Ensures that every numeric literal appearing in a generated report narrative
exists in the computed `facts` object (the LLM never invents numbers).
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Set
from pydantic import BaseModel, Field

_NUM_RE = re.compile(r"(?<![A-Za-z_])\d[\d,]*(?:\.\d+)?%?")


class ReportVerificationResult(BaseModel):
    ok: bool
    narrative_numbers: List[str] = Field(default_factory=list)
    fact_numbers: List[str] = Field(default_factory=list)
    ungrounded_numbers: List[str] = Field(default_factory=list)


def _normalize_num(token: str) -> str:
    clean = token.replace(",", "").rstrip("%").strip()
    try:
        val = float(clean)
        return str(int(val)) if val.is_integer() else f"{val:.2f}".rstrip("0").rstrip(".")
    except Exception:
        return clean


def extract_fact_numbers(facts: Any) -> Set[str]:
    nums: Set[str] = set()
    if isinstance(facts, bool):
        return nums
    if isinstance(facts, (int, float)):
        nums.add(_normalize_num(str(facts)))
        return nums
    if isinstance(facts, str):
        for m in _NUM_RE.findall(facts):
            nums.add(_normalize_num(m))
        return nums
    if isinstance(facts, dict):
        for v in facts.values():
            nums.update(extract_fact_numbers(v))
    elif isinstance(facts, (list, tuple, set)):
        for item in facts:
            nums.update(extract_fact_numbers(item))
    return nums


def verify_narrative_numbers(narrative: str, facts: Dict[str, Any]) -> ReportVerificationResult:
    """Verify every number in `narrative` traces back to `facts`."""
    fact_nums = extract_fact_numbers(facts)
    found_raw = _NUM_RE.findall(narrative or "")
    narrative_nums = [_normalize_num(m) for m in found_raw]
    ungrounded = [n for n in narrative_nums if n not in fact_nums]
    return ReportVerificationResult(
        ok=(len(ungrounded) == 0),
        narrative_numbers=narrative_nums,
        fact_numbers=sorted(fact_nums),
        ungrounded_numbers=ungrounded,
    )
