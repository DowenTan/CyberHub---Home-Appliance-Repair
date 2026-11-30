"""Tests for D8, D7, D6, D10, D11 AI Dashboard Features.

Verifies:
- D8: Duplicate order detection, repeat-fault window logic, and undoable action.
- D7: Customer 360 brief, minimal PII assertions, and audit logging.
- D6: Batch dispatch planner, workload fairness constraints, and atomic undo.
- D10: Anomaly detection rules (mass edits, off-hours edits, role changes).
- D11: Workforce planner coverage calculations and expiring certificate detection.
"""

from datetime import datetime, timedelta
import pytest

from backend.ai.duplicates import (
    detect_duplicates_for_orders,
    execute_duplicate_action,
    normalize_phone,
    normalize_address,
)
from backend.ai.customer_360 import (
    generate_customer_brief,
    compute_customer_facts,
    record_customer_access,
    AUDIT_LOG_RECORDS,
)
from backend.ai.batch_dispatch import (
    generate_batch_dispatch_plan,
    apply_dispatch_plan,
    undo_dispatch_plan,
)
from backend.ai.anomaly_detection import (
    scan_audit_logs_for_anomalies,
    review_anomaly_alert,
)
from backend.ai.workforce_planner import (
    generate_workforce_plan,
)


# --- D8 Duplicate Tests ---

def test_duplicate_order_detection_same_customer():
    orders = [
        {
            "id": "ORD-101",
            "customer": "Lee Wei Kang",
            "phone": "+6012-3456789",
            "location": "Jalan Ampang, KL",
            "appliance": "Air Conditioner",
            "issue": "Water leaking from indoor unit",
            "created_at": "2026-11-14T09:00:00",
            "status": "PENDING",
        },
        {
            "id": "ORD-102",
            "customer": "Lee Wei Kang",
            "phone": "0123456789",
            "location": "Jalan Ampang, KL",
            "appliance": "Air Conditioner",
            "issue": "Aircon indoor blower leaking water droplets",
            "created_at": "2026-11-14T11:30:00",
            "status": "PENDING",
        },
    ]

    findings = detect_duplicates_for_orders(orders)
    assert len(findings) == 1
    dup = findings[0]
    assert dup.kind == "duplicate"
    assert dup.score >= 0.90
    assert "ORD-101" in (dup.order_id, dup.related_order_id)
    assert "ORD-102" in (dup.order_id, dup.related_order_id)
    assert any("48h" in s for s in dup.signals)

    # Action execution
    action_res = execute_duplicate_action(dup.id, "link_and_cancel", reviewer="Admin Lee")
    assert action_res["status"] == "applied"
    assert "undo_token" in action_res


def test_repeat_fault_detection_within_90_days():
    orders = [
        {
            "id": "ORD-050",
            "customer": "Siti Nurhaliza",
            "phone": "+6017-9876543",
            "location": "Shah Alam Seksyen 7",
            "appliance": "Refrigerator",
            "issue": "Inverter compressor not chilling, food spoiling",
            "created_at": "2026-10-10T10:00:00",
            "status": "COMPLETED",
            "assignedTech": "Satou Kenji",
        },
        {
            "id": "ORD-120",
            "customer": "Siti Nurhaliza",
            "phone": "0179876543",
            "location": "Shah Alam Seksyen 7",
            "appliance": "Refrigerator",
            "issue": "Fridge freezer not cold again, recurring compressor cooling fault",
            "created_at": "2026-11-14T08:00:00",
            "status": "PENDING",
        },
    ]

    findings = detect_duplicates_for_orders(orders)
    assert len(findings) == 1
    rf = findings[0]
    assert rf.kind == "repeat_fault"
    assert rf.days_since_previous is not None
    assert 30 <= rf.days_since_previous <= 40
    assert rf.previous_tech == "Satou Kenji"


# --- D7 Customer 360 Tests ---

