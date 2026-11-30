from pydantic import BaseModel
from typing import Optional


class GlobalPrices(BaseModel):
    diagnostic_fee: float
    standard_labor_rate: float
    emergency_multiplier: float


class SparePartUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    markup_percentage: Optional[float] = None
    supplier_cost: Optional[float] = None
    is_active: Optional[bool] = None


class SparePartCreate(BaseModel):
    sku: str
    name: str
    category: str = "General"
    supplier_cost: float
    markup_percentage: float = 0.0
    is_active: bool = True
