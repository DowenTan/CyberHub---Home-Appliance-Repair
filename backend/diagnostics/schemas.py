"""Pydantic schemas and contracts for CyberHub AI Diagnostics."""

from decimal import Decimal
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator


class SkillCategory(str, Enum):
    REFRIGERATION = "Refrigeration & Freezing"
    LAUNDRY = "Laundry Equipment"
    COOKING = "Cooking Equipment"
    DISHWASHERS = "Dishwashers & Ventilation"
    HEATING_COOLING = "Heating and Cooling"
    KITCHEN_FOOD = "Kitchen & Food Prep"
    FANS_CLIMATE = "Fans & Climate Aids"
    GARMENT_CLEANING = "Garment Care & Cleaning"
    TV_ENTERTAINMENT = "Televisions & Home Entertainment"


class UrgencyLevel(str, Enum):
    NORMAL = "normal"
    URGENT = "urgent"
    EMERGENCY = "emergency"


class ReviewStatus(str, Enum):
    NOT_REQUIRED = "not_required"
    PENDING = "pending"
    APPROVED = "approved"
    EDITED = "edited"
    REJECTED = "rejected"


class SafetyFlagType(str, Enum):
    GAS = "gas"
    ELECTRICAL = "electrical"
    FIRE = "fire"
    WATER_ELECTRIC = "water_electric"
    BATTERY = "battery"
    PROMPT_INJECTION = "prompt_injection_suspected"
    OTHER = "other"


class SafetyFlagSeverity(str, Enum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class SafetyFlag(BaseModel):
    type: SafetyFlagType
    severity: SafetyFlagSeverity
    message: str = Field(..., max_length=500)


class ProbableCause(BaseModel):
    cause: str = Field(..., min_length=3, max_length=200)
    likelihood: float = Field(..., ge=0.0, le=1.0)
    evidence: list[str] = Field(default_factory=list, max_length=4)
    diagnostic_steps: list[str] = Field(default_factory=list, max_length=5)
    part_skus: list[str] = Field(default_factory=list)


class PartSuggestion(BaseModel):
    sku: str
    name: str
    unit_price: Decimal = Decimal("0.00")
    is_active: bool = True


class DiagnosisOutput(BaseModel):
    """The strict JSON output schema expected from the model (Contract v1)."""

    summary: str = Field(..., max_length=280)
    probable_causes: list[ProbableCause] = Field(..., min_length=1, max_length=3)
    required_skill_category: SkillCategory
    suggested_urgency: UrgencyLevel
    estimated_hours_min: float = Field(..., ge=0.5, le=8.0)
    estimated_hours_max: float = Field(..., ge=0.5, le=8.0)
    needs_onsite_inspection: bool = True
    safety_flags: list[SafetyFlag] = Field(default_factory=list)
    customer_safety_advice: str | None = None
    customer_questions: list[str] = Field(default_factory=list, max_length=4)
    confidence: float = Field(..., ge=0.0, le=1.0)
    reasoning_brief: str = Field(..., max_length=400)

    @field_validator("estimated_hours_max")
    @classmethod
    def validate_hours_range(cls, v: float, info: Any) -> float:
        min_hours = info.data.get("estimated_hours_min")
        if min_hours is not None and v < min_hours:
            return min_hours
        return v

    @model_validator(mode="after")
    def validate_likelihood_sum(self) -> "DiagnosisOutput":
        total_likelihood = sum(c.likelihood for c in self.probable_causes)
        if total_likelihood > 1.0001:
            # Normalise likelihoods if sum exceeds 1
            for c in self.probable_causes:
                c.likelihood = round(c.likelihood / total_likelihood, 3)
        return self


class EstimateItemType(str, Enum):
    INSPECTION = "inspection"
    LABOUR = "labour"
    SPARE_PART = "spare_part"
    TRANSPORT = "transport"


class EstimateItem(BaseModel):
    item_type: EstimateItemType
    description: str
    quantity: Decimal
    unit_price: Decimal
    total_price: Decimal
    sort_order: int = 0
    sku: str | None = None


class Estimate(BaseModel):
    items: list[EstimateItem] = Field(default_factory=list)
    subtotal_min: Decimal = Decimal("0.00")
    subtotal_max: Decimal = Decimal("0.00")
    sst: Decimal = Decimal("0.00")
    total_min: Decimal = Decimal("0.00")
    total_max: Decimal = Decimal("0.00")
    currency: str = "MYR"
    assumptions: list[str] = Field(default_factory=list)
    disclaimer: str = "AI estimate only. The final quote is confirmed on site by the technician."


class PipelineInput(BaseModel):
    assessment_id: str
    repair_request_id: str
    force: bool = False


class PipelineResult(BaseModel):
    assessment_id: str
    status: str  # completed, low_confidence, failed
    diagnosis: DiagnosisOutput | None = None
    estimate: Estimate | None = None
    failure_reason: str | None = None
    source_hash: str = ""
    latency_ms: int = 0
    raw_response: dict = Field(default_factory=dict)
