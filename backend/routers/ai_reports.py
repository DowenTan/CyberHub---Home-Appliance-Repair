"""Grounded Natural-Language Reports Router (F5).

Endpoints:
  POST /api/admin/reports/generate
  GET  /api/admin/reports/{report_id}/download?format=pdf|csv
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

try:
    from core.database import get_db
except ImportError:
    from backend.core.database import get_db

from backend.ai.a2ui import build_a2ui_v1
from backend.ai.report_verifier import verify_narrative_numbers
from backend.core.ai_logging import is_feature_enabled, log_ai_interaction
from backend.core.security import AuthenticatedUser, require_role

router = APIRouter(
    prefix="/api/admin/reports",
    tags=["AI Grounded Reports"],
    dependencies=[Depends(require_role("super_admin", "admin", "executive", "hr_manager"))],
)

_GENERATED_REPORTS: Dict[str, Dict[str, Any]] = {}


class GenerateReportRequest(BaseModel):
    prompt: str = "Generate monthly operational summary"
    report_type: Literal["executive", "ops_briefing", "kpi"] = "executive"
    facts_override: Optional[Dict[str, Any]] = None


def _compute_real_facts() -> Dict[str, Any]:
    db = get_db()
    repairs: List[Dict[str, Any]] = []
    invoices: List[Dict[str, Any]] = []
    techs: List[Dict[str, Any]] = []
    try:
        repairs = db.table("repair_requests").select("id,status").execute().data or []
    except Exception:
        repairs = []
    try:
        invoices = db.table("invoices").select("total_amount,status").execute().data or []
    except Exception:
        invoices = []
    try:
        techs = db.table("technician_profiles").select("id,availability_status").execute().data or []
    except Exception:
        techs = []

    total_orders = len(repairs)
    completed_orders = sum(1 for r in repairs if str(r.get("status") or "").lower() in ("completed", "closed", "done"))
    pending_orders = sum(1 for r in repairs if str(r.get("status") or "").lower() in ("pending", "awaiting_assignment", "offered"))
    paid_revenue = round(
        sum(float(inv.get("total_amount") or 0) for inv in invoices if str(inv.get("status") or "").lower() in ("paid", "settled", "completed")),
        2,
    )
    available_techs = sum(1 for t in techs if str(t.get("availability_status") or "").lower() == "available")

    return {
        "total_orders": total_orders,
        "completed_orders": completed_orders,
        "pending_orders": pending_orders,
        "paid_revenue_rm": paid_revenue,
        "available_technicians": available_techs,
        "total_technicians": len(techs),
    }


def _build_minimal_pdf(title: str, lines: List[str]) -> bytes:
    """Create a valid minimal single-page PDF without external dependencies."""
    escaped = [f"({line.replace('(', '[').replace(')', ']')}) Tj T*" for line in [title, ""] + lines[:35]]
    stream = "BT /F1 11 Tf 48 760 Td 16 TL " + " ".join(escaped) + " ET"
    objs = [
        "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream)} >> stream\n{stream}\nendstream\nendobj\n",
        "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = ["%PDF-1.4\n"]
    offsets = []
    for o in objs:
        offsets.append(sum(len(x.encode("latin-1", errors="replace")) for x in out))
        out.append(o)
    xref_pos = sum(len(x.encode("latin-1", errors="replace")) for x in out)
    out.append(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n")
    for off in offsets:
        out.append(f"{off:010d} 00000 n \n")
    out.append(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n")
    return "".join(out).encode("latin-1", errors="replace")


@router.post("/generate")
def generate_grounded_report(req: GenerateReportRequest, user: AuthenticatedUser = Depends(require_role("super_admin", "admin", "executive", "hr_manager"))):
    if not is_feature_enabled("reports"):
        raise HTTPException(503, "Grounded reports feature is currently disabled by administrator.")

    facts = dict(req.facts_override) if req.facts_override is not None else _compute_real_facts()
    narrative = (
        f"Operational summary: {facts.get('total_orders', 0)} total repair orders recorded, "
        f"with {facts.get('completed_orders', 0)} completed and {facts.get('pending_orders', 0)} pending. "
        f"Verified paid revenue stands at RM {facts.get('paid_revenue_rm', 0)}. "
        f"Fleet availability: {facts.get('available_technicians', 0)} of {facts.get('total_technicians', 0)} technicians available."
    )
    verification = verify_narrative_numbers(narrative, facts)
    if not verification.ok:
        raise HTTPException(422, f"Report narrative failed number-faithfulness check: {verification.ungrounded_numbers}")

    report_id = str(uuid.uuid4())
    ui = build_a2ui_v1([
        {"type": "text", "text": narrative},
        {
            "type": "stat_cards",
            "items": [
                {"label": "Total Orders", "value": str(facts.get("total_orders", 0))},
                {"label": "Completed", "value": str(facts.get("completed_orders", 0))},
                {"label": "Paid Revenue (RM)", "value": str(facts.get("paid_revenue_rm", 0))},
                {"label": "Techs Available", "value": f"{facts.get('available_technicians', 0)}/{facts.get('total_technicians', 0)}"},
            ],
        },
        {
            "type": "table",
            "columns": ["Metric", "Value"],
            "rows": [[k.replace("_", " ").title(), str(v)] for k, v in facts.items()],
        },
    ], surface_id="grounded-report")

    record = {
        "id": report_id,
        "report_type": req.report_type,
        "prompt": req.prompt,
        "facts": facts,
        "narrative": narrative,
        "verification": verification.model_dump(),
        "ui": ui,
        "status": "draft",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    _GENERATED_REPORTS[report_id] = record

    role = "super_admin" if getattr(user, "is_super_admin", False) else (user.roles[0] if user.roles else "admin")
    log_ai_interaction(
        user_id=user.id,
        user_role=role,
        feature="grounded_report",
        sources=["repair_requests", "invoices", "technician_profiles"],
        raw_input=req.prompt,
        outcome="ok",
    )
    return record


@router.get("/{report_id}/download")
def download_grounded_report(
    report_id: str,
    format: Literal["pdf", "csv"] = Query("csv"),
):
    report = _GENERATED_REPORTS.get(report_id)
    if not report:
        raise HTTPException(404, "Report not found")

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Metric", "Value"])
        for k, v in report["facts"].items():
            writer.writerow([k, v])
        return Response(
            content=buf.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="cyberhub-report-{report_id[:8]}.csv"'},
        )

    lines = [report["narrative"]] + [f"{k}: {v}" for k, v in report["facts"].items()]
    pdf_bytes = _build_minimal_pdf("CyberHub Grounded Financial & Ops Report", lines)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="cyberhub-report-{report_id[:8]}.pdf"'},
    )
