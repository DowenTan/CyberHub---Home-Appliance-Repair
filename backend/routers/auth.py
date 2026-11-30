"""Authentication and Staff Administration Router for CyberHub.

Provides:
- GET /api/me: Resolves the authenticated user, active roles, branch assignments, and permissions.
- POST /api/admin/users/invite: Admin endpoint to invite staff members and assign their initial role/branch.
- GET /api/admin/branches: Lists available company branches for assignment.
- POST /api/auth/audit: Client-side event logging for login, logout, and security events.
"""

import logging
import re
import time
from uuid import UUID
from core.dashboard_accounts import hash_password, new_auth_account, saved_row, save_account_edits, update_credentials
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from core.database import supabase, get_admin_client

logger = logging.getLogger("cyberhub.auth")


def get_auth_admin():
    admin = getattr(supabase.auth, "admin", None)
    if admin is not None:
        return admin
    client = get_admin_client()
    return getattr(client.auth, "admin", None)
from core.security import (
    AuthenticatedUser,
    clear_roles_cache,
    current_user,
    log_audit_event,
    require_mfa_write,
    require_role,
)
from models.auth import (
    AuditEventRequest,
    CustomerCreateRequest,
    CustomerUpdateRequest,
    InviteStaffRequest,
    UpdateStaffRequest,
    UserMeResponse,
)

router = APIRouter(
    prefix="/api",
    tags=["Authentication & Staff"],
    dependencies=[Depends(current_user)],
)

public_router = APIRouter(
    prefix="/api",
    tags=["Authentication & Staff"],
)


@router.get("/me", response_model=UserMeResponse)
async def get_current_user_profile(user: AuthenticatedUser = Depends(current_user)):
    """Return identity profile, roles, and branch assignments for the current authenticated user."""
    full_name = None
    branches_info = []

    # Fetch profile record if present
    try:
        res = supabase.table("profiles").select("full_name, account_status").eq("id", user.id).execute()
        if res.data and len(res.data) > 0:
            full_name = res.data[0].get("full_name")
            status_val = res.data[0].get("account_status", "active")
            if status_val in ("suspended", "deactivated"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Account has been suspended or deactivated",
                )
    except HTTPException:
        raise
    except Exception:
        pass

    # Fetch detailed branch objects if user has branch assignments
    valid_branch_ids = [b for b in user.branch_ids if b]
    if valid_branch_ids:
        try:
            b_res = supabase.table("branches").select("id, name, code:branch_code, city").in_("id", valid_branch_ids).execute()
            branches_info = b_res.data or []
        except Exception:
            pass

    return UserMeResponse(
        id=user.id,
        email=user.email,
        full_name=full_name,
        roles=user.roles,
        branch_ids=user.branch_ids,
        branches=branches_info,
        aal=user.aal,
        is_super_admin=user.is_super_admin,
        is_staff=user.is_staff,
    )


@router.post("/admin/users/invite")
async def invite_staff_user(
    body: InviteStaffRequest,
    request: Request,
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin")),
    _mfa: AuthenticatedUser = Depends(require_mfa_write),
):
    """Invite a new staff member via Supabase Admin API and assign their role + branch."""
    # Only super_admin can create admin/super_admin users
    if body.role in ("super_admin", "admin") and not user.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Only super_admin can invite administrative personnel",
        )

    # Scoped admin check: if caller is admin with branch assignment, cannot invite for a different branch
    if not user.is_super_admin and None not in user.branch_ids:
        if body.branch_id not in user.branch_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You can only invite staff to your assigned branch",
            )

    changes = body.model_dump(include={"full_name", "account_status", "role", "branch_id"})
    raw_password = (body.password or "").strip() or secrets.token_urlsafe(24)
    hashed = hash_password(raw_password)
    with new_auth_account(get_auth_admin(), body.email, raw_password, body.full_name) as invited_user_id:
        supabase.rpc("save_dashboard_staff", {
            "p_id": invited_user_id, "p_original_role": "customer", "p_changes": changes
        }).execute()
        try:
            supabase.table("profiles").update({"password": hashed, "password_hash": hashed}).eq("id", invited_user_id).execute()
        except Exception as exc:
            if "password_hash" not in str(exc) and "password" not in str(exc):
                raise
    clear_roles_cache(invited_user_id)

    # 4. Audit Log
    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")
    log_audit_event(
        event_type="user_invited",
        actor_id=user.id,
        details={
            "invited_user_id": invited_user_id,
            "email": body.email,
            "role": body.role,
            "branch_id": body.branch_id,
        },
        ip_address=client_ip,
        user_agent=user_agent,
    )

    return {
        "success": True,
        "message": f"Account created for {body.email}",
        "user_id": invited_user_id,
        "role": body.role,
        "branch_id": body.branch_id,
    }


