"""Tests for Reliable Background Jobs, Dead-Letter Queues, and Notification Outbox (C12)."""

import pytest
from backend.core.jobs import (
    JobQueueManager,
    enqueue_notification,
    process_outbox_batch,
    render_notification,
    _JOBS_STORE,
    _OUTBOX_STORE,
)
from backend.routers.jobs import list_jobs, retry_job


@pytest.fixture(autouse=True)
def clean_stores():
    _JOBS_STORE.clear()
    _OUTBOX_STORE.clear()


# =============================================================================
# 1. Background Jobs & Idempotency Tests
# =============================================================================

def test_enqueue_job_and_idempotency_deduplication():
    manager = JobQueueManager()
    key = "idem_task_001"

    job1 = manager.enqueue(
        task_name="send_digest",
        payload={"recipient": "admin@example.com"},
        idempotency_key=key,
    )
    assert job1["status"] == "pending"
    assert job1["task_name"] == "send_digest"

    # Enqueuing with identical key returns existing job without creating duplicate
    job2 = manager.enqueue(
        task_name="send_digest",
        payload={"recipient": "admin@example.com"},
        idempotency_key=key,
    )
    assert job1["id"] == job2["id"]
    assert len(manager.list_jobs()) == 1


def test_job_processing_success():
    manager = JobQueueManager()
    executed = []

    def sample_handler(payload):
        executed.append(payload["target"])

    manager.register_handler("test_action", sample_handler)
    job = manager.enqueue("test_action", {"target": "unit_test"})

    processed = manager.process_next_job(worker_id="worker-1")
    assert processed is not None
    assert processed["status"] == "completed"
    assert processed["completed_at"] is not None
    assert executed == ["unit_test"]


def test_job_failure_and_dead_letter_queue():
    manager = JobQueueManager()

    def failing_handler(payload):
        raise RuntimeError("External API timeout")

    manager.register_handler("failing_action", failing_handler)
    job = manager.enqueue("failing_action", {"item": 1}, max_attempts=2)

    # Attempt 1: marks failed with exponential backoff
    res1 = manager.process_next_job(worker_id="worker-1")
    assert res1["status"] == "failed"
    assert res1["attempts"] == 1
    assert "External API timeout" in res1["last_error"]

    # Attempt 2: reaches max_attempts (2) -> moves to dead_letter
    # Fast-forward run_at
    res1["run_at"] = "2020-01-01T00:00:00Z"
    res2 = manager.process_next_job(worker_id="worker-1")
    assert res2["status"] == "dead_letter"
    assert res2["attempts"] == 2


def test_job_manual_retry():
    manager = JobQueueManager()
    job = manager.enqueue("test_retry", {"val": 42}, max_attempts=1)
    job["status"] = "dead_letter"
    job["attempts"] = 1

    retried = manager.retry_job(job["id"])
    assert retried["status"] == "pending"
    assert retried["attempts"] == 0
    assert retried["last_error"] is None


# =============================================================================
# 2. Localized Notification Outbox Tests (EN / BM)
# =============================================================================

def test_localized_notification_rendering():
    # English
    title_en, body_en = render_notification(
        "order_dispatched",
        lang="en",
        params={"order_id": "ORD-101", "tech_name": "Ahmad"},
    )
    assert "Dispatched" in title_en
    assert "Ahmad" in body_en

    # Bahasa Melayu
    title_bm, body_bm = render_notification(
        "order_dispatched",
        lang="bm",
        params={"order_id": "ORD-101", "tech_name": "Ahmad"},
    )
    assert "Dihantar" in title_bm
    assert "Ahmad sedang dalam perjalanan" in body_bm


def test_outbox_enqueue_and_batch_processing():
    outbox_item = enqueue_notification(
        user_id="usr_123",
        channel="push",
        template="diagnostic_ready",
        params={"appliance": "Samsung Washing Machine", "cost": "150.00"},
        lang="en",
    )
    assert outbox_item["status"] == "pending"
    assert "150.00" in outbox_item["body"]

    # Process batch
    processed_count = process_outbox_batch(batch_size=10)
    assert processed_count == 1
    assert outbox_item["status"] == "sent"
    assert outbox_item["sent_at"] is not None


# =============================================================================
# 3. Admin Endpoints Tests
# =============================================================================

def test_admin_jobs_endpoint():
    user = {"id": "admin-1", "roles": ["admin"]}
    from backend.core.jobs import job_manager
    job_manager.enqueue("health_ping", {"ts": 123})

    res = list_jobs(user=user)
    assert "jobs" in res
    assert "queue_health" in res
    assert res["total"] >= 1
    assert res["queue_health"]["pending"] >= 1
