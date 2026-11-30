from core.dashboard_accounts import hash_password, new_auth_account, saved_row, save_account_edits
import logging
import re
import secrets
import uuid
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from core.database import supabase, get_admin_client
from core.security import require_mfa_write, require_role
from models.technicians import TechnicianCreate, TechnicianUpdate

logger = logging.getLogger("cyberhub.technicians")


def get_auth_admin():
    admin = getattr(supabase.auth, "admin", None)
    if admin is not None:
        return admin
    client = get_admin_client()
    return getattr(client.auth, "admin", None)

def _generate_google_strong_password() -> str:
    lowers = "abcdefghjkmnpqrstuvwxyz"
    uppers = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    digits = "23456789"
    specials = "!@#$%^&*"
    chars = lowers + uppers + digits + specials
    core = [secrets.choice(lowers), secrets.choice(uppers), secrets.choice(digits), secrets.choice(specials)]
    rest = [secrets.choice(chars) for _ in range(12)]
    combined = core + rest
    secrets.SystemRandom().shuffle(combined)
    s = "".join(combined)
    return f"{s[:4]}-{s[4:8]}-{s[8:12]}-{s[12:16]}"

def format_unified_phone(raw_phone: Optional[str]) -> str:
    if not raw_phone:
        return ""
    s = str(raw_phone).strip()
    if not s or s == "—":
        return ""
    clean = re.sub(r"[\s-]", "", s)
    if clean.startswith("+60") or clean.startswith("60") or re.match(r"^0?1\d{8,9}$", clean):
        local = clean
        if local.startswith("+60"):
            local = local[3:]
        elif local.startswith("60"):
            local = local[2:]
        local = re.sub(r"^0+", "", local)
        if len(local) == 9:
            return f"+60 {local[:2]}-{local[2:5]} {local[5:]}"
        if len(local) == 10:
            return f"+60 {local[:2]}-{local[2:6]} {local[6:]}"
        if len(local) >= 8:
            return f"+60 {local[:2]}-{local[2:5]} {local[5:]}"
        return f"+60 {local}"
    if clean.startswith("+65") or clean.startswith("65"):
        digits = clean[3:] if clean.startswith("+65") else clean[2:]
        if len(digits) == 8:
            return f"+65 {digits[:4]} {digits[4:]}"
        return f"+65 {digits}"
    return s

router = APIRouter(
    prefix="/api/admin/technicians",
    tags=["Technicians"],
    dependencies=[Depends(require_role("super_admin", "admin", "hr_manager", "executive"))],
)

# DB enum (technician_availability) -> labels the dashboard already uses
STATUS_MAP = {"available": "AVAILABLE", "busy": "ON_JOB", "offline": "OFFLINE", "on_leave": "OFFLINE"}

SELECT = (
    "id, user_id, employee_code, availability_status, average_rating, completed_jobs, created_at, "
    "full_name, phone_number, phone, zone, specialty, avatar_url, avatar_path, certifications, "
    "email, account_status, last_login_at, home_address, bio, "
    "customer_comment, customer_comment_author, customer_comment_rating, "
    "plan_tiers_served, skill_grade, appliance_categories_certified, gas_electrical_clearance, "
    "preventive_maintenance_qualified, after_hours_on_call, on_call_roster_slot, "
    "max_concurrent_jobs, service_radius_km, vehicle_van_stock, id_background_status, "
    "languages_spoken, employment_type, "
    "profiles(full_name, phone), branches(city)"
)

_EXTENDED_TECH_COLS = (
    "plan_tiers_served",
    "skill_grade",
    "appliance_categories_certified",
    "gas_electrical_clearance",
    "preventive_maintenance_qualified",
    "after_hours_on_call",
    "on_call_roster_slot",
    "max_concurrent_jobs",
    "service_radius_km",
    "vehicle_van_stock",
    "id_background_status",
    "languages_spoken",
    "employment_type",
)

_TIER_SLA_HOURS = {"member": 72.0, "essential": 48.0, "plus": 24.0, "premier": 12.0}


