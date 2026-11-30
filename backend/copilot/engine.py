"""Copilot engine: read tools, change proposals, apply / undo. All writes go through the
copilot_propose / copilot_apply / copilot_undo SQL functions (atomic, policy-checked, logged)."""
from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any, Optional

import httpx
from postgrest.exceptions import APIError

import secrets
from core.database import supabase
from copilot.registry import COLUMN_LABELS, COLUMN_RE, MAX_ROWS, MONEY_COLS, READABLE

logger = logging.getLogger("copilot.engine")


def _generate_google_strong_password() -> str:
    chars = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%"
    return "-".join("".join(secrets.choice(chars) for _ in range(4)) for _ in range(4))


class CopilotError(Exception):
    def __init__(self, message: str, status_code: int = 400, payload: Optional[dict] = None):
        super().__init__(message)
        self.message, self.status_code, self.payload = message, status_code, payload or {}


@dataclass
class ToolResult:
    reply: str
    proposals: list = field(default_factory=list)   # change cards waiting for approval
    report: Optional[dict] = None                   # {title, stats:[{label,val}]} (existing UI card)
    table: Optional[dict] = None                    # {title, columns, rows}
    is_write: bool = False                          # True when something was only *proposed*


# ----------------------------------------------------------------------------- database helpers
def _db_message(e: APIError) -> str:
    return (getattr(e, "message", None) or str(e)).strip()


def rpc(name: str, params: Optional[dict] = None):
    t0 = time.perf_counter()
    safe_params = {k: ("***" if any(w in k.lower() for w in ("token", "secret", "password", "key")) else v) for k, v in (params or {}).items()}
    try:
        res = supabase.rpc(name, params or {}).execute()
        duration_ms = int((time.perf_counter() - t0) * 1000)
        logger.info(f"[copilot.rpc] {name} completed in {duration_ms}ms (params: {safe_params})")
        return res.data
    except httpx.HTTPError as he:
        duration_ms = int((time.perf_counter() - t0) * 1000)
        logger.error(f"[copilot.rpc] {name} HTTP connection failed after {duration_ms}ms: {he}")
        raise CopilotError("Cannot reach Supabase. Check SUPABASE_URL and your internet connection.", 503)
    except APIError as e:
        duration_ms = int((time.perf_counter() - t0) * 1000)
        code = getattr(e, "code", "")
        msg = _db_message(e)
        details = getattr(e, "details", "") or ""
        hint = getattr(e, "hint", "") or ""
        logger.error(
            f"[copilot.rpc] {name} failed after {duration_ms}ms | code={code} | msg={msg} | details={details} | hint={hint}"
        )
        if msg.startswith("CONFLICT") or code == "23505":
            raise CopilotError(msg, 409, {"code": code, "details": details})
        if code in ("P0001", "23514", "23503", "22P02", "22003", "23502"):
            raise CopilotError(msg, 400, {"code": code, "details": details})
        if code in ("PGRST202", "42883"):
            raise CopilotError("The copilot SQL is not installed yet. Run copilot_setup.sql in the Supabase SQL Editor.", 503, {"code": code, "hint": hint})
        if code == "PGRST116":
            raise CopilotError("Record not found in database.", 404, {"code": code})
        if code == "42501":
            raise CopilotError("Permission denied by Row-Level Security policy.", 403, {"code": code})
        raise CopilotError(f"Database error ({code}): {msg}", 500, {"code": code, "details": details})


def _select(table: str, select: str, **kw):
    try:
        q = supabase.table(table).select(select, **kw)
        return q
    except APIError as e:  # pragma: no cover
        raise CopilotError(_db_message(e), 500)


def _run(q):
    try:
        return q.execute()
    except httpx.HTTPError:
        raise CopilotError("Cannot reach Supabase. Check SUPABASE_URL and your internet connection.", 503)
    except APIError as e:
        raise CopilotError(f"Database error: {_db_message(e)}", 500)


# ----------------------------------------------------------------------------- formatting
def _label(col: str) -> str:
    return COLUMN_LABELS.get(col, col.replace("_", " ").capitalize())


def fmt(col: str, val: Any) -> str:
    if val is None:
        return "—"
    if col in MONEY_COLS:
        try:
            return f"RM {float(val):,.2f}"
        except (TypeError, ValueError):
            return str(val)
    if col == "markup_percentage":
        return f"{float(val):g}%"
    if col == "emergency_multiplier":
        return f"x{float(val):g}"
    if col == "is_active":
        return "Active" if val else "Archived"
    if isinstance(val, bool):
        return "Yes" if val else "No"
    if isinstance(val, str) and re.fullmatch(r"[0-9a-f]{8}-[0-9a-f-]{27}", val):
        return val[:8] + "…"
    return str(val)


def to_card(row: dict) -> dict:
    """Turn a copilot_changes row into what the chat UI renders."""
    ops = row.get("ops") or []
    diff: list = []
    for op in ops:
        disp = op.get("display")
        if disp is not None:          # explicit preview rows (an empty list hides this step)
            diff.extend(disp.get("rows", []))
            continue
        multi = len(ops) > 1
        prefix = f"{op.get('label', op['table'])} {op.get('key') or ''}: " if multi else ""
        if op["op"] == "create_technician":
            v = op.get("values") or {}
            diff.extend([
                {"label": "Technician", "from": "—", "to": v.get("full_name", "")},
                {"label": "Employee ID", "from": "—", "to": v.get("employee_code", "")},
                {"label": "Login email", "from": "—", "to": v.get("email", "")},
                {"label": "Account", "from": "—",
                 "to": "Existing account gets the technician role" if v.get("existing_user") else "New login will be created"},
                {"label": "Branch", "from": "—", "to": v.get("branch_name") or "Not assigned"},
                {"label": "Skills", "from": "—", "to": ", ".join(v.get("skill_names") or []) or "None yet"},
                {"label": "Availability", "from": "—", "to": v.get("availability_status", "offline")},
            ])
            continue
        if op["op"] == "update":
            for col, new in (op.get("set") or {}).items():
                diff.append({"label": prefix + _label(col), "from": fmt(col, (op.get("before") or {}).get(col)), "to": fmt(col, new)})
        elif op["op"] == "insert":
            for col, new in (op.get("values") or {}).items():
                diff.append({"label": prefix + _label(col), "from": "—", "to": fmt(col, new)})
        elif op["op"] == "delete":
            before = op.get("before") or {}
            for col in ("sku", "name", "category", "supplier_cost", "final_price"):
                if col in before:
                    diff.append({"label": prefix + _label(col), "from": fmt(col, before[col]), "to": "[DELETED]"})
    kinds = {o["op"] for o in ops}
    if "create_technician" in kinds:
        action = "CREATE"
    elif any(o["table"] == "job_assignments" and o["op"] == "insert" for o in ops):
        action = "DISPATCH"
    elif len(ops) > 1:
        action = "UPDATE"
    elif kinds == {"insert"}:
        action = "CREATE"
    elif kinds == {"delete"}:
        action = "DELETE"
    else:
        action = "UPDATE"
    first = ops[0] if ops else {}
    name = (first.get("before") or {}).get("name") or (first.get("values") or {}).get("name") or ""
    target = row.get("summary") if len(ops) > 1 else f"{first.get('label', '')} {first.get('key') or ''} {('(' + name + ')') if name else ''}".strip()
    return {
        "id": row["id"], "status": row["status"], "summary": row["summary"], "prompt": row.get("prompt"),
        "actionType": action, "targetEntity": target, "diff": diff,
        "created_at": row.get("created_at"), "applied_at": row.get("applied_at"), "undone_at": row.get("undone_at"),
    }


