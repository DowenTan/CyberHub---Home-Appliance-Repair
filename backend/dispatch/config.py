"""Configuration and weights for smart technician dispatch."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class DispatchWeights(BaseSettings):
    skill_match: float = 0.30
    proximity: float = 0.20
    availability: float = 0.15
    workload: float = 0.10
    rating: float = 0.10
    cert_validity: float = 0.05
    reliability: float = 0.10


class EmergencyWeightDeltas(BaseSettings):
    proximity: float = 0.15
    rating: float = -0.05
    workload: float = -0.10


class DispatchConfig(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="DISPATCH_", env_file=".env", extra="ignore")

    # Proximity parameters
    max_proximity_km: float = 40.0
    live_location_max_age_minutes: int = 15

    # Rating shrinkage parameters (Empirical Bayes toward mean for technicians with < 10 jobs)
    min_jobs_for_raw_rating: int = 10
    prior_rating_mean: float = 4.50
    prior_rating_weight: float = 5.0

    # Workload normalization
    max_daily_jobs_baseline: int = 6

    # Fairness cap
    fairness_cap_multiplier: float = 1.40  # 1.4x branch average job share cap per week

    # Auto-offer parameters
    auto_offer_deadline_minutes: int = 10

    # Base weights
    weights: DispatchWeights = DispatchWeights()
    emergency_deltas: EmergencyWeightDeltas = EmergencyWeightDeltas()

    def get_effective_weights(self, urgency: str | None = None) -> dict[str, float]:
        """Returns normalized scoring weights adjusted for urgency."""
        w = {
            "skill_match": self.weights.skill_match,
            "proximity": self.weights.proximity,
            "availability": self.weights.availability,
            "workload": self.weights.workload,
            "rating": self.weights.rating,
            "cert_validity": self.weights.cert_validity,
            "reliability": self.weights.reliability,
        }
        if urgency and urgency.lower() == "emergency":
            w["proximity"] = max(0.0, w["proximity"] + self.emergency_deltas.proximity)
            w["rating"] = max(0.0, w["rating"] + self.emergency_deltas.rating)
            w["workload"] = max(0.0, w["workload"] + self.emergency_deltas.workload)

        # Normalize to ensure sum is exactly 1.0
        total = sum(w.values())
        if total > 0:
            return {k: round(v / total, 4) for k, v in w.items()}
        return w


dispatch_config = DispatchConfig()
