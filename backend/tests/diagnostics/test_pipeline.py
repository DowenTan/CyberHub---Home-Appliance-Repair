"""Tests for diagnostics pipeline orchestrator (A2 specification)."""

from decimal import Decimal
import uuid
import pytest

from backend.diagnostics.pipeline import run_assessment
from backend.diagnostics.providers.mock import MockProvider
from backend.diagnostics.repository import DiagnosticsRepository
from backend.diagnostics.schemas import UrgencyLevel


class InMemoryRepository(DiagnosticsRepository):
    """In-memory mock repository for hermetic unit testing without network."""

    def __init__(self):
        self.client = None
        self.assessments = {}
        self.inputs = []
        self.notifications = []
        self.claimed_ids = set()

    def claim_job(self, assessment_id: str):
        if assessment_id in self.claimed_ids:
            return None
        assess = self.assessments.get(assessment_id)
        if not assess or assess.get("status") != "pending":
            return None
        self.claimed_ids.add(assessment_id)
        assess["status"] = "processing"
        return assess

    def find_completed_by_source_hash(self, source_hash: str):
        for a in self.assessments.values():
            if a.get("source_hash") == source_hash and a.get("status") == "completed":
                return a
        return None

    def load_context(self, assessment_id: str):
        assess = self.assessments.get(assessment_id, {})
        return {
            "assessment": assess,
            "repair_request": {
                "id": assess.get("repair_request_id", "req-1"),
                "booking_number": "ORD-999",
                "issue_title": "LG Washer error OE",
                "issue_description": "Water not draining out of the machine",
                "branch_id": "branch-kl",
            },
            "appliance": {
                "category": "Laundry Equipment",
                "brand": "LG",
                "model": "WD-1400",
                "age_years": 2,
                "warranty_status": "Active",
            },
            "media": [{"id": "media-1", "file_path": "repairs/washer1.jpg"}],
            "global_settings": {"diagnostic_fee": "50.00", "standard_labor_rate": "65.00", "emergency_multiplier": "1.50"},
            "candidate_parts": [
                {"sku": "PRT-045", "part_name": "LG DirectDrive Drain Pump", "category": "Laundry Equipment", "final_price": "65.00", "is_active": True}
            ],
            "service_prices": [],
        }

    def save_inputs(self, assessment_id: str, inputs: list):
        self.inputs.extend(inputs)

    def save_result(self, assessment_id: str, status: str, update_data: dict):
        if assessment_id in self.assessments:
            self.assessments[assessment_id].update({"status": status, **update_data})

    def requeue_stuck_jobs(self, timeout_minutes: int = 5, max_attempts: int = 3):
        requeued = 0
        for a in self.assessments.values():
            if a.get("status") == "processing":
                att = a.get("attempt", 1)
                if att < max_attempts:
                    a["status"] = "pending"
                    a["attempt"] = att + 1
                    requeued += 1
                else:
                    a["status"] = "failed"
                    a["failure_reason"] = "Exceeded max retry attempts"
        return requeued

    def notify_admins(self, assessment_id: str, title: str, message: str):
        self.notifications.append({"assessment_id": assessment_id, "title": title, "message": message})


@pytest.fixture
def repo():
    r = InMemoryRepository()
    r.assessments["test-assess-1"] = {
        "id": "test-assess-1",
        "repair_request_id": "req-1",
        "status": "pending",
        "attempt": 1,
    }
    return r


def test_valid_json_path(repo):
    """Happy path: valid JSON -> completed status with estimate and diagnosis."""
    provider = MockProvider(mode="valid")
    result = run_assessment("test-assess-1", provider=provider, repository=repo)

    assert result.status == "completed"
    assert result.diagnosis is not None
    assert result.diagnosis.summary != ""
    assert result.estimate is not None
    assert result.estimate.subtotal_min > Decimal("0.00")
    assert repo.assessments["test-assess-1"]["status"] == "completed"


def test_invalid_json_then_repaired(repo):
    """Invalid on first attempt, repaired on retry -> completed."""
    provider = MockProvider(mode="repairable")
    result = run_assessment("test-assess-1", provider=provider, repository=repo)

    assert provider.call_count == 2
    assert result.status == "completed"
    assert result.diagnosis is not None


