from typing import Optional
from fastapi import APIRouter, HTTPException
from core.database import supabase
from models.pricing import GlobalPrices, SparePartUpdate, SparePartCreate

router = APIRouter(prefix="/api/admin/pricing", tags=["Price Settings"])


def _final_price(cost: float, markup_percentage: float) -> float:
    return round(cost + (cost * (markup_percentage / 100)), 2)


@router.get("/global")
async def get_global_prices():
    response = supabase.table('global_settings').select('*').single().execute()
    if not response.data:
        raise HTTPException(status_code=404, detail="Pricing settings not found")
    return response.data


@router.post("/global")
async def update_global_prices(prices: GlobalPrices):
    data = {
        "diagnostic_fee": prices.diagnostic_fee,
        "standard_labor_rate": prices.standard_labor_rate,
        "emergency_multiplier": prices.emergency_multiplier,
    }
    response = supabase.table('global_settings').update(data).eq('id', 1).execute()
    return {"message": "Prices updated successfully", "data": response.data}


@router.get("/parts")
async def list_parts(category: Optional[str] = None, active_only: bool = False):
    """All spare parts, optionally filtered by category."""
    query = supabase.table('spare_parts_catalog').select('*').order('sku')
    if category:
        query = query.eq('category', category)
    if active_only:
        query = query.eq('is_active', True)
    return query.execute().data or []


@router.get("/categories")
async def list_categories():
    """Every category (registry + any category used by a part) with part count and average markup."""
    try:
        registry = supabase.table('appliance_categories').select('name, group_name, sort_order') \
            .eq('is_active', True).order('sort_order').execute().data or []
    except Exception:
        registry = []  # schema_additions.sql not run yet: fall back to categories found on parts

    parts = supabase.table('spare_parts_catalog').select('category, markup_percentage, is_active').execute().data or []
    stats: dict = {}
    for p in parts:
        name = p.get('category') or 'Uncategorised'
        s = stats.setdefault(name, {"parts": 0, "active_parts": 0, "markup_total": 0})
        s["parts"] += 1
        s["active_parts"] += 1 if p.get('is_active') else 0
        s["markup_total"] += p.get('markup_percentage') or 0

    groups = {r['name']: r.get('group_name') for r in registry}
    names = [r['name'] for r in registry]
    names += sorted(n for n in stats if n not in names)
    return [
        {
            "name": n,
            "group": groups.get(n) or "Other",
            "parts": stats.get(n, {}).get("parts", 0),
            "active_parts": stats.get(n, {}).get("active_parts", 0),
            "avg_markup": round(stats[n]["markup_total"] / stats[n]["parts"], 1) if n in stats else 0,
        }
        for n in names
    ]


@router.post("/parts")
async def create_spare_part(part: SparePartCreate):
    existing = supabase.table('spare_parts_catalog').select('sku').eq('sku', part.sku).limit(1).execute().data
    if existing:
        raise HTTPException(status_code=409, detail=f"SKU {part.sku} already exists")
    row = {
        "sku": part.sku,
        "name": part.name,
        "category": part.category,
        "supplier_cost": part.supplier_cost,
        "markup_percentage": part.markup_percentage,
        "final_price": _final_price(part.supplier_cost, part.markup_percentage),
        "is_active": part.is_active,
    }
    response = supabase.table('spare_parts_catalog').insert(row).execute()
    return response.data[0] if response.data else row


@router.patch("/parts/{sku}")
async def update_spare_part(sku: str, part: SparePartUpdate):
    final_price = _final_price(part.supplier_cost, part.markup_percentage)
    data = {
        "markup_percentage": part.markup_percentage,
        "supplier_cost": part.supplier_cost,
        "final_price": final_price,
        "is_active": part.is_active,
    }
    supabase.table('spare_parts_catalog').update(data).eq('sku', sku).execute()
    return {"message": f"Part {sku} updated", "final_price": final_price}