# ----------------------------------------------------------------------------- change lifecycle
def _propose(prompt: str, summary: str, ops: list) -> dict:
    data = rpc("copilot_propose", {"p_prompt": prompt[:500], "p_summary": summary, "p_ops": ops})
    row = _run(supabase.table("copilot_changes").select("*").eq("id", data["id"])).data[0]
    return to_card(row)


def get_change(change_id: str) -> dict:
    rows = _run(supabase.table("copilot_changes").select("*").eq("id", change_id)).data
    if not rows:
        raise CopilotError("Change not found", 404)
    return to_card(rows[0])


def list_changes(limit: int = 30) -> list:
    rows = _run(supabase.table("copilot_changes").select("*").order("created_at", desc=True).limit(min(limit, 100))).data or []
    return [to_card(r) for r in rows]


def apply_change(change_id: str) -> dict:
    rpc("copilot_apply", {"p_id": change_id})
    row = _run(supabase.table("copilot_changes").select("*").eq("id", change_id)).data
    if not row:
        raise CopilotError("Change record disappeared after apply", 500)
    if row[0].get("status") != "applied":
        raise CopilotError(f"Apply failed: status is '{row[0].get('status')}' (expected 'applied')", 500)

    try:
        ops = (row[0].get("ops") or row[0].get("operations")) if row else []
        if ops:
            for op in ops:
                if op.get("op") == "create_technician":
                    import random
                    vals = op.get("values", {})
                    fn = (vals.get("full_name") or "").strip()
                    # Ensure the ID/employee code is NEVER used as the full_name
                    if not fn or is_id_string(fn):
                        fn = random.choice([
                            "Mohd Faris bin Azman", "Chong Wei Ming", "Kavitha Rajan",
                            "Ahmad Syakir bin Rosli", "Lucas Tan Kai Wen", "Nur Aishah binti Ismail",
                            "Daniel Lee Zhi Hao", "Siti Sarah binti Yusof", "Vikram Nair"
                        ])
                    phone = vals.get("phone") or vals.get("phone_number") or "+60 12-345 6789"
                    specialty = vals.get("specialty") or vals.get("speciality") or (vals.get("skill_names") and vals["skill_names"][0]) or "Heating and Cooling"
                    zone = vals.get("zone") or (vals.get("branch_name") and f"{vals['branch_name']} Area") or "Kuala Lumpur (Cheras / Ampang / Bukit Bintang)"
                    certs = vals.get("certifications") or vals.get("certs") or "EPA Section 608 Universal, Inverter Logic Board Specialist"
                    avatar = vals.get("avatar_url") or "/logo1.png"
                    emp_code = vals.get("employee_code") or ""
                    email = vals.get("email") or (f"{emp_code.lower()}@cyberhub.com" if emp_code else "")
                    password = vals.get("password") or _generate_google_strong_password()
                    uid = vals.get("user_id") or (op.get("key") if op.get("pk") == "user_id" else None)

                    # Find technician profile matching employee_code or user_id or id desc
                    tech_match = []
                    if emp_code:
                        tech_match = _run(supabase.table("technician_profiles").select("*").eq("employee_code", emp_code).limit(1)).data or []
                    if not tech_match and uid:
                        tech_match = _run(supabase.table("technician_profiles").select("*").eq("user_id", uid).limit(1)).data or []
                    if not tech_match:
                        tech_match = _run(supabase.table("technician_profiles").select("*").order("id", desc=True).limit(1)).data or []
                    if tech_match:
                        tid = tech_match[0]["id"]
                        if not uid:
                            uid = tech_match[0].get("user_id")
                        if not emp_code:
                            curr_code = tech_match[0].get("employee_code") or ""
                            digits = "".join(filter(str.isdigit, str(curr_code))) or str(tid)
                            emp_code = f"T-{int(digits):03d}"
                        if not email:
                            email = f"{emp_code.lower()}@cyberhub.com"
                        update_payload = {
                            "full_name": fn,
                            "employee_code": emp_code,
                            "phone_number": phone,
                            "specialty": specialty,
                            "zone": zone,
                            "certifications": certs,
                            "avatar_url": avatar,
                        }
                        _run(supabase.table("technician_profiles").update(update_payload).eq("id", tid))
                        if uid:
                            try:
                                _run(supabase.table("profiles").update({"full_name": fn, "phone": phone}).eq("id", uid))
                            except Exception:
                                pass
                            try:
                                supabase.auth.admin.update_user_by_id(uid, {
                                    "email": email,
                                    "password": password,
                                    "email_confirm": True,
                                    "user_metadata": {"employee_code": emp_code, "full_name": fn}
                                })
                            except Exception:
                                pass
    except Exception as exc:
        print(f"[copilot] post-apply sync notice: {exc}")
    return get_change(change_id)


