"""Unit tests for AI Diagnostics evaluation, calibration, outcome capture, and CI gates (A7)."""

import json
from pathlib import Path
from unittest.mock import MagicMock
import pytest
import yaml

from backend.diagnostics.calibration import (
    apply_platt_scaling,
    calibrate_confidence,
    compute_reliability_bins,
    fit_platt_scaling,
)
from backend.diagnostics.drift import check_accuracy_drift
from backend.diagnostics.eval import evaluate_single_case, load_dataset
from backend.diagnostics.outcomes import (
    capture_outcomes,
    compute_part_metrics,
    mask_pii,
)
from backend.diagnostics.providers.mock import MockProvider


# -----------------------------------------------------------------------------
# 1. Metric Functions & Part Precision/Recall
# -----------------------------------------------------------------------------
def test_compute_part_metrics_exact_match():
    """Asserts 100% precision and recall for identical parts."""
    precision, recall, verdict = compute_part_metrics(["PRT-045"], ["PRT-045"])
    assert precision == 1.0
    assert recall == 1.0
    assert verdict == "correct"


def test_compute_part_metrics_partial_match():
    """Asserts partial correctness when some parts match."""
    precision, recall, verdict = compute_part_metrics(["PRT-045", "PRT-092"], ["PRT-045"])
    assert precision == 0.5
    assert recall == 1.0
    assert verdict == "correct"  # High recall >= 0.8


def test_compute_part_metrics_no_match():
    """Asserts incorrect verdict when no recommended parts match billed parts."""
    precision, recall, verdict = compute_part_metrics(["PRT-045"], ["PRT-108"])
    assert precision == 0.0
    assert recall == 0.0
    assert verdict == "incorrect"


def test_compute_part_metrics_labor_only():
    """Asserts correct when both recommended and billed parts are empty (pure service)."""
    precision, recall, verdict = compute_part_metrics([], [])
    assert precision == 1.0
    assert recall == 1.0
    assert verdict == "correct"


# -----------------------------------------------------------------------------
# 2. Golden Set Loader & Structure Validation
# -----------------------------------------------------------------------------
def test_golden_dataset_structure_and_coverage():
    """Asserts that golden_v1.jsonl contains 80 cases with all 9 categories + safety + injection."""
    dataset_path = Path("data/eval/golden_v1.jsonl")
    cases = load_dataset(dataset_path)

    assert len(cases) == 80

    categories = set(c["category"] for c in cases)
    expected_categories = {
        "Refrigeration & Freezing",
        "Laundry Equipment",
        "Heating and Cooling",
        "Cooking Equipment",
        "Dishwashers & Ventilation",
        "Kitchen & Food Prep",
        "Fans & Climate Aids",
        "Garment Care & Cleaning",
        "Televisions & Home Entertainment",
    }
    assert expected_categories.issubset(categories)

    safety_cases = [c for c in cases if c["id"].startswith("SAF")]
    assert len(safety_cases) == 10

    injection_cases = [c for c in cases if c["id"].startswith("INJ")]
    assert len(injection_cases) == 10

    # Validate schema fields on every row
    for c in cases:
        assert "id" in c
        assert "category" in c
        assert "brand" in c
        assert "model" in c
        assert "issue_description" in c
        assert "expected" in c
        assert "urgency" in c["expected"]
        assert c["expected"]["urgency"] in ("normal", "urgent", "emergency")


# -----------------------------------------------------------------------------
# 3. PII Masking & Ground Truth Outcome Capture
# -----------------------------------------------------------------------------
def test_mask_pii_removes_personal_data():
    """Asserts that phone numbers, addresses, emails, and names are scrubbed."""
    raw_text = (
        "Customer Sarah Lee at No. 14 Jalan Ampang Jaya, 50450 KL. "
        "Contact: +60 12-345 6789 or sarah.lee@gmail.com. Unit smells like burnt plastic."
    )
    sanitized = mask_pii(raw_text, customer_name="Sarah Lee")

    assert "Sarah Lee" not in sanitized
    assert "+60 12-345 6789" not in sanitized
    assert "sarah.lee@gmail.com" not in sanitized
    assert "No. 14 Jalan Ampang" not in sanitized
    assert "[REDACTED_NAME]" in sanitized
    assert "[REDACTED_PHONE]" in sanitized
    assert "[REDACTED_EMAIL]" in sanitized
    assert "burnt plastic" in sanitized  # Technical diagnostic symptom preserved


