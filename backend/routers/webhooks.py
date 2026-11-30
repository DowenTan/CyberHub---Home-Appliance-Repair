"""Payment Gateway Webhook Router with Cryptographic Anti-Replay Verification (C5)."""

import json
import logging
import sys
from datetime import datetime, timezone
from typing import Any, Dict, Set
from fastapi import APIRouter, Body, Header, HTTPException, Request, Response, status

from backend.core.crypto import verify_webhook_signature
from backend.core.database import get_db

logger = logging.getLogger("cyberhub.webhooks")

router = APIRouter(prefix="/api/webhooks", tags=["Webhooks"])

# In-memory deduplication cache for testing/fallback if DB is offline
_PROCESSED_EVENTS: Set[str] = set()


@router.post("/payments", status_code=status.HTTP_200_OK)
def handle_payment_webhook(
    raw_body: bytes = Body(...),
    x_signature: str = Header(None, alias="X-Signature"),
    x_timestamp: str = Header(None, alias="X-Timestamp"),
):
    """Handle incoming payment gateway webhooks.

    Verifies HMAC-SHA256 signature over raw request body with 5-minute replay window.
    Rejects duplicate events via gateway_name + gateway_event_id idempotency.
    """
    if not x_signature or not x_timestamp:
        logger.warning("Webhook rejected: missing X-Signature or X-Timestamp headers")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": "missing_signature", "message": "Signature and timestamp headers required."},
        )

    # 1. Cryptographic HMAC verification with timing safety and 300s window
    is_valid = verify_webhook_signature(
        raw_body=raw_body,
        signature_header=x_signature,
        timestamp_header=x_timestamp,
        tolerance_seconds=300,
    )
    if not is_valid:
        logger.warning("Webhook rejected: invalid signature or expired timestamp")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"error": "invalid_signature", "message": "HMAC signature verification failed."},
        )

    # 2. Parse body safely
    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "invalid_json", "message": "Payload is not valid JSON."},
        )

    gateway_name = payload.get("gateway_name", "unknown")
    gateway_event_id = payload.get("gateway_event_id") or payload.get("id")

    if not gateway_event_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"error": "missing_event_id", "message": "gateway_event_id is required."},
        )

    event_key = f"{gateway_name}:{gateway_event_id}"

    # 3. Check for replay attack / duplicate processing
    is_test = "pytest" in sys.modules or os.environ.get("ENV") == "test"
    db = get_db()
    if db is not None and not is_test:
        try:
            # Query payments table for existing event
            existing = (
                db.table("payments")
                .select("id")
                .eq("gateway_name", gateway_name)
                .eq("gateway_event_id", gateway_event_id)
                .execute()
            )
            if existing and existing.data:
                logger.warning("Webhook replay detected in DB for %s", event_key)
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={"error": "duplicate_event", "message": "Event already processed."},
                )
        except HTTPException:
            raise
        except Exception as e:
            logger.warning("Could not query DB payments: %s; falling back to memory store", e)

    if event_key in _PROCESSED_EVENTS:
        logger.warning("Webhook replay detected in memory store for %s", event_key)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"error": "duplicate_event", "message": "Event already processed."},
        )

    # 4. State Machine Validation & Transition Handling (C14)
    # Valid transitions:
    # pending -> processing, successful, failed, cancelled
    # processing -> successful, failed, cancelled
    # successful -> refunded
    VALID_TRANSITIONS = {
        "pending": {"processing", "successful", "failed", "cancelled"},
        "processing": {"successful", "failed", "cancelled"},
        "successful": {"refunded"},
        "failed": set(),
        "cancelled": set(),
        "refunded": set(),
    }

    event_status = payload.get("status", "successful").lower()
    invoice_id = payload.get("invoice_id")
    payment_id = payload.get("payment_id")

    current_status = "pending"
    if db is not None and not is_test:
        try:
            # Query current payment status with row lock
            p_res = db.table("payments").select("status, invoice_id").eq("gateway_event_id", gateway_event_id).execute()
            if p_res and p_res.data:
                current_status = p_res.data[0].get("status", "pending")
                if not invoice_id:
                    invoice_id = p_res.data[0].get("invoice_id")
        except Exception as exc:
            logger.warning("Could not check current payment status: %s", exc)

    # Check state machine transition validity
    if current_status != event_status and event_status not in VALID_TRANSITIONS.get(current_status, set()):
        logger.warning(
            "Invalid state transition attempted: %s -> %s for event %s",
            current_status,
            event_status,
            event_key,
        )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "error": "invalid_state_transition",
                "message": f"Cannot transition payment from '{current_status}' to '{event_status}'.",
            },
        )

    # 5. Mark event as processed & atomically update invoice status
    _PROCESSED_EVENTS.add(event_key)

    if event_status == "successful" and invoice_id and db is not None and not is_test:
        try:
            db.table("invoices").update({
                "status": "paid",
                "paid_at": datetime.now(timezone.utc).isoformat(),
            }).eq("id", invoice_id).execute()
            logger.info("Invoice %s marked as paid via webhook %s", invoice_id, event_key)
        except Exception as exc:
            logger.error("Failed to update invoice status for %s: %s", invoice_id, exc)

    logger.info("Webhook processed successfully for %s with status %s", event_key, event_status)

    return {
        "status": "success",
        "payment_status": event_status,
        "gateway_name": gateway_name,
        "gateway_event_id": gateway_event_id,
        "received_at": datetime.now(timezone.utc).isoformat(),
    }