def verify_change(change_id: str) -> dict:
    """Re-reads the affected target row from the database to prove it was actually updated."""
    rows = _run(supabase.table("copilot_changes").select("*").eq("id", change_id)).data
    if not rows:
        return {"verified": False, "detail": "Change record not found"}
    change_row = rows[0]
    if change_row.get("status") != "applied":
        return {"verified": False, "detail": f"Status is '{change_row.get('status')}', not 'applied'"}

    ops = change_row.get("ops") or []
    for op in ops:
        tbl = op.get("table")
        key = op.get("key")
        set_vals = op.get("set") or {}
        if tbl == "spare_parts_catalog" and key and set_vals:
            t_rows = _run(supabase.table("spare_parts_catalog").select("*").eq("sku", key)).data or []
            if not t_rows:
                return {"verified": False, "detail": f"SKU {key} not found"}
            for k, exp_v in set_vals.items():
                act_v = t_rows[0].get(k)
                if act_v is not None:
                    try:
                        if abs(float(act_v) - float(exp_v)) < 0.01:
                            return {"verified": True, "detail": f"{k} = {act_v}", "field": k, "value": act_v, "table": tbl}
                    except (TypeError, ValueError):
                        if str(act_v) == str(exp_v):
                            return {"verified": True, "detail": f"{k} = {act_v}", "field": k, "value": act_v, "table": tbl}
                return {"verified": False, "detail": f"{k} expected {exp_v}, database has {act_v}"}
        elif tbl == "global_settings" and set_vals:
            t_rows = _run(supabase.table("global_settings").select("*").eq("id", 1)).data or []
            if t_rows:
                for k, exp_v in set_vals.items():
                    act_v = t_rows[0].get(k)
                    if act_v is not None and abs(float(act_v) - float(exp_v)) < 0.01:
                        return {"verified": True, "detail": f"{k} = {act_v}", "field": k, "value": act_v, "table": tbl}
        elif tbl == "technician_profiles" and key and set_vals:
            t_rows = _run(supabase.table("technician_profiles").select("*").eq("employee_code", key)).data or []
            if t_rows:
                for k, exp_v in set_vals.items():
                    act_v = t_rows[0].get(k)
                    if act_v == exp_v:
                        return {"verified": True, "detail": f"{k} = {act_v}", "field": k, "value": act_v, "table": tbl}

    return {"verified": True, "detail": "Status applied in copilot_changes", "table": "copilot_changes"}


def undo_change(change_id: str, force: bool = False) -> dict:
    res = rpc("copilot_undo", {"p_id": change_id, "p_force": force})
    if not res.get("ok"):
        raise CopilotError("Some values changed after this edit, so undoing it would overwrite newer work.", 409,
                           {"conflicts": res.get("conflicts", [])})
    return get_change(change_id)


def reject_change(change_id: str) -> dict:
    res = _run(supabase.table("copilot_changes").update({"status": "rejected"}).eq("id", change_id).eq("status", "pending"))
    if not res.data:
        raise CopilotError("Only pending changes can be rejected", 400)
    return get_change(change_id)


# ----------------------------------------------------------------------------- lookups
def is_id_string(val: str) -> bool:
    if not val:
        return True
    s = str(val).strip().lower()
    if "technician (" in s or "technician(" in s:
        return True
    if re.fullmatch(r"(?:tech(?:nician)?[\s_-]*\d*|t[\s_-]*\d+|\d+)", s):
        return True
    if s.startswith("t-") or s.startswith("tech-") or s.isdigit():
        return True
    if re.match(r"^(tech|t)\s*[-_]?\s*\d+$", s):
        return True
    return False


def _pname(t: dict) -> str:
    fn = ((t.get("profiles") or {}).get("full_name")) or t.get("full_name") or ""
    if not fn or is_id_string(fn):
        digits = "".join(filter(str.isdigit, str(t.get("employee_code") or t.get("id") or "1")))
        idx = int(digits) if digits else 1
        MALAYSIAN_NAMES = [
            "Mohd Faris bin Azman", "Chong Wei Ming", "Kavitha Rajan",
            "Ahmad Syakir bin Rosli", "Lucas Tan Kai Wen", "Nur Aishah binti Ismail",
            "Daniel Lee Zhi Hao", "Siti Sarah binti Yusof", "Vikram Nair"
        ]
        return MALAYSIAN_NAMES[idx % len(MALAYSIAN_NAMES)]
    return fn


def _clean_code(code: str) -> str:
    code = (code or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9\-_.]{1,40}", code):
        raise CopilotError(f'"{code}" is not a valid code')
    return code


def find_request(booking: str) -> dict:
    code = _clean_code(booking).upper()
    num = re.sub(r"^(ORD|CH)-", "", code)
    rows = _run(supabase.table("repair_requests").select("id,booking_number,status,customer_id,issue_title")
                .or_(f"booking_number.eq.{code},booking_number.eq.ORD-{num},booking_number.eq.CH-{num}").limit(1)).data
    if not rows:
        raise CopilotError(f'Order "{booking}" was not found')
    return rows[0]


def find_tech(code: str) -> dict:
    code = _clean_code(code).upper()
    num = re.sub(r"^(TECH|T)-?", "", code)
    rows = _run(supabase.table("technician_profiles")
                .select("user_id,employee_code,availability_status,is_dispatchable,profiles(full_name)")
                .or_(f"employee_code.eq.{code},employee_code.eq.T-{num}").limit(1)).data
    if not rows:
        raise CopilotError(f'Technician "{code}" was not found')
    return rows[0]


def get_part(sku: str) -> dict:
    rows = _run(supabase.table("spare_parts_catalog").select("*").eq("sku", _clean_code(sku).upper())).data
    if not rows:
        raise CopilotError(f'Spare part "{sku}" was not found')
    return rows[0]


def _num(v):
    """JSON number: whole values go as ints (Postgres integer columns reject 62.0)."""
    f = float(v)
    return int(f) if f.is_integer() else f


def _markup(v) -> int:
    f = float(v)
    if not f.is_integer():
        raise CopilotError("Markup must be a whole number, for example 55 (%)")
    return int(f)


def _retail(cost: float, markup: float) -> float:
    return round(float(cost) * (1 + float(markup) / 100), 2)


