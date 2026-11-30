from pydantic import BaseModel
from typing import Optional

class GlobalPrices(BaseModel):
    diagnostic_fee: float
    standard_labor_rate: float
    emergency_multiplier: float

class SparePartUpdate(BaseModel):
    sku: str
    markup_percentage: int
    supplier_cost: float
    is_active: bool

class SparePartCreate(BaseModel):
    sku: str
    name: str
    category: str
    supplier_cost: float
    markup_percentage: int = 0
    is_active: bool = True
