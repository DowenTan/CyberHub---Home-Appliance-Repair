"""Unit tests for Smart Dispatch: scoring terms, hard exclusions, emergency shifts, fairness cap, and auto-offer."""

import os
import pytest
from unittest.mock import MagicMock
from fastapi.testclient import TestClient

os.environ["DIAG_PROVIDER"] = "mock"

from backend.main import app
from backend.dispatch.config import DispatchConfig
from backend.dispatch.engine import DispatchEngine
from backend.dispatch.explanations import generate_deterministic_explanation
from backend.dispatch.scorer import (
    compute_skill_match_score,
    compute_proximity_score,
    compute_availability_score,
    compute_shrunk_rating_score,
    compute_cert_validity_score,
    check_fairness_cap,
)


@pytest.fixture
def custom_config():
    return DispatchConfig()


def test_proximity_linear_decay():
    """Asserts linear decay from 0 km (1.0) to 40 km (0.0)."""
    assert compute_proximity_score(0.0) == 1.0
    assert compute_proximity_score(20.0) == 0.5
    assert compute_proximity_score(40.0) == 0.0
    assert compute_proximity_score(55.0) == 0.0
    assert compute_proximity_score(None) == 0.5  # Neutral fallback


def test_availability_scoring_and_exclusion():
    """Asserts available=1.0, busy=0.3, and offline/on_leave=excluded."""
    score, can_dispatch = compute_availability_score("available")
    assert score == 1.0 and can_dispatch is True

    score, can_dispatch = compute_availability_score("busy")
    assert score == 0.3 and can_dispatch is True

    score, can_dispatch = compute_availability_score("offline")
    assert can_dispatch is False

    score, can_dispatch = compute_availability_score("on_leave")
    assert can_dispatch is False

    score, can_dispatch = compute_availability_score("available", has_overlapping_slot=True)
    assert can_dispatch is False


def test_skill_match_and_hard_exclusion():
    """Asserts that unverified or non-matching skills are excluded."""
    skills = [
        {"name": "HVAC Repair & Diagnostics", "proficiency_level": 4.5, "verified": True},
        {"name": "General Maintenance", "proficiency_level": 3.0, "verified": False},
    ]

    # Matching verified skill
    score, matches = compute_skill_match_score(skills, required_skill_id=None, required_category="HVAC")
    assert matches is True
    assert score == 0.9  # 4.5 / 5.0

    # Non-matching skill
    score, matches = compute_skill_match_score(skills, required_skill_id=None, required_category="Gas Ovens")
    assert matches is False
    assert score == 0.0


def test_rating_bayesian_shrinkage(custom_config):
    """Technicians with < 10 jobs have ratings shrunk toward company mean (4.50)."""
    # 1 job with 5.0 rating: (5.0 * 1 + 4.5 * 5) / (1 + 5) = (5 + 22.5) / 6 = 27.5 / 6 ≈ 4.58
    norm_score, shrunk = compute_shrunk_rating_score(5.0, completed_jobs=1, config=custom_config)
    assert shrunk < 4.80
    assert shrunk > 4.50

    # 50 jobs with 4.90 rating: raw rating is used directly
    norm_score, shrunk = compute_shrunk_rating_score(4.90, completed_jobs=50, config=custom_config)
    assert shrunk == 4.90
    assert norm_score == 0.98  # 4.90 / 5.0


def test_cert_validity_and_gas_electrical_exclusion():
    """Asserts expired certification excludes technician on hazardous gas/electrical categories."""
    expired_cert = [{"title": "R-32 Safety", "verification_status": "verified", "expires_on": "2020-01-01T00:00:00Z"}]
    score, valid = compute_cert_validity_score(expired_cert, required_category="Cooling HVAC")
    assert valid is False  # Expired critical cert excluded

    active_cert = [{"title": "R-32 Safety", "verification_status": "verified", "expires_on": "2030-01-01T00:00:00Z"}]
    score, valid = compute_cert_validity_score(active_cert, required_category="Cooling HVAC")
    assert valid is True
    assert score == 1.0


def test_emergency_weight_shifts(custom_config):
    """Urgency=emergency increases proximity weight and zeroes out workload."""
    normal_w = custom_config.get_effective_weights(urgency="normal")
    emerg_w = custom_config.get_effective_weights(urgency="emergency")

    # Proximity weight increases
    assert emerg_w["proximity"] > normal_w["proximity"]
    # Workload weight drops to 0
    assert emerg_w["workload"] == 0.0
    # Total sum remains normalized to 1.0
    assert abs(sum(emerg_w.values()) - 1.0) < 0.01


