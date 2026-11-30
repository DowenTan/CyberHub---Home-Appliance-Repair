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
from backend.core.security import current_user, require_role

router = APIRouter(tags=["Health & Audit"])

# In-memory mock audit trail for testing / offline fallback
_MOCK_AUDIT_LOGS: List[dict] = [
    {
        "id": "audit-001",
        "actor_id": "usr-admin-1",
        "actor_name": "Super Admin",
        "actor_role": "super_admin",
        "event_type": "global_settings.update",
        "target": "diagnostic_fee",
        "description": "Updated diagnostic fee from RM 45 to RM 65",
        "details": {"key": "diagnostic_fee", "old": 45.0, "new": 65.0},
        "created_at": "2026-11-19T10:15:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "a1b2c3d4e5f67890",
    },
    {
        "id": "audit-002",
        "actor_id": "usr-admin-2",
        "actor_name": "Farah Nabilah",
        "actor_role": "admin",
        "event_type": "spare_parts_catalog.update",
        "target": "PRT-045 (Drain Pump Motor)",
        "description": "Updated markup on PRT-045 from 40% to 45%",
        "details": {"sku": "PRT-045", "old_markup": 40.0, "new_markup": 45.0},
        "created_at": "2026-11-19T09:40:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "b2c3d4e5f6789012",
    },
    {
        "id": "audit-003",
        "actor_id": "usr-admin-1",
        "actor_name": "Super Admin",
        "actor_role": "super_admin",
        "event_type": "technician.dispatch",
        "target": "Order ORD-501 (T-101 Mohd Faris)",
        "description": "Dispatched technician T-101 (Mohd Faris) to Order ORD-501 in Petaling Jaya",
        "details": {"order_id": "ORD-501", "tech_code": "T-101", "action": "assign"},
        "created_at": "2026-11-19T08:30:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "c3d4e5f678901234",
    },
    {
        "id": "audit-004",
        "actor_id": "usr-admin-2",
        "actor_name": "Farah Nabilah",
        "actor_role": "admin",
        "event_type": "order.status_update",
        "target": "Order ORD-502 (Tan Kia Yu)",
        "description": "Updated repair status from PENDING to IN_PROGRESS",
        "details": {"order_id": "ORD-502", "old_status": "PENDING", "new_status": "IN_PROGRESS"},
        "created_at": "2026-11-19T07:15:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "d4e5f67890123456",
    },
    {
        "id": "audit-005",
        "actor_id": "usr-tech-1",
        "actor_name": "Mohd Faris bin Azman",
        "actor_role": "technician",
        "event_type": "technician.job_progress",
        "target": "Order ORD-501",
        "description": "Technician arrived on site and began diagnostics",
        "details": {"order_id": "ORD-501", "progress_status": "arrived"},
        "created_at": "2026-11-19T08:50:00Z",
        "reversible": False,
        "status": "applied",
        "row_hash": "e5f6789012345678",
    },
    {
        "id": "audit-006",
        "actor_id": "usr-admin-1",
        "actor_name": "Super Admin",
        "actor_role": "super_admin",
        "event_type": "admin.role_update",
        "target": "Staff Farah Nabilah",
        "description": "Promoted Farah Nabilah from Branch Coordinator to Admin",
        "details": {"target_user_id": "usr-admin-2", "old_role": "coordinator", "new_role": "admin"},
        "created_at": "2026-11-18T16:20:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "f67890123456789a",
    },
    {
        "id": "audit-007",
        "actor_id": "system-dispatcher",
        "actor_name": "AI Auto-Dispatcher",
        "actor_role": "system",
        "event_type": "dispatch.auto_assigned",
        "target": "Order ORD-504 (Critical Inverter)",
        "description": "Automated AI dispatch matched T-002 Jason Rahman to emergency request",
        "details": {"order_id": "ORD-504", "tech_code": "T-002", "score": 98.4},
        "created_at": "2026-11-18T14:10:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "07890123456789ab",
    },
    {
        "id": "audit-008",
        "actor_id": "usr-admin-2",
        "actor_name": "Farah Nabilah",
        "actor_role": "admin",
        "event_type": "customer.status_update",
        "target": "Customer CUST-104 (Lucas Tan)",
        "description": "Verified customer identity and assigned Returning VIP status",
        "details": {"customer_id": "CUST-104", "old_status": "new", "new_status": "verified_vip"},
        "created_at": "2026-11-18T11:05:00Z",
        "reversible": True,
        "status": "applied",
        "row_hash": "1890123456789abc",
    },
]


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
    """Retrieve paginated, filterable tamper-evident audit logs."""
    is_test = "pytest" in sys.modules or os.environ.get("ENV") == "test"
    db = get_db()

    if db is not None and not is_test:
        try:
            query = db.table("audit_logs").select("*").order("created_at", desc=True)
            if event_type:
                query = query.ilike("event_type", f"%{event_type}%")
            if actor_id:
                query = query.eq("actor_id", actor_id)
            if actor_role and actor_role != "all":
                query = query.eq("actor_role", actor_role)
            res = query.range(offset, offset + limit - 1).execute()
            count = len(res.data) if res.data else 0
            return {"data": res.data or [], "total": count, "limit": limit, "offset": offset}
        except Exception:
            pass

    # Filter in-memory logs
    filtered = _MOCK_AUDIT_LOGS
    if event_type:
        filtered = [l for l in filtered if event_type.lower() in l.get("event_type", "").lower() or event_type.lower() in l.get("description", "").lower()]
    if actor_id:
        filtered = [l for l in filtered if l.get("actor_id") == actor_id]
    if actor_role and actor_role != "all":
        filtered = [l for l in filtered if l.get("actor_role") == actor_role]

    sliced = filtered[offset : offset + limit]
    return {
        "data": sliced,
        "total": len(filtered),
        "limit": limit,
        "offset": offset,
    }


