"""Unit tests for D9: Spare-parts catalogue assistant."""

import pytest
from backend.ai.parts_assistant import audit_catalogue_health, simulate_price_adjustment

SAMPLE_PARTS = [
    {"sku": "SKU-001", "name": "Drain Pump A", "cost": 45.0, "markup": 40.0, "finalPrice": 63.0},
    {"sku": "SKU-002", "name": "Capacitor 50uF", "cost": 30.0, "markup": 10.0, "finalPrice": 33.0}, # Low margin (<15%)
    {"sku": "SKU-003", "name": "Thermostat Sensor", "cost": 80.0, "markup": -20.0, "finalPrice": 64.0}, # Price below cost
    {"sku": "sku-004", "name": "Drain Pump A", "cost": 45.0, "markup": 40.0, "finalPrice": 63.0}, # Near-duplicate name & lower case sku
]

def test_audit_catalogue_health_detects_planted_issues():
    report = audit_catalogue_health(SAMPLE_PARTS)
    assert report.total_parts_analyzed == 4
    assert report.critical_count >= 1  # Price below cost
    assert report.warning_count >= 1   # Low margin (<15%) or duplicate name
    assert report.health_score < 80

    # Ensure negative margin is flagged
    neg_finding = next((f for f in report.findings if f.type == "low_margin" and f.severity == "critical"), None)
    assert neg_finding is not None
    assert "SKU-003" in neg_finding.affected_skus


def test_simulate_price_adjustment_guardrails():
    # Attempt excessive change (+25%)
    res = simulate_price_adjustment(SAMPLE_PARTS, markup_delta_pct=25.0)
    assert res.guardrail_exceeded is True
    assert res.markup_delta_pct == 10.0  # Clamped to +10.0%
    assert res.projected_revenue_impact_monthly > 0
    assert "Safety Guardrail" in res.warning_message
