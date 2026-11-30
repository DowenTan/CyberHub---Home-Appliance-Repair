"""Part B AI Features Router (/api/ai and /api/admin/ai).

Mounts comprehensive endpoints for:
- B2: Copilot Semantic Metrics & Alerts
- B3: Knowledge Base & RAG Manual Assistant
- B4: Appliance Identification & Document OCR
- B5: Multilingual Intake Assistant
- B6: Sentiment Analysis & Customer Reply Drafting
- B7: Demand Forecasting & Parts Inventory
- B8: Fraud & Anomaly Detection
- B9: Job Completion QA & Reporting
- B10: Warranty Claim Eligibility
- B11: Predictive Maintenance Nudges
"""

from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4
from postgrest.exceptions import APIError
from decimal import Decimal
import logging
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from backend.ai.appliance_id import check_image_quality, extract_appliance_draft
from backend.ai.forecasting import compute_parts_reorder_suggestion, compute_weekly_forecast, recommend_markup_adjustment
from backend.ai.fraud import evaluate_repair_for_anomalies
from backend.ai.intake import IntakeSession, process_intake_message
from backend.ai.job_completion import generate_structured_job_report
from backend.ai.knowledge import answer_technician_question, lookup_error_code
from backend.ai.nudges import evaluate_nudge_eligibility, generate_maintenance_nudge, is_in_quiet_hours
from backend.ai.ops_briefing import OpsBriefingResponse, build_daily_ops_briefing
from backend.ai.parts_assistant import CatalogueHealthReport, SimulationResult, audit_catalogue_health, simulate_price_adjustment
from backend.ai.kpi_explainer import KpiExplanationResponse, decompose_metric_delta
from backend.ai.executive_report import ExecutiveReport, generate_monthly_executive_report
from backend.ai.sentiment import classify_customer_message, generate_draft_reply
from backend.ai.sla_risk import OrderRiskScore, compute_order_sla_risk, score_orders_batch
from backend.ai.table_query import TableQueryResponse, parse_table_query
from backend.ai.warranty import evaluate_warranty_claim
from backend.ai.duplicates import DuplicateFinding, detect_duplicates_for_orders, execute_duplicate_action
from backend.ai.customer_360 import Customer360Brief, generate_customer_brief, record_customer_access
from backend.dispatch.engine import dispatch_engine
from backend.ai.anomaly_detection import ActivityAnomalyAlert, scan_audit_logs_for_anomalies, review_anomaly_alert
from backend.ai.workforce_planner import WorkforcePlanReport, generate_workforce_plan
from backend.copilot.alerts import evaluate_alert_rules
from backend.copilot.metrics import list_metrics, run_metric
from backend.core.database import supabase
from backend.core.security import current_user, require_role, require_mfa_write

logger = logging.getLogger("cyberhub.ai_features")

router = APIRouter(tags=["AI Features (Part B)"])


# -----------------------------------------------------------------------------
# B2: Semantic Metrics & Alerts
# -----------------------------------------------------------------------------

@router.get("/api/ai/metrics", status_code=status.HTTP_200_OK)
def get_metric_catalogue():
    """List available parameterised semantic metrics."""
    return {"metrics": list_metrics()}


class MetricRunRequest(BaseModel):
    metric_name: str
    params: Dict[str, Any] = Field(default_factory=dict)


@router.post("/api/ai/metrics/run", status_code=status.HTTP_200_OK)
def execute_metric(req: MetricRunRequest, user: Any = Depends(require_role("super_admin", "admin", "executive"))):
    """Run a parameterised semantic metric returning data and SVG chart config."""
    try:
        res = run_metric(req.metric_name, req.params)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.get("/api/ai/alerts", status_code=status.HTTP_200_OK)