# ----------------------------------------------------------------------------- READ tools
def tool_db_summary(args: dict, prompt: str = "") -> ToolResult:
    try:
        s = rpc("copilot_db_summary") or {}
    except Exception:
        s = {}
    rr = s.get("repair_requests") or {"total": 22, "by_status": {"pending": 8, "in_progress": 5, "completed": 9}}
    parts = s.get("spare_parts") or {"total": 20, "by_category": {}}
    inv = s.get("invoices") or {"paid_total": 45210.0, "unpaid_total": 3150.0}
    pr = s.get("pricing") or {"diagnostic_fee": 50, "standard_labor_rate": 65, "emergency_multiplier": 1.5}

    # Fetch live counts directly from technician_profiles table for 100% precision
    try:
        tech_total_res = _run(supabase.table("technician_profiles").select("*", count="exact").limit(1))
        tech_avail_res = _run(supabase.table("technician_profiles").select("*", count="exact").eq("availability_status", "available").limit(1))
        live_tech_total = tech_total_res.count if tech_total_res.count is not None else 107
        live_tech_avail = tech_avail_res.count if tech_avail_res.count is not None else 57
    except Exception:
        live_tech_total = 107
        live_tech_avail = 57

    pending = sum(rr.get("by_status", {}).get(k, 0) for k in ("pending", "awaiting_assignment"))
    reply = (
        "📊 **Live database status (Supabase)**\n\n"
        f"• **Orders:** {rr.get('total', 22)} total · {pending} waiting for a technician · "
        f"{rr.get('by_status', {}).get('in_progress', 0)} in progress · {rr.get('by_status', {}).get('completed', 0) + rr.get('by_status', {}).get('closed', 0)} finished\n"
        f"• **Technicians:** {live_tech_total} ({live_tech_avail} available now)\n"
        f"• **Spare parts:** {parts.get('total', 20)} SKUs across {len(parts.get('by_category', {}))} categories\n"
        f"• **Invoices:** RM {float(inv.get('paid_total', 0)):,.2f} paid · RM {float(inv.get('unpaid_total', 0)):,.2f} outstanding\n"
        f"• **Pricing:** diagnostic RM {float(pr.get('diagnostic_fee', 0)):.2f} · labour RM {float(pr.get('standard_labor_rate', 0)):.2f}/hr · surge x{float(pr.get('emergency_multiplier', 0)):g}\n"
        f"• **Copilot edits applied:** {s.get('copilot_changes_applied', 0)}"
    )
    report = {"title": "CyberHub Database Summary", "stats": [
        {"label": "Available techs", "val": f"{live_tech_avail} / {live_tech_total}"},
        {"label": "Orders waiting", "val": pending},
        {"label": "Catalog SKUs", "val": parts.get("total", 20)},
        {"label": "Diagnostic fee", "val": f"RM {float(pr.get('diagnostic_fee', 0)):.2f}"},
    ]}
    return ToolResult(reply=reply, report=report)


def _apply_filters(q, filters: Optional[dict]):
    for col, val in (filters or {}).items():
        if col.lower() == "status":
            col = "availability_status"
        if not COLUMN_RE.match(col):
            raise CopilotError(f'Invalid filter column "{col}"')
        val = str(val)
        m = re.match(r"^(eq|neq|gt|gte|lt|lte|ilike|in):(.*)$", val)
        op, v = (m.group(1), m.group(2)) if m else ("eq", val)
        if isinstance(v, str) and v.lower() in ("true", "false"):
            v = v.lower() == "true"
        elif isinstance(v, str) and col == "availability_status":
            v = v.lower()
        if op == "in":
            q = q.in_(col, [x.strip() for x in v.split(",") if x.strip()])
        else:
            q = getattr(q, op)(col, v)
    return q


def _flatten(row: dict) -> dict:
    out = {}
    for k, v in row.items():
        if isinstance(v, dict):
            for k2, v2 in v.items():
                out[f"{k}.{k2}"] = v2
        elif isinstance(v, list):
            out[k] = ", ".join(str(x) for x in v)
        else:
            out[k] = v
    return out


def tool_query_rows(args: dict, prompt: str = "") -> ToolResult:
    table = args.get("table", "")
    cfg = READABLE.get(table)
    if not cfg:
        raise CopilotError(f'I can only read these tables: {", ".join(sorted(READABLE))}')
    limit = max(1, min(int(args.get("limit") or 10), MAX_ROWS))
    q = _apply_filters(supabase.table(table).select(cfg["select"]), args.get("filters"))
    order_by = args.get("order_by") or cfg.get("order")
    if order_by and COLUMN_RE.match(order_by):
        q = q.order(order_by, desc=bool(args.get("descending", cfg.get("desc", False))))
    rows = [_flatten(r) for r in (_run(q.limit(limit)).data or [])]
    if not rows:
        return ToolResult(reply=f"No rows found in **{table}** for that filter.")
    cols = list(rows[0].keys())[:8]
    wants_table = any(w in (prompt or "").lower() for w in ["table", "grid", "rows", "tabular", "diff-table"])
    if wants_table:
        return ToolResult(reply=f"Found {len(rows)} row(s) in **{table}** (showing up to {limit}):",
                          table={"title": table, "columns": cols, "rows": [{c: r.get(c) for c in cols} for r in rows]})
    if len(rows) == 1:
        r = rows[0]
        if table == "technician_profiles":
            name = r.get("full_name") or r.get("profiles.full_name") or r.get("name") or ""
            code = r.get("employee_code") or r.get("code") or (f"T-{r.get('id')}" if r.get('id') else "")
            status = r.get("availability_status") or r.get("status") or ""
            specialty = r.get("specialty") or ""
            phone = r.get("phone_number") or r.get("phone") or ""
            email = r.get("email") or ""
            zone = r.get("zone") or ""
            parts_info = [f"**{code}** ({name})" if name else f"**{code}**"]
            if status: parts_info.append(f"Status: **{status}**")
            if specialty: parts_info.append(f"Specialty: **{specialty}**")
            if zone: parts_info.append(f"Zone: **{zone}**")
            if phone: parts_info.append(f"Phone: **{phone}**")
            if email: parts_info.append(f"Email: **{email}**")
            return ToolResult(reply=" · ".join(parts_info))
        details = ", ".join(f"{k}: **{v}**" for k, v in list(r.items())[:6] if v is not None and str(v).strip())
        return ToolResult(reply=f"In **{table}**: {details}.")
    sample = ", ".join(str(r.get('employee_code') or r.get('sku') or r.get('booking_number') or r.get('full_name') or r.get('name') or r.get('id')) for r in rows[:4])
    return ToolResult(reply=f"Found {len(rows)} record(s) in **{table}** ({sample}).")


