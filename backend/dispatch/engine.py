"""Main Dispatch Engine: orchestrates data loading, candidate filtering, scoring, ranking, and explanations."""

import logging
from datetime import datetime, timedelta, timezone
from uuid import UUID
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
    ) -> float | None:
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

        return None

    def _get_zone_coord(self, zone_str: str | None) -> tuple[float, float] | None:
        if not zone_str:
            return None
        zs = zone_str.lower()
        for k, v in MALAYSIA_ZONE_COORDS.items():
            if k in zs:
                return v
        return None

    def get_repair_request(self, repair_request_id: str) -> dict[str, Any]:
        """Loads repair request by UUID or booking number."""
        code = str(repair_request_id).strip().lstrip("#")
        query = self.db.table("repair_requests").select(
            "id,booking_number,status,urgency,required_skill_id,addresses(city),appliances(category),"
            "dashboard_order_details(details)"
        )
        try:
            uid = str(UUID(code))
        except ValueError:
            rows = query.eq("booking_number", code).limit(1).execute().data
            if not rows and code.upper().startswith("ORD-"):
                rows = query.eq("booking_number", "CH-" + code[4:]).limit(1).execute().data
        else:
            rows = query.eq("id", uid).limit(1).execute().data
        if not rows:
            raise LookupError("Repair request not found")
        row = rows[0]
        details = (row.get("dashboard_order_details") or {}).get("details") or {}
        row["city_zone"] = (row.get("addresses") or {}).get("city") or details.get("zone")
        row["appliance_category"] = (row.get("appliances") or {}).get("category") or details.get("category")
        return row

    def load_technicians_roster(self) -> list[dict[str, Any]]:
        """Join qualifications and workload by the user UUID used in live assignments."""
        def pages(query):
            start = 0
            while True:
                rows = query.range(start, start + 499).execute().data
                yield from rows
                if len(rows) < 500:
                    return
                start += len(rows)

        roster = {t["user_id"]: t for t in pages(self.db.table("technician_profiles").select(
            "id,user_id,employee_code,full_name,specialty,zone,availability_status,is_dispatchable,"
            "branch_id,average_rating,completed_jobs,avatar_url,phone_number"
        ).eq("account_status", "active").eq("is_dispatchable", True).order("id")) if t["user_id"]}
        if not roster:
            return []
        for row in roster.values():
            row.update(technician_skills=[], certifications=[], offers_total_60d=0, offers_accepted_60d=0,
                       weekly_jobs_count=0, active_jobs_today=0)
        skills = self.db.table("technician_skills").select(
            "technician_id,skill_id,proficiency_level,verified,skills(name)"
        ).eq("verified", True).order("technician_id").order("skill_id")
        for skill in pages(skills):
            if skill["technician_id"] in roster:
                roster[skill["technician_id"]]["technician_skills"].append(skill)
        certs = self.db.table("certifications").select(
            "id,technician_id,title,verification_status,expires_on"
        ).order("id")
        for cert in pages(certs):
            if cert["technician_id"] in roster:
                roster[cert["technician_id"]]["certifications"].append(cert)
        now = datetime.now(timezone.utc)
        recent = self.db.table("job_assignments").select(
            "id,technician_id,assignment_status,offered_at,repair_requests(status)"
        ).gte("offered_at", (now - timedelta(days=60)).isoformat()).order("id")
        for assignment in pages(recent):
            technician = roster.get(assignment["technician_id"])
            if not technician:
                continue
            technician["offers_total_60d"] += 1
            if assignment["assignment_status"] == "accepted":
                technician["offers_accepted_60d"] += 1
                offered = datetime.fromisoformat(assignment["offered_at"].replace("Z", "+00:00"))
                if offered >= now - timedelta(days=7):
                    technician["weekly_jobs_count"] += 1
                if (assignment.get("repair_requests") or {}).get("status") not in ("completed", "closed", "cancelled"):
                    technician["active_jobs_today"] += 1
        return list(roster.values())

    def recommend(
        self,
        repair_request_id: str,
        limit: int = 5,
        auto_offer: bool = False,
        *, order: dict | None = None, roster: list | None = None,
    ) -> RecommendResponse:
        """Computes explainable technician recommendations for a repair request."""
        req = order if order is not None else self.get_repair_request(repair_request_id)
        urgency = req.get("urgency", "normal")
        req_zone = req.get("city_zone") or req.get("city")
        req_cat = req.get("appliance_category") or req.get("appliance_name") or ""
        req_skill = req.get("required_skill_id")

        effective_weights = self.config.get_effective_weights(urgency)
        techs = roster if roster is not None else self.load_technicians_roster()

        branch_jobs = {}
        for tech in techs:
            branch_jobs.setdefault(tech.get("branch_id"), []).append(tech["weekly_jobs_count"])
        past_offers = set()
        if auto_offer:
            history = self.db.table("job_assignments").select("technician_id").eq(
                "repair_request_id", req["id"]).in_("assignment_status", ["expired", "rejected"]).execute().data
            past_offers = {offer["technician_id"] for offer in history}

        scored_candidates: list[dict[str, Any]] = []

        for t in techs:
            # 1. Hard Exclusion: not dispatchable
            if not t.get("is_dispatchable") or t["user_id"] in past_offers:
                continue

            # 2. Hard Exclusion: availability (offline, on_leave, overlapping slot)
            avail_status = t.get("availability_status", "available")
            has_overlap = bool(t.get("has_overlapping_slot", False))
            avail_score, is_avail = compute_availability_score(avail_status, has_overlap)
            if not is_avail:
                continue

            # 3. Hard Exclusion: verified skill match
            skills_list = t.get("technician_skills") or []
            skill_score, has_verified_skill = compute_skill_match_score(skills_list, req_skill, req_cat)
            if not has_verified_skill:
                continue

            # 4. Hard Exclusion: expired certificate for gas/electrical
            certs_list = t.get("certifications") or []
            cert_score, has_valid_cert = compute_cert_validity_score(certs_list, req_cat)
            if not has_valid_cert:
                continue

            # 5. Fairness Cap: 1.4x branch average jobs per week (bypassed on emergency)
            weekly_jobs = t["weekly_jobs_count"]
            branch = branch_jobs[t.get("branch_id")]
            branch_weekly_avg = sum(branch) / len(branch)
            if not check_fairness_cap(weekly_jobs, branch_weekly_avg, urgency, self.config.fairness_cap_multiplier):
                continue

            # Proximity
            dist_km = self.estimate_distance_km(t.get("zone"), req_zone, t.get("live_location"))
            prox_score = compute_proximity_score(dist_km, self.config.max_proximity_km)

            # Daily workload
            active_today = t["active_jobs_today"]
            workload_score = compute_workload_score(active_today, self.config.max_daily_jobs_baseline)

            # Bayesian Shrunk Rating
            rating_score, shrunk_rating_val = compute_shrunk_rating_score(
                t.get("average_rating"), t.get("completed_jobs", 0), self.config
            )

            # Reliability (acceptance rate 60d)
            rel_score = compute_reliability_score(
                t["offers_accepted_60d"], t["offers_total_60d"]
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
                    employee_code=t["employee_code"],
                    full_name=t.get("full_name") or t["employee_code"],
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