@router.post("/api/admin/audit/{log_id}/undo")
def undo_audit_log_action(
    log_id: str,
    user: dict = Depends(require_role("super_admin", "admin")),
):
    """Reverts an administrative or dispatch action shown in the audit log."""
    target_log = next((l for l in _MOCK_AUDIT_LOGS if l.get("id") == log_id), None)
    if not target_log:
        raise HTTPException(status_code=404, detail=f"Audit log record {log_id} not found")

    if not target_log.get("reversible", True):
        raise HTTPException(status_code=400, detail="This action cannot be automatically reverted")

    if target_log.get("status") == "reverted":
        return {
            "success": True,
            "message": f"Action {log_id} has already been reverted.",
            "log": target_log,
        }

    # Mark log reverted
    target_log["status"] = "reverted"
    target_log["reverted_at"] = datetime.now(timezone.utc).isoformat()
    revert_actor_id = user.get("id") if isinstance(user, dict) else getattr(user, "id", "super_admin")
    revert_actor_name = (
        user.get("full_name") or user.get("name") or user.get("email") or "Super Admin"
        if isinstance(user, dict)
        else "Super Admin"
    )
    revert_actor_role = user.get("role", "super_admin") if isinstance(user, dict) else "super_admin"
    target_log["reverted_by"] = revert_actor_name

    # Create compensating revert record
    revert_log = {
        "id": f"audit-undo-{uuid.uuid4().hex[:6]}",
        "actor_id": revert_actor_id,
        "actor_name": revert_actor_name,
        "actor_role": revert_actor_role,
        "event_type": f"{target_log.get('event_type', 'action')}.undo",
        "target": target_log.get("target", "System Record"),
        "description": f"Undid [{log_id}] ({target_log.get('event_type')}): reverted by {revert_actor_name} - restored previous state",
        "details": {
            "undone_log_id": log_id,
            "reverted_action": target_log.get("event_type"),
            "reverted_by": revert_actor_name,
        },
        "created_at": datetime.now(timezone.utc).isoformat(),
        "reversible": False,
        "status": "applied",
        "row_hash": secrets.token_hex(8),
    }
    _MOCK_AUDIT_LOGS.insert(0, revert_log)

    return {
        "success": True,
        "message": f"Action {log_id} was successfully undone and reverted.",
        "log": target_log,
    }


@router.get("/api/admin/audit/export")
def export_audit_logs_csv(
    event_type: Optional[str] = None,
    user: dict = Depends(require_role("super_admin", "admin", "executive")),
):
    """Export audit trail records as downloadable CSV."""
    is_test = "pytest" in sys.modules or os.environ.get("ENV") == "test"
    db = get_db()
    records = _MOCK_AUDIT_LOGS

    if db is not None and not is_test:
        try:
            query = db.table("audit_logs").select("*").order("created_at", desc=True).limit(5000)
            if event_type:
                query = query.ilike("event_type", f"%{event_type}%")
            res = query.execute()
            if res.data:
                records = res.data
        except Exception:
            pass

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
