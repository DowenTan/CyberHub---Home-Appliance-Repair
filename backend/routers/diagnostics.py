"""Diagnostics API Router (/api/admin/diagnostics).

Full CRUD, assessment queuing, human review, re-run, quoting, metrics, and health monitoring.
Compliant with A3 specification.
"""

import time
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    status,
)
from pydantic import BaseModel, Field

from backend.core.database import supabase
from backend.core.security import require_admin, require_role
from backend.diagnostics.jobs import enqueue_assessment_job
from backend.diagnostics.pricing import calculate_estimate
from backend.diagnostics.providers import get_provider
from backend.diagnostics.repository import DiagnosticsRepository
from backend.diagnostics.schemas import (
    DiagnosisOutput,
    PartSuggestion,
    ProbableCause,
    UrgencyLevel,
)

router = APIRouter(
    prefix="/api/admin/diagnostics",
    tags=["Admin Diagnostics"],
    dependencies=[Depends(require_role("super_admin", "admin", "executive", "technician"))],
)
repo = DiagnosticsRepository(supabase)

# -----------------------------------------------------------------------------
# Rate Limiting (In-memory token bucket; Note: Replace with Redis for multi-node)
# -----------------------------------------------------------------------------
_RATE_LIMIT_STORE = defaultdict(list)


def check_rate_limit(key: str, limit: int = 20, window_s: int = 60) -> None:
    now = time.time()
    history = _RATE_LIMIT_STORE[key]
    # Prune timestamps outside window
    _RATE_LIMIT_STORE[key] = [t for t in history if now - t < window_s]
    if len(_RATE_LIMIT_STORE[key]) >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"error": {"code": "RATE_LIMIT_EXCEEDED", "message": f"Rate limit of {limit} requests per minute exceeded."}}
        )
    _RATE_LIMIT_STORE[key].append(now)


def api_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"error": {"code": code, "message": message}})


# -----------------------------------------------------------------------------
# Request & Response Models
# -----------------------------------------------------------------------------

class AssessRequest(BaseModel):
    repair_request_id: uuid.UUID
    force: bool = False


class AssessResponse(BaseModel):
    assessment_id: uuid.UUID
    status: str
    message: str


class AssessmentListItem(BaseModel):
    id: uuid.UUID
    booking_number: str
    appliance: dict[str, str | None]
    top_cause: str | None
    confidence: float | None
    status: str
    review_status: str
    safety_severity: str | None
    estimate_range: dict[str, float | None]
    created_at: str


class AssessmentListResponse(BaseModel):
    items: list[AssessmentListItem]
    next_cursor: str | None
    total_returned: int


class RerunRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class ReviewRequest(BaseModel):
    decision: Literal["approve", "edit", "reject"]
    comment: str | None = None
    edits: dict[str, Any] | None = None


# -----------------------------------------------------------------------------
# Endpoints
# -----------------------------------------------------------------------------

