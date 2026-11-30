"""FastAPI Router for Smart Dispatch: recommendations and auto-offer cascade."""

import logging
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from postgrest.exceptions import APIError
from backend.core.database import supabase
from backend.core.security import require_mfa_write, require_role
from backend.dispatch.auto_offer import expire_unanswered_offers
from backend.dispatch.engine import dispatch_engine
from backend.dispatch.schemas import RecommendRequest, RecommendResponse

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/admin/dispatch",
    tags=["Smart Dispatch"],
    dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)],
)


@router.post("/recommend", response_model=RecommendResponse)
def recommend_dispatch(req: RecommendRequest):
    """Recommends top technicians for a repair request using explainable multi-factor scoring.

    Optionally initiates an auto-offer cascade to the top candidate.
    """
    try:
        res = dispatch_engine.recommend(
            repair_request_id=req.repair_request_id,
            limit=req.limit,
            auto_offer=req.auto_offer,
        )
        return res
    except LookupError as exc:
        raise HTTPException(404, "Repair request not found") from exc
    except Exception as e:
        logger.error(f"Dispatch recommendation failed for {req.repair_request_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Dispatch recommendation error: {str(e)}") from e


class AssignRequest(BaseModel):
    order_id: str
    tech_code: str


@router.post("/assign")
def assign_technician(payload: AssignRequest):
    """Assigns and dispatches a technician to an order."""
    try:
        order = dispatch_engine.get_repair_request(payload.order_id)
    except LookupError as exc:
        raise HTTPException(404, "Repair request not found") from exc
    techs = supabase.table("technician_profiles").select("employee_code,user_id").eq(
        "employee_code", payload.tech_code.strip().upper()).limit(1).execute().data
    if not techs or not techs[0]["user_id"]:
        raise HTTPException(404, "Technician with a linked account not found")
    try:
        result = supabase.rpc("dashboard_dispatch_offer", {
            "p_repair": order["id"], "p_technician": techs[0]["user_id"], "p_replace": True,
        }).execute().data
    except APIError as exc:
        if exc.code in {"22023", "P0002", "23505"}:
            raise HTTPException(409, exc.message) from exc
        raise
    if not result or not result.get("assignment_id"):
        raise HTTPException(502, "Supabase did not confirm the assignment")
    return {"status": "ok", "order_id": order["id"], "tech_code": techs[0]["employee_code"], "assignment": result}


@router.post("/auto-offer/expire-sweep")
def trigger_expire_sweep():
    """Admin endpoint to check and expire unanswered job assignments past their deadline,

    automatically cascading to the next eligible technician candidate.
    """
    try:
        expired = expire_unanswered_offers(
            db_client=dispatch_engine.db,
            dispatch_engine=dispatch_engine,
        )
        return {"status": "ok", "expired_count": len(expired), "expired_assignment_ids": expired}
    except Exception as e:
        logger.error(f"Auto-offer sweeper failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Sweeper error: {str(e)}") from e
