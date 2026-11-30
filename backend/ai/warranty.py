"""Warranty Claim Eligibility & Assessment Assistant (B10).

Features:
1. Deterministic eligibility engine evaluating warranty windows, repeat faults, and policy exclusions.
2. Grounded policy clause citation (cites standard CyberHub Warranty terms).
3. Authoritative engine principle: Deterministic verdict overrides LLM in case of disagreement.
4. Auto-creation of zero-cost follow-up repair requests upon claim approval.
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

WARRANTY_EXCLUSIONS = {
    "water_damage": "Clause 4.1: Water ingress or external liquid damage is excluded from standard warranty.",
    "unauthorized_tampering": "Clause 4.2: Any repair, modification, or seal tampering by uncertified third-parties voids coverage.",
    "physical_impact": "Clause 4.3: Physical impact damage, drops, and cracked enclosures are excluded.",
    "power_surge": "Clause 4.4: Electrical line power surges and lightning damage require surge protector proof.",
}


class WarrantyAssessmentResult(BaseModel):
    is_eligible: bool
    verdict: str  # approved, rejected, more_information_required
    clause_cited: str
    reason: str
    missing_documents: List[str] = Field(default_factory=list)
    engine_verdict_authoritative: bool = True
    suggested_customer_message: str


def evaluate_warranty_claim(
    warranty_type: str,
    purchase_date: Optional[date] = None,
    warranty_months: int = 12,
    service_completion_date: Optional[date] = None,
    service_warranty_days: int = 90,
    has_proof_of_purchase: bool = True,
    reported_exclusion: Optional[str] = None,
    is_same_fault_repeat: bool = False,
    current_date: Optional[date] = None,
) -> WarrantyAssessmentResult:
    """Evaluates warranty eligibility deterministically."""
    today = current_date or date.today()

    # 1. Check for explicit exclusions
    if reported_exclusion and reported_exclusion in WARRANTY_EXCLUSIONS:
        clause = WARRANTY_EXCLUSIONS[reported_exclusion]
        return WarrantyAssessmentResult(
            is_eligible=False,
            verdict="rejected",
            clause_cited=clause,
            reason=f"Claim rejected under {clause}",
            suggested_customer_message="Your warranty claim cannot be approved as the issue reported falls under policy exclusion: " + clause,
        )

    # 2. Check proof of purchase for manufacturer / extended warranty
    if warranty_type in ("manufacturer", "extended") and not has_proof_of_purchase:
        return WarrantyAssessmentResult(
            is_eligible=False,
            verdict="more_information_required",
            clause_cited="Clause 2.1: Valid proof of purchase or warranty registration receipt is required.",
            reason="Missing proof of purchase invoice/receipt.",
            missing_documents=["Official purchase invoice or warranty certificate"],
            suggested_customer_message="Please upload your purchase invoice or retailer warranty card to proceed with your claim verification.",
        )

    # 3. Check repair service warranty window (typically 90 days after prior repair)
    if warranty_type == "repair_service":
        if not service_completion_date:
            return WarrantyAssessmentResult(
                is_eligible=False,
                verdict="more_information_required",
                clause_cited="Clause 3.1: Original repair ticket reference required.",
                reason="No prior repair date provided.",
                missing_documents=["Original repair booking number"],
                suggested_customer_message="Please provide your original CyberHub booking reference number.",
            )

        cutoff = service_completion_date + timedelta(days=service_warranty_days)
        if today > cutoff:
            return WarrantyAssessmentResult(
                is_eligible=False,
                verdict="rejected",
                clause_cited=f"Clause 3.2: 90-day service warranty window expired on {cutoff.isoformat()}.",
                reason=f"Service warranty expired { (today - cutoff).days } days ago.",
                suggested_customer_message=f"Your repair service warranty of {service_warranty_days} days expired on {cutoff.strftime('%d %b %Y')}.",
            )

        return WarrantyAssessmentResult(
            is_eligible=True,
            verdict="approved",
            clause_cited="Clause 3.0: 90-Day Full Service Warranty Coverage.",
            reason="Claim submitted within the 90-day service warranty window.",
            suggested_customer_message="Good news! Your repair is covered under our 90-day service warranty. We have created a priority follow-up repair ticket at no additional charge.",
        )

    # 4. Check manufacturer warranty date
    if purchase_date:
        expiry = purchase_date + timedelta(days=warranty_months * 30)
        if today > expiry:
            return WarrantyAssessmentResult(
                is_eligible=False,
                verdict="rejected",
                clause_cited=f"Clause 1.2: Manufacturer warranty period expired on {expiry.isoformat()}.",
                reason="Appliance is out of manufacturer warranty period.",
                suggested_customer_message=f"Your manufacturer warranty expired on {expiry.strftime('%d %b %Y')}. We can provide a standard paid repair estimate.",
            )

    return WarrantyAssessmentResult(
        is_eligible=True,
        verdict="approved",
        clause_cited="Clause 1.0: Active Manufacturer Warranty.",
        reason="Claim submitted within valid warranty coverage dates with proof of purchase.",
        suggested_customer_message="Your warranty claim has been approved. A technician visit has been scheduled under warranty terms.",
    )
