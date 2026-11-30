"""Repairs and Customer Service API Router.

Serves the mobile & web application (Clients & Technicians) and connects
repair orders directly to the Superadmin Dashboard.
"""

import io
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from PIL import Image
from postgrest import SyncPostgrestClient
from pydantic import BaseModel, Field

from core.database import KEY, URL, supabase
from core.mobile_workflow import active_mobile_user, active_technician, apply_action, execute, first
from core.security import AuthenticatedUser

router = APIRouter(prefix="/repairs", tags=["Repairs Service"])
items_router = APIRouter(tags=["Mobile records"])


@items_router.delete("/notifications/{item_id}")
def delete_notification(item_id: UUID, user: AuthenticatedUser = Depends(active_mobile_user)):
    row = first(supabase.table("notifications").delete().eq("id", str(item_id)).eq("user_id", user.id))
    return {"id": row["id"], "unread": row["read_at"] is None}


@items_router.delete("/appliances/{item_id}")
def delete_appliance(item_id: UUID, user: AuthenticatedUser = Depends(active_mobile_user)):
    # Foreign keys restrict deletion when repair, warranty, or document records reference it.
    row = first(supabase.table("appliances").delete().eq("id", str(item_id)).eq("owner_id", user.id))
    return {"id": row["id"], "unread": False}


ADDRESS_FIELDS = "recipient_name,phone,address_line_1,address_line_2,city,state,postcode,country"
REPAIR_FIELDS = "id,booking_number,customer_id,issue_title,issue_description,status,created_at,scheduled_start_at,scheduled_end_at,cancelled_at,cancellation_reason"
CANCELLABLE = {"pending", "awaiting_assignment", "offered", "scheduled"}


class RepairSubmission(BaseModel):
    request_id: UUID
    appliance_id: UUID
    address_id: UUID
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=5000)
    contact_name: str = Field(min_length=1, max_length=120)
    contact_phone: str = Field(min_length=7, max_length=20)


class CancelRepairRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class QuotationSubmission(BaseModel):
    request_id: UUID
    assignment_id: UUID
    description: str = Field(min_length=10, max_length=2000)
    total_myr: Decimal = Field(gt=0, le=1000000, decimal_places=2)
    checking_finished: Literal[True]


class QuotationDecision(BaseModel):
    action: Literal["accept", "reject"]
    reason: str = Field(default="", max_length=500)


def owned_repair(repair_id, user, fields=REPAIR_FIELDS):
    return first(supabase.table("repair_requests").select(fields)
                 .eq("id", str(repair_id)).eq("customer_id", user.id).limit(1))


def current_assignment(repair_id, technician_id=None):
    query = supabase.table("job_assignments").select("id,technician_id,assignment_status").eq("repair_request_id", str(repair_id))
    if technician_id is not None:
        query = query.eq("technician_id", technician_id)
    return first(query.in_("assignment_status", ["offered", "accepted"]).order("created_at", desc=True).limit(1), required=False)


def invoice_summary(repair_id, user):
    invoice = first(supabase.table("invoices").select("id,invoice_number,total_amount,currency,status")
                    .eq("repair_request_id", str(repair_id)).eq("customer_id", user.id)
                    .in_("status", ["issued", "payment_pending", "paid", "refunded"])
                    .order("created_at", desc=True).limit(1), required=False)
    if not invoice:
        return {"state": "unavailable", "amount": None, "currency": None, "invoice_reference": None, "available": False}
    state = {"paid": "successful", "refunded": "refunded"}.get(invoice["status"], "pending")
    if state == "pending":
        payment = first(supabase.table("payments").select("status,webhook_verified").eq("invoice_id", invoice["id"])
                        .eq("customer_id", user.id).order("created_at", desc=True).limit(1), required=False)
        if payment:
            state = payment["status"]
            if state in ("successful", "refunded") and not payment["webhook_verified"]:
                state = "verification_pending"
    return {"state": state, "amount": str(invoice["total_amount"]), "currency": invoice["currency"],
            "invoice_reference": invoice["invoice_number"], "available": True}