def test_invalid_twice_fails_gracefully(repo):
    """Invalid on both attempts -> status='failed', needs_human_review=True."""
    provider = MockProvider(mode="always_invalid")
    result = run_assessment("test-assess-1", provider=provider, repository=repo)

    assert result.status == "failed"
    assert "JSON validation failed" in (result.failure_reason or "")
    assert repo.assessments["test-assess-1"]["needs_human_review"] is True


def test_idempotent_rerun(repo):
    """Re-running with identical inputs returns cached assessment without calling model."""
    provider = MockProvider(mode="valid")
    # First run
    res1 = run_assessment("test-assess-1", provider=provider, repository=repo)
    assert res1.status == "completed"
    assert provider.call_count == 1

    # Second assessment with same inputs
    repo.assessments["test-assess-2"] = {
        "id": "test-assess-2",
        "repair_request_id": "req-1",
        "status": "pending",
        "attempt": 1,
    }
    res2 = run_assessment("test-assess-2", force=False, provider=provider, repository=repo)

    assert res2.status == "completed"
    # Call count did not increase because cached source_hash was reused
    assert provider.call_count == 1


def test_stuck_job_sweeper(repo):
    """Stuck job in processing gets re-queued; after max attempts, marked failed."""
    repo.assessments["stuck-1"] = {"id": "stuck-1", "status": "processing", "attempt": 1}
    requeued = repo.requeue_stuck_jobs(timeout_minutes=5, max_attempts=3)
    assert requeued == 1
    assert repo.assessments["stuck-1"]["status"] == "pending"
    assert repo.assessments["stuck-1"]["attempt"] == 2

    # Advance to max attempts
    repo.assessments["stuck-1"]["attempt"] = 3
    repo.assessments["stuck-1"]["status"] = "processing"
    requeued2 = repo.requeue_stuck_jobs(timeout_minutes=5, max_attempts=3)
    assert requeued2 == 0
    assert repo.assessments["stuck-1"]["status"] == "failed"


def test_safety_keyword_forces_review_and_emergency(repo):
    """Safety keyword in issue description forces urgency emergency and review."""
    repo.load_context = lambda aid: {
        "assessment": repo.assessments[aid],
        "repair_request": {"id": "req-safe", "issue_title": "Sparks and fire smoke", "issue_description": "Ada percikan api keluar"},
        "appliance": {"category": "Laundry Equipment"},
        "media": [],
        "global_settings": {"diagnostic_fee": "50.00", "standard_labor_rate": "65.00"},
        "candidate_parts": [],
        "service_prices": [],
    }
    provider = MockProvider(mode="valid")
    result = run_assessment("test-assess-1", provider=provider, repository=repo)

    assert result.diagnosis.suggested_urgency == UrgencyLevel.EMERGENCY
    assert repo.assessments["test-assess-1"]["needs_human_review"] is True
    assert len(repo.notifications) > 0


def test_unknown_sku_in_model_output_dropped(repo):
    """If model outputs a SKU not in candidate parts, it is stripped."""
    canned = {
        "summary": "Testing unknown SKU removal",
        "probable_causes": [
            {"cause": "Bad sensor", "likelihood": 0.8, "evidence": ["E1"], "diagnostic_steps": ["S1"], "part_skus": ["PRT-045", "PRT-UNKNOWN-999"]}
        ],
        "required_skill_category": "Laundry Equipment",
        "suggested_urgency": "normal",
        "estimated_hours_min": 1.0,
        "estimated_hours_max": 2.0,
        "needs_onsite_inspection": True,
        "safety_flags": [],
        "customer_questions": [],
        "confidence": 0.9,
        "reasoning_brief": "Testing",
    }
    provider = MockProvider(canned_response=canned)
    result = run_assessment("test-assess-1", provider=provider, repository=repo)

    cause_skus = result.diagnosis.probable_causes[0].part_skus
    assert "PRT-045" in cause_skus
    assert "PRT-UNKNOWN-999" not in cause_skus


def test_concurrency_atomic_claim(repo):
    """Only one worker can claim a pending job; second worker exits quietly."""
    provider = MockProvider(mode="valid")
    # First worker claims
    res1 = run_assessment("test-assess-1", provider=provider, repository=repo)
    assert res1.status == "completed"

    # Second worker tries to run the same assessment
    res2 = run_assessment("test-assess-1", provider=provider, repository=repo)
    # Exits quietly since status is no longer pending
    assert res2.status in ("processing", "completed")