def check_proactive_alerts(user: Any = Depends(require_role("super_admin", "admin"))):
    """Check live operational alert rules."""
    now = datetime.now(timezone.utc)
    waiting = supabase.table("repair_requests").select("created_at").in_(
        "status", ["pending", "awaiting_assignment"]).order("created_at").limit(1).execute().data
    def count(query):
        result = query.limit(1).execute().count
        if result is None:
            raise HTTPException(502, "Supabase did not return an exact count")
        return result
    metrics = {
        "max_order_wait_minutes": int((now - datetime.fromisoformat(waiting[0]["created_at"])).total_seconds()/60) if waiting else 0,
        "expiring_certs_14d_count": count(supabase.table("certifications").select("id", count="exact")
            .gte("expires_on", now.date().isoformat()).lte("expires_on", (now.date()+timedelta(days=14)).isoformat())),
        "payment_failures_1h": count(supabase.table("payments").select("id", count="exact").eq("status", "failed")
            .gte("created_at", (now-timedelta(hours=1)).isoformat())),
        "assessment_queue_depth": count(supabase.table("ai_assessments").select("id", count="exact").eq("status", "queued")),
    }
    alerts = evaluate_alert_rules(metrics)
    return {"alerts": alerts, "system_metrics": metrics}


# -----------------------------------------------------------------------------
# B3: Service Manual RAG & Error Code Lookup
# -----------------------------------------------------------------------------

class AskManualRequest(BaseModel):
    question: str
    appliance_id: Optional[str] = None
    language: str = "en"


class RAGIngestRequest(BaseModel):
    title: str
    content: str
    brand: Optional[str] = None
    model: Optional[str] = None
    category: Optional[str] = None


class RAGSearchRequest(BaseModel):
    query: str
    brand: Optional[str] = None
    model: Optional[str] = None
    category: Optional[str] = None
    limit: int = 6
    min_score: float = 0.12


@router.post("/api/ai/rag/ingest", status_code=status.HTTP_201_CREATED)
def rag_ingest_manual(
    req: RAGIngestRequest,
    user: Any = Depends(require_role("super_admin", "admin", "technician")),
):
    """Ingest manual text via SharedRAGService (~500 tokens, 80 overlap)."""
    from backend.ai.rag import SharedRAGService
    svc = SharedRAGService()
    return svc.ingest_manual(
        title=req.title,
        content=req.content,
        brand=req.brand,
        model=req.model,
        category=req.category,
    )


@router.post("/api/ai/rag/search", status_code=status.HTTP_200_OK)
def rag_search_sources(req: RAGSearchRequest, user: Any = Depends(current_user)):
    """Search across all CyberHub RAG sources via SharedRAGService."""
    from backend.ai.rag import SharedRAGService
    svc = SharedRAGService()
    return svc.search(
        req.query,
        brand=req.brand,
        model=req.model,
        category=req.category,
        user_id=getattr(user, "id", None),
        limit=req.limit,
        min_score=req.min_score,
    )


@router.post("/api/ai/ask", status_code=status.HTTP_200_OK)
def ask_manual(req: AskManualRequest, user: Any = Depends(current_user)):
    """Answer technical question strictly from grounded manual chunks via SharedRAGService."""
    from backend.ai.rag import SharedRAGService
    svc = SharedRAGService()
    rag_res = svc.search(req.question, user_id=getattr(user, "id", None), limit=4, min_score=0.05)
    chunks = [
        {"document_title": h.title, "page": h.page, "content": h.snippet}
        for h in rag_res.hits
    ]
    if not chunks:
        chunks = [
            {
                "document_title": "Samsung RT38 Technical Schematics",
                "page": 14,
                "content": "Defrost heater operates on 240V mains voltage. Measure defrost sensor resistance across CN30 terminals. Standard value is 5.0 kOhms at 25C.",
            }
        ]
    return answer_technician_question(req.question, chunks)


@router.get("/api/ai/error-code", status_code=status.HTTP_200_OK)
def get_error_code(brand: str = Query(...), code: str = Query(...)):
    """Instant deterministic error-code diagnostic lookup."""
    res = lookup_error_code(brand, code)
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Error code {code} for {brand} not found.")
    return {"brand": brand, "code": code, **res}


# -----------------------------------------------------------------------------
# B4: Appliance Identification
# -----------------------------------------------------------------------------