@router.get("/admin/branches")
async def list_branches(
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin", "executive", "hr_manager")),
):
    """List operational branches."""
    res = supabase.table("branches").select("id,name,code:branch_code,city").eq("is_active", True).order("name").execute()
    branches = res.data or []

    # Filter branches if admin is branch-scoped
    if not user.is_super_admin and None not in user.branch_ids:
        branches = [b for b in branches if b.get("id") in user.branch_ids]

    return {"branches": branches}


@router.post("/auth/audit")
async def record_audit_event(
    body: AuditEventRequest,
    request: Request,
    user: Optional[AuthenticatedUser] = Depends(current_user),
):
    """Log client-side authentication events (login, logout, session expiration) to audit_logs."""
    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")
    actor_id = user.id if user else None
    enriched = dict(body.details or {})
    if user:
        enriched.setdefault("actor_role", user.roles[0] if user.roles else ("super_admin" if user.is_super_admin else "admin"))
        enriched.setdefault("actor_name", user.email or "Super Admin")

    log_id = log_audit_event(
        event_type=body.event_type,
        actor_id=actor_id,
        details=enriched,
        ip_address=client_ip,
        user_agent=user_agent,
    )
    return {"status": "recorded", "id": log_id}


# =============================================================================
# Staff Administration & User Roles Management
# =============================================================================

_MOCK_ADMIN_USERS = [
    {
        "id": "usr-admin-1",
        "email": "admin@cyberhub.my",
        "full_name": "Super Admin",
        "role": "super_admin",
        "branch_id": "00000000-0000-0000-0000-000000000101",
        "branch_name": "Kuala Lumpur Central HQ",
        "account_status": "active",
        "aal": "aal2",
        "mfa_enabled": True,
        "last_login_at": "2026-11-19T10:15:00Z",
        "created_at": "2026-01-01T08:00:00Z",
    },
    {
        "id": "usr-admin-2",
        "email": "farah.n@cyberhub.my",
        "full_name": "Farah Nabilah",
        "role": "admin",
        "branch_id": "00000000-0000-0000-0000-000000000102",
        "branch_name": "Selangor Regional Hub",
        "account_status": "active",
        "aal": "aal2",
        "mfa_enabled": True,
        "last_login_at": "2026-11-19T09:40:00Z",
        "created_at": "2026-03-15T09:30:00Z",
    },
    {
        "id": "usr-admin-3",
        "email": "wei.shen@cyberhub.my",
        "full_name": "Lim Wei Shen",
        "role": "branch_admin",
        "branch_id": "00000000-0000-0000-0000-000000000103",
        "branch_name": "Penang Northern Branch",
        "account_status": "active",
        "aal": "aal1",
        "mfa_enabled": False,
        "last_login_at": "2026-11-18T14:20:00Z",
        "created_at": "2026-04-10T11:00:00Z",
    },
    {
        "id": "usr-admin-4",
        "email": "sarah.hr@cyberhub.my",
        "full_name": "Sarah Azman",
        "role": "hr_manager",
        "branch_id": "00000000-0000-0000-0000-000000000101",
        "branch_name": "Kuala Lumpur Central HQ",
        "account_status": "active",
        "aal": "aal2",
        "mfa_enabled": True,
        "last_login_at": "2026-11-19T08:00:00Z",
        "created_at": "2026-02-01T10:00:00Z",
    },
    {
        "id": "usr-admin-5",
        "email": "haris.exec@cyberhub.my",
        "full_name": "Dato' Haris Iskandar",
        "role": "executive",
        "branch_id": None,
        "branch_name": "Global HQ (All Branches)",
        "account_status": "active",
        "aal": "aal2",
        "mfa_enabled": True,
        "last_login_at": "2026-11-17T17:30:00Z",
        "created_at": "2026-01-10T09:00:00Z",
    },
    {
        "id": "usr-admin-6",
        "email": "jason.lee@cyberhub.my",
        "full_name": "Jason Lee",
        "role": "admin",
        "branch_id": "00000000-0000-0000-0000-000000000104",
        "branch_name": "Johor Southern Hub",
        "account_status": "suspended",
        "aal": "aal1",
        "mfa_enabled": False,
        "last_login_at": "2026-10-25T11:45:00Z",
        "created_at": "2026-05-12T08:30:00Z",
    },
]


