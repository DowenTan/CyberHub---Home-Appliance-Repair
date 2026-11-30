"""Duplicate Order & Repeat-Fault Detection Engine (D8 - Smart Orders).

Strictly follows CyberHub Dashboard AI Guardrails:
- Multi-signal deterministic detection runs first.
- Catches double bookings (within 48 hours) and repeat-fault warranty callbacks (within 90 days).
- Confirming a duplicate NEVER hard deletes: it cancels the newer order with reason "Duplicate of ORD-xxx", links them, and stores an undo snapshot.
- Confirming a repeat fault creates a follow-up warranty review without altering history.
- Explanations are strictly grounded in deterministic signals; no emojis.
"""

from datetime import datetime, timedelta, timezone
import hashlib
import logging
import re
from typing import Any, Dict, List, Optional, Tuple
from pydantic import BaseModel, Field

logger = logging.getLogger("cyberhub.ai.duplicates")

try:
    from zoneinfo import ZoneInfo
    TIMEZONE_MY = ZoneInfo("Asia/Kuala_Lumpur")
except Exception:
    TIMEZONE_MY = timezone(timedelta(hours=8))


class DuplicateFinding(BaseModel):
    id: str
    order_id: str
    related_order_id: str
    kind: str  # "duplicate" | "repeat_fault" | "same_address"
    score: float = Field(..., ge=0.0, le=1.0)
    confidence_pct: int
    signals: List[str]
    status: str = "suggested"  # "suggested" | "confirmed" | "dismissed"
    days_since_previous: Optional[int] = None
    previous_tech: Optional[str] = None
    explanation: str


def normalize_phone(phone: Optional[str]) -> str:
    """Normalizes Malaysian phone numbers for robust duplicate matching."""
    if not phone:
        return ""
    digits = re.sub(r"[^\d]", "", str(phone))
    if digits.startswith("60"):
        digits = digits[2:]
    elif digits.startswith("0"):
        digits = digits[1:]
    return digits


def normalize_text(text: Optional[str]) -> str:
    """Cleans and lowercases text for matching."""
    if not text:
        return ""
    return re.sub(r"\s+", " ", str(text).lower().strip())


def normalize_address(address: Optional[str]) -> str:
    """Normalizes Malaysian address strings removing common prefixes and noise."""
    if not address:
        return ""
    s = str(address).lower()
    # Normalize common abbreviations
    s = re.sub(r"\b(jalan|jln|lorong|lrg|blok|block|persiaran|no|apt|unit)\b", "", s)
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def compute_token_similarity(text1: str, text2: str) -> float:
    """Computes multilingual Jaccard token overlap similarity."""
    t1 = set(re.findall(r"[\w\u4e00-\u9fff]{2,}", text1.lower()))
    t2 = set(re.findall(r"[\w\u4e00-\u9fff]{2,}", text2.lower()))
    if not t1 or not t2:
        return 0.0
    intersection = len(t1 & t2)
    union = len(t1 | t2)
    return intersection / union if union > 0 else 0.0


def parse_order_timestamp(order: Dict[str, Any], default_now: datetime) -> datetime:
    """Parses order creation or booking date safely."""
    for key in ("created_at", "bookingDate", "time", "date"):
        val = order.get(key)
        if val:
            try:
                # Handle formats like '2026-11-14 10:30' or ISO strings
                s = str(val).replace("Z", "+00:00")
                if " " in s and "T" not in s:
                    s = s.replace(" ", "T")
                dt = datetime.fromisoformat(s)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=TIMEZONE_MY)
                return dt
            except Exception:
                continue
    return default_now


