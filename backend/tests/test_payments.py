"""Payment & Webhook Hardening Test Suite (C14).

Covers:
- SST 8% Decimal precision & edge cents calculation.
- Server-side checkout session creation (rejects client amounts).
- Idempotency key generation: hash(invoice_id, attempt).
- Four-eyes refund approval workflow (self-approval rejected, distinct admin approved).
- Payment gateway daily reconciliation.
- Webhook state machine & replay attack prevention.
"""

from decimal import Decimal
import json
import pytest
from fastapi import HTTPException

from backend.core.crypto import generate_webhook_signature
from backend.core.reconciliation import reconcile_settlement_batch
from backend.core.tax import calculate_invoice_amounts, round_cents
from backend.routers.payments import (
    CheckoutSessionRequest,
    RefundRequestPayload,
    approve_refund,
    create_checkout_session,
    request_refund,
    _MEMORY_PAYMENTS,
)
from backend.routers.webhooks import handle_payment_webhook, _PROCESSED_EVENTS


# -----------------------------------------------------------------------------
# 1. Malaysian SST (8%) & Decimal Precision Tests
# -----------------------------------------------------------------------------

def test_sst_tax_calculation_edge_cents():
    # 1. Standard RM 100.00
    res = calculate_invoice_amounts(
        items=[{"unit_price": "100.00", "quantity": 1}],
        discount_amount=Decimal("0.00"),
    )
    assert res["subtotal"] == Decimal("100.00")
    assert res["tax"] == Decimal("8.00")  # 8% of 100
    assert res["total"] == Decimal("108.00")

    # 2. Edge cents: RM 99.95 -> 8% is 7.996 -> rounds to 8.00
    res_edge = calculate_invoice_amounts(
        items=[{"unit_price": "99.95", "quantity": 1}],
    )
    assert res_edge["subtotal"] == Decimal("99.95")
    assert res_edge["tax"] == Decimal("8.00")
    assert res_edge["total"] == Decimal("107.95")

    # 3. Micro cent: RM 0.01 -> 8% is 0.0008 -> rounds to 0.00
    res_micro = calculate_invoice_amounts(
        items=[{"unit_price": "0.01", "quantity": 1}],
    )
    assert res_micro["subtotal"] == Decimal("0.01")
    assert res_micro["tax"] == Decimal("0.00")
    assert res_micro["total"] == Decimal("0.01")


def test_discount_cannot_exceed_subtotal():
    with pytest.raises(ValueError, match="cannot exceed subtotal"):
        calculate_invoice_amounts(
            items=[{"unit_price": "50.00", "quantity": 1}],
            discount_amount=Decimal("60.00"),
        )


# -----------------------------------------------------------------------------
# 2. Server-Side Checkout Sessions & Amount Protection
# -----------------------------------------------------------------------------

def test_checkout_session_rejects_client_mismatched_amount():
    user = {"id": "cust-01", "role": "customer"}

    # Invoice total is 108.00, client tries to pay 50.00
    req = CheckoutSessionRequest(
        invoice_id="inv-test-99",
        attempt=1,
        client_amount=Decimal("50.00"),
    )

    with pytest.raises(HTTPException) as exc_info:
        create_checkout_session(payload=req, user=user)
    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "AMOUNT_MISMATCH"


def test_checkout_session_deterministic_idempotency_key():
    user = {"id": "cust-01", "role": "customer"}
    req1 = CheckoutSessionRequest(invoice_id="inv-test-100", attempt=1)
    req2 = CheckoutSessionRequest(invoice_id="inv-test-100", attempt=1)
    req3 = CheckoutSessionRequest(invoice_id="inv-test-100", attempt=2)

    res1 = create_checkout_session(payload=req1, user=user)
    res2 = create_checkout_session(payload=req2, user=user)
    res3 = create_checkout_session(payload=req3, user=user)

    # Identical attempt produces identical idempotency key
    assert res1["idempotency_key"] == res2["idempotency_key"]
    # Different attempt produces new unique key
    assert res1["idempotency_key"] != res3["idempotency_key"]
    # Hosted checkout URL provided
    assert "https://checkout.gateway.cyberhub.my/pay/" in res1["checkout_url"]