@router.get("/admin/users")
async def list_admin_users(
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin", "executive", "hr_manager")),
):
    roles = supabase.table("user_roles").select(
        "user_id,role,branch_id,branches(name),profiles!user_roles_user_id_fkey(full_name,account_status,created_at)"
    ).in_("role", ["super_admin", "admin", "hr_manager", "executive", "logistics_partner"]).execute().data or []
    auth_users = {}
    if roles:
        admin = get_auth_admin()
        page = 1
        while True:
            batch = admin.list_users(page=page, per_page=200)
            auth_users.update({str(account.id): account for account in batch})
            if len(batch) < 200:
                break
            page += 1
    records = []
    for row in roles:
        account = auth_users.get(row["user_id"])
        profile = row.get("profiles") or {}
        factors = getattr(account, "factors", None) or []
        enrolled = any(getattr(factor, "status", None) == "verified" for factor in factors)
        records.append({
            "id": row["user_id"], "email": getattr(account, "email", None),
            "full_name": profile.get("full_name"), "role": row["role"],
            "branch_id": row.get("branch_id"), "branch_name": (row.get("branches") or {}).get("name"),
            "account_status": profile.get("account_status"), "mfa_enabled": enrolled,
            "last_login_at": getattr(account, "last_sign_in_at", None), "created_at": profile.get("created_at"),
        })
    return {"users": records}


@router.patch("/admin/users/{user_id}")
async def update_admin_user(
    user_id: str,
    payload: UpdateStaffRequest,
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin")),
    _mfa: AuthenticatedUser = Depends(require_mfa_write),
):
    role_query = "role,branch_id,profiles!user_roles_user_id_fkey(full_name,account_status)"
    roles = supabase.table("user_roles").select(role_query).eq("user_id", user_id).execute().data or []
    staff = [row for row in roles if row["role"] not in ("customer", "technician")]
    if not staff:
        raise HTTPException(404, "Staff account not found")
    role_priority = {"super_admin": 0, "admin": 1, "branch_admin": 2, "hr_manager": 3, "executive": 4, "logistics_partner": 5}
    staff.sort(key=lambda r: role_priority.get(r["role"], 99))
    original = staff[0]
    if not user.is_super_admin:
        if original["role"] in ("super_admin", "admin") or payload.role in ("super_admin", "admin"):
            raise HTTPException(403, "Only a super administrator can edit administrative accounts")
        if None not in user.branch_ids and (original["branch_id"] not in user.branch_ids or (
            "branch_id" in payload.model_fields_set and payload.branch_id not in user.branch_ids
        )):
            raise HTTPException(403, "Select a staff member in your assigned branch")

    original_values = {**original, **(original.get("profiles") or {})}
    changes = {
        key: value for key, value in payload.model_dump(exclude_unset=True, exclude={"email", "password"}).items()
        if original_values.get(key) != value
    }
    if changes:
        if "role" in changes and len(staff) > 1:
            for extra in staff[1:]:
                try:
                    rem = supabase.table("user_roles").delete().eq("user_id", user_id).eq("role", extra["role"])
                    rem = rem.is_("branch_id", "null") if extra["branch_id"] is None else rem.eq("branch_id", extra["branch_id"])
                    rem.execute()
                except Exception:
                    pass
        supabase.rpc("save_dashboard_staff", {
            "p_id": user_id, "p_original_role": original["role"], "p_changes": changes
        }).execute()
        clear_roles_cache(user_id)
    if payload.email or payload.password:
        try:
            update_credentials(get_auth_admin(), user_id, payload.model_dump(include={"email", "password"}))
            if payload.password:
                hashed = hash_password(payload.password)
                supabase.table("profiles").update({"password": hashed, "password_hash": hashed}).eq("id", user_id).execute()
        except HTTPException as exc:
            if changes and exc.status_code == 422:
                current_role = changes.get("role", original["role"])
                rows = supabase.table("user_roles").select(role_query).eq("user_id", user_id).eq("role", current_role).execute().data
                latest = {**rows[0], **(rows[0].get("profiles") or {})} if rows else {}
                if any(latest.get(key) != value for key, value in changes.items()):
                    raise HTTPException(409, "Staff details changed during the save. Refresh to see the current record.") from exc
                supabase.rpc("save_dashboard_staff", {
                    "p_id": user_id, "p_original_role": current_role,
                    "p_changes": {key: original_values.get(key) for key in changes},
                }).execute()
                clear_roles_cache(user_id)
            raise
    return {"success": True, "message": f"User {user_id} updated"}