def _apply_extended_tech_fields(target: dict, payload) -> None:
    mapping = [
        ("planTiersServed", "plan_tiers_served"),
        ("skillGrade", "skill_grade"),
        ("applianceCategoriesCertified", "appliance_categories_certified"),
        ("gasElectricalClearance", "gas_electrical_clearance"),
        ("preventiveMaintenanceQualified", "preventive_maintenance_qualified"),
        ("afterHoursOnCall", "after_hours_on_call"),
        ("onCallRosterSlot", "on_call_roster_slot"),
        ("maxConcurrentJobs", "max_concurrent_jobs"),
        ("serviceRadiusKm", "service_radius_km"),
        ("vehicleVanStock", "vehicle_van_stock"),
        ("idBackgroundStatus", "id_background_status"),
        ("languagesSpoken", "languages_spoken"),
        ("employmentType", "employment_type"),
    ]
    for attr, col in mapping:
        val = getattr(payload, attr, None)
        if val is not None:
            target[col] = val


def _parse_iso(ts: str | None):
    if not ts:
        return None
    try:
        from datetime import datetime
        return datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except Exception:
        return None


def _compute_derived_metrics_map() -> dict:
    """Compute read-only derived technician metrics from real jobs, assignments, and reviews."""
    metrics_by_tech: dict = {}
    try:
        repairs = (
            supabase.table("repair_requests")
            .select("id, customer_id, technician_id, appliance_type, status, created_at, updated_at, completed_at")
            .execute()
            .data
            or []
        )
    except Exception:
        repairs = []

    try:
        assignments = (
            supabase.table("job_assignments")
            .select("repair_request_id, technician_id, assigned_at, completed_at")
            .execute()
            .data
            or []
        )
    except Exception:
        assignments = []

    try:
        reviews = (
            supabase.table("reviews")
            .select("repair_request_id, technician_id, rating")
            .execute()
            .data
            or []
        )
    except Exception:
        reviews = []

    try:
        cust_rows = (
            supabase.table("customer_profiles")
            .select("id, membership_tier")
            .execute()
            .data
            or []
        )
        cust_tier = {r.get("id"): (r.get("membership_tier") or "member").lower() for r in cust_rows if r.get("id")}
    except Exception:
        cust_tier = {}

    assign_by_req = {a.get("repair_request_id"): a for a in assignments if a.get("repair_request_id")}
    review_by_req = {r.get("repair_request_id"): r for r in reviews if r.get("repair_request_id")}

    # Group repairs by technician_id
    by_tech: dict = {}
    for req in repairs:
        a = assign_by_req.get(req.get("id")) or {}
        tid = req.get("technician_id") or a.get("technician_id")
        if tid:
            by_tech.setdefault(tid, []).append((req, a))

    for tid, items in by_tech.items():
        completed = [
            (r, a) for r, a in items
            if str(r.get("status") or "").lower() in ("completed", "closed", "done")
        ]
        completed_count = len(completed)

        # Callback / rework detection: same customer + same appliance within 30 days
        callbacks = 0
        seen_keys: dict = {}
        sorted_items = sorted(items, key=lambda pair: str(pair[0].get("created_at") or ""))
        for r, _ in sorted_items:
            key = (r.get("customer_id"), (r.get("appliance_type") or "").lower())
            created = _parse_iso(r.get("created_at"))
            prev = seen_keys.get(key)
            if prev and created and (created - prev).total_seconds() <= 30 * 86400:
                callbacks += 1
            if created:
                seen_keys[key] = created

        ftf_rate = round(((completed_count - min(callbacks, completed_count)) / completed_count) * 100, 1) if completed_count else None
        callback_rate = round((callbacks / len(items)) * 100, 1) if items else 0.0

        # Completion duration & SLA compliance by tier
        durations = []
        tier_totals = {t: 0 for t in _TIER_SLA_HOURS}
        tier_met = {t: 0 for t in _TIER_SLA_HOURS}
        paid_csat = []
        payg_csat = []
        visits_consumed = 0

        for r, a in completed:
            start = _parse_iso(a.get("assigned_at") or r.get("created_at"))
            end = _parse_iso(r.get("completed_at") or a.get("completed_at") or r.get("updated_at"))
            tier = cust_tier.get(r.get("customer_id"), "member")
            if tier not in _TIER_SLA_HOURS:
                tier = "member"
            if tier != "member":
                visits_consumed += 1
            if start and end and end >= start:
                mins = (end - start).total_seconds() / 60.0
                durations.append(mins)
                hours = mins / 60.0
                tier_totals[tier] += 1
                if hours <= _TIER_SLA_HOURS[tier]:
                    tier_met[tier] += 1

            rev = review_by_req.get(r.get("id"))
            if rev and rev.get("rating") is not None:
                if tier != "member":
                    paid_csat.append(float(rev["rating"]))
                else:
                    payg_csat.append(float(rev["rating"]))

        sla_by_tier = {
            t: (round((tier_met[t] / tier_totals[t]) * 100, 1) if tier_totals[t] else None)
            for t in _TIER_SLA_HOURS
        }
        metrics_by_tech[tid] = {
            "firstTimeFixRate": ftf_rate,
            "callbackReworkRate": callback_rate,
            "slaComplianceByTier": sla_by_tier,
            "subscriberCsat": round(sum(paid_csat) / len(paid_csat), 2) if paid_csat else None,
            "payPerVisitRating": round(sum(payg_csat) / len(payg_csat), 2) if payg_csat else None,
            "jobsCompleted": completed_count,
            "avgCompletionMinutes": round(sum(durations) / len(durations), 1) if durations else None,
            "visitsConsumedAgainstQuotas": visits_consumed,
        }

    return metrics_by_tech


