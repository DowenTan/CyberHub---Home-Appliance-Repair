"""Deterministic scoring functions for technician candidates."""

import math
from datetime import datetime, timezone
from typing import Any

from .config import DispatchConfig, dispatch_config


def compute_skill_match_score(
    technician_skills: list[dict[str, Any]],
    required_skill_id: str | None,
    required_category: str | None = None,
) -> tuple[float, bool]:
    """Computes normalized skill match (proficiency / 5.0).

    Returns (score, has_verified_skill).
    """
    if not required_skill_id and not required_category:
        return 1.0, True

    req_id = str(required_skill_id).lower() if required_skill_id else None
    req_cat = str(required_category).lower() if required_category else None

    best_proficiency = 0.0
    has_verified = False

    for s in technician_skills:
        s_id = str(s.get("skill_id") or s.get("id") or "").lower()
        s_name = str((s.get("skills") or {}).get("name") or s.get("name") or "").lower()
        s_verified = bool(s.get("verified", True))
        prof = float(s.get("proficiency_level") or 4.0)

        matches_id = req_id and (req_id == s_id or req_id in s_name)
        matches_cat = req_cat and (req_cat in s_name or req_cat in str(s.get("category", "")).lower())

        if matches_id or matches_cat:
            if s_verified:
                has_verified = True
                if prof > best_proficiency:
                    best_proficiency = prof

    if not has_verified and (required_skill_id or required_category):
        return 0.0, False

    score = min(1.0, max(0.0, best_proficiency / 5.0))
    return score, True


def compute_proximity_score(
    distance_km: float | None,
    max_km: float = 40.0,
) -> float:
    """Computes proximity score with linear decay to 0 at max_km.

    distance 0 km -> 1.0
    distance 40 km -> 0.0
    distance > 40 km -> 0.0
    """
    if distance_km is None:
        return 0.5  # Neutral fallback when distance is unknown
    if distance_km <= 0.0:
        return 1.0
    if distance_km >= max_km:
        return 0.0
    return round(1.0 - (distance_km / max_km), 4)


def compute_availability_score(
    availability_status: str,
    has_overlapping_slot: bool = False,
) -> tuple[float, bool]:
    """Computes availability score.

    available -> 1.0
    busy -> 0.3
    offline / on_leave / overlapping slot -> 0.0 (excluded)
    Returns (score, is_available_for_dispatch).
    """
    status = (availability_status or "").lower().strip()
    if has_overlapping_slot or status in ("offline", "on_leave"):
        return 0.0, False
    if status == "busy":
        return 0.3, True
    return 1.0, True


def compute_workload_score(
    active_jobs_today: int,
    max_baseline: int = 6,
) -> float:
    """Computes daily workload score (fewer active jobs is better).

    0 jobs -> 1.0
    max_baseline jobs -> 0.0
    """
    if active_jobs_today <= 0:
        return 1.0
    if active_jobs_today >= max_baseline:
        return 0.0
    return round(1.0 - (active_jobs_today / max_baseline), 4)


def compute_shrunk_rating_score(
    average_rating: float,
    completed_jobs: int,
    config: DispatchConfig = dispatch_config,
) -> tuple[float, float]:
    """Computes Empirical Bayes rating shrunk toward prior mean for technicians with < 10 completed jobs.

    Returns (normalized_score 0..1, shrunk_rating 0..5).
    """
    raw_rating = max(0.0, min(5.0, float(average_rating or 4.5)))
    n = max(0, int(completed_jobs or 0))

    if n >= config.min_jobs_for_raw_rating:
        shrunk = raw_rating
    else:
        # Bayesian shrinkage
        prior_mean = config.prior_rating_mean
        prior_weight = config.prior_rating_weight
        shrunk = (raw_rating * n + prior_mean * prior_weight) / (n + prior_weight)

    score = min(1.0, max(0.0, round(shrunk / 5.0, 4)))
    return score, round(shrunk, 2)


def compute_cert_validity_score(
    certifications: list[dict[str, Any]],
    required_category: str | None = None,
    now: datetime | None = None,
) -> tuple[float, bool]:
    """Computes certificate validity for the skill.

    Returns (score, is_valid).
    Hard exclusion if certificate is expired for gas/electrical categories.
    """
    current_time = now or datetime.now(timezone.utc)
    is_gas_or_electrical = required_category and any(
        kw in required_category.lower() for kw in ("gas", "electr", "hvac", "cooling", "wireman")
    )

    if not certifications:
        # If gas/electrical strictly requires cert, exclude
        if is_gas_or_electrical:
            return 0.0, False
        return 0.5, True

    has_expired_critical = False
    has_valid_verified = False

    for cert in certifications:
        status = (cert.get("verification_status") or cert.get("status") or "").lower()
        expires_on = cert.get("expires_on") or cert.get("expiresOn")
        is_expired = False
        if expires_on:
            try:
                exp_date = datetime.fromisoformat(str(expires_on).replace("Z", "+00:00"))
                if exp_date < current_time:
                    is_expired = True
            except Exception:
                pass

        if is_expired:
            has_expired_critical = True
        elif status == "verified" or not status:
            has_valid_verified = True

    if is_gas_or_electrical and has_expired_critical and not has_valid_verified:
        return 0.0, False

    if has_valid_verified:
        return 1.0, True
    return 0.2, True


def compute_reliability_score(
    offers_accepted_60d: int,
    offers_total_60d: int,
) -> float:
    """Computes acceptance rate in the last 60 days from job_assignments."""
    if offers_total_60d <= 0:
        return 0.90  # High default prior for technicians without offers yet
    rate = offers_accepted_60d / offers_total_60d
    return min(1.0, max(0.0, round(rate, 4)))


def check_fairness_cap(
    technician_weekly_jobs: int,
    branch_weekly_average_jobs: float,
    urgency: str | None = None,
    multiplier: float = 1.40,
) -> bool:
    """Fairness guardrail: caps the share of jobs any technician receives in a week at 1.4x the branch average.

    Emergency urgency bypasses this fairness cap.
    Returns True if technician passes fairness check (can be dispatched), False if capped out.
    """
    if urgency and urgency.lower() == "emergency":
        return True
    if branch_weekly_average_jobs <= 0.0:
        return True

    cap = branch_weekly_average_jobs * multiplier
    return technician_weekly_jobs <= cap


def haversine_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculates great-circle distance between two GPS coordinates in kilometers."""
    r = 6371.0  # Earth's radius in km
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(delta_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(r * c, 2)