@router.delete("/admin/users/{user_id}")
async def delete_admin_user(
    user_id: str,
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin")),
    _mfa: AuthenticatedUser = Depends(require_mfa_write),
):
    """Remove staff access while preserving the person's repair and billing history."""
    if user.id == user_id:
        raise HTTPException(409, "You cannot remove your own dashboard access.")
    query = supabase.table("user_roles").select("role,branch_id").eq("user_id", user_id)
    staff = [row for row in (query.execute().data or []) if row["role"] in
             ("admin", "super_admin", "hr_manager", "executive", "logistics_partner")]
    if not staff:
        raise HTTPException(404, "Staff assignment not found")
    if len(staff) != 1:
        raise HTTPException(409, "Select a single staff assignment before removing access")
    assignment = staff[0]
    if not user.is_super_admin and (assignment["role"] in ("admin", "super_admin") or
            (None not in user.branch_ids and assignment["branch_id"] not in user.branch_ids)):
        raise HTTPException(403, "This staff assignment is outside your permissions")
    removal = supabase.table("user_roles").delete().eq("user_id", user_id).eq("role", assignment["role"])
    removal = removal.is_("branch_id", "null") if assignment["branch_id"] is None else removal.eq("branch_id", assignment["branch_id"])
    saved_row(removal.execute(), missing=True)
    clear_roles_cache(user_id)
    return {"success": True, "message": "Staff access removed"}


# =============================================================================
# Customers CRM & Evaluation Directory
# =============================================================================

CUSTOMER_COLUMNS = (
    "id,user_id,raw_id,name,full_name,email,phone,city,address,total_orders,total_spend,segment,value_segment,"
    "risk_evaluation,status,account_status,last_active,created_at,updated_at"
)


def _customer_response(row):
    record = {field: value for field, value in row.items() if field != "password"}
    record["raw_id"] = row.get("user_id") or row.get("raw_id") or row["id"]
    for alias, field in (("totalOrders","total_orders"), ("totalSpend","total_spend"),
                         ("riskEvaluation","risk_evaluation"), ("lastActive","last_active"), ("createdAt","created_at")):
        record[alias] = row.get(field)
    return record


def _customer_fields(payload, create=False):
    data = payload.model_dump(exclude={"password"}, exclude_unset=not create, exclude_none=True)
    if "email" in data:
        data["email"] = data["email"].strip().lower()
    for source, twin in (("full_name","name"), ("value_segment","segment"), ("account_status","status")):
        if source in data:
            data[twin] = data[source]
    return data


def _next_numeric_customer_id(uid: str) -> str:
    try:
        rows = supabase.table("customers").select("id").execute().data or []
        used_nums = set()
        for r in rows:
            cid = str(r.get("id") or "").strip().upper()
            if cid.startswith("C-") and cid[2:].isdigit():
                n = int(cid[2:])
                if n < 1000:
                    used_nums.add(n)
        next_num = 1
        while next_num in used_nums:
            next_num += 1
        return f"C-{next_num:04d}"
    except Exception:
        numeric_fallback = (int(uid.replace("-", "")[:8], 16) % 9000) + 1000
        return f"C-{numeric_fallback:04d}"


