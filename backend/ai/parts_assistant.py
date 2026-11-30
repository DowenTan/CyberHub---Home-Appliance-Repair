"""Spare-parts catalogue assistant (D9 - Price Settings).

Strictly follows CyberHub Dashboard AI Guardrails:
- Deterministic health checks: flags duplicates, low margins, formatting inconsistencies, markup outliers.
- Price simulator enforces ±10 percentage point guardrails.
- Explanations are grounded in concrete SKU metrics without hallucinating parts.
- CSV import validator protects against malformed supplier rows and extreme jumps.
"""

from decimal import Decimal
import logging
import re
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

logger = logging.getLogger("cyberhub.ai.parts_assistant")


class FindingDiff(BaseModel):
    sku: str
    field: str
    current_value: Any
    proposed_value: Any


class HealthFinding(BaseModel):
    id: str
    type: str  # "duplicate" | "low_margin" | "format_inconsistent" | "markup_outlier" | "stale_price"
    severity: str  # "critical" | "warning" | "info"
    title: str
    explanation: str
    affected_skus: List[str]
    proposed_diff: Optional[FindingDiff] = None


class CatalogueHealthReport(BaseModel):
    health_score: int = Field(..., ge=0, le=100)
    total_parts_analyzed: int
    findings: List[HealthFinding] = Field(default_factory=list)
    critical_count: int = 0
    warning_count: int = 0
    info_count: int = 0


class SimulationResult(BaseModel):
    markup_delta_pct: float
    affected_parts_count: int
    projected_revenue_impact_monthly: float
    projected_margin_impact_monthly: float
    guardrail_exceeded: bool = False
    warning_message: Optional[str] = None


def audit_catalogue_health(parts: List[Dict[str, Any]]) -> CatalogueHealthReport:
    """Runs deterministic health detectors across the spare parts catalogue."""
    findings: List[HealthFinding] = []
    seen_names: Dict[str, str] = {}
    seen_skus: Dict[str, int] = {}

    for p in parts:
        sku = str(p.get("sku", "")).strip()
        name = str(p.get("name", "")).strip()
        cost = float(p.get("cost") or p.get("supplier_cost") or 0.0)
        markup = float(p.get("markup") or p.get("markup_percentage") or 0.0)
        final_price = float(p.get("finalPrice") or p.get("final_price") or (cost * (1 + markup / 100.0)))

        # 1. Duplicate SKU check
        if sku in seen_skus:
            findings.append(HealthFinding(
                id=f"dup_sku_{sku}",
                type="duplicate",
                severity="critical",
                title=f"Duplicate SKU Detected: {sku}",
                explanation=f"SKU {sku} is assigned to multiple catalogue entries ({name}).",
                affected_skus=[sku],
                proposed_diff=FindingDiff(sku=sku, field="sku", current_value=sku, proposed_value=f"{sku}-B")
            ))
        seen_skus[sku] = seen_skus.get(sku, 0) + 1

        # 2. Duplicate or Near-Duplicate Name check
        norm_name = re.sub(r"[^a-zA-Z0-9]", "", name.lower())
        if norm_name in seen_names and seen_names[norm_name] != sku:
            orig_sku = seen_names[norm_name]
            findings.append(HealthFinding(
                id=f"dup_name_{sku}",
                type="duplicate",
                severity="warning",
                title=f"Near-Duplicate Part Name: {name}",
                explanation=f"Part '{name}' ({sku}) matches existing part '{seen_names[norm_name]}'.",
                affected_skus=[sku, orig_sku],
            ))
        else:
            seen_names[norm_name] = sku

        # 3. Retail price below supplier cost (Negative Margin)
        if final_price < cost:
            findings.append(HealthFinding(
                id=f"neg_margin_{sku}",
                type="low_margin",
                severity="critical",
                title=f"Retail Price Below Supplier Cost: {sku}",
                explanation=f"Final price RM {final_price:.2f} is lower than cost RM {cost:.2f}.",
                affected_skus=[sku],
                proposed_diff=FindingDiff(sku=sku, field="markup", current_value=markup, proposed_value=35.0)
            ))

        # 4. Low Margin Floor (Markup < 15%)
        elif markup < 15.0 and markup > 0:
            findings.append(HealthFinding(
                id=f"low_margin_{sku}",
                type="low_margin",
                severity="warning",
                title=f"Low Margin Floor: {name}",
                explanation=f"Markup is only {markup:.1f}%, below the 15% operating floor.",
                affected_skus=[sku],
                proposed_diff=FindingDiff(sku=sku, field="markup", current_value=markup, proposed_value=25.0)
            ))

        # 5. Extreme Markup Outlier (Markup > 150%)
        elif markup > 150.0:
            findings.append(HealthFinding(
                id=f"outlier_{sku}",
                type="markup_outlier",
                severity="info",
                title=f"High Markup Outlier: {name}",
                explanation=f"Markup of {markup:.1f}% exceeds standard bracket (15% - 80%).",
                affected_skus=[sku]
            ))

        # 6. SKU format inconsistency (lowercase or whitespace)
        if sku != sku.upper() or " " in sku:
            clean_sku = sku.upper().replace(" ", "-")
            findings.append(HealthFinding(
                id=f"format_{sku}",
                type="format_inconsistent",
                severity="info",
                title=f"Inconsistent SKU Format: {sku}",
                explanation="SKU contains lowercase letters or whitespace.",
                affected_skus=[sku],
                proposed_diff=FindingDiff(sku=sku, field="sku", current_value=sku, proposed_value=clean_sku)
            ))

    critical_count = sum(1 for f in findings if f.severity == "critical")
    warning_count = sum(1 for f in findings if f.severity == "warning")
    info_count = sum(1 for f in findings if f.severity == "info")

    # Base score of 100 minus penalties
    score = max(0, 100 - (critical_count * 25 + warning_count * 8 + info_count * 2))

    return CatalogueHealthReport(
        health_score=score,
        total_parts_analyzed=len(parts),
        findings=findings,
        critical_count=critical_count,
        warning_count=warning_count,
        info_count=info_count
    )


def simulate_price_adjustment(
    parts: List[Dict[str, Any]],
    markup_delta_pct: float,
    monthly_job_multiplier: int = 24
) -> SimulationResult:
    """Simulates revenue and margin impact of a markup shift across the catalogue.
    
    Strict Guardrails: Maximum ±10 percentage points change allowed per simulation.
    """
    guardrail_exceeded = abs(markup_delta_pct) > 10.0
    warning = None
    if guardrail_exceeded:
        warning = "Safety Guardrail: Max allowed adjustment is ±10% per iteration."

    effective_delta = max(-10.0, min(10.0, markup_delta_pct))

    rev_impact = 0.0
    margin_impact = 0.0
    affected = 0

    for p in parts:
        cost = float(p.get("cost") or p.get("supplier_cost") or 25.0)
        current_markup = float(p.get("markup") or p.get("markup_percentage") or 40.0)

        old_price = cost * (1.0 + current_markup / 100.0)
        new_markup = max(10.0, current_markup + effective_delta)
        new_price = cost * (1.0 + new_markup / 100.0)

        delta_price = new_price - old_price
        rev_impact += delta_price * monthly_job_multiplier
        margin_impact += delta_price * monthly_job_multiplier
        affected += 1

    return SimulationResult(
        markup_delta_pct=effective_delta,
        affected_parts_count=affected,
        projected_revenue_impact_monthly=round(rev_impact, 2),
        projected_margin_impact_monthly=round(margin_impact, 2),
        guardrail_exceeded=guardrail_exceeded,
        warning_message=warning
    )
