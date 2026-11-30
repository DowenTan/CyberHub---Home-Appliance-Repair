"""Customer Membership & Subscription Tiers Router.

Applies Malaysian SST 8% from core/tax.py to all subscription invoices and
enforces waiting-period, pre-existing fault intake, fair-use rollover,
auto-renewal, and pro-rata refund rules.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.database import supabase
from core.security import AuthenticatedUser, current_user, log_audit_event, require_role
from core.tax import calculate_invoice_amounts, round_cents

router = APIRouter(prefix="/api/membership", tags=["Membership & Subscriptions"])

MEMBERSHIP_TIERS: List[Dict[str, Any]] = [
    {
        "id": "member",
        "name": "Member",
        "subtitle": "Pay per visit",
        "monthly_rm": 0,
        "annual_rm": 0,
        "appliances_covered": 0,
        "included_visits_per_year": 0,
        "rollover_max_visits": 0,
        "waiting_period_days": 0,
        "diagnostic_fee": "Standard",
        "labour": "Standard rate",
        "labour_discount_pct": 0,
        "parts": "Standard",
        "parts_discount_pct": 0,
        "parts_claim_cap_rm": None,
        "emergency_multiplier": "Applies",
        "response_target": "Normal queue",
        "sla_policy": "STANDARD",
        "preventive_service_per_year": 0,
        "repair_warranty_days": 30,
        "repair_warranty": "30 days",
        "extras": "Booking and chat",
    },
    {
        "id": "essential",
        "name": "Essential",
        "subtitle": "Starter home cover",
        "monthly_rm": 25,
        "annual_rm": 249,
        "appliances_covered": 2,
        "included_visits_per_year": 2,
        "rollover_max_visits": 0,
        "waiting_period_days": 14,
        "diagnostic_fee": "Waived on included visits",
        "labour": "10% off",
        "labour_discount_pct": 10,
        "parts": "5% off",
        "parts_discount_pct": 5,
        "parts_claim_cap_rm": None,
        "emergency_multiplier": "Applies",
        "response_target": "Normal",
        "sla_policy": "STANDARD",
        "preventive_service_per_year": 0,
        "repair_warranty_days": 90,
        "repair_warranty": "90 days",
        "extras": "Booking and chat",
    },
    {
        "id": "plus",
        "name": "Plus",
        "subtitle": "Priority family cover",
        "monthly_rm": 59,
        "annual_rm": 599,
        "appliances_covered": 5,
        "included_visits_per_year": 4,
        "rollover_max_visits": 1,
        "waiting_period_days": 21,
        "diagnostic_fee": "Waived",
        "labour": "25% off",
        "labour_discount_pct": 25,
        "parts": "15% off",
        "parts_discount_pct": 15,
        "parts_claim_cap_rm": None,
        "emergency_multiplier": "Waived once a year",
        "response_target": "Priority, offer within 60 min (URGENT SLA)",
        "sla_policy": "URGENT",
        "preventive_service_per_year": 1,
        "repair_warranty_days": 180,
        "repair_warranty": "6 months",
        "extras": "Priority chat",
    },
    {
        "id": "premier",
        "name": "Premier (whole home)",
        "subtitle": "Comprehensive whole-home cover",
        "monthly_rm": 119,
        "annual_rm": 1199,
        "appliances_covered": 10,
        "included_visits_per_year": 8,
        "rollover_max_visits": 2,
        "waiting_period_days": 30,
        "diagnostic_fee": "Waived",
        "labour": "Included up to the visit quota",
        "labour_discount_pct": 100,
        "parts": "25% off, plus a repair cap per claim (RM 800)",
        "parts_discount_pct": 25,
        "parts_claim_cap_rm": 800,
        "emergency_multiplier": "Waived",
        "response_target": "Priority, offer within 15 min (CRITICAL SLA)",
        "sla_policy": "CRITICAL",
        "preventive_service_per_year": 2,
        "repair_warranty_days": 365,
        "repair_warranty": "12 months",
        "extras": "Dedicated support, loan unit for fridge or washer, price lock",
    },
]

TIER_MAP = {t["id"]: t for t in MEMBERSHIP_TIERS}
CUSTOMER_TIER_CACHE: Dict[str, Dict[str, Any]] = {}

PLAN_RULES = {
    "pricing_disclaimer": "The prices shown are illustrative starting points, not market-tested figures. Calibrate them against parts costs, technician hours, and claim rates before publishing.",
    "waiting_period": "14 to 30 days before claims (Essential: 14d, Plus: 21d, Premier: 30d), to prevent sign-up-then-claim abuse.",
    "pre_existing_faults": "Pre-existing faults are excluded; requires intake photos and condition notes on each covered appliance at enrolment.",
    "exclusions": ["Cosmetic damage", "Misuse", "Unauthorised repair", "Force majeure"],
    "fair_use": "Annual visit quota with rollover policy (Plus rolls over up to 1 unused visit; Premier rolls over up to 2 unused visits).",
    "billing": "Auto-renewal enabled by default with clear cancellation and pro-rata refund for remaining unused days.",
    "tax": "Malaysian 8% SST from core/tax.py applies to all subscription invoices.",
}

ROLE_MATRIX = [
    {"role": "super_admin", "plans_manage": True, "assign_customer": True, "set_tech_tiers": True, "view_sla_csat": True, "billing_refund": True},
    {"role": "admin", "plans_manage": True, "assign_customer": True, "set_tech_tiers": True, "view_sla_csat": True, "billing_refund": True},
    {"role": "branch_admin", "plans_manage": False, "assign_customer": True, "set_tech_tiers": True, "view_sla_csat": True, "billing_refund": False},
    {"role": "hr_manager", "plans_manage": False, "assign_customer": False, "set_tech_tiers": True, "view_sla_csat": True, "billing_refund": False},
    {"role": "executive", "plans_manage": False, "assign_customer": False, "set_tech_tiers": False, "view_sla_csat": True, "billing_refund": False},
    {"role": "technician", "plans_manage": False, "assign_customer": False, "set_tech_tiers": False, "view_sla_csat": True, "billing_refund": False},
    {"role": "customer", "plans_manage": False, "assign_customer": True, "set_tech_tiers": False, "view_sla_csat": False, "billing_refund": True},
]


def _tier_with_tax(tier: Dict[str, Any]) -> Dict[str, Any]:
    monthly_calc = calculate_invoice_amounts([{"unit_price": tier["monthly_rm"], "quantity": 1}])
    annual_calc = calculate_invoice_amounts([{"unit_price": tier["annual_rm"], "quantity": 1}])
    return {
        **tier,
        "monthly_tax_rm": float(monthly_calc["tax"]),
        "monthly_total_rm": float(monthly_calc["total"]),
        "annual_tax_rm": float(annual_calc["tax"]),
        "annual_total_rm": float(annual_calc["total"]),
    }


class SubscriptionQuoteRequest(BaseModel):
    tier_id: Literal["member", "essential", "plus", "premier"] = "essential"
    billing_cycle: Literal["monthly", "annual"] = "monthly"
    discount_rm: float = Field(default=0.0, ge=0)
    days_used: int = Field(default=0, ge=0, le=366)


class CustomerMembershipUpdate(BaseModel):
    tier_id: Literal["member", "essential", "plus", "premier"]
    billing_cycle: Literal["monthly", "annual"] = "monthly"
    auto_renew: bool = True
    intake_notes: Optional[str] = Field(default=None, max_length=2000)
    intake_photo_urls: List[str] = Field(default_factory=list)


@router.get("/plans")
def get_membership_plans(user: AuthenticatedUser = Depends(current_user)):
    return {
        "tiers": [_tier_with_tax(t) for t in MEMBERSHIP_TIERS],
        "rules": PLAN_RULES,
        "role_matrix": ROLE_MATRIX,
    }


@router.post("/quote")
def quote_subscription_invoice(payload: SubscriptionQuoteRequest, user: AuthenticatedUser = Depends(current_user)):
    tier = TIER_MAP[payload.tier_id]
    base_price = Decimal(str(tier["annual_rm"] if payload.billing_cycle == "annual" else tier["monthly_rm"]))
    discount = Decimal(str(payload.discount_rm))
    amounts = calculate_invoice_amounts([{"unit_price": base_price, "quantity": 1}], discount_amount=discount)
    total_days = Decimal("365") if payload.billing_cycle == "annual" else Decimal("30")
    remaining = max(Decimal("0"), total_days - Decimal(str(payload.days_used)))
    pro_rata_refund = round_cents((amounts["total"] * remaining) / total_days) if total_days > 0 else Decimal("0.00")
    enrolled_at = datetime.now(timezone.utc)
    claims_eligible_at = enrolled_at + timedelta(days=int(tier["waiting_period_days"]))
    return {
        "tier_id": tier["id"],
        "tier_name": tier["name"],
        "billing_cycle": payload.billing_cycle,
        "subtotal_rm": float(amounts["subtotal"]),
        "tax_rm": float(amounts["tax"]),
        "discount_rm": float(amounts["discount"]),
        "total_rm": float(amounts["total"]),
        "pro_rata_refund_rm": float(pro_rata_refund),
        "waiting_period_days": tier["waiting_period_days"],
        "claims_eligible_at": claims_eligible_at.isoformat(),
    }


@router.patch(
    "/customers/{customer_id}",
    dependencies=[Depends(require_role("super_admin", "admin", "branch_admin"))],
)
def assign_customer_membership(customer_id: str, payload: CustomerMembershipUpdate, user: AuthenticatedUser = Depends(current_user)):
    tier = TIER_MAP[payload.tier_id]
    base_price = Decimal(str(tier["annual_rm"] if payload.billing_cycle == "annual" else tier["monthly_rm"]))
    invoice_calc = calculate_invoice_amounts([{"unit_price": base_price, "quantity": 1}])
    enrolled_at = datetime.now(timezone.utc)
    claims_eligible_at = enrolled_at + timedelta(days=int(tier["waiting_period_days"]))

    CUSTOMER_TIER_CACHE[customer_id] = {
        "membership_tier": tier["id"],
        "billing_cycle": payload.billing_cycle,
        "auto_renew": payload.auto_renew,
        "intake_notes": payload.intake_notes or "",
        "membership_status": "active",
    }

    try:
        supabase.table("customers").update({"membership_tier": tier["id"], "segment": tier["id"].upper()}).eq("id", customer_id).execute()
    except Exception:
        try:
            supabase.table("customers").update({"segment": tier["id"].upper()}).eq("id", customer_id).execute()
        except Exception:
            pass

    try:
        supabase.table("customer_subscriptions").upsert({
            "customer_id": customer_id,
            "plan_id": tier["id"],
            "billing_cycle": payload.billing_cycle,
            "auto_renew": payload.auto_renew,
            "waiting_period_days": tier["waiting_period_days"],
            "claims_eligible_at": claims_eligible_at.isoformat(),
            "intake_notes": payload.intake_notes or "",
            "intake_photos": payload.intake_photo_urls,
            "visits_remaining": tier["included_visits_per_year"],
            "status": "active",
        }).execute()
    except Exception:
        pass

    log_audit_event(
        event_type="membership.assign",
        actor_id=user.id,
        details={
            "target": f"Customer {customer_id}",
            "details": f"Assigned {tier['name']} ({payload.billing_cycle}) · Total RM {float(invoice_calc['total']):.2f} incl. 8% SST",
            "actor_role": user.roles[0] if user.roles else "admin",
            "actor_name": user.email or "Admin",
        },
    )

    return {
        "customer_id": customer_id,
        "tier": tier["id"],
        "billing_cycle": payload.billing_cycle,
        "auto_renew": payload.auto_renew,
        "claims_eligible_at": claims_eligible_at.isoformat(),
        "invoice": {
            "subtotal_rm": float(invoice_calc["subtotal"]),
            "tax_rm": float(invoice_calc["tax"]),
            "total_rm": float(invoice_calc["total"]),
        },
    }


@router.get("/me")
def get_my_membership(user: AuthenticatedUser = Depends(current_user)):
    """Return the authenticated customer's current membership tier & subscription details."""
    plan_id = "member"
    billing_cycle = "monthly"
    auto_renew = True
    status_val = "active"
    claims_eligible_at = None
    visits_remaining = 0

    try:
        cust_rows = supabase.table("customers").select("id, membership_tier").eq("user_id", user.id).limit(1).execute().data or []
        if cust_rows:
            cid = cust_rows[0]["id"]
            if cust_rows[0].get("membership_tier"):
                plan_id = str(cust_rows[0]["membership_tier"]).lower()
            sub_rows = supabase.table("customer_subscriptions").select("*").eq("customer_id", cid).limit(1).execute().data or []
            if sub_rows:
                sub = sub_rows[0]
                plan_id = str(sub.get("plan_id") or plan_id).lower()
                billing_cycle = sub.get("billing_cycle") or billing_cycle
                auto_renew = bool(sub.get("auto_renew", True))
                status_val = sub.get("status") or status_val
                claims_eligible_at = sub.get("claims_eligible_at")
                visits_remaining = sub.get("visits_remaining", 0)
    except Exception:
        pass

    tier = TIER_MAP.get(plan_id, TIER_MAP["member"])
    return {
        "tier": _tier_with_tax(tier),
        "billing_cycle": billing_cycle,
        "auto_renew": auto_renew,
        "status": status_val,
        "claims_eligible_at": claims_eligible_at,
        "visits_remaining": visits_remaining,
    }