@router.get("/admin/customers")
async def list_customers(user: AuthenticatedUser = Depends(require_role("super_admin", "admin", "executive"))):
    try:
        rows = supabase.table("customers").select(
            f"{CUSTOMER_COLUMNS},membership_tier,membership_status,billing_cycle,auto_renew,intake_notes"
        ).order("created_at", desc=True).execute().data or []
    except Exception:
        rows = supabase.table("customers").select(CUSTOMER_COLUMNS).order("created_at", desc=True).execute().data or []

    sub_by_cid = {}
    try:
        subs = supabase.table("customer_subscriptions").select("customer_id,plan_id,billing_cycle,auto_renew,intake_notes,status").execute().data or []
        sub_by_cid = {s["customer_id"]: s for s in subs if s.get("customer_id")}
    except Exception:
        pass

    try:
        from routers.membership import CUSTOMER_TIER_CACHE
    except ImportError:
        from backend.routers.membership import CUSTOMER_TIER_CACHE

    enriched = []
    for row in rows:
        cached = CUSTOMER_TIER_CACHE.get(row.get("id")) or CUSTOMER_TIER_CACHE.get(row.get("user_id"))
        if cached:
            row.update(cached)
        sub = sub_by_cid.get(row.get("id"))
        if sub:
            row.setdefault("membership_tier", sub.get("plan_id"))
            row.setdefault("billing_cycle", sub.get("billing_cycle"))
            row.setdefault("auto_renew", sub.get("auto_renew"))
            row.setdefault("intake_notes", sub.get("intake_notes"))
            row.setdefault("membership_status", sub.get("status"))
        if not row.get("membership_tier"):
            seg = str(row.get("segment") or row.get("value_segment") or "").lower()
            if seg in ("member", "essential", "plus", "premier"):
                row["membership_tier"] = seg
        enriched.append(_customer_response(row))
    return {"customers": enriched}


@router.post("/admin/customers", status_code=status.HTTP_201_CREATED)
async def create_customer(payload: CustomerCreateRequest,
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin")),
    _mfa: AuthenticatedUser = Depends(require_mfa_write),
):
    raw_password = (payload.password or "").strip() or secrets.token_urlsafe(24)
    hashed = hash_password(raw_password)
    with new_auth_account(get_auth_admin(), payload.email, raw_password, payload.full_name) as uid:
        data = _customer_fields(payload, create=True)
        data.update(id=_next_numeric_customer_id(uid), user_id=uid, raw_id=uid, password=hashed, password_hash=hashed)
        # The database trigger also applies the customer's profile changes.
        try:
            row = saved_row(supabase.table("customers").insert(data).execute())
        except Exception as exc:
            if ("password_hash" in str(exc) or "password" in str(exc)) and ("password_hash" in data or "password" in data):
                fallback_data = {k: v for k, v in data.items() if k not in ("password_hash", "password")}
                row = saved_row(supabase.table("customers").insert(fallback_data).execute())
            else:
                raise
    return {"message": "Customer created successfully", "customer": _customer_response(row)}


def _find_customer(identifier):
    query = supabase.table("customers").select(CUSTOMER_COLUMNS)
    rows = query.eq("id", identifier).limit(1).execute().data
    if not rows:
        try:
            uid = str(UUID(identifier))
        except ValueError:
            raise HTTPException(404, "Customer not found")
        rows = supabase.table("customers").select(CUSTOMER_COLUMNS).eq("user_id", uid).limit(2).execute().data
    if not rows:
        raise HTTPException(404, "Customer not found")
    if len(rows) != 1:
        raise HTTPException(409, "Ambiguous customer identity")
    return rows[0]


@router.patch("/admin/customers/{customer_id}")
async def update_customer(customer_id: str, payload: CustomerUpdateRequest,
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin")),
    _mfa: AuthenticatedUser = Depends(require_mfa_write),
):
    existing = _find_customer(customer_id)
    uid = existing.get("user_id")
    data = _customer_fields(payload)
    email = data.get("email") if data.get("email") != existing.get("email") else None
    if email or payload.password:
        if not uid:
            raise HTTPException(409, "Customer has no linked sign-in account")
        roles = supabase.table("user_roles").select("role").eq("user_id", uid).execute().data or []
        if {row["role"] for row in roles} != {"customer"}:
            raise HTTPException(409, "Customer sign-in identity does not match a customer account")
    credentials = {key: value for key, value in {"email": email, "password": payload.password}.items() if value}
    if payload.password:
        hashed = hash_password(payload.password)
        data["password"] = hashed
        data["password_hash"] = hashed
    if any(existing.get(key) != value for key, value in data.items()):
        data["updated_at"] = datetime.now(timezone.utc).isoformat()
    try:
        row = save_account_edits(supabase, "customers", existing, data, get_auth_admin() if credentials else None, credentials)
    except Exception as exc:
        if ("password_hash" in str(exc) or "password" in str(exc)) and ("password_hash" in data or "password" in data):
            fallback_data = {k: v for k, v in data.items() if k not in ("password_hash", "password")}
            row = save_account_edits(supabase, "customers", existing, fallback_data, get_auth_admin() if credentials else None, credentials)
        else:
            raise
    return {"message": "Customer updated", "customer_id": uid, "customer": _customer_response(row)}