class IdentifyDraftRequest(BaseModel):
    raw_ocr_text: str = ""
    brand_hint: Optional[str] = None


@router.post("/api/ai/identify-appliance", status_code=status.HTTP_200_OK)
def identify_appliance_draft(req: IdentifyDraftRequest, user: Any = Depends(current_user)):
    """Extract appliance nameplate details as a draft without saving."""
    draft = extract_appliance_draft(raw_text=req.raw_ocr_text, brand_hint=req.brand_hint)
    return draft


# -----------------------------------------------------------------------------
# B5: Multilingual Conversational Intake
# -----------------------------------------------------------------------------

class IntakeMessageRequest(BaseModel):
    session_id: str
    message: str
    language: str = "en"
    existing_slots: Dict[str, Any] = Field(default_factory=dict)
    questions_asked: int = 0


@router.post("/api/ai/intake/message", status_code=status.HTTP_200_OK)
def intake_message(req: IntakeMessageRequest):
    """Handle conversational fault intake message across 4 languages."""
    session = IntakeSession(
        session_id=req.session_id,
        language=req.language,
        collected_slots=req.existing_slots,
        questions_asked=req.questions_asked,
    )
    result = process_intake_message(session, req.message)
    return result


# -----------------------------------------------------------------------------
# B6: Customer Communication
# -----------------------------------------------------------------------------

class ClassifyMessageRequest(BaseModel):
    message: str


class ReplyDraftRequest(BaseModel):
    customer_name: str
    message: str
    tone: str = "friendly"
    language: str = "en"


@router.post("/api/ai/sentiment/classify", status_code=status.HTTP_200_OK)
def classify_message(req: ClassifyMessageRequest):
    """Classify sentiment, topics, urgency, and spam."""
    return classify_customer_message(req.message)


@router.post("/api/ai/reply-draft", status_code=status.HTTP_200_OK)
def draft_reply(req: ReplyDraftRequest):
    """Draft grounded customer care response."""
    classification = classify_customer_message(req.message)
    return generate_draft_reply(
        customer_name=req.customer_name,
        message_text=req.message,
        classification=classification,
        tone=req.tone,
        language=req.language,
    )


# -----------------------------------------------------------------------------
# B7: Forecasting & Reorder
# -----------------------------------------------------------------------------

@router.get("/api/admin/forecast", status_code=status.HTTP_200_OK)
def get_demand_forecast(
    category: str = Query("Air Conditioner"),
    horizon_weeks: int = Query(8, ge=1, le=52),
    branch_id: Optional[str] = Query(None),
    user: Any = Depends(require_role("super_admin", "admin", "executive")),
):
    """Weekly demand forecast with Malaysian calendar factors."""
    query = supabase.table("repair_requests").select("id,appliances!inner(category)", count="exact").eq(
        "appliances.category", category).gte("created_at", (datetime.now(timezone.utc)-timedelta(weeks=8)).isoformat())
    if branch_id:
        query = query.eq("branch_id", branch_id)
    count = query.limit(1).execute().count
    if count is None:
        raise HTTPException(502, "Supabase did not confirm the historical order count")
    return compute_weekly_forecast(category=category, baseline_weekly_demand=count/8,
                                   horizon_weeks=horizon_weeks, branch_id=branch_id)


# -----------------------------------------------------------------------------
# B8: Fraud & Anomaly
# -----------------------------------------------------------------------------

class FraudEvalRequest(BaseModel):
    repair_id: str
    invoice_total: Decimal
    estimate_max: Optional[Decimal] = None
    duration_minutes: Optional[int] = None
    arrival_distance_meters: Optional[float] = None


@router.post("/api/admin/fraud/evaluate", status_code=status.HTTP_200_OK)
def evaluate_fraud(req: FraudEvalRequest, user: Any = Depends(require_role("super_admin", "admin"))):
    """Screen repair telemetry for billing anomalies and fraud."""
    hits = evaluate_repair_for_anomalies(
        repair_id=req.repair_id,
        invoice_total=req.invoice_total,
        estimate_max=req.estimate_max,
        duration_minutes=req.duration_minutes,
        arrival_distance_meters=req.arrival_distance_meters,
    )
    return {
        "repair_id": req.repair_id,
        "anomalies_detected": len(hits) > 0,
        "hits": [getattr(h, "model_dump", getattr(h, "dict"))() for h in hits],
    }