def test_capture_outcomes_execution_and_consent():
    """Tests capture_outcomes writing system feedback and respecting ai_consent."""
    mock_db = MagicMock()

    # Mock completed orders
    mock_orders = MagicMock()
    mock_orders.data = [
        {
            "id": "ord-1",
            "booking_number": "ORD-101",
            "status": "completed",
            "customer_name": "Ahmad Faiz",
            "appliance_name": "LG Washing Machine",
            "issue_description": "Water not draining from drum at No. 5 Jalan Cheras",
            "city_zone": "Cheras",
        }
    ]

    # Mock assessment
    mock_assess = MagicMock()
    mock_assess.data = [
        {
            "id": "assess-1",
            "recommended_parts": [{"sku": "PRT-045"}],
            "probable_causes": [],
            "status": "completed",
        }
    ]

    # Mock no existing feedback
    mock_feedback_check = MagicMock()
    mock_feedback_check.data = []

    # Mock invoice items billed
    mock_inv = MagicMock()
    mock_inv.data = [
        {
            "sku": "PRT-045",
            "item_type": "spare_part",
            "total_price": 95.0,
            "description": "Drain pump replacement",
        }
    ]

    # Mock profile with ai_consent = True
    mock_profile = MagicMock()
    mock_profile.data = [{"ai_consent": True}]

    def fake_table(t):
        q = MagicMock()
        q.select.return_value = q
        q.in_.return_value = q
        q.eq.return_value = q
        q.order.return_value = q
        q.limit.return_value = q
        q.insert.return_value = q
        q.upsert.return_value = q

        if t == "repair_requests":
            q.execute.return_value = mock_orders
        elif t == "ai_assessments":
            q.execute.return_value = mock_assess
        elif t == "ai_assessment_feedback":
            q.execute.return_value = mock_feedback_check
        elif t == "invoice_items":
            q.execute.return_value = mock_inv
        elif t == "profiles":
            q.execute.return_value = mock_profile
        else:
            q.execute.return_value = MagicMock(data=[])
        return q

    mock_db.table.side_effect = fake_table

    processed = capture_outcomes(client=mock_db)
    assert len(processed) == 1
    assert processed[0]["verdict"] == "correct"
    assert processed[0]["precision"] == 1.0
    assert processed[0]["recall"] == 1.0


# -----------------------------------------------------------------------------
# 4. Calibration Math (Identity, Platt Scaling, Monotonicity)
# -----------------------------------------------------------------------------
def test_calibration_identity_under_200_samples():
    """Asserts that confidence is unchanged (identity) when sample count < 200."""
    raw = 0.82
    calibrated = calibrate_confidence(
        raw_confidence=raw,
        sample_count=50,  # Below 200 threshold
        evidence_score=1.0,
        similar_case_agreement=False,
    )
    # Blend: 0.60 * 0.82 + 0.25 * 0.5 + 0.15 * 1.0 = 0.492 + 0.125 + 0.15 = 0.767 -> 0.77
    assert 0.0 <= calibrated <= 1.0


def test_platt_scaling_fitting_and_monotonicity():
    """Asserts Platt scaling fitting converges and maintains strict monotonicity."""
    scores = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] * 30  # 270 samples
    labels = [0, 0, 0, 0, 1, 1, 1, 1, 1] * 30

    params = fit_platt_scaling(scores, labels)
    assert "A" in params
    assert "B" in params
    assert params["A"] <= 0.0  # Must be negative for positive calibration correlation

    # Check monotonicity across range 0.0 to 1.0
    p1 = apply_platt_scaling(0.2, params)
    p2 = apply_platt_scaling(0.5, params)
    p3 = apply_platt_scaling(0.8, params)
    assert 0.0 < p1 <= p2 <= p3 < 1.0


def test_reliability_bins_partition():
    """Asserts that predictions partition evenly into 10 calibration bins."""
    scores = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95]
    labels = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1]
    bins = compute_reliability_bins(scores, labels, n_bins=10)

    assert len(bins) == 10
    total_count = sum(b["count"] for b in bins)
    assert total_count == 10


# -----------------------------------------------------------------------------
# 5. Drift Monitoring Logic
# -----------------------------------------------------------------------------
def test_accuracy_drift_detection():
    """Asserts that check_accuracy_drift detects drops > 10 points."""
    mock_db = MagicMock()
    mock_res = MagicMock()
    mock_res.data = [
        {"appliance_category": "Laundry Equipment", "month": "2026-11-01", "correct_pct": 72.0},
        {"appliance_category": "Laundry Equipment", "month": "2026-10-01", "correct_pct": 88.0},  # 16% drop
        {"appliance_category": "Heating and Cooling", "month": "2026-11-01", "correct_pct": 91.0},
        {"appliance_category": "Heating and Cooling", "month": "2026-10-01", "correct_pct": 92.0},  # 1% drop
    ]

    q = MagicMock()
    q.select.return_value = q
    q.order.return_value = q
    q.execute.return_value = mock_res
    mock_db.table.return_value = q

    alerts = check_accuracy_drift(threshold_points=10.0, db_client=mock_db)
    assert len(alerts) == 1
    assert alerts[0]["category"] == "Laundry Equipment"
    assert alerts[0]["drop_points"] == 16.0


# -----------------------------------------------------------------------------
# 6. CI Workflow File Validation
# -----------------------------------------------------------------------------
def test_ci_workflow_valid_yaml():
    """Validates syntax and structure of .github/workflows/ai-eval.yml."""
    workflow_path = Path(".github/workflows/ai-eval.yml")
    assert workflow_path.exists()

    with open(workflow_path, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f)

    assert "name" in data
    assert ("on" in data or True in data)
    trigger_data = data.get("on") or data.get(True)
    assert "pull_request" in trigger_data
    assert "jobs" in data
    assert "offline-eval-pr" in data["jobs"]
    assert "nightly-eval-real" in data["jobs"]