@router.post("", status_code=status.HTTP_201_CREATED)
def submit_repair(
    payload: RepairSubmission,
    authorization: str = Header(default=""),
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Submits a new repair request from the mobile/client app."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "A signed-in mobile session is required.")
    # Keep the caller's RLS and auth.uid() for the entire address snapshot transaction.
    with SyncPostgrestClient(f"{URL}/rest/v1", headers={"apikey": KEY, "Authorization": authorization}, timeout=12) as db:
        result = execute(db.rpc("submit_mobile_repair_from_address", {
            "p_request_id": str(payload.request_id), "p_appliance_id": str(payload.appliance_id),
            "p_address_id": str(payload.address_id), "p_title": payload.title, "p_description": payload.description,
            "p_contact_name": payload.contact_name, "p_contact_phone": payload.contact_phone,
        }))
    if result != str(payload.request_id):
        raise HTTPException(503, "Submission could not be confirmed.")
    return owned_repair(payload.request_id, user, "id,booking_number")


@router.get("/{repair_id}")
def get_repair_details(
    repair_id: UUID,
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Fetches comprehensive repair details for client / technician."""
    fields = f"{REPAIR_FIELDS},appliances(brand,category,model),addresses({ADDRESS_FIELDS})"
    row = owned_repair(repair_id, user, fields)
    appliance = row.pop("appliances", None)
    address = row.pop("addresses", None)
    row.pop("customer_id", None)
    assignment = current_assignment(repair_id)
    scheduled = row.get("scheduled_start_at")
    eligible = row["status"] in CANCELLABLE and (not scheduled or datetime.fromisoformat(
        scheduled.replace("Z", "+00:00")) > datetime.now(timezone.utc) + timedelta(hours=2))
    return {
        "repair": row, "appliance": appliance, "address": address, "payment": invoice_summary(repair_id, user),
        "assignment": {"state": assignment["assignment_status"] if assignment else "unassigned"},
        "cancellation": {"eligible": eligible, "enabled": True, "reason": "Cancellation is available before travel starts and until two hours before a scheduled visit."},
    }


@router.post("/{repair_id}/cancel")
def cancel_repair(
    repair_id: UUID,
    payload: CancelRepairRequest,
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Cancels a repair request with user-specified reason."""
    return apply_action(supabase, user, repair_id, "cancel", reason=payload.reason)


@router.get("/{repair_id}/technician-photo")
def get_technician_photo(
    repair_id: UUID,
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Returns technician avatar image in JPEG format."""
    repair = owned_repair(repair_id, user, "id,status")
    assignment = current_assignment(repair_id)
    if repair["status"] in ("cancelled", "closed") or not assignment or assignment["assignment_status"] != "accepted":
        raise HTTPException(404, "No technician photo.")
    tech_id = assignment["technician_id"]
    profile = first(supabase.table("technician_profiles").select("avatar_path").eq("user_id", tech_id).limit(1))
    path = profile.get("avatar_path") or ""
    if not path.startswith(f"{tech_id}/") or len(path.split("/")) != 2 or ".." in path:
        raise HTTPException(404, "No technician photo.")
    try:
        data = supabase.storage.from_("profile-avatars").download(path)
        if not data or len(data) > 5242880:
            raise ValueError("Invalid photo size")
        with Image.open(io.BytesIO(data)) as photo:
            if photo.width * photo.height > 20000000:
                raise ValueError("Invalid photo dimensions")
            photo.thumbnail((512, 512))
            output = io.BytesIO()
            photo.convert("RGB").save(output, format="JPEG")
    except Exception as exc:
        raise HTTPException(404, "Technician photo unavailable.") from exc
    return Response(content=output.getvalue(), media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.get("/{repair_id}/quotation")
def get_quotation_state(
    repair_id: UUID,
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Fetches the formal quotation state for client review or technician submission."""
    own = first(supabase.table("repair_requests").select(REPAIR_FIELDS).eq("id", str(repair_id))
                .eq("customer_id", user.id).limit(1), required=False)
    assignment = current_assignment(repair_id, None if own else user.id)
    is_tech = bool(not own and "technician" in user.roles and assignment and assignment["assignment_status"] == "accepted")
    if not own and not is_tech:
        raise HTTPException(404, "Repair unavailable.")
    row = own or first(supabase.table("repair_requests").select(REPAIR_FIELDS).eq("id", str(repair_id)).limit(1))
    quote = None
    if assignment and row["customer_id"]:
        quote = first(supabase.table("repair_quotations").select("id,version,description,total_myr,status,decision_reason,started_at")
                      .eq("repair_request_id", str(repair_id)).eq("customer_id", row["customer_id"])
                      .eq("assignment_id", assignment["id"]).order("version", desc=True).limit(1), required=False)
    if quote:
        quote.update(scheduled_start_at=row["scheduled_start_at"], scheduled_end_at=row["scheduled_end_at"])
    can_submit = bool(is_tech and row["customer_id"] and row["status"] == "diagnosing" and (not quote or quote["status"] == "rejected"))
    return {
        "enabled": bool(row["customer_id"]), "repair_status": row["status"], "quotation": quote,
        "assignment_id": assignment["id"] if assignment else None, "submission_id": str(uuid4()) if can_submit else None,
        "can_submit": can_submit, "can_decide": bool(own and row["status"] == "quoted" and quote and quote["status"] == "pending"),
        "can_start": bool(is_tech and row["status"] in ("quoted", "scheduled") and quote and quote["status"] == "accepted" and not quote["started_at"]),
    }


@router.post("/{repair_id}/quotation")
def submit_quotation(
    repair_id: UUID,
    payload: QuotationSubmission,
    user: AuthenticatedUser = Depends(active_technician),
):
    """Technician submits a formal quotation for client approval."""
    return apply_action(supabase, user, repair_id, "submit_quote", assignment_id=str(payload.assignment_id),
                        quote_id=str(payload.request_id), description=payload.description, total_myr=str(payload.total_myr))


@router.post("/{repair_id}/quotation/{quote_id}/decision")
def decide_quotation(
    repair_id: UUID,
    quote_id: UUID,
    payload: QuotationDecision,
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Client accepts or rejects a formal quotation."""
    return apply_action(supabase, user, repair_id, f"{payload.action}_quote", quote_id=str(quote_id), reason=payload.reason)


@router.post("/{repair_id}/quotation/{quote_id}/start")
def start_approved_repair(
    repair_id: UUID,
    quote_id: UUID,
    user: AuthenticatedUser = Depends(active_technician),
):
    """Technician marks approved repair as officially started."""
    assignment = current_assignment(repair_id, user.id)
    if not assignment:
        raise HTTPException(404, "Assignment unavailable.")
    return apply_action(supabase, user, repair_id, "start_quote", assignment_id=assignment["id"], quote_id=str(quote_id))
