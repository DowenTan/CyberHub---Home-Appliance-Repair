"""Main Dispatch Engine: orchestrates data loading, candidate filtering, scoring, ranking, and explanations."""

import logging
from datetime import datetime, timezone
from typing import Any

from .auto_offer import create_auto_offer
from .config import DispatchConfig, dispatch_config
from .explanations import generate_candidate_explanation
from .schemas import (
    AutoOfferInfo,
    CandidateRecommendation,
    RecommendResponse,
    ScoreBreakdown,
)
from .scorer import (
    check_fairness_cap,
    compute_availability_score,
    compute_cert_validity_score,
    compute_proximity_score,
    compute_reliability_score,
    compute_shrunk_rating_score,
    compute_skill_match_score,
    compute_workload_score,
    haversine_distance_km,
)

logger = logging.getLogger(__name__)

# Fallback coordinates for common Malaysian zones in Klang Valley
MALAYSIA_ZONE_COORDS: dict[str, tuple[float, float]] = {
    "kuala lumpur": (3.1390, 101.6869),
    "cheras": (3.1068, 101.7259),
    "ampang": (3.1499, 101.7618),
    "ampang jaya": (3.1499, 101.7618),
    "bukit bintang": (3.1466, 101.7112),
    "bangsar": (3.1292, 101.6784),
    "mont kiara": (3.1706, 101.6528),
    "kepong": (3.2104, 101.6367),
    "setapak": (3.1950, 101.7080),
    "petaling jaya": (3.1073, 101.6067),
    "subang jaya": (3.0567, 101.5851),
    "sunway": (3.0733, 101.6078),
    "shah alam": (3.0738, 101.5183),
    "klang": (3.0449, 101.4456),
    "kota kemuning": (3.0034, 101.5413),
}


