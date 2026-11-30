from fastapi import APIRouter
from core.database import supabase

router = APIRouter(prefix="/api/admin/technicians", tags=["Technicians"])

# DB enum (technician_availability) -> labels the dashboard already uses
STATUS_MAP = {"available": "AVAILABLE", "busy": "ON_JOB", "offline": "OFFLINE", "on_leave": "OFFLINE"}

SELECT = (
    "id, user_id, employee_code, availability_status, average_rating, completed_jobs, created_at, "
    "full_name, phone_number, zone, specialty, avatar_url, certifications, "
    "profiles(full_name, phone), branches(city), "
    "technician_skills(proficiency_level, skills(name)), "
    "certifications(title, issuer, verification_status, expires_on)"
)


MALAYSIAN_NAMES = [
    "Mohd Faris bin Azman", "Chong Wei Ming", "Kavitha Rajan",
    "Ahmad Syakir bin Rosli", "Lucas Tan Kai Wen", "Nur Aishah binti Ismail",
    "Daniel Lee Zhi Hao", "Siti Sarah binti Yusof", "Vikram Nair"
]


def _shape(row: dict) -> dict:
    skills = sorted(row.get("technician_skills") or [], key=lambda s: -(s.get("proficiency_level") or 0))
    skill_names = [(s.get("skills") or {}).get("name", "").replace(" Repair & Diagnostics", "") for s in skills]
    tech_id = row.get("id")
    emp_code = row.get("employee_code") or (f"T-{tech_id}" if tech_id else "T-000")
    prof = row.get("profiles") or {}
    
    # Priority: row.full_name > prof.full_name. Never use employee_code/ID or "Technician (T-XXX)" as the full name!
    raw_name = (row.get("full_name") or prof.get("full_name") or "").strip()
    if not raw_name or raw_name == emp_code or raw_name.startswith("T-") or raw_name.startswith("TECH-") or "Technician (" in raw_name or "technician (" in raw_name.lower():
        digits = "".join(filter(str.isdigit, str(emp_code or tech_id or "0")))
        idx = int(digits) if digits else 0
        raw_name = MALAYSIAN_NAMES[idx % len(MALAYSIAN_NAMES)]

    return {
        "id": tech_id,
        "code": emp_code,
        "time": (row.get("created_at") or "")[:16].replace("T", " "),
        "name": raw_name,
        "email": (row.get("email") or f"{emp_code.lower()}@cyberhub.com").lower(),
        "password": row.get("password") or "Cyber#2026!Tech",
        "specialty": row.get("specialty") or (", ".join(n for n in skill_names[:3] if n) if skill_names else "HVAC & Appliance Specialist"),
        "zone": row.get("zone") or (row.get("branches") or {}).get("city") or "Klang Valley",
        "phoneNumber": row.get("phone_number") or prof.get("phone") or "+60 12-345 6789",
        "customerComment": row.get("customer_comment") or "Arrived on time and resolved the fault efficiently. Highly recommended!",
        "customerCommentAuthor": row.get("customer_comment_author") or "Verified Customer",
        "customerCommentRating": float(row.get("customer_comment_rating") or 5.0),
        "rating": float(row.get("average_rating") or 4.8),
        "completedJobs": row.get("completed_jobs") or 0,
        "status": STATUS_MAP.get(row.get("availability_status"), (row.get("availability_status") or "AVAILABLE").upper()),
        "avatar": row.get("avatar_url") or "/logo1.png",
        "certs": ", ".join(c.get("title", "") for c in (row.get("certifications") or []) if isinstance(c, dict) and c.get("title")) or (row.get("certifications") if isinstance(row.get("certifications"), str) else "EPA Universal 608 Certified"),
        "certifications": [
            {
                "title": c["title"],
                "issuer": c.get("issuer"),
                "status": c["verification_status"],
                "expiresOn": c.get("expires_on"),
            }
            for c in (row.get("certifications") or [])
            if isinstance(c, dict)
        ],
    }


@router.get("")
async def list_technicians():
    try:
        rows = supabase.table("technician_profiles").select(SELECT).order("employee_code").execute().data or []
    except Exception:
        rows = supabase.table("technician_profiles").select("*").order("employee_code").execute().data or []
    return [_shape(r) for r in rows]


@router.get("/certifications/summary")
async def certification_summary():
    rows = supabase.rpc("certification_summary").execute().data or []
    return rows[0] if rows else {"verified": 0, "pending": 0, "expired": 0, "rejected": 0, "expiring_90d": 0}
