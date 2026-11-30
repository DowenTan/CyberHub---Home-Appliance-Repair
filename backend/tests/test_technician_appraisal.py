"""Unit tests for Technician AI Performance Appraisal module."""

import pytest
from backend.ai.technician_appraisal import evaluate_technician, TechnicianAppraisalReport


def test_evaluate_technician_high_performer_promotion():
    sarah_data = {
        "id": 1,
        "code": "T-001",
        "name": "Sarah Izzah",
        "specialty": "Heating and Cooling (HVAC)",
        "zone": "Kuala Lumpur (Cheras / Ampang / Bukit Bintang)",
        "rating": 4.9,
        "completedJobs": 45,
        "firstFixRate": "94%",
    }
    report = evaluate_technician(sarah_data)

    assert isinstance(report, TechnicianAppraisalReport)
    assert report.technician_code == "T-001"
    assert report.kpis.completed_jobs == 45
    assert report.kpis.first_time_fix_rate_pct == 94.0
    assert report.kpis.customer_rating == 4.9
    assert report.work_ethics.overall_rating == "Exceptional"
    assert "CIDB" in report.work_ethics.ai_work_ethics_summary
    assert len(report.achievements) >= 2
    assert len(report.mistakes) >= 1
    assert report.ai_review.recommendation_code == "ELIGIBLE_FOR_PROMOTION"
    assert "Senior" in report.ai_review.recommendation_title
    assert len(report.ai_review.recommended_training_modules) >= 1


def test_evaluate_technician_training_and_mistakes():
    needs_training_data = {
        "id": 5,
        "code": "T-005",
        "name": "Devin Tan",
        "specialty": "Refrigeration & Freezing",
        "zone": "Petaling Jaya",
        "rating": 4.1,
        "completedJobs": 18,
        "firstFixRate": "74%",
    }
    report = evaluate_technician(needs_training_data)

    assert report.technician_code == "T-005"
    assert report.kpis.first_time_fix_rate_pct == 74.0
    assert report.ai_review.recommendation_code in ["FURTHER_TRAINING_REQUIRED", "PERFORMANCE_IMPROVEMENT_PLAN"]
    assert report.ai_review.recommendation_color in ["#ff7300", "#ff4757"]
    assert len(report.ai_review.recommended_training_modules) >= 1


def test_evaluate_technician_merit_retention():
    consistent_data = {
        "id": 2,
        "code": "T-002",
        "name": "Jason Rahman",
        "specialty": "Laundry & Fabric Care",
        "zone": "Selangor (Petaling Jaya / Subang Jaya / Sunway)",
        "rating": 4.4,
        "completedJobs": 24,
        "firstFixRate": "85%",
    }
    report = evaluate_technician(consistent_data)

    assert report.technician_code == "T-002"
    assert report.ai_review.recommendation_code == "MERIT_BONUS_AND_RETENTION"
    assert len(report.achievements) >= 2
    assert len(report.mistakes) >= 1
    assert "Bonus" in report.ai_review.recommendation_title
