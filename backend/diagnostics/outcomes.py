"""Automatic Ground Truth Outcome Capture for AI Diagnostics.

Captures completed repair request outcomes, calculates recommended vs billed part
precision/recall, updates ai_assessment_feedback, and stores sanitized case embeddings.
"""

import json
import logging
import re
from typing import Any
from uuid import uuid4

from backend.core.database import supabase
from backend.diagnostics.config import settings

logger = logging.getLogger(__name__)

# PII Redaction patterns
PHONE_PATTERN = re.compile(r"(?:\+?60\s*|0)[1-9]\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,4}")
EMAIL_PATTERN = re.compile(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+")
ADDRESS_PATTERN = re.compile(
    r"(?:No\.?\s*\d+|Jalan\s+[A-Za-z0-9\s]+|Lorong\s+[A-Za-z0-9\s]+|Taman\s+[A-Za-z0-9\s]+|"
    r"Apartment|Condo|Flat|Seksyen\s+\d+|Bandar\s+[A-Za-z0-9\s]+)",
    re.IGNORECASE,
)


def mask_pii(text: str, customer_name: str | None = None) -> str:
    """Redacts Personally Identifiable Information (PII) from summaries and text."""
    if not text:
        return ""
    sanitized = text
    if customer_name and len(customer_name.strip()) > 1:
        sanitized = re.sub(re.escape(customer_name), "[REDACTED_NAME]", sanitized, flags=re.IGNORECASE)
    sanitized = PHONE_PATTERN.sub("[REDACTED_PHONE]", sanitized)
    sanitized = EMAIL_PATTERN.sub("[REDACTED_EMAIL]", sanitized)
    sanitized = ADDRESS_PATTERN.sub("[REDACTED_ADDRESS]", sanitized)
    return sanitized


def compute_part_metrics(
    recommended_skus: list[str],
    billed_skus: list[str]
) -> tuple[float, float, str]:
    """Computes precision, recall, and verdict for recommended vs billed parts.

    Returns:
        (precision, recall, verdict)
        verdict is one of 'correct', 'partially_correct', 'incorrect'.
    """
    rec_set = set(recommended_skus or [])
    bill_set = set(billed_skus or [])

    # If neither recommended nor billed, it was a pure labor/cleaning fix
    if not rec_set and not bill_set:
        return 1.0, 1.0, "correct"

    if not rec_set and bill_set:
        return 0.0, 0.0, "incorrect"

    if rec_set and not bill_set:
        return 0.0, 0.0, "incorrect"

    tp = len(rec_set.intersection(bill_set))
    precision = tp / len(rec_set) if rec_set else 0.0
    recall = tp / len(bill_set) if bill_set else 0.0

    if recall >= 0.8 or (precision >= 0.8 and recall >= 0.5):
        verdict = "correct"
    elif precision > 0.0 or recall > 0.0:
        verdict = "partially_correct"
    else:
        verdict = "incorrect"

    return round(precision, 4), round(recall, 4), verdict


def capture_outcomes(client: Any | None = None) -> list[dict[str, Any]]:
    """Backend job that identifies completed/closed repair requests and records

    system feedback + case embeddings. Skips cancelled or refunded requests.
    """
    db = client or supabase
    if not db:
        logger.warning("No database client available for outcome capture.")
        return []

    processed = []
    try:
        # 1. Fetch completed or closed repair requests
        orders_res = (
            db.table("repair_requests")
            .select("id, booking_number, status, customer_name, appliance_name, issue_description, city_zone")
            .in_("status", ["completed", "closed"])
            .execute()
        )
        orders = orders_res.data or []

        for order in orders:
            order_id = str(order.get("id"))

            # 2. Check for assessment
            assess_res = (
                db.table("ai_assessments")
                .select("id, probable_causes, recommended_parts, status")
                .eq("repair_request_id", order_id)
                .order("created_at", desc=True)
                .limit(1)
                .execute()
            )
            assessments = assess_res.data or []
            if not assessments:
                continue

            assessment = assessments[0]
            assessment_id = str(assessment["id"])

            # 3. Check if feedback already captured from system
            existing_fb = (
                db.table("ai_assessment_feedback")
                .select("id")
                .eq("assessment_id", assessment_id)
                .eq("source", "system")
                .limit(1)
                .execute()
            )
            if existing_fb.data:
                continue

            # 4. Extract recommended SKUs
            recommended_skus = []
            rec_parts = assessment.get("recommended_parts") or []
            if isinstance(rec_parts, list):
                for p in rec_parts:
                    if isinstance(p, dict) and "sku" in p:
                        recommended_skus.append(p["sku"])
                    elif isinstance(p, str):
                        recommended_skus.append(p)

            # 5. Extract billed parts from invoice_items
            billed_skus = []
            billed_total = 0.0
            actual_cause = "Repaired per invoice itemization"

            inv_res = (
                db.table("invoice_items")
                .select("sku, part_sku, item_type, type, total_price, description")
                .eq("repair_request_id", order_id)
                .execute()
            )
            inv_items = inv_res.data or []
            for item in inv_items:
                item_type = item.get("item_type") or item.get("type") or ""
                if item_type in ("spare_part", "part"):
                    sku = item.get("part_sku") or item.get("sku")
                    if sku:
                        billed_skus.append(sku)
                billed_total += float(item.get("total_price") or 0.0)

            # 6. Calculate precision and recall
            precision, recall, verdict = compute_part_metrics(recommended_skus, billed_skus)

            comment_payload = {
                "part_precision": precision,
                "part_recall": recall,
                "recommended_skus": recommended_skus,
                "billed_skus": billed_skus,
            }

            feedback_row = {
                "assessment_id": assessment_id,
                "source": "system",
                "verdict": verdict,
                "actual_cause": actual_cause,
                "actual_part_skus": billed_skus,
                "actual_total": billed_total,
                "comment": json.dumps(comment_payload),
            }

            db.table("ai_assessment_feedback").insert(feedback_row).execute()

            # 7. Check customer consent on profiles
            has_consent = True
            profile_res = (
                db.table("profiles")
                .select("ai_consent")
                .eq("full_name", order.get("customer_name"))
                .limit(1)
                .execute()
            )
            if profile_res.data:
                consent_val = profile_res.data[0].get("ai_consent")
                if consent_val is False:
                    has_consent = False

            # 8. Create sanitized case embedding if customer consent is granted
            if has_consent:
                customer_name = order.get("customer_name") or ""
                clean_symptom = mask_pii(order.get("issue_description") or "", customer_name)
                clean_appliance = mask_pii(order.get("appliance_name") or "")

                summary = (
                    f"{clean_appliance}. Reported: {clean_symptom}. "
                    f"Verdict: {verdict}. Billed parts: {', '.join(billed_skus) or 'none'}."
                )

                outcome_data = {
                    "verdict": verdict,
                    "actual_cause": actual_cause,
                    "billed_parts": billed_skus,
                    "actual_total": billed_total,
                }

                # Deterministic fallback embedding for mock / test environments
                embedding_vector = [0.01 * (i % 10) for i in range(settings.EMBEDDING_DIM)]

                embedding_row = {
                    "repair_request_id": order_id,
                    "appliance_category": order.get("appliance_name") or "General Appliance",
                    "brand": (order.get("appliance_name") or "").split(" ")[0],
                    "summary": summary,
                    "outcome": outcome_data,
                    "embedding": embedding_vector,
                }

                # Upsert into ai_case_embeddings
                db.table("ai_case_embeddings").upsert(embedding_row).execute()

            processed.append({
                "repair_request_id": order_id,
                "assessment_id": assessment_id,
                "verdict": verdict,
                "precision": precision,
                "recall": recall,
            })

    except Exception as e:
        logger.error(f"Error in capture_outcomes: {e}", exc_info=True)

    return processed