def _shape(row: dict, derived: dict | None = None) -> dict:
    skills = sorted(row.get("technician_skills") or [], key=lambda s: -(s.get("proficiency_level") or 0))
    skill_names = [(s.get("skills") or {}).get("name", "").replace(" Repair & Diagnostics", "") for s in skills]
    tech_id = row.get("id")
    emp_code = row.get("employee_code") or (f"T-{tech_id}" if tech_id else "T-000")
    prof = row.get("profiles") or {}
    
    # Priority: row.full_name > prof.full_name. Never overwrite valid user-entered names!
    raw_name = (row.get("full_name") or prof.get("full_name") or "").strip()
    phone_val = format_unified_phone(row.get("phone") or row.get("phone_number") or prof.get("phone"))
    avatar_val = row.get("avatar_url") or row.get("avatar_path") or "/logo1.png"
    email_val = (row.get("email") or "").lower()
    return {
        "id": tech_id,
        "user_id": row.get("user_id"),
        "code": emp_code,
        "time": (row.get("created_at") or "")[:16].replace("T", " "),
        "name": raw_name,
        "email": email_val,
        "specialty": row.get("specialty") or (", ".join(n for n in skill_names[:3] if n) if skill_names else ""),
        "zone": row.get("zone") or (row.get("branches") or {}).get("city") or "",
        "phone": phone_val,
        "phoneNumber": phone_val,
        "avatar": avatar_val,
        "avatarPath": row.get("avatar_path") or avatar_val,
        "accountStatus": row.get("account_status") or "active",
        "homeAddress": row.get("home_address") or row.get("zone") or "",
        "lastLoginAt": row.get("last_login_at"),
        "bio": row.get("bio") or "",
        "customerComment": row.get("customer_comment") or "",
        "customerCommentAuthor": row.get("customer_comment_author") or "",
        "customerCommentRating": float(row["customer_comment_rating"]) if row.get("customer_comment_rating") is not None else None,
        "rating": float(row["average_rating"]) if row.get("average_rating") is not None else None,
        "completedJobs": row.get("completed_jobs") or 0,
        "status": STATUS_MAP.get(row.get("availability_status"), (row.get("availability_status") or "AVAILABLE").upper()),
        "certs": ", ".join(c.get("title", "") for c in (row.get("certifications") or []) if isinstance(c, dict) and c.get("title")) or (row.get("certifications") if isinstance(row.get("certifications"), str) else ""),
        "certifications": [
            {
                "title": c.get("title", ""),
                "issuer": c.get("issuer"),
                "status": c.get("verification_status") or c.get("status"),
                "expiresOn": c.get("expires_on"),
            }
            for c in (row.get("certifications") or [])
            if isinstance(c, dict)
        ],
        # HR/Admin editable attributes
        "planTiersServed": row.get("plan_tiers_served") or ["member", "essential"],
        "skillGrade": row.get("skill_grade") or "technician",
        "applianceCategoriesCertified": row.get("appliance_categories_certified") or [],
        "gasElectricalClearance": bool(row.get("gas_electrical_clearance") or False),
        "preventiveMaintenanceQualified": bool(row.get("preventive_maintenance_qualified") or False),
        "afterHoursOnCall": bool(row.get("after_hours_on_call") or False),
        "onCallRosterSlot": row.get("on_call_roster_slot") or "",
        "maxConcurrentJobs": row.get("max_concurrent_jobs") if row.get("max_concurrent_jobs") is not None else 3,
        "serviceRadiusKm": row.get("service_radius_km") if row.get("service_radius_km") is not None else 25,
        "vehicleVanStock": row.get("vehicle_van_stock") or [],
        "idBackgroundStatus": row.get("id_background_status") or "pending",
        "languagesSpoken": row.get("languages_spoken") or ["English"],
        "employmentType": row.get("employment_type") or "full_time",
        # Read-only derived job metrics
        "derivedMetrics": derived or {
            "firstTimeFixRate": None,
            "callbackReworkRate": 0.0,
            "slaComplianceByTier": {"member": None, "essential": None, "plus": None, "premier": None},
            "subscriberCsat": None,
            "payPerVisitRating": None,
            "jobsCompleted": row.get("completed_jobs") or 0,
            "avgCompletionMinutes": None,
            "visitsConsumedAgainstQuotas": 0,
        },
    }