def test_fairness_cap_and_emergency_bypass():
    """Caps jobs at 1.4x branch average unless urgency=emergency."""
    branch_avg = 10.0

    # Tech with 15 jobs (> 14) is capped out under normal urgency
    assert check_fairness_cap(15, branch_avg, urgency="normal") is False

    # Tech with 15 jobs is ALLOWED under emergency
    assert check_fairness_cap(15, branch_avg, urgency="emergency") is True

    # Tech with 12 jobs (< 14) is allowed under normal
    assert check_fairness_cap(12, branch_avg, urgency="normal") is True


def test_explanation_grounding_no_contradiction():
    """Asserts explanation sentence accurately references breakdown values."""
    breakdown = {
        "distance_km": 8.4,
        "skill_match": 0.90,
        "availability": 1.0,
        "shrunk_rating": 4.85,
        "total_score": 0.88,
        "rank": 1,
    }
    exp = generate_deterministic_explanation("Satou Kenji", breakdown, urgency="emergency")
    assert "8.4 km away" in exp
    assert "immediately available" in exp
    assert "4.85 rating" in exp
    assert "Emergency Priority" in exp


def test_dispatch_engine_end_to_end_recommendation(monkeypatch):
    engine = DispatchEngine(db_client=MagicMock())
    monkeypatch.setattr(engine, "get_repair_request", lambda code: {"id": "order", "booking_number": code})
    monkeypatch.setattr(engine, "load_technicians_roster", lambda: [{
        "id": 3, "user_id": "linked-id", "employee_code": "T-003", "full_name": "Roster technician",
        "availability_status": "available", "is_dispatchable": True, "weekly_jobs_count": 0,
        "active_jobs_today": 0, "offers_accepted_60d": 0, "offers_total_60d": 0,
    }])
    res = engine.recommend("ORD-882", limit=3)
    assert res.booking_number == "ORD-882"
    assert [c.technician_id for c in res.candidates] == ["linked-id"]
    assert res.candidates[0].breakdown.distance_km is None


def test_no_roster_or_order_is_fabricated():
    db = MagicMock()
    db.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = []
    with pytest.raises(LookupError):
        DispatchEngine(db).get_repair_request("missing")
    db.table.return_value.select.return_value.eq.return_value.eq.return_value.order.return_value.range.return_value.execute.return_value.data = []
    assert DispatchEngine(db).load_technicians_roster() == []


def test_auto_offer_receipt_comes_from_database():
    from backend.dispatch.auto_offer import create_auto_offer
    db, tech = MagicMock(), MagicMock()
    tech.technician_id, tech.score, tech.breakdown.distance_km = "tech-id", 0.8, None
    db.rpc.return_value.execute.return_value.data = {"assignment_id": "real-id"}
    assert create_auto_offer("order-id", tech, db)["assignment_id"] == "real-id"
    db.rpc.assert_called_once_with("dashboard_dispatch_offer", {"p_repair": "order-id", "p_technician": "tech-id",
        "p_replace": False, "p_deadline_minutes": 10, "p_score": 0.8, "p_distance": None})
    db.rpc.return_value.execute.side_effect = RuntimeError("database unavailable")
    with pytest.raises(RuntimeError):
        create_auto_offer("order-id", tech, db)


def test_dispatch_recommend_api_endpoint(monkeypatch):
    """Tests FastAPI POST /api/admin/dispatch/recommend endpoint."""
    from fastapi import FastAPI
    from backend.routers.dispatch import router as dispatch_router, dispatch_engine
    monkeypatch.setattr(dispatch_engine, "_db", False)

    from backend.dispatch.schemas import CandidateRecommendation, RecommendResponse, ScoreBreakdown

    mock_resp = RecommendResponse(
        repair_request_id="ORD-883",
        booking_number="ORD-883",
        urgency="high",
        weights_used={"proximity": 0.2, "skill_match": 0.3},
        candidates=[
            CandidateRecommendation(
                technician_id="u-101",
                employee_code="T-101",
                full_name="Satou Kenji",
                score=0.92,
                breakdown=ScoreBreakdown(
                    skill_match=1.0,
                    proximity=0.9,
                    availability=1.0,
                    workload=0.8,
                    rating=0.98,
                    cert_validity=1.0,
                    reliability=0.95,
                    total_score=0.92,
                    distance_km=4.2,
                    shrunk_rating=4.9,
                ),
                explanation="Ranked #1 (92% match): Selected for 4.2 km away, verified high skill proficiency.",
                zone="Cheras",
            )
        ],
    )

    monkeypatch.setattr(dispatch_engine, "recommend", MagicMock(return_value=mock_resp))

    from backend.routers.dispatch import recommend_dispatch
    from backend.dispatch.schemas import RecommendRequest

    req = RecommendRequest(repair_request_id="ORD-883", limit=2, auto_offer=False)
    data = recommend_dispatch(req)

    assert hasattr(data, "candidates")
    assert len(data.candidates) == 1
    assert data.candidates[0].employee_code == "T-101"
