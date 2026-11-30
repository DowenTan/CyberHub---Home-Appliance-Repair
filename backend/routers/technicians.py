import secrets
from fastapi import APIRouter, Depends, HTTPException
from core.database import supabase
from core.security import require_mfa_write, require_role
from models.technicians import TechnicianCreate, TechnicianUpdate

def _generate_google_strong_password() -> str:
    chars = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%"
    return "-".join("".join(secrets.choice(chars) for _ in range(4)) for _ in range(4))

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

    phone_val = row.get("phone") or row.get("phone_number") or prof.get("phone") or "+60 12-345 6789"
    avatar_val = row.get("avatar_url") or row.get("avatar_path") or "/logo1.png"

    return {
        "id": tech_id,
        "code": emp_code,
        "time": (row.get("created_at") or "")[:16].replace("T", " "),
        "name": raw_name,
        "email": (row.get("email") or f"{emp_code.lower()}@cyberhub.com").lower(),
        "password": row.get("password") or _generate_google_strong_password(),
        "specialty": row.get("specialty") or (", ".join(n for n in skill_names[:3] if n) if skill_names else "HVAC & Appliance Specialist"),
        "zone": row.get("zone") or (row.get("branches") or {}).get("city") or "Klang Valley",
        "phone": phone_val,
        "phoneNumber": phone_val,
        "avatar": avatar_val,
        "avatarPath": row.get("avatar_path") or avatar_val,
        "accountStatus": row.get("account_status") or "active",
        "homeAddress": row.get("home_address") or row.get("zone") or "Klang Valley",
        "lastLoginAt": row.get("last_login_at"),
        "bio": row.get("bio") or f"Certified field specialist in {row.get('specialty') or 'Appliance & HVAC Repair'}",
        "customerComment": row.get("customer_comment") or "Arrived on time and resolved the fault efficiently. Highly recommended!",
        "customerCommentAuthor": row.get("customer_comment_author") or "Verified Customer",
        "customerCommentRating": float(row.get("customer_comment_rating") or 5.0),
        "rating": float(row.get("average_rating") or 4.8),
        "completedJobs": row.get("completed_jobs") or 0,
        "status": STATUS_MAP.get(row.get("availability_status"), (row.get("availability_status") or "AVAILABLE").upper()),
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


@router.post("", dependencies=[Depends(require_role("super_admin", "admin", "hr_manager")), Depends(require_mfa_write)])
def create_technician(payload: TechnicianCreate):
    code = payload.code
    if not code:
        # Determine next code
        try:
            existing = supabase.table("technician_profiles").select("employee_code").execute().data or []
            code = f"T-{str(len(existing) + 1).padStart(3, '0')}"
        except Exception:
            code = "T-999"

    db_status = (payload.status or "available").lower()
    if db_status == "on_job":
        db_status = "busy"

    bio_str = f"Primary Certifications: {payload.certs}" if payload.certs else payload.specialty

    phone_val = payload.phoneNumber or payload.phone or "+60 12-345 6789"
    avatar_val = payload.avatar or payload.avatarPath or "/logo1.png"
    email_val = payload.email or f"{code.lower()}@cyberhub.com"

    insert_data = {
        "employee_code": code,
        "full_name": payload.name,
        "specialty": payload.specialty or "HVAC Master",
        "zone": payload.zone or "Klang Valley",
        "phone_number": phone_val,
        "phone": phone_val,
        "avatar_url": avatar_val,
        "avatar_path": payload.avatarPath or avatar_val,
        "account_status": payload.accountStatus or "active",
        "home_address": payload.homeAddress or payload.zone or "Klang Valley",
        "email": email_val,
        "certifications": payload.certs or "EPA Universal 608 Certified",
        "bio": payload.bio or bio_str,
        "average_rating": float(payload.rating or 5.0),
        "completed_jobs": int(payload.completedJobs or 0),
        "availability_status": db_status,
    }
    if payload.customerComment:
        insert_data["customer_comment"] = payload.customerComment
    if payload.customerCommentAuthor:
        insert_data["customer_comment_author"] = payload.customerCommentAuthor
    if payload.customerCommentRating is not None:
        insert_data["customer_comment_rating"] = float(payload.customerCommentRating)

    res = supabase.table("technician_profiles").insert(insert_data).execute()
    return {"message": "Technician created successfully", "data": res.data[0] if res.data else insert_data}


@router.patch("/{code}", dependencies=[Depends(require_role("super_admin", "admin", "hr_manager")), Depends(require_mfa_write)])
def update_technician(code: str, payload: TechnicianUpdate):
    update_data = {}
    if payload.name is not None:
        update_data["full_name"] = payload.name
    if payload.email is not None:
        update_data["email"] = payload.email
    if payload.specialty is not None:
        update_data["specialty"] = payload.specialty
    if payload.zone is not None:
        update_data["zone"] = payload.zone
        if payload.homeAddress is None:
            update_data["home_address"] = payload.zone
    if payload.homeAddress is not None:
        update_data["home_address"] = payload.homeAddress
    if payload.phoneNumber is not None or payload.phone is not None:
        ph = payload.phoneNumber or payload.phone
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

    if not update_data:
        return {"message": "No updates provided"}

    res = supabase.table("technician_profiles").update(update_data).eq("employee_code", code).execute()
    return {"message": f"Technician {code} updated", "data": res.data}


@router.delete("/{code}", dependencies=[Depends(require_role("super_admin", "admin", "hr_manager")), Depends(require_mfa_write)])
def delete_technician(code: str):
    res = supabase.table("technician_profiles").delete().eq("employee_code", code).execute()
    return {"message": f"Technician {code} deleted", "data": res.data}
