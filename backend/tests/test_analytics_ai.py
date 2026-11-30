"""Unit tests for D4 (KPI Explainer) and D5 (Monthly Executive Report)."""

import pytest
from backend.ai.kpi_explainer import decompose_metric_delta
from backend.ai.executive_report import generate_monthly_executive_report, compute_report_hash

def test_kpi_explainer_revenue_decomposition():
    res = decompose_metric_delta("Total Revenue")
    assert res.metric == "Total Revenue"
    assert res.total_delta == 7050.0
    assert res.total_delta_pct == 18.4
    assert len(res.drivers) >= 3
    # Check that highest driver is Commercial Inverter HVAC in Mont Kiara
    assert "Mont Kiara" in res.drivers[0].label
    assert res.is_statistically_significant is True


def test_kpi_explainer_small_sample_warning():
    res = decompose_metric_delta("Customer CSAT", sample_size=12)
    assert res.is_statistically_significant is False
    assert any("Warning: Sample size is small" in c for c in res.caveats)


def test_executive_report_generation_and_integrity():
    report = generate_monthly_executive_report("2026-11")
    assert report.month == "2026-11"
    assert report.status == "DRAFT"
    assert len(report.sections) >= 4
    assert len(report.sha256) == 64  # valid sha256 hex string

    # Re-computing hash matches
    raw_data = {
        "month": report.month,
        "title": report.title,
        "sections": [s.model_dump() for s in report.sections]
    }
    assert compute_report_hash(raw_data) == report.sha256
