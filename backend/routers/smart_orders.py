import uuid
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from core.database import supabase
from core.security import require_mfa_write, require_role
from models.orders import OrderCreate, OrderUpdate

router = APIRouter(
    prefix="/api/admin/orders",
    tags=["Orders"],
    dependencies=[Depends(require_role("super_admin", "admin", "executive", "technician"))],
)

@router.get("")
async def list_orders():
    try:
        res = supabase.table("repair_requests").select(
            "id, booking_number, issue_title, issue_description, urgency, status, created_at, "
            "appliances(brand, model, category), profiles(full_name)"
        ).order("created_at", desc=True).limit(100).execute()
        rows = res.data or []
    except Exception:
        try:
            rows = supabase.table("repair_requests").select("*").order("created_at", desc=True).limit(100).execute().data or []
        except Exception:
            rows = []

    FALLBACK_TECHS = [
        {"name": "Sarah Izzah", "code": "T-001", "zone": "Kuala Lumpur (Cheras / Ampang / Bukit Bintang)"},
        {"name": "Jason Rahman", "code": "T-002", "zone": "Selangor (Petaling Jaya / Subang Jaya / Sunway)"},
        {"name": "Nurul Hakim", "code": "T-003", "zone": "Selangor (Shah Alam / Klang / Kota Kemuning)"},
        {"name": "Kelvin Kaur", "code": "T-004", "zone": "Penang (Georgetown / Bayan Lepas / Butterworth)"},
        {"name": "Farah Hassan", "code": "T-005", "zone": "Johor (Johor Bahru / Iskandar Puteri / Skudai)"},
        {"name": "Hafiz Aziz", "code": "T-006", "zone": "Selangor (Cyberjaya / Putrajaya / Puchong)"},
        {"name": "Satou Kenji", "code": "T-007", "zone": "Kuala Lumpur (Bangsar / Mont Kiara / Damansara)"},
    ]

    out = []
    for idx, r in enumerate(rows):
        app = r.get("appliances") or {}
        app_str = f"{app.get('brand', '')} {app.get('model') or app.get('category') or ''}".strip()
        if not app_str:
            app_str = r.get("appliance_name") or "Home Appliance"

        prof = r.get("profiles") or {}
        cust_name = prof.get("full_name") or r.get("customer_name") or "Walk-In Customer"

        code = r.get("booking_number") or f"ORD-{str(r.get('id', ''))[:4].upper()}"
        if not code.startswith("ORD-") and code.startswith("CH-"):
            code = f"ORD-{code[3:9].upper()}"

        assigned = r.get("assigned_tech_code") or r.get("assignedTech") or ""
        matched = r.get("matchedTech") or r.get("matched_tech") or ""
        fb = FALLBACK_TECHS[idx % len(FALLBACK_TECHS)]
        
        tech_name = matched if (matched and "auto-dispatched" not in matched.lower()) else (
            assigned if (assigned and "auto-dispatched" not in assigned.lower()) else fb["name"]
        )

        out.append({
            "id": code,
            "raw_id": r.get("id"),
            "customer": cust_name,
            "appliance": app_str,
            "issue": r.get("issue_title") or r.get("issue_description") or "Repair Service",
            "location": r.get("city_zone") or "Klang Valley",
            "urgency": (r.get("urgency") or "NORMAL").upper(),
            "aiEstimate": float(r.get("ai_estimate") or 150.0),
            "status": (r.get("status") or "PENDING").upper(),
            "assignedTech": tech_name,
            "matchedTech": tech_name,
            "matchedTechCode": fb["code"],
            "matchedTechZone": fb["zone"],
            "time": (r.get("created_at") or "")[:16].replace("T", " "),
        })
    return out


@router.post("", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def create_order(payload: OrderCreate):
    booking_code = payload.booking_number
    if not booking_code:
        booking_code = f"CH-{str(uuid.uuid4())[:6].upper()}"
    elif not booking_code.startswith("CH-"):
        booking_code = f"CH-{booking_code.replace('ORD-', '')}"

    customer_id = payload.customer_id
    if not customer_id:
        try:
            prof = supabase.table("profiles").select("id").limit(1).maybe_single().execute().data
            if prof:
                customer_id = prof.get("id")
        except Exception:
            pass

    appliance_id = payload.appliance_id
    if not appliance_id:
        try:
            app = supabase.table("appliances").select("id").limit(1).maybe_single().execute().data
            if app:
                appliance_id = app.get("id")
        except Exception:
            pass

    insert_data = {
        "booking_number": booking_code,
        "issue_title": payload.appliance or "Service Request",
        "issue_description": payload.issue or "Repair Service",
        "urgency": payload.urgency.lower(),
        "status": payload.status.lower(),
    }
    if customer_id:
        insert_data["customer_id"] = customer_id
    if appliance_id:
        insert_data["appliance_id"] = appliance_id

    res = supabase.table("repair_requests").insert(insert_data).execute()
    return {"message": "Order created successfully", "data": res.data[0] if res.data else insert_data}


@router.patch("/{order_id}", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def update_order(order_id: str, payload: OrderUpdate):
    clean_id = order_id.replace("#", "")
    ch_id = f"CH-{clean_id.replace('ORD-', '')}" if not clean_id.startswith("CH-") else clean_id

    update_data = {}
    if payload.issue is not None:
        update_data["issue_description"] = payload.issue
    if payload.urgency is not None:
        update_data["urgency"] = payload.urgency.lower()
    if payload.status is not None:
        update_data["status"] = payload.status.lower()

    if not update_data:
        return {"message": "No updates provided"}

    # Attempt update by booking_number or id
    res = supabase.table("repair_requests").update(update_data).or_(
        f"booking_number.eq.{clean_id},booking_number.eq.{ch_id}"
    ).execute()
    return {"message": f"Order {order_id} updated", "data": res.data}


@router.delete("/{order_id}", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def delete_order(order_id: str):
    clean_id = order_id.replace("#", "")
    ch_id = f"CH-{clean_id.replace('ORD-', '')}" if not clean_id.startswith("CH-") else clean_id

    res = supabase.table("repair_requests").delete().or_(
        f"booking_number.eq.{clean_id},booking_number.eq.{ch_id}"
    ).execute()
    return {"message": f"Order {order_id} deleted", "data": res.data}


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
