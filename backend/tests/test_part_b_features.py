"""Comprehensive Test Suite for Part B AI Features (B1 to B11)."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import pytest

# B2: Copilot Semantic Metrics & Alerts
from backend.copilot.metrics import list_metrics, run_metric
from backend.copilot.alerts import DEFAULT_ALERT_RULES, evaluate_alert_rules

# B3: Knowledge Base & RAG Manual Assistant
from backend.ai.knowledge import answer_technician_question, chunk_document_text, lookup_error_code

# B4: Appliance Identification & Document OCR
from backend.ai.appliance_id import (
    canonicalize_brand,
    check_image_quality,
    extract_appliance_draft,
    validate_serial_number,
)

# B5: Multilingual Intake Assistant
from backend.ai.intake import IntakeSession, detect_emergency, process_intake_message

# B6: Customer Communication
from backend.ai.sentiment import classify_customer_message, generate_draft_reply

# B7: Demand Forecasting & Parts Inventory
from backend.ai.forecasting import (
    compute_parts_reorder_suggestion,
    compute_weekly_forecast,
    recommend_markup_adjustment,
)

# B8: Fraud & Anomaly Detection
from backend.ai.fraud import evaluate_repair_for_anomalies

# B9: Job Completion QA & Reporting
from backend.ai.job_completion import (
    evaluate_completion_qa,
    generate_structured_job_report,
    round_labor_hours,
)

# B10: Warranty Eligibility Assessment
from backend.ai.warranty import evaluate_warranty_claim

# B11: Predictive Maintenance Nudges
from backend.ai.nudges import (
    evaluate_nudge_eligibility,
    generate_maintenance_nudge,
    is_in_quiet_hours,
)


# -----------------------------------------------------------------------------
# B2 Tests: Semantic Metrics & Proactive Alerts
# -----------------------------------------------------------------------------

def test_b2_metrics_catalogue_and_group_by_validation():
    metrics = list_metrics()
    assert len(metrics) >= 5
    names = [m["name"] for m in metrics]
    assert "revenue_by_category" in names
    assert "jobs_funnel" in names

    # Valid run
    res = run_metric("revenue_by_category", {"group_by": "category"})
    assert res["metric"] == "revenue_by_category"
    assert "chart" in res
    assert res["chart"]["type"] == "bar"

    # Invalid group_by must raise ValueError
    with pytest.raises(ValueError, match="Invalid group_by"):
        run_metric("revenue_by_category", {"group_by": "DROP TABLE users"})

    # Unknown metric must raise ValueError
    with pytest.raises(ValueError, match="Unknown metric"):
        run_metric("non_existent_metric")


def test_b2_proactive_alerts_and_cooldown():
    now = datetime(2026, 11, 11, 10, 0, tzinfo=timezone.utc)
    system_metrics = {
        "max_order_wait_minutes": 45,  # > 30m threshold!
        "expiring_certs_14d_count": 2,
        "payment_failures_1h": 4,      # > 3/hr threshold!
        "assessment_queue_depth": 25,  # > 20 threshold!
    }

    # Reset rule cooldowns for clean test
    for r in DEFAULT_ALERT_RULES.values():
        r.last_triggered_at = None

    alerts = evaluate_alert_rules(system_metrics, now=now)
    assert len(alerts) >= 3
    rule_names = [a["rule"] for a in alerts]
    assert "orders_waiting_too_long" in rule_names
    assert "payment_failure_spike" in rule_names

    # Immediate second evaluation must be suppressed by cooldown
    second_alerts = evaluate_alert_rules(system_metrics, now=now + timedelta(minutes=5))
    assert len(second_alerts) == 0


# -----------------------------------------------------------------------------
# B3 Tests: Knowledge Base & RAG Manual Assistant
# -----------------------------------------------------------------------------

def test_b3_error_code_lookup():
    # Known error code lookup
    res = lookup_error_code("Samsung", "E4")
    assert res is not None
    assert "Defrost sensor" in res["meaning"]
    assert len(res["checks"]) >= 2

    # Unknown returns None
    assert lookup_error_code("Samsung", "UNKNOWN_99") is None


def test_b3_grounded_answer_and_safety_reminder():
    chunks = [
        {
            "document_title": "Samsung RT38 Technical Schematics",
            "page": 14,
            "content": "Defrost heater operates on 240V mains voltage. Measure sensor resistance.",
        }
    ]
    ans = answer_technician_question("How to check defrost sensor?", chunks)
    assert ans.confidence > 0.8
    assert len(ans.citations) == 1
    assert ans.citations[0].document_title == "Samsung RT38 Technical Schematics"
    # Mandatory safety reminder triggered by 240V mains voltage keyword
    assert ans.safety_reminder is not None
    assert "240V mains voltage" in ans.safety_reminder
    assert ans.certified_technician_required is True

    # Empty chunks must refuse to hallucinate
    empty_ans = answer_technician_question("What is the compressor torque?", [])
    assert "Not found in the available service manuals" in empty_ans.answer
    assert empty_ans.confidence == 0.0


# -----------------------------------------------------------------------------
# B4 Tests: Appliance Identification & Document OCR
# -----------------------------------------------------------------------------

def test_b4_brand_canonicalization_and_serial_validation():
    assert canonicalize_brand("LG Electronics") == "LG"
    assert canonicalize_brand("samsung malaysia") == "Samsung"
    assert canonicalize_brand("national") == "Panasonic"

    # Serial validation
    assert validate_serial_number("Samsung", "0123456789ABCDE") is True
    assert validate_serial_number("Samsung", "123") is False
    assert validate_serial_number("LG", "105KWAP01234") is True


def test_b4_draft_extraction_does_not_commit():
    draft = extract_appliance_draft("Samsung Refrigerator Model RT38K5062SL Serial 0123456789ABCDE")
    assert draft["brand"] == "Samsung"
    assert draft["category"] == "Refrigerator"
    assert draft["requires_user_confirmation"] is True


# -----------------------------------------------------------------------------
# B5 Tests: Multilingual Intake Assistant
# -----------------------------------------------------------------------------

def test_b5_emergency_detection():
    assert detect_emergency("I see smoke coming out of the washing machine") is True
    assert detect_emergency("Ada bau hangus dan percikan api") is True
    assert detect_emergency("冰箱冒烟了") is True
    assert detect_emergency("Normal routine check") is False


def test_b5_intake_state_machine_and_question_cap():
    session = IntakeSession(session_id="intake-001", language="en")

    # Turn 1: Customer gives category and brand
    res1 = process_intake_message(session, "My Samsung washing machine is broken")
    assert res1["collected"]["category"] == "Washing Machine"
    assert res1["collected"]["brand"] == "Samsung"
    assert res1["ready"] is False

    # Turn 2: Customer gives symptom
    res2 = process_intake_message(session, "Water does not drain during the spin cycle")
    assert res2["collected"]["symptom"] != ""

    # Turn 3: Customer gives location
    res3 = process_intake_message(session, "I live in Petaling Jaya")
    assert res3["collected"]["address"] == "Petaling Jaya"

    # Turn 4: Maximum turns reached -> ready for confirmation
    res4 = process_intake_message(session, "Tomorrow afternoon")
    assert res4["ready"] is True


# -----------------------------------------------------------------------------
# B6 Tests: Customer Care Sentiment & Reply Drafting
# -----------------------------------------------------------------------------

def test_b6_message_classification_and_legal_escalation():
    # 1. Normal negative delay message
    msg = classify_customer_message("The technician is 2 hours late. This is terrible service.")
    assert msg.sentiment == "negative"
    assert "delay" in msg.topics
    assert msg.escalated_to_human is False

    # 2. Legal threat escalation
    legal_msg = classify_customer_message("If you don't fix this today I will hire a lawyer and report you to tribunal KPDNHEP!")
    assert legal_msg.escalated_to_human is True
    assert "legal" in legal_msg.escalation_reason.lower()

    # 3. Draft reply refuses automated draft on escalated messages
    reply = generate_draft_reply("Mr. Tan", "Legal threat", legal_msg)
    assert reply["escalated"] is True
    assert reply["draft_text"] is None


# -----------------------------------------------------------------------------
# B7 Tests: Demand Forecasting & Parts Reorder
# -----------------------------------------------------------------------------

def test_b7_weekly_forecast_seasonal_multiplier():
    # May forecast for Air Conditioner must reflect heatwave multiplier
    start_may = date(2026, 5, 1)
    res = compute_weekly_forecast("Air Conditioner", baseline_weekly_demand=40.0, horizon_weeks=4, start_date=start_may)
    assert "heatwave_season" in res.seasonal_factors_applied
    assert res.points[0].predicted_demand > 40.0  # Boosted by +35%


def test_b7_markup_adjustment_guardrails():
    # Markup recommendation on RM 100 part
    cost = Decimal("100.00")
    current_markup = Decimal("40.0")  # 40%
    rec = recommend_markup_adjustment("PRT-001", cost, current_markup, target_demand_trend="increasing")

    # Delta capped at ±10 percentage points
    assert abs(Decimal(rec["markup_delta"])) <= Decimal("10.0")
    # Recommended retail price must strictly exceed cost
    assert Decimal(rec["recommended_retail_price"]) >= cost


# -----------------------------------------------------------------------------
# B8 Tests: Fraud & Anomaly Rules
# -----------------------------------------------------------------------------

def test_b8_fraud_rules_flag_violations():
    hits = evaluate_repair_for_anomalies(
        repair_id="rep-123",
        invoice_total=Decimal("350.00"),
        estimate_max=Decimal("200.00"),  # > 40% higher!
        duration_minutes=8,              # < 15 mins!
        arrival_distance_meters=850.0,   # > 500m!
    )

    rules_triggered = [h.rule for h in hits]
    assert "INVOICE_EXCEEDS_ESTIMATE_MAX" in rules_triggered
    assert "IMPLAUSIBLY_SHORT_COMPLETION" in rules_triggered
    assert "GPS_ARRIVAL_DISTANCE_MISMATCH" in rules_triggered


# -----------------------------------------------------------------------------
# B9 Tests: Job Completion QA & Reporting
# -----------------------------------------------------------------------------

def test_b9_job_completion_qa_and_hours_rounding():
    # Hours rounded up to nearest 0.5h
    assert round_labor_hours(1.1) == 1.5
    assert round_labor_hours(2.0) == 2.0
    assert round_labor_hours(0.4) == 0.5

    # QA checks report missing photos if omitted
    checks, missing = evaluate_completion_qa(
        has_appliance_plate_photo=False,
        has_replaced_part_photo=True,
        has_clean_work_area_photo=True,
    )
    assert len(missing) == 1
    assert "serial number plate" in missing[0]

    # Report generation
    report = generate_structured_job_report(
        repair_request_id="ORD-771",
        technician_notes="Replaced faulty drain pump",
        raw_hours=1.2,
        parts_recorded=[{"sku": "PRT-002", "qty": 1}],
    )
    assert report.labor_hours == 1.5
    assert report.result == "fixed"
    assert len(report.customer_summary) > 20


# -----------------------------------------------------------------------------
# B10 Tests: Warranty Eligibility Assessment
# -----------------------------------------------------------------------------

def test_b10_warranty_eligibility_window_and_exclusions():
    today = date(2026, 11, 11)

    # 1. Active 90-day service warranty (completed 20 days ago) -> APPROVED
    res_valid = evaluate_warranty_claim(
        warranty_type="repair_service",
        service_completion_date=today - timedelta(days=20),
        current_date=today,
    )
    assert res_valid.is_eligible is True
    assert res_valid.verdict == "approved"
    assert "Clause 3.0" in res_valid.clause_cited

    # 2. Expired service warranty (completed 120 days ago) -> REJECTED
    res_expired = evaluate_warranty_claim(
        warranty_type="repair_service",
        service_completion_date=today - timedelta(days=120),
        current_date=today,
    )
    assert res_expired.is_eligible is False
    assert res_expired.verdict == "rejected"
    assert "expired" in res_expired.reason.lower()

    # 3. Water damage exclusion -> REJECTED
    res_exclusion = evaluate_warranty_claim(
        warranty_type="manufacturer",
        reported_exclusion="water_damage",
        current_date=today,
    )
    assert res_exclusion.is_eligible is False
    assert res_exclusion.verdict == "rejected"
    assert "Clause 4.1" in res_exclusion.clause_cited


# -----------------------------------------------------------------------------
# B11 Tests: Predictive Maintenance Nudges
# -----------------------------------------------------------------------------

def test_b11_nudge_consent_and_frequency_cap():
    today = date(2026, 11, 11)

    # Unconsented customer -> rejected
    eligible_no_consent, reason = evaluate_nudge_eligibility("cust-1", marketing_consent=False, current_date=today)
    assert eligible_no_consent is False
    assert "marketing_consent" in reason

    # Consented but nudged 10 days ago -> frequency cap rejected
    eligible_capped, reason = evaluate_nudge_eligibility(
        "cust-1",
        marketing_consent=True,
        last_nudge_date=today - timedelta(days=10),
        current_date=today,
    )
    assert eligible_capped is False
    assert "Frequency cap" in reason

    # Consented and last nudge > 30 days ago -> eligible
    eligible_ok, _ = evaluate_nudge_eligibility(
        "cust-1",
        marketing_consent=True,
        last_nudge_date=today - timedelta(days=35),
        current_date=today,
    )
    assert eligible_ok is True


def test_b11_maintenance_nudge_generation():
    today = date(2026, 11, 11)
    # Air-con serviced 200 days ago (> 180 days interval)
    nudge = generate_maintenance_nudge(
        customer_id="cust-101",
        customer_name="Ali",
        appliance_id="app-202",
        category="Air Conditioner",
        brand="Panasonic",
        last_service_date=today - timedelta(days=200),
        current_date=today,
    )
    assert nudge is not None
    assert nudge.kind == "aircon_service"
    assert "Panasonic" in nudge.message_draft_en
    assert "Unsubscribe" in nudge.message_draft_en
    assert "Henti langgan" in nudge.message_draft_bm
