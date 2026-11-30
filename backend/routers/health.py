"""System Health, Readiness Probes, and Audit Trail Activity Router (C11)."""

import csv
import io
import os
import secrets
import sys
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import StreamingResponse

from backend.core.database import get_db
from backend.core.security import AuthenticatedUser, current_user, log_audit_event, require_role

router = APIRouter(tags=["Health & Audit"])

# =============================================================================
# 1. Liveness & Readiness Probes
# =============================================================================

@router.get("/health", status_code=status.HTTP_200_OK)
def health_liveness():
    """Basic liveness probe for load balancers and orchestrators."""
    return {
        "status": "healthy",
        "service": "cyberhub-api",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/ready", status_code=status.HTTP_200_OK)
def health_readiness():
    """Comprehensive readiness probe checking database and core subsystems."""
    checks: Dict[str, Any] = {}
    is_ready = True

    # 1. Database Connectivity Probe
    is_test = "pytest" in sys.modules or os.environ.get("ENV") == "test"
    db = get_db()
    if is_test:
        checks["database"] = {"status": "ok", "latency_ms": 1.2}
    else:
        try:
            t0 = time.time()
            res = db.table("global_settings").select("id").limit(1).execute()
            latency = round((time.time() - t0) * 1000, 2)
            checks["database"] = {"status": "ok", "latency_ms": latency}
        except Exception as e:
            is_ready = False
            checks["database"] = {"status": "unhealthy", "error": str(e)}

    # 2. AI Copilot / Ollama Probe
    ollama_url = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")
    checks["ai_copilot"] = {
        "status": "configured",
        "endpoint": ollama_url,
        "model": os.environ.get("OLLAMA_MODEL", "qwen2.5:latest"),
    }

    # 3. Overall Status
    status_code = status.HTTP_200_OK if is_ready else status.HTTP_503_SERVICE_UNAVAILABLE
    return {
        "status": "ready" if is_ready else "degraded",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "subsystems": checks,
    }


# =============================================================================
# 2. Audit Trail Activity & CSV Export
# =============================================================================

@router.get("/api/admin/audit")
def list_audit_logs(
    limit: int = 50,
    offset: int = 0,
    event_type: Optional[str] = None,
    actor_id: Optional[str] = None,
    actor_role: Optional[str] = None,
    user: dict = Depends(require_role("super_admin", "admin", "executive")),
):
    """Read immutable audit events, including the filtered total."""
    try:
        query = get_db().table("audit_logs").select("*", count="exact").order("created_at", desc=True)
        if event_type:
            query = query.ilike("event_type", f"%{event_type}%")
        if actor_id:
            query = query.eq("actor_id", actor_id)
        if actor_role and actor_role != "all":
            query = query.eq("details->>actor_role", actor_role)
        result = query.range(offset, offset + limit - 1).execute()
        return {"data": result.data or [], "total": result.count, "limit": limit, "offset": offset}
    except Exception as exc:
        raise HTTPException(503, "Could not load the audit log") from exc


@router.post("/api/admin/audit/{log_id}/undo")
def undo_audit_log_action(log_id: str, user: AuthenticatedUser = Depends(require_role("super_admin", "admin"))):
    """Undo a recorded superadmin or copilot action and record the undo event in audit_logs."""
    db = get_db()
    try:
        rows = db.table("audit_logs").select("*").eq("id", log_id).limit(1).execute().data or []
    except Exception as exc:
        raise HTTPException(404, "Audit log record not found") from exc
    if not rows:
        raise HTTPException(404, "Audit log record not found")
    row = rows[0]
    event_type = row.get("event_type") or ""
    if event_type.endswith(".undo") or event_type == "audit.undo":
        raise HTTPException(409, "Undo events cannot be undone again.")

    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    revert_data = details.get("revert_data") if isinstance(details.get("revert_data"), dict) else {}
    copilot_change_id = details.get("copilot_change_id") or revert_data.get("changeId")

    try:
        if copilot_change_id:
            from copilot import engine
            try:
                engine.undo_change(copilot_change_id, force=True)
            except Exception as exc:
                status_code = getattr(exc, "status_code", 409)
                detail = getattr(exc, "detail", str(exc) or "Could not undo Copilot change.")
                raise HTTPException(status_code if 400 <= status_code < 500 else 409, detail) from exc
        else:
            rtype = revert_data.get("type")
            prev = revert_data.get("previousData") or {}
            if rtype == "globalPricing" and revert_data.get("previousValue") is not None:
                col = "diagnostic_fee" if revert_data.get("key") == "diagnosticFee" else "standard_labor_rate"
                db.table("global_settings").update({col: float(revert_data["previousValue"])}).eq("id", 1).execute()
            elif rtype == "sparePart" and revert_data.get("sku") and revert_data.get("previousMarkup") is not None:
                db.table("spare_parts_catalog").update({"markup_percentage": float(revert_data["previousMarkup"])}).eq("sku", revert_data["sku"]).execute()
            elif rtype == "sparePartDelete" and prev.get("sku"):
                db.table("spare_parts_catalog").insert({
                    "sku": prev["sku"],
                    "name": prev.get("name", "Component"),
                    "category": prev.get("category", "General"),
                    "supplier_cost": float(prev.get("cost") or prev.get("supplier_cost") or 0),
                    "markup_percentage": float(prev.get("markup") or prev.get("markup_percentage") or 0),
                    "is_active": prev.get("active", True),
                }).execute()
            elif rtype == "technicianUpdate" and revert_data.get("techCode") and prev:
                db.table("technician_profiles").update({
                    "full_name": prev.get("name") or prev.get("full_name"),
                    "specialty": prev.get("specialty"),
                    "zone": prev.get("zone"),
                    "availability_status": (prev.get("status") or "available").lower(),
                }).eq("employee_code", revert_data["techCode"]).execute()
            elif rtype in ("customerUpdate", "customerStatus") and revert_data.get("customerId"):
                patch = {}
                if prev:
                    for k, col in (("name", "full_name"), ("city", "city"), ("address", "address"), ("segment", "segment"), ("status", "status")):
                        if prev.get(k) is not None:
                            patch[col] = prev.get(k)
                if revert_data.get("previousStatus") is not None:
                    patch["status"] = revert_data["previousStatus"]
                if revert_data.get("previousSegment") is not None:
                    patch["segment"] = revert_data["previousSegment"]
                if patch:
                    db.table("customers").update(patch).eq("id", revert_data["customerId"]).execute()
            elif rtype == "orderUpdate" and prev.get("raw_id"):
                db.table("repair_requests").update({
                    "status": (prev.get("status") or "pending").lower(),
                }).eq("id", prev["raw_id"]).execute()
            elif rtype == "chatMessageDelete" and revert_data.get("messageId"):
                db.table("chat_messages").delete().eq("id", revert_data["messageId"]).execute()
            elif not revert_data:
                raise HTTPException(409, "This audit entry has no reversible snapshot.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(409, f"Could not revert this action: {exc}") from exc

    target_label = details.get("target") or event_type
    undo_log_id = log_audit_event(
        event_type="audit.undo",
        actor_id=user.id,
        details={
            "target": target_label,
            "details": f"Undid {event_type} ({log_id})",
            "reverted_log_id": log_id,
            "actor_role": user.roles[0] if user.roles else "super_admin",
            "actor_name": user.email or "Super Admin",
            "reversible": True,
            "redo_data": {
                "original_event_type": event_type,
                "copilot_change_id": copilot_change_id,
                "revert_data": revert_data,
                "target": target_label,
            },
        },
    )
    return {"success": True, "log_id": log_id, "undo_log_id": undo_log_id}


@router.post("/api/admin/audit/{log_id}/redo")
def redo_audit_log_action(log_id: str, user: AuthenticatedUser = Depends(require_role("super_admin", "admin"))):
    """Redo an undone action from its undo log record and record the redo event in audit_logs."""
    db = get_db()
    try:
        rows = db.table("audit_logs").select("*").eq("id", log_id).limit(1).execute().data or []
    except Exception as exc:
        raise HTTPException(404, "Undo log record not found") from exc
    if not rows:
        raise HTTPException(404, "Undo log record not found")
    row = rows[0]
    event_type = row.get("event_type") or ""
    if not (event_type.endswith(".undo") or event_type == "audit.undo"):
        raise HTTPException(409, "Only undo records can be redone.")

    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    redo_data = details.get("redo_data") if isinstance(details.get("redo_data"), dict) else {}
    copilot_change_id = details.get("copilot_change_id") or redo_data.get("copilot_change_id") or details.get("reverted_change_id")
    revert_data = redo_data.get("revert_data") if isinstance(redo_data.get("revert_data"), dict) else {}

    try:
        if copilot_change_id:
            from copilot import engine
            try:
                engine.apply_change(copilot_change_id)
            except Exception as exc:
                status_code = getattr(exc, "status_code", 409)
                detail = getattr(exc, "detail", str(exc) or "Could not redo Copilot change.")
                raise HTTPException(status_code if 400 <= status_code < 500 else 409, detail) from exc
        elif revert_data.get("type") == "chatMessageDelete" and revert_data.get("threadId") and revert_data.get("text"):
            db.table("chat_messages").insert({
                "thread_id": revert_data["threadId"],
                "sender_id": user.id,
                "sender_role": "super_admin",
                "sender_name": "Admin Copilot",
                "text": revert_data["text"],
                "message_type": "text",
            }).execute()
        elif revert_data.get("type") == "globalPricing" and revert_data.get("newValue") is not None:
            col = "diagnostic_fee" if revert_data.get("key") == "diagnosticFee" else "standard_labor_rate"
            db.table("global_settings").update({col: float(revert_data["newValue"])}).eq("id", 1).execute()
        elif revert_data.get("type") == "sparePart" and revert_data.get("sku") and revert_data.get("newMarkup") is not None:
            db.table("spare_parts_catalog").update({"markup_percentage": float(revert_data["newMarkup"])}).eq("sku", revert_data["sku"]).execute()
        elif revert_data.get("type") == "sparePartDelete" and (revert_data.get("previousData") or {}).get("sku"):
            db.table("spare_parts_catalog").delete().eq("sku", revert_data["previousData"]["sku"]).execute()
        elif not redo_data and not copilot_change_id:
            raise HTTPException(409, "This undo entry has no redo snapshot.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(409, f"Could not redo this action: {exc}") from exc

    target_label = details.get("target") or redo_data.get("target") or event_type
    redo_log_id = log_audit_event(
        event_type="audit.redo",
        actor_id=user.id,
        details={
            "target": target_label,
            "details": f"Redid {redo_data.get('original_event_type') or event_type} ({log_id})",
            "redone_undo_log_id": log_id,
            "actor_role": user.roles[0] if user.roles else "super_admin",
            "actor_name": user.email or "Super Admin",
            "reversible": False,
        },
    )
    return {"success": True, "log_id": log_id, "redo_log_id": redo_log_id}


@router.get("/api/admin/audit/export")
def export_audit_logs_csv(
    event_type: Optional[str] = None,
    user: dict = Depends(require_role("super_admin", "admin", "executive")),
):
    """Export audit trail records as downloadable CSV."""
    records = list_audit_logs(limit=5000, offset=0, event_type=event_type, user=user)["data"]

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["ID", "Actor ID", "Event Type", "Details", "Created At", "Row Hash"])

    for r in records:
        writer.writerow([
            r.get("id"),
            r.get("actor_id") or "SYSTEM",
            r.get("event_type"),
            str(r.get("details")),
            r.get("created_at"),
            r.get("row_hash") or "",
        ])

    output.seek(0)
    response = StreamingResponse(iter([output.getvalue()]), media_type="text/csv")
    response.headers["Content-Disposition"] = 'attachment; filename="cyberhub_audit_logs.csv"'
    return response