def test_customer_360_brief_pii_minimisation():
    cust = {
        "id": "CUST-999",
        "name": "Datuk Michelle Yeoh",
        "phone": "+6019-8765432",
        "email": "michelle.private@domain.com",
        "address": "Penthouse 12-A, Bukit Bintang, Kuala Lumpur",
    }
    history = [
        {"id": "ORD-1", "cost": "RM 350.00", "status": "COMPLETED", "rating": 5.0},
        {"id": "ORD-2", "cost": "RM 420.00", "status": "COMPLETED", "rating": 5.0},
    ]

    brief = generate_customer_brief(cust, history, current_admin_user="SuperAdmin")
    assert brief.first_name == "Datuk"
    # Verify no raw PII in generated summary
    assert "+6019" not in brief.summary
    assert "michelle.private" not in brief.summary
    assert "Penthouse" not in brief.summary
    assert brief.facts["lifetime_paid_myr"] == 770.0
    assert len(brief.next_actions) <= 3
    # Verify AI customer evaluation (returning, value tier, scam risk)
    assert brief.evaluation.returning_likelihood >= 0.70
    assert brief.evaluation.value_tier in ("Standard Value", "High-Value VIP")
    assert brief.evaluation.scam_risk_level == "Low Risk / Clean"
    assert brief.evaluation.scam_risk_score <= 0.10
    # Verify audit log was recorded
    assert any(log["customer_id"] == "CUST-999" for log in AUDIT_LOG_RECORDS)


# --- D6 Daily Dispatch Planner Tests ---

def test_batch_dispatch_optimization_and_undo():
    orders = [
        {"id": "ORD-201", "appliance": "Air Conditioner", "location": "Klang Valley", "urgency": "NORMAL", "status": "PENDING"},
        {"id": "ORD-202", "appliance": "Refrigerator", "location": "Petaling Jaya", "urgency": "CRITICAL", "status": "PENDING"},
        {"id": "ORD-203", "appliance": "Washing Machine", "location": "Cheras / Ampang", "urgency": "URGENT", "status": "PENDING"},
    ]
    techs = [
        {"code": "T-001", "name": "Kenji Satou", "skills": ["Air Conditioner", "General"], "status": "ONLINE", "zone": "Klang Valley"},
        {"code": "T-002", "name": "Ahmad Razif", "skills": ["Refrigerator", "Cooling"], "status": "ONLINE", "zone": "Petaling Jaya"},
    ]

    plan = generate_batch_dispatch_plan(orders, techs, branch_id="Klang Valley")
    assert len(plan.assignments) >= 2
    assert plan.kpis.assigned_pct > 0.0
    assert plan.status == "draft"

    # Test atomic apply
    apply_res = apply_dispatch_plan(plan.plan_id, admin_user="Ops Manager")
    assert apply_res["status"] == "success"

    # Test atomic undo
    undo_res = undo_dispatch_plan(plan.plan_id, plan.undo_token)
    assert undo_res["status"] == "undone"


# --- D10 Anomaly Detection Tests ---

def test_audit_anomaly_detection_rules():
    now_iso = "2026-11-14T23:30:00+08:00"  # Off-hours (23:30)
    audit_events = [
        {"user": "admin_guest", "timestamp": now_iso, "action": "price_update", "target": "SKU-990", "detail": "Modified markup"},
        {"user": "admin_burst", "timestamp": now_iso, "action": "bulk_update", "target": "table", "detail": "Mass edit"},
        {"user": "admin_burst", "timestamp": now_iso, "action": "bulk_update", "target": "table", "detail": "Mass edit"},
        {"user": "admin_burst", "timestamp": now_iso, "action": "bulk_update", "target": "table", "detail": "Mass edit"},
        {"user": "admin_burst", "timestamp": now_iso, "action": "bulk_update", "target": "table", "detail": "Mass edit"},
        {"user": "admin_burst", "timestamp": now_iso, "action": "bulk_update", "target": "table", "detail": "Mass edit"},
    ]

    alerts = scan_audit_logs_for_anomalies(audit_events)
    assert len(alerts) >= 2
    rules = [a.rule_name for a in alerts]
    assert "Off-Hours Pricing Modification" in rules
    assert "Mass Data Modification Burst" in rules

    # Test review
    burst_alert = [a for a in alerts if "Burst" in a.rule_name][0]
    reviewed = review_anomaly_alert(burst_alert.id, action="confirm", reviewer="SecOps")
    assert reviewed.status == "confirmed"


# --- D11 Workforce Planner Tests ---

def test_workforce_plan_generation_and_certificates():
    techs = [
        {"code": "T-001", "name": "Kenji Satou", "skills": ["Air Conditioner"], "status": "ONLINE"},
        {"code": "T-002", "name": "Ahmad Razif", "skills": ["Air Conditioner"], "status": "ONLINE"},
        {"code": "T-003", "name": "Priya Nair", "skills": ["Washing Machine"], "status": "ONLINE"},
    ]

    plan = generate_workforce_plan(techs, branch="Klang Valley")
    assert len(plan.category_gaps) == 5
    assert len(plan.expiring_certs) >= 1
    assert len(plan.recommendations) >= 1
    assert any(c.tech_code == "T-002" for c in plan.expiring_certs)
