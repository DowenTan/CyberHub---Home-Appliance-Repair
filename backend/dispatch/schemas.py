"""Schemas for smart technician dispatch recommendation and auto-offer."""

from pydantic import BaseModel, Field


class ScoreBreakdown(BaseModel):
    skill_match: float = Field(..., ge=0.0, le=1.0, description="Verified skill match (proficiency / 5)")
    proximity: float = Field(..., ge=0.0, le=1.0, description="Proximity score decaying to 0 at 40 km")
    availability: float = Field(..., ge=0.0, le=1.0, description="Availability: 1.0 available, 0.3 busy")
    workload: float = Field(..., ge=0.0, le=1.0, description="Daily open/accepted workload (fewer is better)")
    rating: float = Field(..., ge=0.0, le=1.0, description="Average rating shrunk toward mean if < 10 jobs")
    cert_validity: float = Field(..., ge=0.0, le=1.0, description="Certificate validity for required skill")
    reliability: float = Field(..., ge=0.0, le=1.0, description="60-day offer acceptance rate")
    total_score: float = Field(..., ge=0.0, le=1.0, description="Weighted composite score")
    distance_km: float | None = Field(None, description="Actual distance in kilometers from customer location")
    shrunk_rating: float | None = Field(None, description="Bayesian shrunk rating out of 5.0")


class CandidateRecommendation(BaseModel):
    technician_id: str
    employee_code: str
    full_name: str
    score: float
    breakdown: ScoreBreakdown
    explanation: str
    zone: str | None = None
    phone: str | None = None
    avatar_url: str | None = None


class RecommendRequest(BaseModel):
    repair_request_id: str = Field(..., description="Booking number or repair request UUID")
    limit: int = Field(5, ge=1, le=20, description="Number of candidate technicians to rank")
    auto_offer: bool = Field(False, description="Whether to initiate an auto-offer cascade to the top candidate")


class AutoOfferInfo(BaseModel):
    assignment_id: str
    technician_id: str
    employee_code: str
    response_deadline_at: str
    status: str = "offered"


class RecommendResponse(BaseModel):
    repair_request_id: str
    booking_number: str
    urgency: str
    required_skill: str | None = None
    service_location: str | None = None
    weights_used: dict[str, float]
    candidates: list[CandidateRecommendation]
    auto_offer: AutoOfferInfo | None = None
