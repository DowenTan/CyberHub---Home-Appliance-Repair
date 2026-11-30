"""Job execution and queue abstractions for background diagnostics.

Provides FastAPI BackgroundTasks integration and stuck-job recovery.
Documented extension point for production task queues (ARQ, Celery, pgmq).
"""

import asyncio

from fastapi import BackgroundTasks

from backend.diagnostics.drift import check_accuracy_drift
from backend.diagnostics.outcomes import capture_outcomes
from backend.diagnostics.pipeline import run_assessment
from backend.diagnostics.repository import DiagnosticsRepository


def enqueue_assessment_job(
    assessment_id: str,
    background_tasks: BackgroundTasks,
    force: bool = False
) -> None:
    """Enqueues an assessment task in FastAPI background tasks."""
    background_tasks.add_task(run_assessment, assessment_id=assessment_id, force=force)


async def run_sweeper_loop(
    interval_seconds: int = 300,
    timeout_minutes: int = 5,
    max_attempts: int = 3,
    repository: DiagnosticsRepository | None = None
) -> None:
    """Periodic background loop that re-queues stuck jobs.

    Extension Point:
        In high-throughput multi-worker deployments, replace this in-memory loop
        with an external queue broker such as ARQ, pgmq, or Redis streams.
    """
    repo = repository or DiagnosticsRepository()
    while True:
        try:
            requeued = repo.requeue_stuck_jobs(timeout_minutes=timeout_minutes, max_attempts=max_attempts)
            if requeued > 0:
                print(f"[Diagnostics Sweeper] Re-queued {requeued} stuck job(s).")
        except Exception as e:
            print(f"[Diagnostics Sweeper Error] {e}")
        await asyncio.sleep(interval_seconds)