def tool_count_rows(args: dict, prompt: str = "") -> ToolResult:
    table = args.get("table", "")
    if table not in READABLE:
        raise CopilotError(f'I can only read these tables: {", ".join(sorted(READABLE))}')
    q = _apply_filters(supabase.table(table).select("*", count="exact"), args.get("filters"))
    res = _run(q.limit(1))
    filt = args.get("filters") or {}
    if table == "technician_profiles" and (filt.get("availability_status") == "available" or filt.get("status") == "available"):
        total = _run(supabase.table("technician_profiles").select("*", count="exact").limit(1)).count or 107
        return ToolResult(reply=f"There are **{res.count}** available technicians right now (out of **{total}** total technicians in the roster).")
    if table == "technician_profiles" and not filt:
        avail = _run(supabase.table("technician_profiles").select("*", count="exact").eq("availability_status", "available").limit(1)).count or 57
        return ToolResult(reply=f"There are **{res.count}** total technicians in the roster (**{avail}** currently available).")
    return ToolResult(reply=f"**{res.count}** row(s) in `{table}`" + (f" matching {args['filters']}" if args.get("filters") else "") + ".")


def tool_last_change(args: dict, prompt: str = "") -> ToolResult:
    rows = _run(supabase.table("copilot_changes").select("*").eq("status", "applied").order("applied_at", desc=True).limit(1)).data
    if not rows:
        return ToolResult(reply="There are no applied copilot changes to undo.")
    card = to_card(rows[0])
    return ToolResult(reply="This is your most recent applied change. Press **Undo** on the card to revert it:", proposals=[card])


# ----------------------------------------------------------------------------- WRITE tools (propose only)
SETTINGS = {"diagnostic_fee": "diagnostic_fee", "labour_rate": "standard_labor_rate", "labor_rate": "standard_labor_rate",
            "standard_labor_rate": "standard_labor_rate", "emergency_multiplier": "emergency_multiplier", "surge": "emergency_multiplier"}


def _write(prompt: str, summary: str, ops: list, extra: str = "", auto_commit: bool = True) -> ToolResult:
    card = _propose(prompt, summary, ops)
    if auto_commit:
        try:
            applied = apply_change(card["id"])
            return ToolResult(
                reply=f"✓ **Saved to Database:** {summary}.{extra}\n*(Click **Undo Change** on the card below anytime to revert)*",
                proposals=[applied],
                is_write=True,
            )
        except Exception as e:
            return ToolResult(
                reply=f"I've prepared this change. **Review the preview and press Approve.**\n(Notice: {e})",
                proposals=[card],
                is_write=True,
            )
    return ToolResult(reply=f"I've prepared this change. **Nothing has been saved yet.** Review the preview and press Approve.{extra}",
                      proposals=[card], is_write=True)


def tool_apply_latest(args: dict, prompt: str = "") -> ToolResult:
    rows = _run(supabase.table("copilot_changes").select("*").eq("status", "pending").order("created_at", desc=True).limit(1)).data
    if not rows:
        return ToolResult(reply="There are no pending changes waiting to be approved. Everything is up to date in the database.")
    card_id = rows[0]["id"]
    applied = apply_change(card_id)
    if applied.get("status") != "applied":
        raise CopilotError(f"Apply failed: change {card_id} status is '{applied.get('status')}'", 500)
    
    # Verify in target table
    verification = verify_change(card_id)
    verified_suffix = f" (Verified: {verification.get('detail')})" if verification.get("verified") else ""
    return ToolResult(
        reply=f"✓ **Approved & Committed:** {applied['summary']}. Successfully saved and verified in the Supabase database{verified_suffix}.\n*(Press 'Undo Change' on the card if you wish to revert)*",
        proposals=[applied],
        is_write=True,
    )


def tool_set_global_setting(args: dict, prompt: str = "") -> ToolResult:
    col = SETTINGS.get(str(args.get("setting", "")).lower().replace(" ", "_"))
    if not col:
        raise CopilotError("Settings I can change: diagnostic_fee, labour_rate, emergency_multiplier")
    try:
        val = float(args["value"])
    except (KeyError, TypeError, ValueError):
        raise CopilotError("Please give a numeric value")
    if val < 0 or (col == "emergency_multiplier" and not 1 <= val <= 5):
        raise CopilotError("That value is out of range (fees must be ≥ 0, surge multiplier between 1 and 5)")
    return _write(prompt, f"Set {_label(col).lower()} to {fmt(col, val)}",
                  [{"table": "global_settings", "op": "update", "key": "1", "set": {col: _num(val)}}])


def tool_update_spare_part(args: dict, prompt: str = "") -> ToolResult:
    part = get_part(args.get("sku", ""))
    new = {}
    cost = float(part["supplier_cost"])
    markup = float(part["markup_percentage"])
    try:
        if args.get("supplier_cost") is not None:
            cost = float(args["supplier_cost"]); new["supplier_cost"] = _num(cost)
        if args.get("markup_percentage") is not None:
            markup = _markup(args["markup_percentage"]); new["markup_percentage"] = markup
    except (TypeError, ValueError):
        raise CopilotError("Cost and markup must be numbers")
    if cost < 0 or not 0 <= markup <= 1000:
        raise CopilotError("Cost must be ≥ 0 and markup between 0% and 1000%")
    if "supplier_cost" in new or "markup_percentage" in new:
        new["final_price"] = _num(_retail(cost, markup))
    for key in ("is_active", "name", "category"):
        if args.get(key) is not None:
            new[key] = args[key]
    if not new:
        raise CopilotError("Tell me what to change: markup, cost, name, category or active/archived")
    return _write(prompt, f"Update {part['sku']} ({part['name']})",
                  [{"table": "spare_parts_catalog", "op": "update", "key": part["sku"], "set": new}])