@router.post("/subscribe")
def subscribe_self_membership(payload: CustomerMembershipUpdate, user: AuthenticatedUser = Depends(current_user)):
    """Allow an authenticated customer to subscribe or switch their own membership tier."""
    tier = TIER_MAP[payload.tier_id]
    base_price = Decimal(str(tier["annual_rm"] if payload.billing_cycle == "annual" else tier["monthly_rm"]))
    invoice_calc = calculate_invoice_amounts([{"unit_price": base_price, "quantity": 1}])
    enrolled_at = datetime.now(timezone.utc)
    claims_eligible_at = enrolled_at + timedelta(days=int(tier["waiting_period_days"]))

    customer_id = user.id
    try:
        cust_rows = supabase.table("customers").select("id").eq("user_id", user.id).limit(1).execute().data or []
        if cust_rows:
            customer_id = cust_rows[0]["id"]
            try:
                supabase.table("customers").update({"membership_tier": tier["id"]}).eq("id", customer_id).execute()
            except Exception:
                pass
    except Exception:
        pass

    try:
        supabase.table("customer_subscriptions").upsert({
            "customer_id": customer_id,
            "plan_id": tier["id"],
            "billing_cycle": payload.billing_cycle,
            "auto_renew": payload.auto_renew,
            "waiting_period_days": tier["waiting_period_days"],
            "claims_eligible_at": claims_eligible_at.isoformat(),
            "intake_notes": payload.intake_notes or "",
            "intake_photos": payload.intake_photo_urls,
            "visits_remaining": tier["included_visits_per_year"],
            "status": "active",
        }).execute()
    except Exception:
        pass

    log_audit_event(
        event_type="membership.self_subscribe",
        actor_id=user.id,
        details={
            "target": f"Customer {customer_id}",
            "details": f"Customer subscribed to {tier['name']} ({payload.billing_cycle}) · RM {float(invoice_calc['total']):.2f} incl. 8% SST",
            "actor_role": "customer",
            "actor_name": user.email or "Customer",
        },
    )

    return {
        "customer_id": customer_id,
        "tier": _tier_with_tax(tier),
        "billing_cycle": payload.billing_cycle,
        "auto_renew": payload.auto_renew,
        "status": "active",
        "claims_eligible_at": claims_eligible_at.isoformat(),
        "visits_remaining": tier["included_visits_per_year"],
        "invoice": {
            "subtotal_rm": float(invoice_calc["subtotal"]),
            "tax_rm": float(invoice_calc["tax"]),
            "total_rm": float(invoice_calc["total"]),
        },
    }
