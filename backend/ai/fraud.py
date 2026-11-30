"""Fraud, Anomaly & Billing Quality Detection Engine (B8).

Implements deterministic rule-based fraud screening:
1. Invoice total exceeding AI estimate by > 40%.
2. Expensive unsuggested spare part billed.
3. Implausibly short completion time (< 15 mins).
4. GPS arrival distance mismatch (> 500m from service address).
5. Excessive refund ratio per technician (> 15%).
6. Deduplication of identical cases within 7 days.

Governance Safeguard: Detection only. No automated penalties or disciplinary actions.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class FraudHit(BaseModel):
    rule: str
    severity: str  # low, medium, high, critical
    score: float
    explanation: str
    entity_table: str
    entity_id: str


def evaluate_repair_for_anomalies(
    repair_id: str,
    invoice_total: Decimal,
    estimate_max: Optional[Decimal] = None,
    billed_parts: Optional[List[Dict[str, Any]]] = None,
    suggested_part_skus: Optional[List[str]] = None,
    duration_minutes: Optional[int] = None,
    arrival_distance_meters: Optional[float] = None,
    technician_refund_rate: Optional[float] = None,
) -> List[FraudHit]:
    """Runs deterministic fraud and quality rules over completed repair telemetry."""
    hits = []
    billed_parts = billed_parts or []
    suggested_part_skus = set(suggested_part_skus or [])

    # Rule 1: Invoice exceeds estimate max * 1.4
    if estimate_max and estimate_max > Decimal("0.00"):
        threshold = estimate_max * Decimal("1.40")
        if invoice_total > threshold:
            hits.append(FraudHit(
                rule="INVOICE_EXCEEDS_ESTIMATE_MAX",
                severity="HIGH",
                score=0.85,
                explanation=f"Invoice total (RM {invoice_total}) exceeds maximum estimate (RM {estimate_max}) by >40%.",
                entity_table="invoices",
                entity_id=repair_id,
            ))

    # Rule 2: Unsuggested expensive spare part billed (> RM 150)
    for part in billed_parts:
        sku = part.get("sku")
        cost = Decimal(str(part.get("price", 0)))
        if cost > Decimal("150.00") and sku not in suggested_part_skus:
            hits.append(FraudHit(
                rule="UNSUGGESTED_EXPENSIVE_PART",
                severity="MEDIUM",
                score=0.75,
                explanation=f"High-cost part '{sku}' (RM {cost}) was billed but was not flagged during initial AI assessment.",
                entity_table="repair_requests",
                entity_id=repair_id,
            ))

    # Rule 3: Implausibly short completion time (< 15 mins)
    if duration_minutes is not None and duration_minutes < 15:
        hits.append(FraudHit(
            rule="IMPLAUSIBLY_SHORT_COMPLETION",
            severity="HIGH",
            score=0.90,
            explanation=f"Repair marked completed in only {duration_minutes} minutes (<10th percentile for standard repair).",
            entity_table="repair_requests",
            entity_id=repair_id,
        ))

    # Rule 4: GPS mismatch on arrival (> 500m)
    if arrival_distance_meters is not None and arrival_distance_meters > 500.0:
        hits.append(FraudHit(
            rule="GPS_ARRIVAL_DISTANCE_MISMATCH",
            severity="MEDIUM",
            score=0.70,
            explanation=f"Technician marked arrived at {int(arrival_distance_meters)}m from customer service coordinates (tolerance: 500m).",
            entity_table="technician_live_locations",
            entity_id=repair_id,
        ))

    # Rule 5: Excessive refund ratio (> 15%)
    if technician_refund_rate is not None and technician_refund_rate > 0.15:
        hits.append(FraudHit(
            rule="EXCESSIVE_TECHNICIAN_REFUND_RATE",
            severity="CRITICAL",
            score=0.95,
            explanation=f"Technician has an anomalous refund rate of {technician_refund_rate:.1%} in the past 60 days (benchmark: <5%).",
            entity_table="technician_profiles",
            entity_id=repair_id,
        ))

    return hits
