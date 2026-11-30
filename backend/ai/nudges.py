"""Predictive Maintenance & Retention Nudges Engine (B11).

Key safeguards:
1. Consent Gating: Strictly requires explicit customer `marketing_consent = True`.
2. Frequency Capping: Maximum 1 nudge per customer every 30 days.
3. Quiet Hours: Never sends between 21:00 and 08:00 Asia/Kuala_Lumpur (UTC+8).
4. Unsubscribe link included in every drafted communication.
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

# Scheduled cycles by appliance category
MAINTENANCE_CYCLES = {
    "air conditioner": {"interval_days": 180, "kind": "aircon_service", "service_name": "Chemical wash & refrigerant pressure check"},
    "washing machine": {"interval_days": 365, "kind": "preventive_check", "service_name": "Tub cleaning & drain pump inspection"},
    "refrigerator": {"interval_days": 365, "kind": "preventive_check", "service_name": "Condenser coil cleaning & door seal inspection"},
}


class NudgeCandidate(BaseModel):
    customer_id: str
    appliance_id: str
    kind: str
    service_name: str
    scheduled_for: str
    channel: str = "push"
    message_draft_en: str
    message_draft_bm: str


def is_in_quiet_hours(dt_utc: Optional[datetime] = None) -> bool:
    """Checks if current time in Asia/Kuala_Lumpur (UTC+8) falls in quiet hours (21:00 to 08:00)."""
    now = dt_utc or datetime.now(timezone.utc)
    # Convert UTC to MYT (UTC+8)
    myt_hour = (now.hour + 8) % 24
    return myt_hour >= 21 or myt_hour < 8


def evaluate_nudge_eligibility(
    customer_id: str,
    marketing_consent: bool,
    last_nudge_date: Optional[date] = None,
    current_date: Optional[date] = None,
) -> tuple[bool, Optional[str]]:
    """Evaluates consent and frequency cap rules."""
    today = current_date or date.today()

    # Rule 1: Consent check
    if not marketing_consent:
        return False, "Customer has not granted or has revoked marketing_consent under PDPA."

    # Rule 2: 30-day frequency cap
    if last_nudge_date and (today - last_nudge_date).days < 30:
        return False, f"Frequency cap reached: Customer received a nudge {(today - last_nudge_date).days} days ago (limit: 1 per 30 days)."

    return True, None


def generate_maintenance_nudge(
    customer_id: str,
    customer_name: str,
    appliance_id: str,
    category: str,
    brand: str,
    last_service_date: date,
    current_date: Optional[date] = None,
) -> Optional[NudgeCandidate]:
    """Generates a predictive maintenance reminder if interval has elapsed."""
    today = current_date or date.today()
    cat_key = category.strip().lower()
    cycle = MAINTENANCE_CYCLES.get(cat_key)
    if not cycle:
        return None

    days_since_service = (today - last_service_date).days
    if days_since_service < cycle["interval_days"]:
        return None

    scheduled_date = today + timedelta(days=2)

    msg_en = (
        f"Hi {customer_name}, it has been {days_since_service // 30} months since your {brand} {category} was serviced. "
        f"A regular {cycle['service_name']} keeps your appliance running efficiently and reduces electricity usage. "
        f"Reply or tap to book a scheduled slot. [Unsubscribe: cyberhub.my/unsub]"
    )

    msg_bm = (
        f"Hai {customer_name}, sudah {days_since_service // 30} bulan sejak {category} {brand} anda diservis. "
        f"Penyelenggaraan berkala memastikan peralatan anda beroperasi dengan cekap dan menjimatkan elektrik. "
        f"Balas atau tekan untuk tempah slot. [Henti langgan: cyberhub.my/unsub]"
    )

    return NudgeCandidate(
        customer_id=customer_id,
        appliance_id=appliance_id,
        kind=cycle["kind"],
        service_name=cycle["service_name"],
        scheduled_for=scheduled_date.isoformat(),
        channel="push",
        message_draft_en=msg_en,
        message_draft_bm=msg_bm,
    )