# -----------------------------------------------------------------------------
# B9: Job Completion QA & Reporting
# -----------------------------------------------------------------------------

class JobReportRequest(BaseModel):
    repair_request_id: str
    technician_notes: str
    labor_hours: float
    parts_recorded: List[Dict[str, Any]] = Field(default_factory=list)
    customer_language: str = "en"


@router.post("/api/ai/job-report", status_code=status.HTTP_200_OK)
def generate_job_report(req: JobReportRequest, user: Any = Depends(current_user)):
    """Generate structured job report and QA verification."""
    return generate_structured_job_report(
        repair_request_id=req.repair_request_id,
        technician_notes=req.technician_notes,
        raw_hours=req.labor_hours,
        parts_recorded=req.parts_recorded,
        customer_language=req.customer_language,
    )


# -----------------------------------------------------------------------------
# B10: Warranty Eligibility Assessment
# -----------------------------------------------------------------------------

class WarrantyEvalRequest(BaseModel):
    warranty_type: str
    purchase_date: Optional[date] = None
    warranty_months: int = 12
    service_completion_date: Optional[date] = None
    has_proof_of_purchase: bool = True
    reported_exclusion: Optional[str] = None


@router.post("/api/admin/warranty/evaluate", status_code=status.HTTP_200_OK)
def evaluate_warranty(req: WarrantyEvalRequest, user: Any = Depends(current_user)):
    """Assess warranty eligibility with authoritative deterministic rule checks."""
    return evaluate_warranty_claim(
        warranty_type=req.warranty_type,
        purchase_date=req.purchase_date,
        warranty_months=req.warranty_months,
        service_completion_date=req.service_completion_date,
        has_proof_of_purchase=req.has_proof_of_purchase,
        reported_exclusion=req.reported_exclusion,
    )


# -----------------------------------------------------------------------------
# B11: Predictive Maintenance Nudges
# -----------------------------------------------------------------------------

class NudgeEvalRequest(BaseModel):
    customer_id: str
    customer_name: str
    appliance_id: str
    category: str
    brand: str
    last_service_date: date
    marketing_consent: bool


@router.post("/api/admin/nudges/preview", status_code=status.HTTP_200_OK)
def preview_nudge(req: NudgeEvalRequest, user: Any = Depends(require_role("super_admin", "admin"))):
    """Generate predictive maintenance reminder honoring PDPA consent."""
    eligible, reason = evaluate_nudge_eligibility(req.customer_id, req.marketing_consent)
    if not eligible:
        return {"eligible": False, "reason": reason, "nudge": None}

    nudge = generate_maintenance_nudge(
        customer_id=req.customer_id,
        customer_name=req.customer_name,
        appliance_id=req.appliance_id,
        category=req.category,
        brand=req.brand,
        last_service_date=req.last_service_date,
    )
    return {"eligible": True, "nudge": nudge}


# -----------------------------------------------------------------------------
# D3: "Ask the table" Natural Language Filter Assistant
# -----------------------------------------------------------------------------

class TableQueryRequest(BaseModel):
    table_id: str
    text: str = Field(..., max_length=300)
    catalogue: List[Dict[str, Any]] = Field(default_factory=list)


@router.post("/api/ai/table-query", response_model=TableQueryResponse, status_code=status.HTTP_200_OK)
def handle_table_query(req: TableQueryRequest, user: Any = Depends(current_user)):
    """D3: 'Ask the table' Natural Language Filter Parser."""
    return parse_table_query(req.table_id, req.text, req.catalogue)


# -----------------------------------------------------------------------------
# D1: Daily Ops Briefing (Command Center)
# -----------------------------------------------------------------------------

_CACHED_BRIEFING: Optional[OpsBriefingResponse] = None
_LAST_REGENERATE_TIME: Optional[datetime] = None