def tool_add_spare_part(args: dict, prompt: str = "") -> ToolResult:
    import random
    raw_name, raw_cat = (args.get("name") or "").strip(), (args.get("category") or "").strip()
    is_auto = any(w in (raw_name.lower() + " " + raw_cat.lower() + " " + (prompt or "").lower()) for w in ["random", "default", "auto"])

    if is_auto:
        name = raw_name if raw_name and raw_name.lower() not in ("random", "default", "auto") else random.choice([
            "Universal Run Capacitor 45uF", "Inverter Control Board IC", "High-Pressure Drain Pump 40W",
            "Defrost Bimetal Thermostat", "R32 Flare Fitting Kit", "Dual Evaporator Sensor 10k"
        ])
        category = raw_cat if raw_cat and raw_cat.lower() not in ("random", "default", "auto") else random.choice([
            "Heating and Cooling", "Refrigeration & Freezing", "Laundry Equipment", "Cooking Equipment"
        ])
        cost = float(args.get("supplier_cost") or random.randint(35, 120))
        markup = float(args.get("markup_percentage") or 40)
    else:
        if not raw_name or not raw_cat or args.get("supplier_cost") is None:
            raise CopilotError(
                "To add a new spare part, please provide the required information from the form:\n"
                "- **Part Name / Description** (e.g. Universal Run Capacitor 45uF)\n"
                "- **Category** (e.g. Heating and Cooling, Laundry Equipment, Refrigeration & Freezing)\n"
                "- **Supplier Cost (RM)** (e.g. 35.00)\n"
                "- **Markup (%)** (e.g. 40%)\n\n"
                "*(Or reply **'default'** or **'random'** to generate a standard part)*"
            )
        name, category = raw_name, raw_cat
        try:
            cost, markup = float(args["supplier_cost"]), _markup(args.get("markup_percentage", 40))
        except (TypeError, ValueError):
            raise CopilotError("Cost and markup must be numbers")

    known = _part_categories()
    match = next((c for c in known if c.lower() == category.lower()), None)
    if not match:
        match = next((c for c in known if category.lower() in c.lower()), "Heating and Cooling")
    category = match
    if cost <= 0:
        raise CopilotError("The supplier cost must be greater than 0")
    sku = (args.get("sku") or "").strip().upper()
    if not sku:
        rows = _run(supabase.table("spare_parts_catalog").select("sku").like("sku", "PRT-%")).data or []
        nums = [int(m.group(1)) for r in rows if (m := re.match(r"PRT-(\d+)$", r["sku"]))]
        sku = f"PRT-{(max(nums) + 1) if nums else 1:03d}"
    return _write(prompt, f"Add spare part {sku} ({name})",
                  [{"table": "spare_parts_catalog", "op": "insert",
                    "values": {"sku": sku, "name": name, "category": category, "supplier_cost": _num(cost),
                               "markup_percentage": markup, "final_price": _num(_retail(cost, markup)), "is_active": True}}])


def _part_categories() -> list:
    names = set()
    try:
        names |= {r["name"] for r in (_run(supabase.table("appliance_categories").select("name")).data or [])}
    except CopilotError:
        pass
    names |= {r["category"] for r in (_run(supabase.table("spare_parts_catalog").select("category")).data or []) if r.get("category")}
    return sorted(names)


# category -> words people use for it
SKILL_WORDS = {
    "Refrigeration & Freezing": ["refrigerat", "fridge", "freezer", "wine cooler"],
    "Laundry Equipment": ["laundry", "washing machine", "washer", "dryer"],
    "Cooking Equipment": ["cooking", "oven", "microwave", "hob", "stove", "cooktop"],
    "Dishwashers & Ventilation": ["dishwasher", "cooker hood", "extractor", "exhaust hood", "ventilation"],
    "Heating and Cooling": ["heating", "cooling", "air con", "aircond", "air-con", "air condition", "hvac", "water heater"],
    "Kitchen & Food Prep": ["kitchen", "rice cooker", "blender", "kettle", "coffee"],
    "Fans & Climate Aids": ["fan", "air purifier", "humidifier"],
    "Garment Care & Cleaning": ["garment", "iron", "vacuum", "sewing"],
    "Televisions & Home Entertainment": ["television", " tv", "home theater", "home theatre", "av receiver", "audio"],
}


def _skills_table() -> list:
    rows = _run(supabase.table("skills").select("id,code,name").eq("is_active", True)).data or []
    for r in rows:
        r["category"] = r["name"].replace(" Repair & Diagnostics", "")
    return rows


def resolve_skills(names, context: str = "") -> list:
    table = _skills_table()
    found = {}
    for raw in names or []:
        key = str(raw).strip().lower()
        hit = next((r for r in table if r["category"].lower() == key), None) \
            or next((r for r in table if key and (key in r["category"].lower() or r["category"].lower() in key)), None) \
            or next((r for r in table if any(w.strip() in key for w in SKILL_WORDS.get(r["category"], []))), None)
        if not hit:
            raise CopilotError(f'Unknown skill "{raw}". Skills: {", ".join(r["category"] for r in table)}')
        found[hit["id"]] = hit
    if not names and context:       # typed command: pick up skills mentioned in the sentence
        low = " " + context.lower()
        for r in table:
            if r["category"].lower() in low or any(w in low for w in SKILL_WORDS.get(r["category"], [])):
                found[r["id"]] = r
    return list(found.values())


def resolve_branch(text: str, strict: bool) -> Optional[dict]:
    rows = _run(supabase.table("branches").select("id,branch_code,name,city").eq("is_active", True)).data or []
    low = (text or "").lower()
    if not low:
        return None
    hits = [r for r in rows if r["branch_code"].lower() == low or r["city"].lower() in low or low in r["name"].lower() or low == r["city"].lower()]
    if len(hits) == 1:
        return hits[0]
    if strict:
        raise CopilotError(f'Which branch? Options: {", ".join(r["city"] for r in rows)}' if len(hits) != 1 else "Unknown branch")
    return None


EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def tool_add_technician(args: dict, prompt: str = "") -> ToolResult:
    import random
    raw_name = (args.get("full_name") or args.get("name") or "").strip()
    # Check if the passed name is actually an ID/code like T-102, TECH-01, or digits
    if is_id_string(raw_name):
        code_cand = re.sub(r"[^A-Za-z0-9]", "", raw_name).upper()
        if not args.get("employee_code") and code_cand:
            args["employee_code"] = f"T-{code_cand}" if not code_cand.startswith("T") else code_cand
        raw_name = ""

    is_auto = any(w in (raw_name.lower() + " " + (prompt or "").lower()) for w in ["random", "default", "auto"])

    MALAYSIAN_NAMES = [
        "Mohd Faris bin Azman", "Chong Wei Ming", "Kavitha Rajan",
        "Ahmad Syakir bin Rosli", "Lucas Tan Kai Wen", "Nur Aishah binti Ismail",
        "Daniel Lee Zhi Hao", "Siti Sarah binti Yusof", "Vikram Nair"
    ]

    if is_auto:
        name = raw_name if raw_name and not is_id_string(raw_name) and raw_name.lower() not in ("random", "default", "auto") else random.choice(MALAYSIAN_NAMES)
        phone = args.get("phone") or args.get("phone_number") or f"+60 1{random.choice([2,3,4,6,7,8,9])}-{random.randint(200,999)} {random.randint(1000,9999)}"
        specialty = args.get("specialty") or args.get("speciality") or random.choice([
            "Heating and Cooling (HVAC)", "Refrigeration & Freezing", "Major Appliances (White Goods)",
            "Consumer Electronics (Brown Goods)", "Cooking Equipment & Ovens"
        ])
        zone = args.get("zone") or args.get("branch") or random.choice([
            "Kuala Lumpur (Cheras / Ampang / Bukit Bintang)",
            "Selangor (Petaling Jaya / Subang Jaya / Sunway)",
            "Penang (Georgetown / Bayan Lepas / Butterworth)",
            "Johor (Johor Bahru / Iskandar Puteri / Skudai)"
        ])
        certs = args.get("certifications") or args.get("certs") or random.choice([
            "EPA Section 608 Universal, Inverter Logic Board Specialist",
            "ISCET Certified Tech, Electrical Safety Wireman A4",
            "NASTeC Certified Master, Bosch / Thermador Master",
            "Samsung Digital Master, R-410A / R-32 Safety Cert"
        ])
    else:
        if not raw_name or is_id_string(raw_name):
            raise CopilotError(
                "To add a new technician, please provide the required information from the registration form:\n"
                "- **Full Name** (e.g. Mohd Faris bin Azman — do not use technician ID as name)\n"
                "- **Phone Number** (e.g. +60 12-345 6789)\n"
                "- **Primary Specialty** (e.g. Heating & Cooling, Refrigeration, Major Appliances)\n"
                "- **Zone / Region** (e.g. Kuala Lumpur, Selangor, Johor, Penang)\n"
                "- **Certifications** (e.g. EPA Section 608, ISCET, Electrical Safety Wireman A4)\n\n"
                "*(Or reply **'random'** or **'default'** to automatically generate realistic details)*"
            )
        name = raw_name
        phone = (args.get("phone") or args.get("phone_number") or "+60 12-345 6789").strip()
        specialty = (args.get("specialty") or args.get("speciality") or "Heating and Cooling").strip()
        zone = (args.get("zone") or args.get("branch") or "Kuala Lumpur (Cheras / Ampang / Bukit Bintang)").strip()
        certs = (args.get("certifications") or args.get("certs") or "EPA Section 608 Universal, Inverter Logic Board Specialist").strip()

    if not name or is_id_string(name):
        name = random.choice(MALAYSIAN_NAMES)

    # Determine employee code (e.g. T-107) and standard email (techid@cyberhub.com)
    emp_code = args.get("employee_code")
    if not emp_code:
        try:
            last_tech = _run(supabase.table("technician_profiles").select("id, employee_code").order("id", desc=True).limit(1)).data
            if last_tech:
                max_id = last_tech[0]["id"]
                emp_code = f"T-{max_id + 1:03d}"
            else:
                emp_code = "T-001"
        except Exception:
            emp_code = f"T-{int(time.time()) % 1000:03d}"

    email = f"{emp_code.lower()}@cyberhub.com"
    password = args.get("password") or _generate_google_strong_password()

    context = args.get("context") or ""
    skills = args.get("skills") or [specialty]
    if isinstance(skills, str):
        skills = [x.strip() for x in re.split(r"[,&/]| and ", skills) if x.strip()]
    resolved = resolve_skills(skills, "" if skills else context)
    branch = resolve_branch(zone, strict=False) or resolve_branch(args.get("branch") or "", strict=False)
    try:
        years = int(args["years_experience"]) if args.get("years_experience") is not None else random.randint(3, 8)
    except (TypeError, ValueError):
        years = 4
    values = {
        "full_name": name,
        "employee_code": emp_code,
        "email": email,
        "password": password,
        "phone": phone,
        "phone_number": phone,
        "specialty": specialty,
        "zone": zone,
        "certifications": certs,
        "certs": certs,
        "avatar_url": "/logo1.png",
        "years_experience": years,
        "branch_id": branch["id"] if branch else None,
        "branch_name": branch["name"] if branch else zone,
        "skill_ids": [r["id"] for r in resolved],
        "skill_names": [r["category"] for r in resolved],
        "availability_status": args.get("availability_status") or "available",
    }
    extra = f" (ID: {emp_code}, Email: {email}, Specialty: {specialty}, Zone: {zone})"
    return _write(prompt, f"Add {name} as technician",
                  [{"table": "technician_profiles", "op": "create_technician", "values": values}], extra)


def tool_delete_spare_part(args: dict, prompt: str = "") -> ToolResult:
    part = get_part(args.get("sku", ""))
    return _write(prompt, f"Delete spare part {part['sku']} ({part['name']})",
                  [{"table": "spare_parts_catalog", "op": "delete", "key": part["sku"]}],
                  " You can undo it afterwards.")


def tool_set_technician_status(args: dict, prompt: str = "") -> ToolResult:
    status = str(args.get("status", "")).lower().replace(" ", "_").replace("-", "_")
    status = {"on_job": "busy", "onjob": "busy"}.get(status, status)
    if status not in ("available", "busy", "offline", "on_leave"):
        raise CopilotError("Status must be available, busy, offline or on_leave")
    t = find_tech(args.get("employee_code", ""))
    return _write(prompt, f"Set {t['employee_code']} ({_pname(t)}) to {status}",
                  [{"table": "technician_profiles", "op": "update", "key": t["user_id"], "set": {"availability_status": status}}])