@router.get("")
async def list_technicians():
    try:
        rows = supabase.table("technician_profiles").select(SELECT).order("employee_code").execute().data or []
    except Exception as exc:
        logger.warning(f"Error selecting technician_profiles with relations: {exc}")
        rows = supabase.table("technician_profiles").select("*").order("employee_code").execute().data or []

    derived_map = _compute_derived_metrics_map()
    return [_shape(row, derived_map.get(row.get("id"))) for row in rows]


@router.get("/{code}/metrics")
async def get_technician_derived_metrics(code: str):
    rows = _technician_query(code).execute().data or []
    if not rows:
        raise HTTPException(404, "Technician not found")
    row = rows[0]
    derived_map = _compute_derived_metrics_map()
    return {
        "code": row.get("employee_code") or code,
        "derivedMetrics": derived_map.get(row.get("id")) or _shape(row)["derivedMetrics"],
    }


@router.get("/certifications/summary")
async def certification_summary():
    rows = supabase.rpc("certification_summary").execute().data or []
    return rows[0] if rows else {"verified": 0, "pending": 0, "expired": 0, "rejected": 0, "expiring_90d": 0}


@router.post("", dependencies=[Depends(require_role("super_admin", "admin", "hr_manager")), Depends(require_mfa_write)])
def create_technician(payload: TechnicianCreate):
    code = (payload.code or "").strip().upper()
    if not code:
        code = "T-" + uuid.uuid4().hex[:8].upper()

    db_status = (payload.status or "available").lower()
    if db_status == "on_job":
        db_status = "busy"

    bio_str = f"Primary Certifications: {payload.certs}" if payload.certs else payload.specialty

    target_name = (payload.full_name or payload.name or "").strip()
    if not target_name:
        raise HTTPException(422, "Enter a technician name")

    phone_val = format_unified_phone(payload.phoneNumber or payload.phone)
    avatar_val = payload.avatar or payload.avatarPath or "/logo1.png"
    email_val = (payload.email or f"{code.lower()}@cyberhub.com").strip().lower()
    insert_data = {
        "employee_code": code,
        "full_name": target_name,
        "specialty": payload.specialty or "",
        "zone": payload.zone or "",
        "phone_number": phone_val,
        "phone": phone_val,
        "avatar_url": avatar_val,
        "avatar_path": payload.avatarPath or avatar_val,
        "account_status": payload.accountStatus or "active",
        "home_address": payload.homeAddress or payload.zone or "",
        "email": email_val,
        "certifications": payload.certs or "",
        "bio": payload.bio or bio_str,
        "average_rating": float(payload.rating or 0),
        "completed_jobs": int(payload.completedJobs or 0),
        "availability_status": db_status,
    }
    if payload.customerComment:
        insert_data["customer_comment"] = payload.customerComment
    if payload.customerCommentAuthor:
        insert_data["customer_comment_author"] = payload.customerCommentAuthor
    if payload.customerCommentRating is not None:
        insert_data["customer_comment_rating"] = float(payload.customerCommentRating)
    _apply_extended_tech_fields(insert_data, payload)

    raw_password = (payload.password or "").strip() or _generate_google_strong_password()
    hashed = hash_password(raw_password)
    insert_data["password"] = hashed
    insert_data["password_hash"] = hashed

    existing_code = supabase.table("technician_profiles").select("id").eq("employee_code", code).limit(1).execute().data
    if existing_code:
        raise HTTPException(409, f"Technician code {code} already exists")

    def _provision_and_insert(target_email: str):
        insert_data["email"] = target_email
        with new_auth_account(get_auth_admin(), target_email, raw_password, target_name) as uid:
            supabase.rpc("save_dashboard_staff", {
                "p_id": uid, "p_original_role": "customer",
                "p_changes": {"role": "technician", "account_status": insert_data["account_status"]},
            }).execute()
            insert_data["user_id"] = uid
            try:
                return saved_row(supabase.table("technician_profiles").insert(insert_data).execute())
            except Exception as exc:
                msg = str(exc)
                fallback_data = dict(insert_data)
                changed = False
                if ("password_hash" in msg or "password" in msg) and ("password_hash" in fallback_data or "password" in fallback_data):
                    fallback_data = {k: v for k, v in fallback_data.items() if k not in ("password_hash", "password")}
                    changed = True
                if any(col in msg for col in _EXTENDED_TECH_COLS) or "PGRST204" in msg or "column" in msg.lower():
                    fallback_data = {k: v for k, v in fallback_data.items() if k not in _EXTENDED_TECH_COLS}
                    changed = True
                if changed:
                    return saved_row(supabase.table("technician_profiles").insert(fallback_data).execute())
                raise

    try:
        created_row = _provision_and_insert(email_val)
    except HTTPException as exc:
        if exc.status_code == 409 and email_val.endswith("@cyberhub.com"):
            local_part = email_val.split("@", 1)[0]
            fallback_email = f"{local_part}.{uuid.uuid4().hex[:4]}@cyberhub.com"
            created_row = _provision_and_insert(fallback_email)
        else:
            raise
    return {"message": "Technician created successfully", "data": created_row}