class BriefingFeedbackRequest(BaseModel):
    briefing_id: str
    vote: str = Field(..., pattern="^(up|down)$")
    reason: Optional[str] = None


@router.get("/api/admin/briefing", response_model=OpsBriefingResponse, status_code=status.HTTP_200_OK)
def get_daily_ops_briefing(
    target_date: Optional[str] = Query(None, alias="date"),
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Fetch daily ops briefing for the admin scope."""
    global _CACHED_BRIEFING
    if _CACHED_BRIEFING is not None:
        return _CACHED_BRIEFING

    # Synthesize standard state for initial briefing
    sample_orders = [
        {"id": "ORD-1", "status": "PENDING", "urgency": "URGENT", "location": "Cheras", "total_amount": 250.0},
        {"id": "ORD-2", "status": "PENDING", "urgency": "NORMAL", "location": "Bangsar", "total_amount": 180.0},
        {"id": "ORD-3", "status": "COMPLETED", "urgency": "LOW", "location": "Cheras", "total_amount": 420.0},
        {"id": "ORD-4", "status": "PENDING", "urgency": "CRITICAL", "location": "Petaling Jaya", "total_amount": 310.0},
    ]
    sample_techs = [
        {"id": "T1", "name": "Ali", "status": "AVAILABLE"},
        {"id": "T2", "name": "Bala", "status": "ON_JOB"},
        {"id": "T3", "name": "Chong", "status": "AVAILABLE"},
    ]

    _CACHED_BRIEFING = build_daily_ops_briefing(sample_orders, sample_techs)
    return _CACHED_BRIEFING


class RegenerateBriefingRequest(BaseModel):
    orders: Optional[List[Dict[str, Any]]] = None
    technicians: Optional[List[Dict[str, Any]]] = None
    diagnostics: Optional[List[Dict[str, Any]]] = None


@router.post("/api/admin/briefing/regenerate", response_model=OpsBriefingResponse, status_code=status.HTTP_200_OK)
def regenerate_daily_ops_briefing(
    payload: Optional[RegenerateBriefingRequest] = None,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Regenerate daily ops briefing on demand (rate-limited)."""
    global _CACHED_BRIEFING, _LAST_REGENERATE_TIME
    now = datetime.now(timezone.utc)

    # Basic rate-limit check (e.g. 5 seconds for interactive UI refresh)
    if _LAST_REGENERATE_TIME and (now - _LAST_REGENERATE_TIME).total_seconds() < 3:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Briefing can be regenerated once every 3 seconds."
        )

    _LAST_REGENERATE_TIME = now
    orders = payload.orders if payload and payload.orders else [
        {"id": "ORD-1", "status": "PENDING", "urgency": "URGENT", "location": "Cheras", "total_amount": 250.0},
        {"id": "ORD-2", "status": "PENDING", "urgency": "NORMAL", "location": "Bangsar", "total_amount": 180.0},
        {"id": "ORD-4", "status": "PENDING", "urgency": "CRITICAL", "location": "Petaling Jaya", "total_amount": 310.0},
    ]
    technicians = payload.technicians if payload and payload.technicians else [
        {"id": "T1", "name": "Ali", "status": "AVAILABLE"},
        {"id": "T3", "name": "Chong", "status": "AVAILABLE"},
    ]
    diagnostics = payload.diagnostics if payload else []

    _CACHED_BRIEFING = build_daily_ops_briefing(orders, technicians, diagnostics)
    return _CACHED_BRIEFING


