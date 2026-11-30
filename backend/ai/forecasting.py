"""Demand Forecasting & Parts Inventory Optimization (B7).

Provides:
1. Multi-week demand forecasting incorporating Malaysian holidays & monsoon seasonality.
2. Spare parts safety stock and reorder point calculations.
3. Guardrailed markup adjustment recommendations (capped at ±10 percentage points).
"""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field

# Key Malaysian seasonal events
MALAYSIAN_CALENDAR_FACTORS = {
    "monsoon_season": {"months": [11, 12, 1], "factor": 1.25, "reason": "Monsoon rains increase dryer/washing machine faults"},
    "heatwave_season": {"months": [5, 6, 7], "factor": 1.35, "reason": "Hot weather drives air conditioner failure spikes"},
    "festive_seasons": {"months": [2, 4], "factor": 1.20, "reason": "Pre-CNY and Pre-Raya household appliance usage surge"},
}


class ForecastPoint(BaseModel):
    week_start: str
    predicted_demand: float
    lower_bound: float
    upper_bound: float


class ForecastResult(BaseModel):
    category: str
    branch_id: Optional[str] = None
    horizon_weeks: int
    model_name: str
    points: List[ForecastPoint]
    seasonal_factors_applied: List[str]


def compute_weekly_forecast(
    category: str,
    baseline_weekly_demand: float = 35.0,
    horizon_weeks: int = 8,
    branch_id: Optional[str] = None,
    start_date: Optional[date] = None,
) -> ForecastResult:
    """Computes weekly demand forecast with confidence intervals and Malaysian seasonal effects."""
    start = start_date or date.today()
    points = []
    factors_applied = set()

    for w in range(horizon_weeks):
        wk_date = start + timedelta(weeks=w)
        month = wk_date.month

        multiplier = 1.0

        # Check air conditioner heatwaves
        if category.lower() in ("air conditioner", "air-con", "ac"):
            if month in MALAYSIAN_CALENDAR_FACTORS["heatwave_season"]["months"]:
                multiplier *= MALAYSIAN_CALENDAR_FACTORS["heatwave_season"]["factor"]
                factors_applied.add("heatwave_season")

        # Check washing machine monsoon
        if category.lower() in ("washing machine", "dryer"):
            if month in MALAYSIAN_CALENDAR_FACTORS["monsoon_season"]["months"]:
                multiplier *= MALAYSIAN_CALENDAR_FACTORS["monsoon_season"]["factor"]
                factors_applied.add("monsoon_season")

        pred = round(baseline_weekly_demand * multiplier, 1)
        lower = round(max(0.0, pred * 0.85), 1)
        upper = round(pred * 1.15, 1)

        points.append(ForecastPoint(
            week_start=wk_date.isoformat(),
            predicted_demand=pred,
            lower_bound=lower,
            upper_bound=upper,
        ))

    return ForecastResult(
        category=category,
        branch_id=branch_id,
        horizon_weeks=horizon_weeks,
        model_name="ets_malaysian_calendar_baseline",
        points=points,
        seasonal_factors_applied=list(factors_applied),
    )


def compute_parts_reorder_suggestion(
    sku: str,
    weekly_forecast: float,
    lead_time_days: int = 7,
    current_stock: int = 10,
    service_level_z: float = 1.65,  # 95% service level
) -> Dict[str, Any]:
    """Calculates suggested reorder quantity: (Demand * Lead Time) + Safety Stock."""
    lead_time_weeks = lead_time_days / 7.0
    expected_lead_time_demand = weekly_forecast * lead_time_weeks
    # Standard deviation estimate
    sigma_demand = weekly_forecast * 0.20
    safety_stock = int(round(service_level_z * sigma_demand * (lead_time_weeks ** 0.5)))
    reorder_point = int(round(expected_lead_time_demand + safety_stock))

    suggested_order = max(0, reorder_point - current_stock)

    return {
        "sku": sku,
        "current_stock": current_stock,
        "lead_time_days": lead_time_days,
        "reorder_point": reorder_point,
        "safety_stock": safety_stock,
        "suggested_order_quantity": suggested_order,
        "status": "REORDER_RECOMMENDED" if current_stock <= reorder_point else "SUFFICIENT",
    }


def recommend_markup_adjustment(
    sku: str,
    supplier_cost: Decimal,
    current_markup_pct: Decimal,
    target_demand_trend: str = "increasing",  # "increasing" or "decreasing"
) -> Dict[str, Any]:
    """Recommends spare part markup adjustment within strict guardrails.

    Guardrails:
    1. Maximum change: ±10 percentage points per recommendation.
    2. Floor margin: price must never fall below supplier cost.
    """
    if target_demand_trend == "increasing":
        suggested_delta = Decimal("5.0")  # +5%
    else:
        suggested_delta = Decimal("-5.0") # -5%

    # Cap delta at ±10 percentage points
    capped_delta = max(Decimal("-10.0"), min(Decimal("10.0"), suggested_delta))
    new_markup_pct = max(Decimal("10.0"), current_markup_pct + capped_delta)

    # Calculate prices
    multiplier = Decimal("1.00") + (new_markup_pct / Decimal("100.0"))
    recommended_price = (supplier_cost * multiplier).quantize(Decimal("0.01"))

    assert recommended_price >= supplier_cost, "Violation: Recommended price cannot fall below supplier cost"

    return {
        "sku": sku,
        "supplier_cost": str(supplier_cost),
        "current_markup_pct": str(current_markup_pct),
        "recommended_markup_pct": str(new_markup_pct),
        "markup_delta": str(capped_delta),
        "recommended_retail_price": str(recommended_price),
        "proposal_summary": f"Update {sku} markup from {current_markup_pct}% to {new_markup_pct}% (RM {recommended_price}) based on demand trend.",
    }
