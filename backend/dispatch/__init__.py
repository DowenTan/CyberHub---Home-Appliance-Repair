"""Smart Dispatch module: deterministic explainable technician scoring and auto-offer cascade."""

from .config import DispatchConfig
from .engine import DispatchEngine
from .schemas import CandidateRecommendation, RecommendRequest, RecommendResponse, ScoreBreakdown

__all__ = [
    "DispatchConfig",
    "DispatchEngine",
    "CandidateRecommendation",
    "RecommendRequest",
    "RecommendResponse",
    "ScoreBreakdown",
]