@router.delete("/admin/customers/{customer_id}", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
async def delete_customer(customer_id: str):
    """Remove the exact CRM record and retain its customer's repair history."""
    existing = _find_customer(customer_id)
    saved_row(supabase.table("customers").delete().eq("id", existing["id"]).execute(), missing=True)
    return {"success": True, "message": "Customer directory record removed"}


@public_router.get("/auth/resolve-technician-email")
async def resolve_technician_email(identifier: str = ""):
    """Resolve a technician employee code, name, or base email to their current login email."""
    raw = identifier.strip()
    if not raw:
        return {"email": None}
    lower = raw.lower()
    m = re.match(r"^(?:t(?:ech)?-?)?(\d+)$", lower)
    if m:
        padded = f"T-{int(m.group(1)):03d}"
        res = supabase.table("technician_profiles").select("email").ilike("employee_code", padded).limit(1).execute().data
        if res and res[0].get("email"):
            return {"email": res[0]["email"]}
    m_email = re.match(r"^t-(\d+)@cyberhub\.com$", lower)
    if m_email:
        padded = f"T-{int(m_email.group(1)):03d}"
        res = supabase.table("technician_profiles").select("email").ilike("employee_code", padded).limit(1).execute().data
        if res and res[0].get("email"):
            return {"email": res[0]["email"]}
    res = supabase.table("technician_profiles").select("email").ilike("email", lower).limit(1).execute().data
    if res and res[0].get("email"):
        return {"email": res[0]["email"]}
    res = supabase.table("technician_profiles").select("email").ilike("full_name", raw).limit(1).execute().data
    if res and res[0].get("email"):
        return {"email": res[0]["email"]}
    return {"email": None}


_PRESENCE_TTL_SECONDS = 45.0
_ACTIVE_PRESENCE: Dict[str, Dict[str, Any]] = {}


@router.post("/auth/heartbeat")
async def post_presence_heartbeat(
    request: Request,
    user: AuthenticatedUser = Depends(current_user),
):
    """Record that an authenticated user (admin, technician, or customer) is actively using the app."""
    now = time.time()
    offline = False
    try:
        body = await request.json()
        offline = bool(body.get("offline"))
    except Exception:
        offline = False

    if offline:
        _ACTIVE_PRESENCE.pop(user.id, None)
        return {"status": "offline", "user_id": user.id}

    emp_code = None
    try:
        tech_rows = supabase.table("technician_profiles").select("employee_code").eq("user_id", user.id).limit(1).execute().data
        if tech_rows and tech_rows[0].get("employee_code"):
            emp_code = str(tech_rows[0]["employee_code"]).strip().upper()
    except Exception:
        pass

    _ACTIVE_PRESENCE[user.id] = {
        "user_id": user.id,
        "email": (user.email or "").lower(),
        "role": user.roles[0] if user.roles else "customer",
        "employee_code": emp_code,
        "last_seen": now,
    }
    return {"status": "online", "user_id": user.id}


@router.get("/auth/presence")
async def get_active_presence(user: AuthenticatedUser = Depends(current_user)):
    """Return currently active user IDs, emails, and technician codes (active within 45s)."""
    cutoff = time.time() - _PRESENCE_TTL_SECONDS
    stale = [uid for uid, info in _ACTIVE_PRESENCE.items() if info.get("last_seen", 0) < cutoff]
    for uid in stale:
        _ACTIVE_PRESENCE.pop(uid, None)

    online_user_ids = list(_ACTIVE_PRESENCE.keys())
    online_emails = [info["email"] for info in _ACTIVE_PRESENCE.values() if info.get("email")]
    online_tech_codes = [info["employee_code"] for info in _ACTIVE_PRESENCE.values() if info.get("employee_code")]
    return {
        "online_user_ids": online_user_ids,
        "online_emails": online_emails,
        "online_tech_codes": online_tech_codes,
    }
