"""Unit tests for D2: SLA Risk Prediction and Queue Prioritisation."""

from datetime import datetime, timezone, timedelta
import pytest
from backend.ai.sla_risk import compute_order_sla_risk, score_orders_batch, TIMEZONE_MY

def test_compute_order_sla_risk_breached():
    now = datetime(2026, 11, 14, 10, 0, 0, tzinfo=TIMEZONE_MY)
    # Order created 30 min ago with CRITICAL urgency (15 min target)
    order = {
        "id": "ORD-CRIT-1",
        "urgency": "CRITICAL",
        "status": "PENDING",
        "created_at": (now - timedelta(minutes=30)).isoformat(),
    }
    score = compute_order_sla_risk(order, now=now)
    assert score.band == "breached"
    assert score.suggested_action == "escalate"
    assert any("SLA Breached" in r for r in score.reasons)


def test_compute_order_sla_risk_low():
    now = datetime(2026, 11, 14, 10, 0, 0, tzinfo=TIMEZONE_MY)
    # Completed order has 0 risk
    order = {
        "id": "ORD-COMP-1",
        "urgency": "NORMAL",
        "status": "COMPLETED",
        "created_at": (now - timedelta(hours=2)).isoformat(),
    }
    score = compute_order_sla_risk(order, now=now)
    assert score.band == "low"
    assert score.risk == 0.0
    assert score.suggested_action == "none"


def test_batch_scoring_performance():
    now = datetime(2026, 11, 14, 10, 0, 0, tzinfo=TIMEZONE_MY)
    orders = [
        {"id": f"ORD-{i}", "urgency": "URGENT", "status": "PENDING"}
        for i in range(2000)
    ]
    scores = score_orders_batch(orders, now=now)
    assert len(scores) == 2000
    assert all(s.order_id.startswith("ORD-") for s in scores)