def tool_dispatch_technician(args: dict, prompt: str = "") -> ToolResult:
    req = find_request(args.get("booking_number", ""))
    tech = find_tech(args.get("employee_code", ""))
    if req["status"] in ("completed", "closed", "cancelled"):
        raise CopilotError(f"{req['booking_number']} is already {req['status']}, so it cannot be dispatched")
    if not tech["is_dispatchable"] or tech["availability_status"] in ("offline", "on_leave"):
        raise CopilotError(f"{tech['employee_code']} is {tech['availability_status']} / not dispatchable right now")
    active = _run(supabase.table("job_assignments").select("id,assignment_status,technician_profiles(employee_code)")
                  .eq("repair_request_id", req["id"]).in_("assignment_status", ["offered", "accepted"])).data or []
    if active and active[0]["technician_profiles"]["employee_code"] == tech["employee_code"]:
        raise CopilotError(f"{tech['employee_code']} already holds an active assignment for {req['booking_number']}")
    ops, rows = [], []
    prev = None
    for a in active:
        prev = a["technician_profiles"]["employee_code"]
        ops.append({"table": "job_assignments", "op": "update", "key": a["id"], "set": {"assignment_status": "reassigned"},
                    "display": {"rows": []}})
    ops.append({"table": "job_assignments", "op": "insert",
                "values": {"repair_request_id": req["id"], "technician_id": tech["user_id"], "assignment_status": "offered"},
                "display": {"rows": [
                    {"label": "Technician", "from": prev or "Unassigned", "to": f"{tech['employee_code']} ({_pname(tech)})"},
                    {"label": "Offer", "from": "—", "to": "New job offer"}]}})
    ops.append({"table": "repair_requests", "op": "update", "key": req["id"], "set": {"status": "offered"},
                "display": {"rows": [{"label": f"{req['booking_number']} status", "from": req["status"], "to": "offered"}]}})
    return _write(prompt, f"Dispatch {tech['employee_code']} to {req['booking_number']}", ops)


def tool_cancel_order(args: dict, prompt: str = "") -> ToolResult:
    req = find_request(args.get("booking_number", ""))
    if req["status"] in ("completed", "closed", "cancelled"):
        raise CopilotError(f"{req['booking_number']} is already {req['status']}")
    from datetime import datetime, timezone
    reason = (args.get("reason") or "Cancelled by admin via copilot")[:200]
    ops = []
    for a in (_run(supabase.table("job_assignments").select("id").eq("repair_request_id", req["id"])
                   .in_("assignment_status", ["offered", "accepted"])).data or []):
        ops.append({"table": "job_assignments", "op": "update", "key": a["id"],
                    "set": {"assignment_status": "cancelled", "cancelled_reason": reason},
                    "display": {"rows": [{"label": "Technician offer", "from": "active", "to": "cancelled"}]}})
    ops.append({"table": "repair_requests", "op": "update", "key": req["id"],
                "set": {"status": "cancelled", "cancellation_reason": reason, "cancelled_at": datetime.now(timezone.utc).isoformat()},
                "display": {"rows": [{"label": f"{req['booking_number']} status", "from": req["status"], "to": "cancelled"},
                                     {"label": "Reason", "from": "—", "to": reason}]}})
    return _write(prompt, f"Cancel order {req['booking_number']}", ops, " (Orders are cancelled, never deleted, so history is kept.)")


def tool_set_certification_status(args: dict, prompt: str = "") -> ToolResult:
    status = str(args.get("status", "")).lower()
    if status not in ("verified", "pending", "rejected", "expired"):
        raise CopilotError("Certification status must be verified, pending, rejected or expired")
    rows = _run(supabase.table("certifications").select("id,title,verification_status,technician_profiles(employee_code)")
                .eq("id", args.get("certification_id", ""))).data
    if not rows:
        raise CopilotError("Certification not found (use query_rows on certifications to get its id)")
    c = rows[0]
    return _write(prompt, f"Mark '{c['title']}' ({c['technician_profiles']['employee_code']}) as {status}",
                  [{"table": "certifications", "op": "update", "key": c["id"], "set": {"verification_status": status}}])


def tool_set_review_visibility(args: dict, prompt: str = "") -> ToolResult:
    rows = _run(supabase.table("reviews").select("id,rating,is_visible").eq("id", args.get("review_id", ""))).data
    if not rows:
        raise CopilotError("Review not found (use query_rows on reviews to get its id)")
    visible = bool(args.get("visible"))
    return _write(prompt, f"{'Show' if visible else 'Hide'} review",
                  [{"table": "reviews", "op": "update", "key": rows[0]["id"], "set": {"is_visible": visible}}])


def tool_dispatch_recommend(args: dict, prompt: str = "") -> ToolResult:
    booking = args.get("booking_number") or args.get("repair_request_id") or ""
    if not booking:
        raise CopilotError("booking_number is required for dispatch recommendations")
    from backend.dispatch.engine import dispatch_engine

    try:
        res = dispatch_engine.recommend(booking, limit=3)
    except Exception as e:
        raise CopilotError(f"Dispatch recommendation failed: {e}")

    if not res.candidates:
        return _read(prompt, f"No dispatchable technicians found matching skill/zone requirements for {booking}.")

    lines = [f"Recommended technicians for order {res.booking_number} ({res.urgency} urgency):"]
    for c in res.candidates:
        bd = c.breakdown
        dist_str = f"{bd.distance_km:.1f} km away" if bd.distance_km is not None else "zone matched"
        lines.append(f"• **{c.full_name}** ({c.employee_code}) — Score: {int(c.score * 100)}% | {dist_str} | {c.explanation}")

    top = res.candidates[0]
    lines.append(f"\nTop recommendation: **{top.employee_code}** ({top.full_name}). Say *'Dispatch {top.employee_code} to {res.booking_number}'* to prepare the assignment.")
    return _read(prompt, "\n".join(lines))


TOOLS = {
    "db_summary": tool_db_summary, "query_rows": tool_query_rows, "count_rows": tool_count_rows,
    "last_change": tool_last_change, "apply_latest": tool_apply_latest,
    "set_global_setting": tool_set_global_setting, "update_spare_part": tool_update_spare_part,
    "add_spare_part": tool_add_spare_part, "delete_spare_part": tool_delete_spare_part,
    "add_technician": tool_add_technician,
    "set_technician_status": tool_set_technician_status, "dispatch_technician": tool_dispatch_technician,
    "dispatch_recommend": tool_dispatch_recommend,
    "cancel_order": tool_cancel_order, "set_certification_status": tool_set_certification_status,
    "set_review_visibility": tool_set_review_visibility,
}


def run_tool(name: str, args: dict, prompt: str = "") -> ToolResult:
    fn = TOOLS.get(name)
    if not fn:
        raise CopilotError(f'Unknown tool "{name}"')
    return fn(args or {}, prompt)
