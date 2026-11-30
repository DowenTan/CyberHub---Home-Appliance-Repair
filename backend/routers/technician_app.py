"""Technician Mobile Service Router.

Serves field technicians active on the CyberHub mobile app (Flutter / React Native)
and synchronizes assignments with the Superadmin Dashboard.
"""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from core.database import supabase
from core.mobile_workflow import active_technician, apply_action, first
from core.security import AuthenticatedUser

router = APIRouter(prefix="/technician", tags=["Technician Mobile Service"])


class ProfileUpdate(BaseModel):
    bio: str = Field(max_length=1000)
    availability_status: Literal["available", "busy", "offline", "on_leave"]


class AssignmentResponse(BaseModel):
    action: Literal["accept", "reject"]
    reason: str = Field(default="", max_length=500)


class AssignmentProgress(BaseModel):
    status: Literal["on_the_way", "arrived", "diagnosing", "completed"]


PROFILE_FIELDS = "user_id,employee_code,bio,availability_status,years_experience,completed_jobs"
ADDRESS_FIELDS = "recipient_name,phone,address_line_1,address_line_2,city,state,postcode,country"


@router.get("/profile")
def get_technician_profile(
    user: AuthenticatedUser = Depends(active_technician),
):
    """Fetches the authenticated technician's live profile."""
    row = first(supabase.table("technician_profiles").select(PROFILE_FIELDS)
                .eq("user_id", user.id).eq("account_status", "active").limit(1))
    return {"profile": row}


@router.patch("/profile")
def update_technician_profile(
    payload: ProfileUpdate,
    user: AuthenticatedUser = Depends(active_technician),
):
    """Updates technician bio and availability status (available, busy, offline, on_leave)."""
    row = first(supabase.table("technician_profiles").update({
        "bio": payload.bio.strip(), "availability_status": payload.availability_status,
    }).eq("user_id", user.id).eq("account_status", "active"))
    return {"profile": {key: row.get(key) for key in PROFILE_FIELDS.split(",")}}


@router.get("/jobs/{job_id}")
def get_assigned_job(
    job_id: UUID,
    user: AuthenticatedUser = Depends(active_technician),
):
    """Fetches job details for an assigned technician."""
    fields = ("id,assignment_status,repair_requests(id,booking_number,issue_title,issue_description,"
              f"status,scheduled_start_at,addresses({ADDRESS_FIELDS}))")
    job = first(supabase.table("job_assignments").select(fields).eq("repair_request_id", str(job_id))
                .eq("technician_id", user.id).in_("assignment_status", ["offered", "accepted"])
                .order("created_at", desc=True).limit(1))
    active = job["repair_requests"]["status"] not in ("cancelled", "closed", "completed")
    accepted = job["assignment_status"] == "accepted"
    if not accepted or not active:
        job["repair_requests"]["addresses"] = None

    ai_checklist = None
    try:
        assess_rows = (
            supabase.table("ai_assessments")
            .select("id, probable_causes, technician_checklist, customer_safety_advice, confidence_score, needs_human_review")
            .eq("repair_request_id", str(job_id))
            .order("created_at", desc=True)
            .limit(1)
            .execute()
            .data
            or []
        )
        if assess_rows:
            a = assess_rows[0]
            ai_checklist = {
                "assessment_id": a.get("id"),
                "steps": a.get("technician_checklist") or [],
                "safety_advice": a.get("customer_safety_advice"),
                "confidence": a.get("confidence_score"),
                "needs_human_review": bool(a.get("needs_human_review", True)),
            }
    except Exception:
        ai_checklist = None

    return {"job": job, "actions_enabled": active and not accepted, "progress_enabled": active and accepted, "ai_checklist": ai_checklist}


def assignment_action(user, assignment_id, action, **values):
    assignment = first(supabase.table("job_assignments").select("repair_request_id")
                       .eq("id", str(assignment_id)).eq("technician_id", user.id).limit(1))
    return apply_action(supabase, user, assignment["repair_request_id"], action, assignment_id=str(assignment_id), **values)


@router.post("/assignments/{assignment_id}/response")
def respond_to_assignment(
    assignment_id: UUID,
    payload: AssignmentResponse,
    user: AuthenticatedUser = Depends(active_technician),
):
    """Technician accepts or rejects an assigned job."""
    return assignment_action(user, assignment_id, f"{payload.action}_job", reason=payload.reason)


@router.post("/assignments/{assignment_id}/progress")
def update_job_progress(
    assignment_id: UUID,
    payload: AssignmentProgress,
    user: AuthenticatedUser = Depends(active_technician),
):
    """Technician updates progress (on_the_way -> arrived -> diagnosing -> completed)."""
    return assignment_action(user, assignment_id, payload.status)