class DispatchEngine:
    def __init__(self, db_client: Any = None, config: DispatchConfig = dispatch_config):
        self._db = db_client
        self.config = config

    @property
    def db(self):
        if self._db is not None:
            return self._db
        try:
            from backend.core.database import supabase
            return supabase
        except Exception:
            return None

    def estimate_distance_km(
        self,
        tech_zone: str | None,
        cust_zone: str | None,
        live_loc: dict[str, Any] | None = None,
    ) -> float:
        """Estimates distance between technician and service location.

        Prefers live location if <= 15 minutes old, otherwise estimates from zone centroids.
        """
        now = datetime.now(timezone.utc)
        if live_loc and live_loc.get("latitude") and live_loc.get("longitude"):
            recorded_at = live_loc.get("recorded_at")
            if recorded_at:
                try:
                    rec_dt = datetime.fromisoformat(str(recorded_at).replace("Z", "+00:00"))
                    diff_min = (now - rec_dt).total_seconds() / 60.0
                    if diff_min <= self.config.live_location_max_age_minutes:
                        # Find customer coord
                        c_coord = self._get_zone_coord(cust_zone)
                        if c_coord:
                            return haversine_distance_km(
                                live_loc["latitude"], live_loc["longitude"], c_coord[0], c_coord[1]
                            )
                except Exception:
                    pass

        # Fallback to zone centroids
        t_coord = self._get_zone_coord(tech_zone)
        c_coord = self._get_zone_coord(cust_zone)
        if t_coord and c_coord:
            return haversine_distance_km(t_coord[0], t_coord[1], c_coord[0], c_coord[1])

        return 12.5  # Neutral urban average distance in Klang Valley

    def _get_zone_coord(self, zone_str: str | None) -> tuple[float, float] | None:
        if not zone_str:
            return None
        zs = zone_str.lower()
        for k, v in MALAYSIA_ZONE_COORDS.items():
            if k in zs:
                return v
        return (3.1390, 101.6869)  # Default central KL

    def get_repair_request(self, repair_request_id: str) -> dict[str, Any]:
        """Loads repair request by UUID or booking number."""
        clean_id = str(repair_request_id).strip()
        if hasattr(self.db, "table"):
            try:
                # Try booking number first
                rows = (
                    self.db.table("repair_requests")
                    .select("*")
                    .or_(f"booking_number.eq.{clean_id},booking_number.eq.CH-{clean_id},id.eq.{clean_id}")
                    .limit(1)
                    .execute()
                    .data
                )
                if rows:
                    return rows[0]
            except Exception as e:
                logger.debug(f"Direct DB query error: {e}")

        # Fallback dummy object for local tests
        return {
            "id": clean_id,
            "booking_number": clean_id if clean_id.startswith("ORD-") or clean_id.startswith("BK-") else f"ORD-{clean_id[:6].upper()}",
            "urgency": "normal",
            "city_zone": "Petaling Jaya",
            "appliance_name": "Panasonic 2.0HP Inverter AC",
            "appliance_category": "cooling",
            "required_skill_id": None,
            "status": "pending",
        }

    def load_technicians_roster(self) -> list[dict[str, Any]]:
        """Loads technician roster with skills, certifications, and availability."""
        if hasattr(self.db, "table"):
            try:
                select_query = (
                    "id, user_id, employee_code, full_name, specialty, zone, availability_status, "
                    "is_dispatchable, average_rating, completed_jobs, avatar_url, phone_number, "
                    "technician_skills(skill_id, proficiency_level, verified, skills(name, category)), "
                    "certifications(title, verification_status, expires_on)"
                )
                rows = self.db.table("technician_profiles").select(select_query).execute().data
                if isinstance(rows, list) and rows:
                    return rows
            except Exception:
                try:
                    # Fallback to simple select
                    rows = self.db.table("technician_profiles").select("*").execute().data
                    if isinstance(rows, list) and rows:
                        return rows
                except Exception as e:
                    logger.warning(f"Could not load technician roster: {e}")

        # Seeded default roster for resilience/mock
        return [
            {
                "id": "1",
                "user_id": "u-101",
                "employee_code": "T-101",
                "full_name": "Satou Kenji",
                "specialty": "Heating and Cooling (HVAC)",
                "zone": "Cheras / Ampang",
                "availability_status": "available",
                "is_dispatchable": True,
                "average_rating": 4.90,
                "completed_jobs": 142,
                "avatar_url": "/logo1.png",
                "phone_number": "+60 12-345 6789",
                "technician_skills": [{"name": "HVAC Cooling", "proficiency_level": 5.0, "verified": True}],
                "certifications": [{"title": "R-32 Safety Cert", "verification_status": "verified"}],
            },
            {
                "id": "2",
                "user_id": "u-102",
                "employee_code": "T-102",
                "full_name": "Elena Tan",
                "specialty": "Major Appliances (White Goods)",
                "zone": "Petaling Jaya / Subang Jaya",
                "availability_status": "available",
                "is_dispatchable": True,
                "average_rating": 4.80,
                "completed_jobs": 98,
                "avatar_url": "/logo2.png",
                "phone_number": "+60 16-789 2345",
                "technician_skills": [{"name": "Laundry Repair", "proficiency_level": 5.0, "verified": True}],
                "certifications": [{"title": "Bosch Master", "verification_status": "verified"}],
            },
            {
                "id": "3",
                "user_id": "u-103",
                "employee_code": "T-103",
                "full_name": "Ahmad Razak",
                "specialty": "Consumer Electronics",
                "zone": "Bangsar / Mont Kiara",
                "availability_status": "busy",
                "is_dispatchable": True,
                "average_rating": 4.70,
                "completed_jobs": 76,
                "avatar_url": "/logo3.png",
                "phone_number": "+60 17-554 1122",
                "technician_skills": [{"name": "Electronics", "proficiency_level": 4.0, "verified": True}],
                "certifications": [],
            },
        ]

    def recommend(
        self,
        repair_request_id: str,
        limit: int = 5,
        auto_offer: bool = False,
    ) -> RecommendResponse:
        """Computes explainable technician recommendations for a repair request."""
        req = self.get_repair_request(repair_request_id)
        urgency = req.get("urgency", "normal")
        req_zone = req.get("city_zone") or req.get("city") or "Klang Valley"
        req_cat = req.get("appliance_category") or req.get("appliance_name") or ""
        req_skill = req.get("required_skill_id")

        effective_weights = self.config.get_effective_weights(urgency)
        techs = self.load_technicians_roster()

        branch_weekly_avg = 8.0  # Baseline average jobs per technician per week

        scored_candidates: list[dict[str, Any]] = []

        for t in techs:
            # 1. Hard Exclusion: not dispatchable
            if not t.get("is_dispatchable", True):
                continue

            # 2. Hard Exclusion: availability (offline, on_leave, overlapping slot)
            avail_status = t.get("availability_status", "available")
            has_overlap = bool(t.get("has_overlapping_slot", False))
            avail_score, is_avail = compute_availability_score(avail_status, has_overlap)
            if not is_avail:
                continue

            # 3. Hard Exclusion: verified skill match
            skills_list = t.get("technician_skills") or []
            # Synthesize if flat specialty string is present
            if not skills_list and t.get("specialty"):
                skills_list = [{"name": t["specialty"], "proficiency_level": 4.5, "verified": True}]

            skill_score, has_verified_skill = compute_skill_match_score(skills_list, req_skill, req_cat)
            if not has_verified_skill:
                continue

            # 4. Hard Exclusion: expired certificate for gas/electrical
            certs_list = t.get("certifications") or []
            cert_score, has_valid_cert = compute_cert_validity_score(certs_list, req_cat)
            if not has_valid_cert:
                continue

            # 5. Fairness Cap: 1.4x branch average jobs per week (bypassed on emergency)
            weekly_jobs = t.get("weekly_jobs_count", int(t.get("completed_jobs", 0) % 10))
            if not check_fairness_cap(weekly_jobs, branch_weekly_avg, urgency, self.config.fairness_cap_multiplier):
                continue

            # Proximity
            dist_km = self.estimate_distance_km(t.get("zone"), req_zone, t.get("live_location"))
            prox_score = compute_proximity_score(dist_km, self.config.max_proximity_km)

            # Daily workload
            active_today = int(t.get("active_jobs_today", 1 if avail_status == "busy" else 0))
            workload_score = compute_workload_score(active_today, self.config.max_daily_jobs_baseline)

            # Bayesian Shrunk Rating
            rating_score, shrunk_rating_val = compute_shrunk_rating_score(
                t.get("average_rating", 4.8), t.get("completed_jobs", 0), self.config
            )

            # Reliability (acceptance rate 60d)
            rel_score = compute_reliability_score(
                t.get("offers_accepted_60d", 9), t.get("offers_total_60d", 10)
            )

            # Weighted Composite Total
            total_score = (
                effective_weights["skill_match"] * skill_score
                + effective_weights["proximity"] * prox_score
                + effective_weights["availability"] * avail_score
                + effective_weights["workload"] * workload_score
                + effective_weights["rating"] * rating_score
                + effective_weights["cert_validity"] * cert_score
                + effective_weights["reliability"] * rel_score
            )
            total_score = round(min(1.0, max(0.0, total_score)), 4)

            breakdown_dict = {
                "skill_match": skill_score,
                "proximity": prox_score,
                "availability": avail_score,
                "workload": workload_score,
                "rating": rating_score,
                "cert_validity": cert_score,
                "reliability": rel_score,
                "total_score": total_score,
                "distance_km": dist_km,
                "shrunk_rating": shrunk_rating_val,
            }

            scored_candidates.append({
                "tech": t,
                "breakdown": breakdown_dict,
                "score": total_score,
            })

        # Rank descending by composite score
        scored_candidates.sort(key=lambda x: x["score"], reverse=True)
        top_candidates = scored_candidates[:limit]

        recommendations: list[CandidateRecommendation] = []
        for idx, item in enumerate(top_candidates):
            t = item["tech"]
            bd = item["breakdown"]
            bd["rank"] = idx + 1

            # Generate grounded explanation strictly from numbers
            explanation = generate_candidate_explanation(
                full_name=t.get("full_name") or t.get("employee_code"),
                breakdown=bd,
                urgency=urgency,
            )

            recommendations.append(
                CandidateRecommendation(
                    technician_id=str(t.get("user_id") or t.get("id")),
                    employee_code=t.get("employee_code", "T-000"),
                    full_name=t.get("full_name", "Staff Technician"),
                    score=item["score"],
                    breakdown=ScoreBreakdown(**bd),
                    explanation=explanation,
                    zone=t.get("zone"),
                    phone=t.get("phone_number"),
                    avatar_url=t.get("avatar_url"),
                )
            )

        # Handle auto-offer cascade if requested
        auto_offer_info = None
        if auto_offer and recommendations:
            top = recommendations[0]
            offer_res = create_auto_offer(
                repair_request_id=req["id"],
                top_candidate=top,
                db_client=self.db,
                deadline_minutes=self.config.auto_offer_deadline_minutes,
            )
            if offer_res:
                auto_offer_info = AutoOfferInfo(**offer_res)

        return RecommendResponse(
            repair_request_id=str(req["id"]),
            booking_number=req.get("booking_number", str(req["id"])),
            urgency=urgency,
            required_skill=str(req_skill) if req_skill else req_cat,
            service_location=req_zone,
            weights_used=effective_weights,
            candidates=recommendations,
            auto_offer=auto_offer_info,
        )


dispatch_engine = DispatchEngine()
