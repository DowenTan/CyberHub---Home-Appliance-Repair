"""Pydantic schemas for Smart Orders management."""

from typing import Optional
from pydantic import BaseModel, Field


class OrderCreate(BaseModel):
    booking_number: Optional[str] = Field(None, description="Custom booking code, e.g. ORD-101 or CH-101")
    appliance: Optional[str] = Field("Home Appliance", description="Appliance brand and model")
    issue: Optional[str] = Field("Service Order", description="Customer reported fault or issue title")
    urgency: str = Field("NORMAL", pattern="^(LOW|NORMAL|HIGH|EMERGENCY|low|normal|high|emergency)$")
    status: str = Field("PENDING", pattern="^(PENDING|DISPATCHED|IN_PROGRESS|COMPLETED|CANCELLED|pending|dispatched|in_progress|completed|cancelled)$")
    customer_id: Optional[str] = None
    appliance_id: Optional[str] = None


class OrderUpdate(BaseModel):
    issue: Optional[str] = None
    urgency: Optional[str] = Field(None, pattern="^(LOW|NORMAL|HIGH|EMERGENCY|low|normal|high|emergency)$")
    status: Optional[str] = Field(None, pattern="^(PENDING|DISPATCHED|IN_PROGRESS|COMPLETED|CANCELLED|pending|dispatched|in_progress|completed|cancelled)$")
    assignedTech: Optional[str] = None
