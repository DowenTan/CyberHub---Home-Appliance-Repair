"""FastAPI Router for Smart Dispatch: recommendations and auto-offer cascade."""

import logging
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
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
    except Exception as e:
        logger.error(f"Dispatch recommendation failed for {req.repair_request_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Dispatch recommendation error: {str(e)}") from e


class AssignRequest(BaseModel):
    order_id: str
    tech_code: str


@router.post("/assign")
def assign_technician(payload: AssignRequest):
    """Assigns and dispatches a technician to an order."""
    clean_id = payload.order_id.replace("#", "")
    ch_id = f"CH-{clean_id.replace('ORD-', '')}" if not clean_id.startswith("CH-") else clean_id
    try:
        supabase.table("repair_requests").update({"status": "dispatched"}).or_(
            f"booking_number.eq.{clean_id},booking_number.eq.{ch_id}"
        ).execute()
        supabase.table("technician_profiles").update({"availability_status": "busy"}).eq(
            "employee_code", payload.tech_code
        ).execute()
        return {"status": "ok", "order_id": payload.order_id, "tech_code": payload.tech_code}
    except Exception as e:
        logger.error(f"Dispatch assign failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Assign error: {str(e)}") from e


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