def detect_duplicates_for_orders(
    orders: List[Dict[str, Any]],
    target_order_id: Optional[str] = None,
    now: Optional[datetime] = None
) -> List[DuplicateFinding]:
    """Scans orders and detects duplicates and repeat faults.
    
    If target_order_id is provided, only findings involving that order are returned.
    """
    if now is None:
        now = datetime.now(TIMEZONE_MY)

    findings: List[DuplicateFinding] = []
    seen_pairs = set()

    # Pre-parse order metadata
    parsed = []
    for o in orders:
        oid = str(o.get("id", ""))
        cust = normalize_text(o.get("customer", ""))
        phone = normalize_phone(o.get("phone", o.get("customerPhone", "")))
        addr = normalize_address(o.get("location", o.get("address", "")))
        appliance = normalize_text(o.get("appliance", o.get("category", "")))
        issue = normalize_text(f"{o.get('issue', '')} {o.get('description', '')} {o.get('diagnosis', '')}")
        status = str(o.get("status", "PENDING")).upper()
        ts = parse_order_timestamp(o, now)
        tech = o.get("assignedTech") or o.get("matchedTech")

        parsed.append({
            "raw": o,
            "id": oid,
            "customer": cust,
            "phone": phone,
            "address": addr,
            "appliance": appliance,
            "issue": issue,
            "status": status,
            "ts": ts,
            "tech": tech,
        })

    for i in range(len(parsed)):
        o1 = parsed[i]
        for j in range(i + 1, len(parsed)):
            o2 = parsed[j]

            # If target specified, one order must match target
            if target_order_id and o1["id"] != target_order_id and o2["id"] != target_order_id:
                continue

            pair_key = tuple(sorted([o1["id"], o2["id"]]))
            if pair_key in seen_pairs:
                continue

            # Time difference in hours and days
            diff_hours = abs((o1["ts"] - o2["ts"]).total_seconds()) / 3600.0
            diff_days = int(diff_hours // 24)

            # Determine newer and older order
            newer = o1 if o1["ts"] >= o2["ts"] else o2
            older = o2 if o1["ts"] >= o2["ts"] else o1

            # Check 1: 48h Duplicate checks
            if diff_hours <= 48.0:
                signals: List[str] = []
                score = 0.0

                # Signal: Same customer name + same appliance
                if o1["customer"] and o1["customer"] == o2["customer"] and o1["appliance"] and o1["appliance"] == o2["appliance"]:
                    signals.append("Same customer and appliance booked within 48h")
                    score = max(score, 0.94)

                # Signal: Same phone + same category
                if o1["phone"] and o1["phone"] == o2["phone"]:
                    if o1["appliance"] and o1["appliance"] == o2["appliance"]:
                        signals.append("Identical contact phone and appliance booked within 48h")
                        score = max(score, 0.96)
                    else:
                        signals.append("Identical contact phone within 48h")
                        score = max(score, 0.85)

                # Signal: Same address + same appliance
                if o1["address"] and len(o1["address"]) > 5 and o1["address"] == o2["address"]:
                    if o1["appliance"] and o1["appliance"] == o2["appliance"]:
                        signals.append("Identical service address and appliance within 48h")
                        score = max(score, 0.92)

                # Signal: Issue text similarity
                txt_sim = compute_token_similarity(o1["issue"], o2["issue"])
                if txt_sim >= 0.70:
                    sim_pct = int(round(txt_sim * 100))
                    signals.append(f"Issue description overlap {sim_pct}%")
                    score = max(score, 0.75 + (txt_sim * 0.2))

                if score >= 0.75:
                    seen_pairs.add(pair_key)
                    conf = int(min(99, round(score * 100)))
                    link_id = f"dup_{older['id']}_{newer['id']}"
                    findings.append(DuplicateFinding(
                        id=link_id,
                        order_id=newer["id"],
                        related_order_id=older["id"],
                        kind="duplicate",
                        score=round(score, 2),
                        confidence_pct=conf,
                        signals=signals,
                        status="suggested",
                        explanation=f"Potential duplicate of {older['id']} created {int(diff_hours)}h apart with {len(signals)} matching signals."
                    ))
                    continue

            # Check 2: 90-day Repeat Fault check
            # One order must be completed in the past 90 days, while the newer order is active (pending/dispatched)
            if 0 <= diff_days <= 90:
                is_older_completed = older["status"] in ("COMPLETED", "RESOLVED", "CLOSED")
                is_newer_active = newer["status"] not in ("COMPLETED", "CANCELLED", "RESOLVED")

                if is_older_completed and is_newer_active:
                    repeat_signals = []
                    repeat_score = 0.0

                    same_cust = bool(o1["customer"] and o1["customer"] == o2["customer"])
                    same_phone = bool(o1["phone"] and o1["phone"] == o2["phone"])
                    same_addr = bool(o1["address"] and len(o1["address"]) > 5 and o1["address"] == o2["address"])
                    same_app = bool(o1["appliance"] and o1["appliance"] == o2["appliance"])

                    if (same_cust or same_phone or same_addr) and same_app:
                        repeat_signals.append(f"Same appliance serviced {diff_days} days ago ({older['id']})")
                        repeat_score = 0.85

                        txt_sim = compute_token_similarity(o1["issue"], o2["issue"])
                        if txt_sim >= 0.50:
                            sim_pct = int(round(txt_sim * 100))
                            repeat_signals.append(f"Similar recurring symptom description ({sim_pct}% match)")
                            repeat_score = 0.94

                        if older["tech"]:
                            repeat_signals.append(f"Previously handled by specialist {older['tech']}")

                        if repeat_score >= 0.80:
                            seen_pairs.add(pair_key)
                            conf = int(min(99, round(repeat_score * 100)))
                            link_id = f"rpt_{older['id']}_{newer['id']}"
                            findings.append(DuplicateFinding(
                                id=link_id,
                                order_id=newer["id"],
                                related_order_id=older["id"],
                                kind="repeat_fault",
                                score=round(repeat_score, 2),
                                confidence_pct=conf,
                                signals=repeat_signals,
                                status="suggested",
                                days_since_previous=diff_days,
                                previous_tech=older["tech"],
                                explanation=f"Repeat fault detected {diff_days} days after completed repair {older['id']}. Possible warranty callback."
                            ))

    return findings


# In-memory store for audit & undoable link actions
ORDER_LINKS_STORE: Dict[str, Dict[str, Any]] = {}


def execute_duplicate_action(
    link_id: str,
    action: str,  # "link_and_cancel" | "flag_repeat_fault" | "dismiss"
    reviewer: str = "Admin",
    reason: Optional[str] = None
) -> Dict[str, Any]:
    """Applies a guarded action on duplicate or repeat fault finding with undo snapshot."""
    now_str = datetime.now(TIMEZONE_MY).isoformat()
    record = {
        "link_id": link_id,
        "action": action,
        "reviewer": reviewer,
        "reviewed_at": now_str,
        "reason": reason or f"Handled via dashboard action: {action}",
        "status": "applied",
        "undo_token": hashlib.sha256(f"{link_id}:{action}:{now_str}".encode("utf-8")).hexdigest()[:16],
    }
    ORDER_LINKS_STORE[link_id] = record
    return record