# -----------------------------------------------------------------------------
# 3. Four-Eyes Refund Approval Principle
# -----------------------------------------------------------------------------

def test_four_eyes_refund_approval_workflow():
    admin_1 = {"id": "admin-requester-01", "role": "admin"}
    admin_2 = {"id": "admin-approver-02", "role": "super_admin"}

    payment_id = "pay-foureyes-test"
    _MEMORY_PAYMENTS[payment_id] = {
        "id": payment_id,
        "amount": "250.00",
        "currency": "MYR",
        "status": "successful",
    }

    # Step 1: Admin 1 requests refund
    refund_req = RefundRequestPayload(amount=Decimal("250.00"), reason="Faulty spare part returned by customer")
    req_res = request_refund(payment_id=payment_id, payload=refund_req, user=admin_1)
    assert req_res["status"] == "refund_pending"
    assert req_res["refund_requested_by"] == "admin-requester-01"

    # Step 2: Admin 1 tries to approve their OWN refund (Must FAIL)
    with pytest.raises(HTTPException) as exc_info:
        approve_refund(payment_id=payment_id, user=admin_1)
    assert exc_info.value.status_code == 403
    assert exc_info.value.detail["error"] == "FOUR_EYES_VIOLATION"

    # Step 3: Admin 2 (different person) approves refund (Must SUCCEED)
    approve_res = approve_refund(payment_id=payment_id, user=admin_2)
    assert approve_res["status"] == "refunded"
    assert approve_res["refund_approved_by"] == "admin-approver-02"


# -----------------------------------------------------------------------------
# 4. Daily Settlement Reconciliation
# -----------------------------------------------------------------------------

def test_daily_reconciliation_detects_mismatches():
    system_payments = [
        {"id": "pay-01", "gateway_event_id": "gw-01", "amount": "100.00", "status": "successful"},
        {"id": "pay-02", "gateway_event_id": "gw-02", "amount": "200.00", "status": "successful"},
        {"id": "pay-03", "gateway_event_id": "gw-03", "amount": "300.00", "status": "successful"},
    ]

    # Gateway feed has gw-01 matching, gw-02 with amount discrepancy, and gw-99 unrecorded
    gateway_records = [
        {"gateway_event_id": "gw-01", "amount": "100.00", "status": "successful"},
        {"gateway_event_id": "gw-02", "amount": "190.00", "status": "successful"},  # RM 10 discrepancy!
        {"gateway_event_id": "gw-99", "amount": "50.00", "status": "successful"},   # Unrecorded!
    ]

    report = reconcile_settlement_batch(
        gateway_records=gateway_records,
        system_payments=system_payments,
        batch_date="2026-11-11",
    )

    assert report["matched_count"] == 1
    assert report["mismatch_count"] >= 2
    assert report["alert_level"] == "CRITICAL"
    discrepancy_types = [d["type"] for d in report["discrepancies"]]
    assert "amount_mismatch" in discrepancy_types
    assert "unrecorded_in_system" in discrepancy_types


# -----------------------------------------------------------------------------
# 5. Webhook State Machine & Anti-Replay
# -----------------------------------------------------------------------------

def test_webhook_anti_replay_and_state_machine():
    import time
    ts = str(int(time.time()))
    payload_dict = {
        "gateway_name": "toyyibpay",
        "gateway_event_id": "evt-c14-test-01",
        "status": "successful",
        "amount": "108.00",
    }
    raw_body = json.dumps(payload_dict).encode("utf-8")
    sig = generate_webhook_signature(raw_body, ts)

    # First delivery succeeds
    res1 = handle_payment_webhook(raw_body=raw_body, x_signature=sig, x_timestamp=ts)
    assert res1["status"] == "success"

    # Second delivery (replay) must be rejected with 409 Conflict
    with pytest.raises(HTTPException) as exc_info:
        handle_payment_webhook(raw_body=raw_body, x_signature=sig, x_timestamp=ts)
    assert exc_info.value.status_code == 409
    assert exc_info.value.detail["error"] == "duplicate_event"
