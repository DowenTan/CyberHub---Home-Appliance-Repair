"""Background Jobs & Notification Outbox Administration Router (C12)."""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status

from backend.core.jobs import (
    job_manager,
    _JOBS_STORE,
    _OUTBOX_STORE,
)
from backend.core.security import require_role

router = APIRouter(prefix="/api/admin/jobs", tags=["Jobs & Workers"])


@router.get("", status_code=status.HTTP_200_OK)
def list_jobs(
    queue: Optional[str] = None,
    status_filter: Optional[str] = None,
    user: dict = Depends(require_role("super_admin", "admin", "executive")),
):
    """List queued background jobs with optional queue and status filters."""
    jobs = job_manager.list_jobs(queue=queue, status_filter=status_filter)
    counts = {
        "pending": sum(1 for j in _JOBS_STORE.values() if j["status"] == "pending"),
        "running": sum(1 for j in _JOBS_STORE.values() if j["status"] == "running"),
        "completed": sum(1 for j in _JOBS_STORE.values() if j["status"] == "completed"),
        "failed": sum(1 for j in _JOBS_STORE.values() if j["status"] == "failed"),
        "dead_letter": sum(1 for j in _JOBS_STORE.values() if j["status"] == "dead_letter"),
    }
    return {
        "jobs": jobs,
        "queue_health": counts,
        "total": len(jobs),
    }


@router.post("/{job_id}/retry", status_code=status.HTTP_200_OK)
def retry_job(
    job_id: str,
    user: dict = Depends(require_role("super_admin", "admin")),
):
    """Manually retry a failed or dead-letter job."""
    try:
        updated = job_manager.retry_job(job_id)
        return {"status": "retried", "job": updated}
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": "job_not_found", "message": str(e)},
        )


@router.get("/outbox", status_code=status.HTTP_200_OK)
def list_outbox_notifications(
    status_filter: Optional[str] = None,
    user: dict = Depends(require_role("super_admin", "admin", "executive")),
):
    """List notification outbox items."""
    outbox = list(_OUTBOX_STORE.values())
    if status_filter:
        outbox = [o for o in outbox if o["status"] == status_filter]
    return {
        "outbox": outbox,
        "total": len(outbox),
    }