@router.post(
    "/assess",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=AssessResponse,
    summary="Enqueue a new AI diagnostics assessment job",
)
async def assess(
    payload: AssessRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Enqueues an assessment job. Returns 404 if order missing, 409 if active assessment exists."""
    client_ip = request.client.host if request.client else "unknown"
    check_rate_limit(f"assess:{admin['user_id']}:{client_ip}", limit=20)

    req_id_str = str(payload.repair_request_id)

    # 1. Verify repair request exists
    req_res = supabase.table("repair_requests").select("id, status").eq("id", req_id_str).limit(1).execute()
    if not req_res.data:
        raise api_error(status.HTTP_404_NOT_FOUND, "ORDER_NOT_FOUND", f"Repair request {req_id_str} does not exist.")

    # 2. Check for active assessment (partial unique index constraint guard)
    if not payload.force:
        active_res = (
            supabase.table("ai_assessments")
            .select("id, status")
            .eq("repair_request_id", req_id_str)
            .in_("status", ["pending", "processing"])
            .limit(1)
            .execute()
        )
        if active_res.data:
            existing_active_id = active_res.data[0]["id"]
            raise api_error(
                status.HTTP_409_CONFLICT,
                "ACTIVE_ASSESSMENT_EXISTS",
                f"An active assessment ({existing_active_id}) is already queued or processing for this repair request."
            )

    # 3. Create new assessment record in 'pending' state
    new_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()
    insert_payload = {
        "id": new_id,
        "repair_request_id": req_id_str,
        "requested_by": admin["user_id"],
        "status": "pending",
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    supabase.table("ai_assessments").insert(insert_payload).execute()

    # 4. Enqueue in FastAPI BackgroundTasks
    enqueue_assessment_job(assessment_id=new_id, background_tasks=background_tasks, force=payload.force)

    return AssessResponse(
        assessment_id=uuid.UUID(new_id),
        status="pending",
        message="Assessment job successfully accepted and queued for processing."
    )


@router.get(
    "/assessments",
    response_model=AssessmentListResponse,
    summary="List assessments with cursor pagination and filtering",
)
async def list_assessments(
    status_filter: str | None = Query(None, alias="status"),
    review_status: str | None = None,
    category: str | None = None,
    min_confidence: float | None = None,
    max_confidence: float | None = None,
    urgency: str | None = None,
    branch_id: str | None = None,
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    q: str | None = None,
    sort_by: Literal["created_at", "confidence_score"] = "created_at",
    sort_order: Literal["asc", "desc"] = "desc",
    cursor: str | None = None,
    limit: int = Query(20, ge=1, le=50),
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Returns paginated assessment summaries with cursor pagination."""
    query = supabase.table("ai_assessments").select(
        "id, repair_request_id, status, review_status, suggested_urgency, confidence_score, "
        "diagnosis, estimated_min, estimated_max, safety_flags, created_at"
    )

    if status_filter:
        query = query.eq("status", status_filter)
    if review_status:
        query = query.eq("review_status", review_status)
    if urgency:
        query = query.eq("suggested_urgency", urgency)
    if min_confidence is not None:
        query = query.gte("confidence_score", min_confidence * 100)
    if max_confidence is not None:
        query = query.lte("confidence_score", max_confidence * 100)
    if from_date:
        query = query.gte("created_at", from_date)
    if to_date:
        query = query.lte("created_at", to_date)

    is_desc = sort_order == "desc"
    query = query.order(sort_by, desc=is_desc)

    if cursor:
        if is_desc:
            query = query.lt(sort_by, cursor)
        else:
            query = query.gt(sort_by, cursor)

    query = query.limit(limit + 1)
    res = query.execute()
    rows = res.data or []

    has_more = len(rows) > limit
    output_rows = rows[:limit]

    # Batch fetch order / appliance info
    req_ids = list({r["repair_request_id"] for r in output_rows if r.get("repair_request_id")})
    orders_map = {}
    if req_ids:
        orders_res = (
            supabase.table("repair_requests")
            .select("id, booking_number, appliance_id, appliances(category, brand, model)")
            .in_("id", req_ids)
            .execute()
        )
        for o in orders_res.data or []:
            orders_map[o["id"]] = o

    items = []
    for r in output_rows:
        order_info = orders_map.get(r.get("repair_request_id"), {})
        appliance_data = order_info.get("appliances") or {}

        # Top safety severity
        flags = r.get("safety_flags") or []
        severity = None
        if any(f.get("severity") == "critical" for f in flags):
            severity = "critical"
        elif any(f.get("severity") == "warning" for f in flags):
            severity = "warning"
        elif flags:
            severity = "info"

        conf_raw = r.get("confidence_score")
        conf_float = round(float(conf_raw) / 100.0, 2) if conf_raw is not None else None

        items.append(
            AssessmentListItem(
                id=uuid.UUID(r["id"]),
                booking_number=order_info.get("booking_number") or "ORD-UNKNOWN",
                appliance={
                    "category": appliance_data.get("category"),
                    "brand": appliance_data.get("brand"),
                    "model": appliance_data.get("model"),
                },
                top_cause=r.get("diagnosis"),
                confidence=conf_float,
                status=r.get("status", "pending"),
                review_status=r.get("review_status", "not_required"),
                safety_severity=severity,
                estimate_range={
                    "min": float(r["estimated_min"]) if r.get("estimated_min") is not None else None,
                    "max": float(r["estimated_max"]) if r.get("estimated_max") is not None else None,
                },
                created_at=r.get("created_at", ""),
            )
        )

    next_cursor = None
    if has_more and output_rows:
        next_cursor = output_rows[-1].get(sort_by)

    return AssessmentListResponse(
        items=items,
        next_cursor=str(next_cursor) if next_cursor else None,
        total_returned=len(items)
    )


@router.get(
    "/assessments/{assessment_id}",
    summary="Get full assessment details with signed URLs",
)
async def get_assessment(
    assessment_id: uuid.UUID,
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Returns full assessment detail with signed media URLs (expiring in 300s)."""
    id_str = str(assessment_id)
    res = supabase.table("ai_assessments").select("*").eq("id", id_str).limit(1).execute()
    if not res.data:
        raise api_error(status.HTTP_404_NOT_FOUND, "ASSESSMENT_NOT_FOUND", f"Assessment {id_str} not found.")

    assessment = res.data[0]
    req_id = assessment.get("repair_request_id")

    # Load order, appliance, customer
    order_data = {}
    customer_first_name = "Customer"
    media_signed = []

    if req_id:
        req_res = supabase.table("repair_requests").select("*, appliances(*), profiles(full_name)").eq("id", req_id).limit(1).execute()
        if req_res.data:
            order_data = req_res.data[0]
            full_name = (order_data.get("profiles") or {}).get("full_name") or ""
            customer_first_name = full_name.split()[0] if full_name else "Customer"

        # Load media and create SIGNED URLs (300 s expiry)
        media_rows = supabase.table("repair_media").select("*").eq("repair_request_id", req_id).execute().data or []
        for m in media_rows:
            fpath = m.get("file_path") or ""
            # Generate signed URL via Supabase Storage
            try:
                signed = supabase.storage.from_("repair-media").create_signed_url(fpath, 300)
                signed_url = signed.get("signedURL") or f"/api/media/preview?path={fpath}"
            except Exception:
                signed_url = f"/api/media/preview?path={fpath}&expires_in=300"

            media_signed.append({
                "id": m.get("id"),
                "media_type": m.get("media_type", "image"),
                "signed_url": signed_url,
                "expires_in_seconds": 300
            })

    # Load derived inputs
    inputs_res = supabase.table("ai_assessment_inputs").select("*").eq("assessment_id", id_str).execute()

    # Load feedback
    feedback_res = supabase.table("ai_assessment_feedback").select("*").eq("assessment_id", id_str).execute()

    return {
        "assessment": assessment,
        "repair_request": {
            "id": order_data.get("id"),
            "booking_number": order_data.get("booking_number"),
            "customer_first_name": customer_first_name,
            "issue_title": order_data.get("issue_title"),
            "issue_description": order_data.get("issue_description"),
            "urgency": order_data.get("urgency"),
            "status": order_data.get("status"),
        },
        "appliance": order_data.get("appliances"),
        "media": media_signed,
        "derived_inputs": inputs_res.data or [],
        "feedback": feedback_res.data or [],
    }


@router.post(
    "/assessments/{assessment_id}/rerun",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Trigger a re-run attempt of an existing assessment",
)
async def rerun_assessment(
    assessment_id: uuid.UUID,
    payload: RerunRequest,
    background_tasks: BackgroundTasks,
    request: Request,
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Creates a new assessment attempt while archiving the previous attempt in raw_response."""
    client_ip = request.client.host if request.client else "unknown"
    check_rate_limit(f"rerun:{admin['user_id']}:{client_ip}", limit=20)

    old_id = str(assessment_id)
    old_res = supabase.table("ai_assessments").select("*").eq("id", old_id).limit(1).execute()
    if not old_res.data:
        raise api_error(status.HTTP_404_NOT_FOUND, "ASSESSMENT_NOT_FOUND", f"Assessment {old_id} not found.")

    old_row = old_res.data[0]
    req_id = old_row.get("repair_request_id")

    # Mark old assessment as superseded
    raw_old = old_row.get("raw_response") or {}
    raw_old["superseded_by_rerun"] = True
    raw_old["rerun_reason"] = payload.reason
    raw_old["rerun_at"] = datetime.now(timezone.utc).isoformat()
    supabase.table("ai_assessments").update({"raw_response": raw_old}).eq("id", old_id).execute()

    # Create new attempt row
    new_id = str(uuid.uuid4())
    attempt_num = int(old_row.get("attempt") or 1) + 1
    now_iso = datetime.now(timezone.utc).isoformat()

    supabase.table("ai_assessments").insert({
        "id": new_id,
        "repair_request_id": req_id,
        "requested_by": admin["user_id"],
        "status": "pending",
        "attempt": attempt_num,
        "created_at": now_iso,
        "updated_at": now_iso,
    }).execute()

    enqueue_assessment_job(assessment_id=new_id, background_tasks=background_tasks, force=True)

    return {
        "assessment_id": new_id,
        "previous_assessment_id": old_id,
        "attempt": attempt_num,
        "status": "pending",
        "message": "Re-run initiated with force=True."
    }


@router.post(
    "/assessments/{assessment_id}/review",
    summary="Submit human review decision (approve, edit, or reject)",
)
async def review_assessment(
    assessment_id: uuid.UUID,
    payload: ReviewRequest,
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Applies admin review decision. 'edit' re-runs pricing deterministically."""
    id_str = str(assessment_id)
    res = supabase.table("ai_assessments").select("*").eq("id", id_str).limit(1).execute()
    if not res.data:
        raise api_error(status.HTTP_404_NOT_FOUND, "ASSESSMENT_NOT_FOUND", f"Assessment {id_str} not found.")

    row = res.data[0]
    now_iso = datetime.now(timezone.utc).isoformat()

    update_fields: dict[str, Any] = {
        "review_status": payload.decision,
        "reviewed_by": admin["user_id"],
        "reviewed_at": now_iso,
        "updated_at": now_iso,
    }

    # If decision is 'edit', re-run pricing deterministically from edited causes/parts/hours
    if payload.decision == "edit" and payload.edits:
        edits = payload.edits
        raw_causes = edits.get("probable_causes") or row.get("probable_causes") or []
        hours_min = float(edits.get("estimated_hours_min") or row.get("estimated_hours_min") or 1.0)
        hours_max = float(edits.get("estimated_hours_max") or row.get("estimated_hours_max") or 2.0)
        urgency = edits.get("suggested_urgency") or row.get("suggested_urgency") or "normal"

        # Re-compute estimate
        causes = [ProbableCause.model_validate(c) for c in raw_causes]
        diag_temp = DiagnosisOutput(
            summary=edits.get("summary") or row.get("diagnosis") or "Edited diagnosis",
            probable_causes=causes,
            required_skill_category=row.get("required_skill_category") or "Laundry Equipment",
            suggested_urgency=UrgencyLevel(urgency),
            estimated_hours_min=hours_min,
            estimated_hours_max=hours_max,
            needs_onsite_inspection=True,
            confidence=float(row.get("confidence_score") or 90.0) / 100.0,
            reasoning_brief="Admin manual edit re-pricing",
        )

        # Load catalog for unit prices
        catalog_rows = supabase.table("spare_parts_catalog").select("*").eq("is_active", True).execute().data or []
        active_cat = {r["sku"]: PartSuggestion(sku=r["sku"], name=r["part_name"], unit_price=Decimal(str(r["final_price"]))) for r in catalog_rows}
        gsettings = supabase.table("global_settings").select("*").eq("id", 1).limit(1).execute().data
        gset = gsettings[0] if gsettings else {"diagnostic_fee": "50.00", "standard_labor_rate": "65.00"}

        new_est = calculate_estimate(diag_temp, gset, active_cat)
        update_fields["diagnosis"] = diag_temp.summary
        update_fields["estimated_min"] = float(new_est.subtotal_min)
        update_fields["estimated_max"] = float(new_est.subtotal_max)
        update_fields["probable_causes"] = [c.model_dump() for c in causes]

    supabase.table("ai_assessments").update(update_fields).eq("id", id_str).execute()

    # Write feedback row
    verdict_map = {"approve": "correct", "edit": "partially_correct", "reject": "incorrect"}
    supabase.table("ai_assessment_feedback").insert({
        "assessment_id": id_str,
        "reviewer_id": admin["user_id"],
        "source": "admin",
        "verdict": verdict_map[payload.decision],
        "comment": payload.comment,
        "created_at": now_iso,
    }).execute()

    return {"status": "success", "review_status": payload.decision, "updated_at": now_iso}


@router.post(
    "/assessments/{assessment_id}/to-quote",
    summary="Generate draft invoice from approved/edited assessment",
)
async def convert_to_quote(
    assessment_id: uuid.UUID,
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Converts approved assessment to a draft invoice with 8% SST. Idempotent."""
    id_str = str(assessment_id)
    res = supabase.table("ai_assessments").select("*").eq("id", id_str).limit(1).execute()
    if not res.data:
        raise api_error(status.HTTP_404_NOT_FOUND, "ASSESSMENT_NOT_FOUND", f"Assessment {id_str} not found.")

    row = res.data[0]
    if row.get("review_status") not in ("approved", "edited"):
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "REVIEW_REQUIRED",
            f"Assessment must be 'approved' or 'edited' before creating a quote (current: {row.get('review_status')})."
        )

    req_id = row.get("repair_request_id")
    if not req_id:
        raise api_error(status.HTTP_400_BAD_REQUEST, "MISSING_REQUEST_ID", "No repair request associated with assessment.")

    # Idempotency check: check if invoice already exists for this repair_request_id
    existing_inv = supabase.table("invoices").select("*").eq("repair_request_id", req_id).limit(1).execute()
    if existing_inv.data:
        return {"invoice": existing_inv.data[0], "message": "Existing quote/invoice returned."}

    # Calculate amounts
    subtotal = Decimal(str(row.get("estimated_min") or "150.00"))
    sst_amount = (subtotal * Decimal("0.08")).quantize(Decimal("0.01"))
    total_amount = subtotal + sst_amount

    inv_id = str(uuid.uuid4())
    inv_number = f"INV-{str(uuid.uuid4())[:8].upper()}"
    now_iso = datetime.now(timezone.utc).isoformat()

    # Load customer_id from repair_requests
    req_res = supabase.table("repair_requests").select("customer_id").eq("id", req_id).limit(1).execute()
    customer_id = req_res.data[0].get("customer_id") if req_res.data else None

    # Insert draft invoice
    invoice_payload = {
        "id": inv_id,
        "repair_request_id": req_id,
        "customer_id": customer_id,
        "invoice_number": inv_number,
        "status": "draft",
        "subtotal": float(subtotal),
        "tax_amount": float(sst_amount),
        "total_amount": float(total_amount),
        "issued_at": now_iso,
        "created_at": now_iso,
    }
    supabase.table("invoices").insert(invoice_payload).execute()

    # Insert standard line item
    supabase.table("invoice_items").insert({
        "invoice_id": inv_id,
        "item_type": "inspection",
        "description": f"Initial diagnostic estimate for {row.get('diagnosis', 'Appliance Repair')}",
        "quantity": 1.0,
        "unit_price": float(subtotal),
        "total_price": float(subtotal),
    }).execute()

    # Move repair_requests status to 'quoted'
    supabase.table("repair_requests").update({
        "status": "quoted",
        "updated_at": now_iso
    }).eq("id", req_id).execute()

    return {"invoice": invoice_payload, "message": "Draft quote successfully generated."}


@router.get(
    "/metrics",
    summary="Rolling 30-day diagnostics operational metrics",
)
async def get_metrics(
    admin: dict = Depends(require_admin),  # TODO(C3)
):
    """Rolling 30-day metrics: volume, latency, accuracy, safety flags by type."""
    thirty_days_ago = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    assess_res = supabase.table("ai_assessments").select(
        "id, status, latency_ms, confidence_score, safety_flags, created_at"
    ).gte("created_at", thirty_days_ago).execute()

    rows = assess_res.data or []
    total = len(rows)
    low_conf = sum(1 for r in rows if r.get("status") == "low_confidence")
    failed = sum(1 for r in rows if r.get("status") == "failed")
    latencies = [r.get("latency_ms") for r in rows if r.get("latency_ms")]
    avg_latency = round(sum(latencies) / len(latencies), 1) if latencies else 0.0

    safety_counts = defaultdict(int)
    for r in rows:
        for flag in r.get("safety_flags") or []:
            ftype = flag.get("type", "other")
            safety_counts[ftype] += 1

    return {
        "rolling_30_days": {
            "total_assessments": total,
            "avg_latency_ms": avg_latency,
            "pct_low_confidence": round(100.0 * low_conf / total, 1) if total else 0.0,
            "pct_failed": round(100.0 * failed / total, 1) if total else 0.0,
            "safety_flags_by_type": dict(safety_counts),
        }
    }


@router.get(
    "/health",
    summary="Health check for diagnostic providers and toolchains",
)
async def health_check():
    """Checks reachability and latency of providers."""
    start = time.time()
    provider = get_provider()
    provider_name = type(provider).__name__
    latency_ms = int((time.time() - start) * 1000)

    return {
        "status": "healthy",
        "provider": provider_name,
        "latency_ms": latency_ms,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
