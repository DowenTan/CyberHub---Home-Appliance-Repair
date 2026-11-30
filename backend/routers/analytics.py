from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, Query
from core.database import supabase
from core.security import require_role

router = APIRouter(
    prefix="/api/admin/analytics",
    tags=["Service Analytics"],
    dependencies=[Depends(require_role("super_admin", "admin", "executive"))],
)


def _params(**kwargs) -> dict:
    """Drop None values so the SQL function defaults apply."""
    return {k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in kwargs.items() if v is not None}


@router.get("/categories")
async def category_summary(date_from: Optional[datetime] = None, date_to: Optional[datetime] = None):
    """Jobs, revenue (paid invoices), average ticket and rating per appliance category."""
    res = supabase.rpc("analytics_category_summary", _params(p_from=date_from, p_to=date_to)).execute()
    return res.data or []


@router.get("/revenue")
async def revenue_series(
    resolution: str = Query("month", pattern="^(year|month|day|hour)$"),
    category: Optional[str] = None,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
):
    """Revenue + completed jobs over time, optionally for one category."""
    res = supabase.rpc(
        "analytics_revenue_series",
        _params(p_resolution=resolution, p_category=category, p_from=date_from, p_to=date_to),
    ).execute()
    return res.data or []
