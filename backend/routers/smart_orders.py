import uuid
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from core.database import supabase
from core.security import AuthenticatedUser, current_user, require_mfa_write, require_role
from models.orders import OrderCreate, OrderUpdate

def _map_urgency(val: Optional[str]) -> str:
    if not val:
        return "normal"
    v = str(val).lower()
    if v in ("high", "urgent"):
        return "urgent"
    if v in ("emergency", "critical"):
        return "emergency"
    return "normal"

def _map_status(val: Optional[str]) -> str:
    if not val:
        return "pending"
    v = str(val).lower()
    mapping = {
        "dispatched": "scheduled",
        "in_transit": "on_the_way",
        "on_job": "in_progress",
        "pending": "pending",
        "in_progress": "in_progress",
        "completed": "completed",
        "cancelled": "cancelled",
        "offered": "offered",
        "arrived": "arrived",
        "diagnosing": "diagnosing",
        "quoted": "quoted",
        "closed": "closed",
        "scheduled": "scheduled",
        "awaiting_assignment": "awaiting_assignment",
        "on_the_way": "on_the_way",
    }
    return mapping.get(v, "pending")


router = APIRouter(
    prefix="/api/admin/orders",
    tags=["Orders"],
    dependencies=[Depends(require_role("super_admin", "admin", "executive", "technician"))],
)

def _order_filter(query, identifier):
    clean = identifier.removeprefix("#")
    try:
        return query.eq("id", str(uuid.UUID(clean)))
    except ValueError:
        return query.eq("booking_number", "CH-" + clean[4:] if clean.startswith("ORD-") else clean)


def _get_order_id(identifier):
    rows = _order_filter(supabase.table("repair_requests").select("id"), identifier).limit(1).execute().data
    if not rows:
        raise HTTPException(404, "Order not found")
    return rows[0]["id"]


@router.get("")
async def list_orders(user: AuthenticatedUser = Depends(current_user)):
    query = supabase.table("repair_requests").select(
        "id, booking_number, customer_id, issue_title, issue_description, urgency, status, created_at, "
        "appliances(brand,model,category), profiles(full_name), addresses(city), "
        "dashboard_order_details(details), job_assignments(technician_id,assignment_status), "
        "repair_quotations(id,customer_id,version,description,total_myr,status,decision_reason,created_at,decided_at,started_at)"
    )
    if not user.has_role("super_admin", "admin", "executive"):
        assigned = supabase.table("job_assignments").select("repair_request_id").eq("technician_id", user.id).in_(
            "assignment_status", ["offered", "accepted"]
        ).execute().data or []
        if not assigned:
            return []
        query = query.in_("id", [a["repair_request_id"] for a in assigned])
    rows = query.order("created_at", desc=True).limit(100).execute().data or []
    assignments = {}
    for r in rows:
        for a in r.get("job_assignments") or []:
            if a["assignment_status"] in ("offered", "accepted"):
                assignments[r["id"]] = a["technician_id"]
    techs = {}
    if assignments:
        listing = supabase.table("technician_profiles").select("user_id,full_name,employee_code,zone").in_(
            "user_id", list(set(assignments.values()))
        ).execute().data or []
        techs = {tech["user_id"]: tech for tech in listing}

    out = []
    for row in rows:
        details = (row.get("dashboard_order_details") or {}).get("details") or {}
        appliance = row.get("appliances") or {}
        technician = techs.get(assignments.get(row["id"])) or {}
        code = row.get("booking_number") or row["id"]
        urgency = (row.get("urgency") or "normal").upper()
        status = (row.get("status") or "pending").upper()
        # Keep dashboard labels such as LOW/DISPATCHED while the database state still matches.
        if _map_urgency(details.get("urgency")) == urgency.lower():
            urgency = details.get("urgency") or urgency
        if _map_status(details.get("status")) == status.lower():
            status = details.get("status") or status
        out.append({
            **details,
            "id": "ORD-" + code[3:] if code.startswith("CH-") else code,
            "raw_id": row["id"],
            "customer_id": row.get("customer_id"),
            "quotations": sorted(
                (q for q in row.get("repair_quotations") or []
                 if row.get("customer_id") and q.get("customer_id") == row["customer_id"]),
                key=lambda q: q.get("version") or 0, reverse=True,
            ),
            "customer": details.get("customer") or (row.get("profiles") or {}).get("full_name") or "",
            "appliance": details.get("appliance") or " ".join(filter(None, (
                appliance.get("brand"), appliance.get("model") or appliance.get("category")
            ))) or row.get("issue_title"),
            "issue": row.get("issue_description") or row.get("issue_title"),
            "location": details.get("location") or (row.get("addresses") or {}).get("city") or "",
            "urgency": urgency.upper(), "status": status.upper(),
            "assignedTech": technician.get("employee_code") or "",
            "matchedTech": technician.get("full_name") or details.get("matchedTech") or "",
            "matchedTechCode": technician.get("employee_code") or details.get("matchedTechCode") or "",
            "matchedTechZone": technician.get("zone") or details.get("matchedTechZone") or "",
            "time": (row.get("created_at") or "")[:16].replace("T", " "),
        })
    return out