@router.patch("/{code}", dependencies=[Depends(require_role("super_admin", "admin", "hr_manager")), Depends(require_mfa_write)])
def update_technician(code: str, payload: TechnicianUpdate):
    update_data = {}
    target_name = payload.full_name or payload.name
    if target_name is not None:
        update_data["full_name"] = target_name.strip()
    if payload.email is not None:
        update_data["email"] = payload.email.lower()
    if payload.specialty is not None:
        update_data["specialty"] = payload.specialty
    if payload.zone is not None:
        update_data["zone"] = payload.zone
        if payload.homeAddress is None:
            update_data["home_address"] = payload.zone
    if payload.homeAddress is not None:
        update_data["home_address"] = payload.homeAddress
    if payload.phoneNumber is not None or payload.phone is not None:
        ph = format_unified_phone(payload.phoneNumber or payload.phone)
        update_data["phone_number"] = ph
        update_data["phone"] = ph
    if payload.avatar is not None or payload.avatarPath is not None:
        av = payload.avatar or payload.avatarPath
        update_data["avatar_url"] = av
        update_data["avatar_path"] = payload.avatarPath or av
    if payload.accountStatus is not None:
        update_data["account_status"] = payload.accountStatus
    if payload.certs is not None:
        update_data["certifications"] = payload.certs
        update_data["bio"] = f"Primary Certifications: {payload.certs}"
    if payload.bio is not None:
        update_data["bio"] = payload.bio
    if payload.rating is not None:
        update_data["average_rating"] = float(payload.rating)
    if payload.completedJobs is not None:
        update_data["completed_jobs"] = int(payload.completedJobs)
    if payload.status is not None:
        st = payload.status.lower()
        if st == "on_job":
            st = "busy"
        update_data["availability_status"] = st
    if payload.customerComment is not None:
        update_data["customer_comment"] = payload.customerComment
    if payload.customerCommentAuthor is not None:
        update_data["customer_comment_author"] = payload.customerCommentAuthor
    if payload.customerCommentRating is not None:
        update_data["customer_comment_rating"] = float(payload.customerCommentRating)
    _apply_extended_tech_fields(update_data, payload)
    if payload.password:
        hashed = hash_password(payload.password)
        update_data["password"] = hashed
        update_data["password_hash"] = hashed

    rows = _technician_query(code).execute().data
    if not rows:
        raise HTTPException(404, "Technician not found")
    current = rows[0]
    email = update_data.get("email") if update_data.get("email") != current.get("email") else None
    if email or payload.password:
        uid = current.get("user_id")
        if not uid:
            raise HTTPException(409, "Technician has no linked sign-in account")
        roles = supabase.table("user_roles").select("role").eq("user_id", uid).execute().data or []
        assigned_roles = {row["role"] for row in roles}
        if "technician" not in assigned_roles or assigned_roles - {"customer", "technician"}:
            raise HTTPException(409, "Technician sign-in identity does not match a technician account")
    credentials = {key: value for key, value in {"email": email, "password": payload.password}.items() if value}
    try:
        result = save_account_edits(supabase, "technician_profiles", current, update_data,
                                    get_auth_admin() if credentials else None, credentials)
    except Exception as exc:
        msg = str(exc)
        fallback_updates = dict(update_data)
        changed = False
        if ("password_hash" in msg or "password" in msg) and ("password_hash" in fallback_updates or "password" in fallback_updates):
            fallback_updates = {k: v for k, v in fallback_updates.items() if k not in ("password_hash", "password")}
            changed = True
        if any(col in msg for col in _EXTENDED_TECH_COLS) or "PGRST204" in msg or "column" in msg.lower():
            fallback_updates = {k: v for k, v in fallback_updates.items() if k not in _EXTENDED_TECH_COLS}
            changed = True
        if changed:
            result = save_account_edits(supabase, "technician_profiles", current, fallback_updates,
                                        get_auth_admin() if credentials else None, credentials)
        else:
            raise
    return {"message": f"Technician {code} updated", "data": [result]}


def _technician_query(code):
    query = supabase.table("technician_profiles").select("*")
    return query.eq("id", int(code)).limit(1) if code.isdigit() else query.eq("employee_code", code.strip().upper()).limit(1)


@router.delete("/{code}", dependencies=[Depends(require_role("super_admin", "admin", "hr_manager")), Depends(require_mfa_write)])
def delete_technician(code: str):
    rows = _technician_query(code).execute().data
    if not rows:
        raise HTTPException(404, "Technician not found")
    uid = rows[0].get("user_id")
    try:
        result = supabase.rpc("delete_dashboard_technician", {"p_id": rows[0]["id"]}).execute()
    except Exception as exc:
        if getattr(exc, "code", None) == "23503":
            raise HTTPException(409, "Resolve active assignments before removing this technician") from exc
        if getattr(exc, "code", None) == "P0002":
            raise HTTPException(404, "Technician not found") from exc
        raise
    if not result.data:
        raise HTTPException(404, "Technician not found")
    if uid:
        try:
            get_auth_admin().delete_user(str(uid))
        except Exception as exc:
            logger.warning("Could not delete auth user %s for removed technician %s: %s", uid, code, exc)
    return {"message": f"Technician {code} removed", "data": result.data}