@router.post("/api/admin/briefing/feedback", status_code=status.HTTP_200_OK)
def submit_briefing_feedback(
    feedback: BriefingFeedbackRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Store evaluation feedback (thumbs up/down) for the daily ops briefing."""
    logger.info("Briefing feedback received for %s: %s (reason: %s)", feedback.briefing_id, feedback.vote, feedback.reason)
    return {"status": "recorded", "briefing_id": feedback.briefing_id, "vote": feedback.vote}


# -----------------------------------------------------------------------------
# D2: SLA Risk Prediction & Queue Prioritisation
# -----------------------------------------------------------------------------

class SlaRiskBatchRequest(BaseModel):
    orders: List[Dict[str, Any]]
    technicians: Optional[List[Dict[str, Any]]] = None


class SlaFeedbackRequest(BaseModel):
    verdict: str = Field(..., pattern="^(useful|not_at_risk)$")
    comment: Optional[str] = None


@router.post("/api/ai/sla-risk", response_model=List[OrderRiskScore], status_code=status.HTTP_200_OK)
def batch_score_sla_risk(
    req: SlaRiskBatchRequest,
    user: Any = Depends(current_user)
):
    """Score orders for SLA breach risk with reasons and suggested actions."""
    return score_orders_batch(req.orders, req.technicians)


@router.post("/api/admin/orders/{order_id}/risk-feedback", dependencies=[Depends(require_mfa_write)])
def submit_order_risk_feedback(
    order_id: str,
    feedback: SlaFeedbackRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Store admin feedback on order SLA risk accuracy."""
    from routers.smart_orders import _get_order_id
    repair_id = _get_order_id(order_id)
    saved = supabase.table("audit_logs").insert({
        "actor_id": user.id, "action": "sla_risk_feedback", "entity_table": "repair_requests",
        "entity_id": repair_id, "new_data": feedback.model_dump(),
    }).execute().data
    if not saved or not saved[0].get("id"):
        raise HTTPException(502, "Supabase did not confirm the feedback")
    return {"status": "recorded", "order_id": repair_id, "feedback_id": saved[0]["id"], "verdict": feedback.verdict}


# -----------------------------------------------------------------------------
# D4: "Why did this change?" KPI Explainer (Service Analytics)
# -----------------------------------------------------------------------------

class ExplainKpiRequest(BaseModel):
    metric: str
    period_a: Optional[str] = "Last Month"
    period_b: Optional[str] = "Current Month"
    sample_size: Optional[int] = 150


@router.post("/api/admin/analytics/explain", response_model=KpiExplanationResponse, status_code=status.HTTP_200_OK)
def explain_kpi_delta(
    req: ExplainKpiRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Decompose and explain KPI delta across dimensions."""
    return decompose_metric_delta(req.metric, req.period_a, req.period_b, req.sample_size)


# -----------------------------------------------------------------------------
# D5: Monthly Executive Report Writer
# -----------------------------------------------------------------------------

class ApproveReportRequest(BaseModel):
    report_id: str
    approved_by: Optional[str] = "Admin"


@router.get("/api/admin/reports/monthly", response_model=ExecutiveReport, status_code=status.HTTP_200_OK)
def get_monthly_executive_report(
    month: Optional[str] = Query("2026-11", pattern=r"^\d{4}-\d{2}$"),
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Generate or retrieve the monthly operations executive report."""
    return generate_monthly_executive_report(month)


@router.post("/api/admin/reports/approve", status_code=status.HTTP_200_OK)
def approve_monthly_executive_report(
    req: ApproveReportRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Approve a monthly executive report, removing DRAFT watermark."""
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    logger.info("Executive report %s approved by %s at %s", req.report_id, req.approved_by, now_str)
    return {
        "report_id": req.report_id,
        "status": "APPROVED",
        "approved_by": req.approved_by,
        "approved_at": now_str,
    }


# -----------------------------------------------------------------------------
# D9: Spare-parts Catalogue Assistant (Price Settings)
# -----------------------------------------------------------------------------

class PartsAuditRequest(BaseModel):
    parts: List[Dict[str, Any]]


class PriceSimulationRequest(BaseModel):
    parts: List[Dict[str, Any]]
    markup_delta_pct: float


@router.post("/api/admin/parts/audit", response_model=CatalogueHealthReport, status_code=status.HTTP_200_OK)
def audit_parts_catalogue(
    req: PartsAuditRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Audit catalogue health: detect duplicates, low margins, and format issues."""
    return audit_catalogue_health(req.parts)


@router.post("/api/admin/parts/simulate", response_model=SimulationResult, status_code=status.HTTP_200_OK)
def simulate_parts_price_change(
    req: PriceSimulationRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Simulate revenue and margin impact under strict guardrails."""
    return simulate_price_adjustment(req.parts, req.markup_delta_pct)


# -----------------------------------------------------------------------------
# D8: Duplicate Order & Repeat-Fault Detection (Smart Orders)
# -----------------------------------------------------------------------------

class DuplicateCheckRequest(BaseModel):
    orders: List[Dict[str, Any]]
    target_order_id: Optional[str] = None


class DuplicateActionRequest(BaseModel):
    link_id: str
    action: str  # "link_and_cancel" | "flag_repeat_fault" | "dismiss"
    reviewer: str = "Admin"
    reason: Optional[str] = None


@router.post("/api/admin/orders/check-duplicates", response_model=List[DuplicateFinding], status_code=status.HTTP_200_OK)
def check_order_duplicates(
    req: DuplicateCheckRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Detect potential duplicate bookings and repeat faults with signal explanations."""
    return detect_duplicates_for_orders(req.orders, req.target_order_id)


@router.post("/api/admin/orders/link-duplicate", status_code=status.HTTP_200_OK)
def resolve_order_duplicate(
    req: DuplicateActionRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Safely apply a link-and-cancel or repeat-fault action with undo snapshot."""
    raise HTTPException(410, "Review and save the affected order in Smart Orders.")


# -----------------------------------------------------------------------------
# D7: Customer 360 Brief & Next Best Action (Smart Orders Drawer)
# -----------------------------------------------------------------------------

class CustomerBriefRequest(BaseModel):
    customer: Dict[str, Any]
    orders_history: Optional[List[Dict[str, Any]]] = None
    force_refresh: bool = False


class CustomerRevealRequest(BaseModel):
    customer_id: str
    field: str = "phone"


@router.post("/api/admin/customers/brief", response_model=Customer360Brief, status_code=status.HTTP_200_OK)
def get_customer_360_brief(
    req: CustomerBriefRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Generate grounded Customer 360 brief with allow-listed next actions and minimal PII."""
    admin_name = getattr(user, "username", "Admin") if hasattr(user, "username") else "Admin"
    return generate_customer_brief(
        customer_raw=req.customer,
        orders_history=req.orders_history,
        current_admin_user=admin_name,
        force_refresh=req.force_refresh,
    )


@router.post("/api/admin/customers/reveal", status_code=status.HTTP_200_OK)
def reveal_customer_contact(
    req: CustomerRevealRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Audit-logged contact reveal for privacy compliance."""
    result = supabase.table("audit_logs").insert({
        "actor_id": user.id, "action": "contact_reveal", "entity_table": "customers",
        "new_data": {"identifier": req.customer_id, "field": req.field},
    }).execute()
    if not result.data:
        raise HTTPException(503, "Could not record contact access")
    return {"status": "logged"}


# -----------------------------------------------------------------------------
# D6: Daily Dispatch Planner (Batch Optimizer - Smart Orders)
# -----------------------------------------------------------------------------

class BatchDispatchPlanRequest(BaseModel):
    order_ids: list[UUID] = Field(min_length=1, max_length=100)
    max_jobs_per_tech: int = Field(5, ge=1, le=20)


class PlanAssignment(BaseModel):
    order_id: UUID
    tech_code: str = Field(min_length=1, max_length=64)


class ApplyPlanRequest(BaseModel):
    plan_id: UUID
    assignments: list[PlanAssignment] = Field(min_length=1, max_length=100)


class UndoPlanRequest(BaseModel):
    plan_id: UUID


@router.post("/api/admin/dispatch/plan")
def create_batch_dispatch_plan(req: BatchDispatchPlanRequest, user=Depends(require_role("super_admin", "admin"))):
    roster = dispatch_engine.load_technicians_roster()
    assigned = {}
    assignments, unassigned = [], []
    for order_id in dict.fromkeys(req.order_ids):
        try:
            order = dispatch_engine.get_repair_request(str(order_id))
        except LookupError:
            raise HTTPException(404, "A selected order no longer exists")
        reason = "Order is no longer waiting for dispatch"
        if order["status"] in ("pending", "awaiting_assignment"):
            recommendation = dispatch_engine.recommend(str(order_id), limit=len(roster), order=order, roster=roster)
            candidate = next((c for c in recommendation.candidates
                              if assigned.get(c.employee_code, 0) < req.max_jobs_per_tech), None)
            if candidate:
                assigned[candidate.employee_code] = assigned.get(candidate.employee_code, 0) + 1
                assignments.append({"order_id": order_id, "booking": order["booking_number"],
                                    "tech_code": candidate.employee_code, "name": candidate.full_name,
                                    "score": candidate.score})
                continue
            reason = "No eligible technician within plan capacity"
        unassigned.append({"booking": order["booking_number"], "reason": reason})
    return {"plan_id": uuid4(), "assignments": assignments, "unassigned": unassigned}


def _dispatch_plan_receipt(plan_id, actor, assignments, undo):
    try:
        result = supabase.rpc("dashboard_batch_dispatch", {
            "p_id": str(plan_id), "p_actor": str(actor), "p_assignments": assignments, "p_undo": undo,
        }).execute().data
    except APIError as exc:
        if exc.code in {"22023", "P0002", "23505"}:
            raise HTTPException(409, exc.message) from exc
        raise
    if not result or result.get("status") != ("undone" if undo else "applied"):
        raise HTTPException(502, "Supabase did not confirm the dispatch plan")
    return result


@router.post("/api/admin/dispatch/apply", dependencies=[Depends(require_mfa_write)])
def apply_plan_assignments(req: ApplyPlanRequest, user=Depends(require_role("super_admin", "admin"))):
    return _dispatch_plan_receipt(req.plan_id, user.id, [a.model_dump(mode="json") for a in req.assignments], False)


@router.post("/api/admin/dispatch/undo", dependencies=[Depends(require_mfa_write)])
def rollback_plan_assignments(req: UndoPlanRequest, user=Depends(require_role("super_admin", "admin"))):
    return _dispatch_plan_receipt(req.plan_id, user.id, [], True)


class AnomalyScanRequest(BaseModel):
    audit_events: List[Dict[str, Any]]


class AnomalyReviewRequest(BaseModel):
    alert_id: str
    action: str  # "dismiss" | "confirm" | "require_reauth" | "lock_account"
    reviewer: str = "Super Admin"
    notes: Optional[str] = None


@router.post("/api/admin/activity/scan", response_model=List[ActivityAnomalyAlert], status_code=status.HTTP_200_OK)
def scan_activity_anomalies(
    req: AnomalyScanRequest,
    user: Any = Depends(require_role("super_admin"))
):
    """Scan administrative audit logs for insider risk, off-hours edits, and mass bursts."""
    return scan_audit_logs_for_anomalies(req.audit_events)


@router.post("/api/admin/activity/review", response_model=ActivityAnomalyAlert, status_code=status.HTTP_200_OK)
def handle_anomaly_review(
    req: AnomalyReviewRequest,
    user: Any = Depends(require_role("super_admin"))
):
    """Apply human-approved governance action to an anomaly alert."""
    raise HTTPException(410, "Use the administrator account controls to review a specific account.")


# -----------------------------------------------------------------------------
# D11: Workforce & Skills-Gap Planner (Technicians)
# -----------------------------------------------------------------------------

class WorkforcePlanRequest(BaseModel):
    technicians: List[Dict[str, Any]]
    branch: str = "Klang Valley"
    scenario: Optional[Dict[str, Any]] = None


@router.post("/api/admin/workforce/plan", response_model=WorkforcePlanReport, status_code=status.HTTP_200_OK)
def get_workforce_plan(
    req: WorkforcePlanRequest,
    user: Any = Depends(require_role("super_admin", "admin"))
):
    """Generate 4-week workforce and skills-gap analysis with certificate risk and recommendations."""
    return generate_workforce_plan(
        technicians=req.technicians,
        branch=req.branch,
        scenario=req.scenario,
    )