def _save_order(payload, order_id=None):
    create = isinstance(payload, OrderCreate)
    fields = payload.model_dump(mode="json", by_alias=True, exclude_unset=True)
    core = {key: fields.pop(key) for key in ("customer_id", "appliance_id", "service_address_id") if key in fields}
    if create:
        booking = fields.pop("booking_number", None) or f"CH-{uuid.uuid4().hex[:12].upper()}"
        core["booking_number"] = "CH-" + booking[4:] if booking.startswith("ORD-") else booking
        if not core.get("customer_id") and not (payload.customer or "").strip():
            raise HTTPException(422, "Enter a guest name or select a customer")
    if create or "issue" in fields:
        issue = fields.pop("issue", payload.issue)
        core["issue_description"] = issue or "Repair Service"
        core["issue_title"] = core["issue_description"]
    if create or "urgency" in fields:
        core["urgency"] = _map_urgency(payload.urgency)
    if create or "status" in fields:
        core["status"] = _map_status(payload.status)
    try:
        result = supabase.rpc("save_dashboard_order", {
            "p_id": order_id, "p_core": core, "p_details": fields
        }).execute().data
    except Exception as exc:
        code = getattr(exc, "code", "")
        if code == "23505":
            raise HTTPException(409, "This booking number is already in use") from exc
        if code in ("23503", "23514", "22023", "P0002"):
            raise HTTPException(422, "Check the selected customer, technician and booking details") from exc
        raise
    if not result or not result.get("id"):
        raise HTTPException(502, "The database did not confirm the saved order")
    return result


@router.post("", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def create_order(payload: OrderCreate):
    return {"message": "Order created successfully", "data": _save_order(payload)}


@router.patch("/{order_id}", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def update_order(order_id: str, payload: OrderUpdate):
    saved = _save_order(payload, _get_order_id(order_id))
    return {"message": f"Order {order_id} updated", "data": [saved]}


@router.delete("/{order_id}", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def delete_order(order_id: str):
    rows = _order_filter(supabase.table("repair_requests").delete(), order_id).execute().data
    if not rows:
        raise HTTPException(404, "Order not found")
    return {"message": f"Order {order_id} deleted", "data": rows}


@router.get("/diagnostics", deprecated=True, summary="[DEPRECATED] Legacy diagnostics list adapter")
async def list_diagnostics():
    """Deprecated legacy endpoint. Use /api/admin/diagnostics instead."""
    try:
        rows = supabase.table("ai_assessments").select("*").order("created_at", desc=True).limit(50).execute().data or []
    except Exception:
        rows = []

    out = []
    for d in rows:
        conf_raw = d.get("confidence_score")
        if conf_raw is not None:
            conf = float(conf_raw)
            confidence_pct = round(conf * 100) if conf <= 1 else round(conf)
        else:
            confidence_pct = None

        rec_part = d.get("recommended_part_sku")
        if not rec_part and isinstance(d.get("raw_response"), dict):
            rec_part = d.get("raw_response", {}).get("recommended_sku")

        cost_raw = d.get("estimated_cost") or d.get("estimated_min")

        out.append({
            "id": f"DIAG-{str(d.get('id', ''))[:4].upper()}",
            "raw_id": d.get("id"),
            "appliance": d.get("appliance_model") or "Home Appliance",
            "symptoms": d.get("reported_symptoms") or d.get("diagnosis") or "Diagnostics assessment",
            "predictedFault": d.get("predicted_fault") or d.get("diagnosis") or "Component Fault",
            "recommendedPart": rec_part,
            "confidence": confidence_pct,
            "estCost": float(cost_raw) if cost_raw is not None else None,
            "time": (d.get("created_at") or "")[:16].replace("T", " "),
        })
    return out
