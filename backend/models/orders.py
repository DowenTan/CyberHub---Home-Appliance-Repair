"""Pydantic schemas for Smart Orders management."""

from typing import Annotated, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator
from models.auth import validate_no_sqli


Urgency = Annotated[str, Field(pattern="(?i)^(low|normal|high|urgent|emergency|critical)$")]
OrderStatus = Annotated[str, Field(pattern="(?i)^(pending|dispatched|in_progress|on_job|in_transit|completed|cancelled|offered|arrived|diagnosing|quoted|closed|scheduled|on_the_way|awaiting_assignment)$")]


class OrderUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    customer: Optional[str] = None
    customer_id: Optional[UUID] = None
    appliance: Optional[str] = None
    appliance_id: Optional[UUID] = None
    service_address_id: Optional[UUID] = None
    location: Optional[str] = None
    issue: Optional[str] = None
    urgency: Optional[Urgency] = None
    status: Optional[OrderStatus] = None
    routeMode: Optional[str] = None
    dispatchNotes: Optional[str] = None
    cancellationReason: Optional[str] = None
    reserveVanParts: Optional[bool] = None
    priority: Optional[str] = None
    cost: Optional[str | float] = None
    aiEstimate: Optional[float] = Field(None, ge=0)
    assigned_tech: Optional[str] = Field(None, alias="assignedTech")
    matchedTech: Optional[str] = None
    matchedTechCode: Optional[str] = None
    matchedTechZone: Optional[str] = None
    partsStock: Optional[str] = None

    @field_validator("*", mode="before", check_fields=False)
    @classmethod
    def check_fields_sqli(cls, v):
        return validate_no_sqli(v)


class OrderCreate(OrderUpdate):
    booking_number: Optional[str] = Field(None, max_length=120)
    appliance: Optional[str] = "Home Appliance"
    issue: Optional[str] = "Service Order"
    urgency: Urgency = "NORMAL"
    status: OrderStatus = "PENDING"
