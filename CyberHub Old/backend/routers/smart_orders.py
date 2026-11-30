from fastapi import APIRouter
from core.database import supabase

router = APIRouter(prefix="/api/admin/orders", tags=["Orders"])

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

    out = []
    for r in rows:
        app = r.get("appliances") or {}
        app_str = f"{app.get('brand', '')} {app.get('model') or app.get('category') or ''}".strip()
        if not app_str:
            app_str = r.get("appliance_name") or "Home Appliance"

        prof = r.get("profiles") or {}
        cust_name = prof.get("full_name") or r.get("customer_name") or "Walk-In Customer"

        code = r.get("booking_number") or f"ORD-{str(r.get('id', ''))[:4].upper()}"
        if not code.startswith("ORD-") and code.startswith("CH-"):
            code = f"ORD-{code[3:9].upper()}"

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
            "assignedTech": r.get("assigned_tech_code") or "Auto-Dispatched",
            "time": (r.get("created_at") or "")[:16].replace("T", " "),
        })
    return out


@router.get("/diagnostics")
async def list_diagnostics():
    try:
        rows = supabase.table("ai_assessments").select("*").order("created_at", desc=True).limit(50).execute().data or []
    except Exception:
        rows = []

    out = []
    for d in rows:
        conf = float(d.get("confidence_score") or 0.9)
        confidence_pct = round(conf * 100) if conf <= 1 else round(conf)
        rec_part = d.get("recommended_part_sku")
        if not rec_part and isinstance(d.get("raw_response"), dict):
            rec_part = d.get("raw_response", {}).get("recommended_sku")

        out.append({
            "id": f"DIAG-{str(d.get('id', ''))[:4].upper()}",
            "raw_id": d.get("id"),
            "appliance": d.get("appliance_model") or "Home Appliance",
            "symptoms": d.get("reported_symptoms") or d.get("diagnosis") or "Diagnostics assessment",
            "predictedFault": d.get("predicted_fault") or d.get("diagnosis") or "Component Fault",
            "recommendedPart": rec_part or "PRT-045",
            "confidence": confidence_pct,
            "estCost": float(d.get("estimated_cost") or d.get("estimated_min") or 150),
            "time": (d.get("created_at") or "")[:16].replace("T", " "),
        })
    return out
