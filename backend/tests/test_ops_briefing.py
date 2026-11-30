"""Unit tests for D1: Daily Ops Briefing and Validator."""

from datetime import datetime, timezone, timedelta
import pytest
from backend.ai.ops_briefing import (
    compute_ops_facts,
    generate_template_narrative,
    validate_briefing_narrative,
    build_daily_ops_briefing,
    OpsBriefingNarrative,
    BriefingPriority,
    BriefingAction,
    TIMEZONE_MY,
)

SAMPLE_ORDERS = [
    {"id": "ORD-1", "status": "PENDING", "urgency": "URGENT", "location": "Cheras", "total_amount": 250.0},
    {"id": "ORD-2", "status": "PENDING", "urgency": "NORMAL", "location": "Bangsar", "total_amount": 180.0},
    {"id": "ORD-3", "status": "COMPLETED", "urgency": "LOW", "location": "Cheras", "total_amount": 420.0},
    {"id": "ORD-4", "status": "PENDING", "urgency": "CRITICAL", "location": "Petaling Jaya", "total_amount": 310.0},
]

SAMPLE_TECHS = [
    {"id": "T1", "name": "Ali", "status": "AVAILABLE"},
    {"id": "T2", "name": "Bala", "status": "ON_JOB"},
    {"id": "T3", "name": "Chong", "status": "AVAILABLE"},
]


def test_compute_ops_facts():
    facts = compute_ops_facts(SAMPLE_ORDERS, SAMPLE_TECHS)
    fact_map = {f.id: f for f in facts}

    assert fact_map["backlog_pending"].value == 3
    assert fact_map["urgent_unassigned"].value == 2  # URGENT + CRITICAL
    assert fact_map["technicians_online"].value == 2  # 2 AVAILABLE
    assert fact_map["pipeline_estimated_revenue"].value == 1160.0


def test_validator_accepts_valid_narrative():
    facts = compute_ops_facts(SAMPLE_ORDERS, SAMPLE_TECHS)
    narrative = generate_template_narrative(facts)

    assert validate_briefing_narrative(narrative, facts) is True
    assert len(narrative.priorities) >= 2


def test_validator_rejects_invented_numbers():
    facts = compute_ops_facts(SAMPLE_ORDERS, SAMPLE_TECHS)
    
    # Priority with invented number "99 orders" not in any cited facts
    invented_priority = BriefingPriority(
        title="Hallucinated Crisis",
        why="There are 99 orders that just failed completely.",
        fact_ids=["backlog_pending"],
        action=BriefingAction(type="open_page", label="View", params={})
    )
    
    narrative = OpsBriefingNarrative(
        headline="Test Headline",
        priorities=[invented_priority],
        watchlist=[],
        good_news=[]
    )
    
    # Should reject the invented priority
    assert validate_briefing_narrative(narrative, facts) is False
    assert len(narrative.priorities) == 0


def test_validator_rejects_unknown_fact_ids():
    facts = compute_ops_facts(SAMPLE_ORDERS, SAMPLE_TECHS)
    
    fake_fact_priority = BriefingPriority(
        title="Fake Fact Reference",
        why="Referencing non-existent fact id.",
        fact_ids=["non_existent_fact_123"],
        action=BriefingAction(type="open_page", label="View", params={})
    )
    
    narrative = OpsBriefingNarrative(
        headline="Test Headline",
        priorities=[fake_fact_priority],
        watchlist=[],
        good_news=[]
    )
    
    assert validate_briefing_narrative(narrative, facts) is False
    assert len(narrative.priorities) == 0


def test_build_daily_ops_briefing_structure():
    now = datetime(2026, 11, 14, 8, 0, 0, tzinfo=TIMEZONE_MY)
    briefing = build_daily_ops_briefing(SAMPLE_ORDERS, SAMPLE_TECHS, now=now)

    assert briefing.briefing_date == "2026-11-14"
    assert "urgent orders require dispatch" in briefing.narrative.headline.lower()
    assert len(briefing.facts) >= 5
    assert len(briefing.narrative.priorities) >= 2
