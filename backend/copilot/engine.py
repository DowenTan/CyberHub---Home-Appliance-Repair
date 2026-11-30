"""Copilot engine: read tools, change proposals, apply / undo. All writes go through the
copilot_propose / copilot_apply / copilot_undo SQL functions (atomic, policy-checked, logged)."""
from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import httpx
from postgrest.exceptions import APIError

from core.database import get_db, supabase
from copilot.registry import COLUMN_LABELS, COLUMN_RE, MAX_ROWS, MONEY_COLS, READABLE

logger = logging.getLogger("copilot.engine")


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
    technician_action: Optional[dict] = None
    a2ui: list = field(default_factory=list)        # declarative A2UI cards/actions
    is_write: bool = False                          # True when something was only *proposed*


# ----------------------------------------------------------------------------- database helpers
def _db_message(e: APIError) -> str:
    return (getattr(e, "message", None) or str(e)).strip()


def rpc(name: str, params: Optional[dict] = None):
    t0 = time.perf_counter()
    try:
        res = supabase.rpc(name, params or {}).execute()
        duration_ms = int((time.perf_counter() - t0) * 1000)
        logger.info(f"[copilot.rpc] {name} completed in {duration_ms}ms")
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


def _change_row(change_id: str) -> dict:
    rows = _run(supabase.table("copilot_changes").select("*").eq("id", change_id)).data
    if not rows:
        raise CopilotError("Change not found", 404)
    return rows[0]


def _check_legacy_action(change_id: str):
    if any(op.get("table") == "technician_profiles" for op in _change_row(change_id).get("ops", [])):
        raise CopilotError("Review this technician in the Technicians form to change their account.", 409)


def apply_change(change_id: str) -> dict:
    _check_legacy_action(change_id)
    rpc("copilot_apply", {"p_id": change_id})
    card = get_change(change_id)
    if card["status"] != "applied":
        raise CopilotError("Supabase did not confirm the change.", 502)
    return card


def verify_change(change_id: str) -> dict:
    change = _change_row(change_id)
    if change.get("status") != "applied" or not change.get("ops"):
        return {"verified": False, "detail": "No applied operations to verify."}
    details = []
    for op in change["ops"]:
        table, key, kind = op.get("table"), op.get("key"), op.get("op")
        pk = op.get("pk") or ("sku" if table == "spare_parts_catalog" else "id")
        if table not in READABLE or not key or not COLUMN_RE.fullmatch(pk) or kind not in {"delete", "update", "insert"}:
            return {"verified": False, "detail": "The recorded operation has no verifiable target."}
        fields = op.get("set" if kind == "update" else "values") or {}
        rows = _run(supabase.table(table).select("*").eq(pk, key)).data or []
        if kind == "delete":
            if rows:
                return {"verified": False, "detail": f"{table} {key} is still present."}
            details.append(f"{table} {key} removed")
            continue
        if len(rows) != 1 or not fields:
            return {"verified": False, "detail": f"Could not verify {table} {key}."}
        for field, expected in fields.items():
            if field not in rows[0] or rows[0][field] != expected:
                return {"verified": False, "detail": f"{table} {key} differs in {field}."}
            details.append(f"{field} = {rows[0][field]}")
    return {"verified": True, "detail": ", ".join(details)}


def undo_change(change_id: str, force: bool = False) -> dict:
    _check_legacy_action(change_id)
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
def _pname(t: dict) -> str:
    return t.get("full_name") or t.get("employee_code") or "Unnamed technician"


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
    rows = _run(supabase.table("technician_profiles")
                .select("id,user_id,employee_code,full_name,availability_status,is_dispatchable")
                .eq("employee_code", code).limit(1)).data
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
    s = rpc("copilot_db_summary") or {}
    try:
        rr, parts, inv, pr = (s[key] for key in ("repair_requests", "spare_parts", "invoices", "pricing"))
        live_tech_total = s["technicians"]["total"]
        live_tech_avail = s["technicians"]["by_availability"].get("available", 0)
        if not all(isinstance(group, dict) for group in (rr, parts, inv, pr)):
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise CopilotError("The live database summary is incomplete.", 502)

    pending = sum(rr.get("by_status", {}).get(k, 0) for k in ("pending", "awaiting_assignment"))
    reply = (
        "📊 **Live database status (Supabase)**\n\n"
        f"• **Orders:** {rr['total']} total · {pending} waiting for a technician · "
        f"{rr.get('by_status', {}).get('in_progress', 0)} in progress · {rr.get('by_status', {}).get('completed', 0) + rr.get('by_status', {}).get('closed', 0)} finished\n"
        f"• **Technicians:** {live_tech_total} ({live_tech_avail} available now)\n"
        f"• **Spare parts:** {parts['total']} SKUs across {len(parts.get('by_category', {}))} categories\n"
        f"• **Invoices:** RM {float(inv.get('paid_total', 0)):,.2f} paid · RM {float(inv.get('unpaid_total', 0)):,.2f} outstanding\n"
        f"• **Pricing:** diagnostic RM {float(pr.get('diagnostic_fee', 0)):.2f} · labour RM {float(pr.get('standard_labor_rate', 0)):.2f}/hr · surge x{float(pr.get('emergency_multiplier', 0)):g}\n"
        f"• **Copilot edits applied:** {s.get('copilot_changes_applied', 0)}"
    )
    report = {"title": "CyberHub Database Summary", "stats": [
        {"label": "Available techs", "val": f"{live_tech_avail} / {live_tech_total}"},
        {"label": "Orders waiting", "val": pending},
        {"label": "Catalog SKUs", "val": parts["total"]},
        {"label": "Diagnostic fee", "val": f"RM {float(pr.get('diagnostic_fee', 0)):.2f}"},
    ]}
    return ToolResult(reply=reply, report=report)


def _apply_filters(q, filters: Optional[dict], table: str):
    for col, val in (filters or {}).items():
        if table == "technician_profiles" and col.lower() == "status":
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
    q = _apply_filters(supabase.table(table).select(cfg["select"]), args.get("filters"), table)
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
    q = _apply_filters(supabase.table(table).select("*", count="exact"), args.get("filters"), table)
    res = _run(q.limit(1))
    if res.count is None:
        raise CopilotError("Supabase did not return an exact count.", 502)
    filt = args.get("filters") or {}
    if table == "technician_profiles" and (filt.get("availability_status") == "available" or filt.get("status") == "available"):
        total = _run(supabase.table("technician_profiles").select("*", count="exact").limit(1)).count
        if total is None:
            raise CopilotError("Technician total unavailable.", 502)
        return ToolResult(reply=f"There are **{res.count}** available technicians right now (out of **{total}** total technicians in the roster).")
    if table == "technician_profiles" and not filt:
        avail = _run(supabase.table("technician_profiles").select("*", count="exact").eq("availability_status", "available").limit(1)).count
        if avail is None:
            raise CopilotError("Technician availability count unavailable.", 502)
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


def _write(prompt: str, summary: str, ops: list, extra: str = "") -> ToolResult:
    card = _propose(prompt, summary, ops)
    return ToolResult(reply=f"Review the proposed change and press Approve to save it.{extra}",
                      proposals=[card], is_write=True)


def tool_apply_latest(args: dict, prompt: str = "") -> ToolResult:
    return ToolResult(reply="Press Approve on the specific proposal you want to apply.")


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
    name = str(args.get("name") or "").strip()
    category = str(args.get("category") or "").strip()
    if not name or not category or args.get("supplier_cost") is None:
        raise CopilotError("Please provide the part name, category and supplier cost.")
    try:
        cost, markup = float(args["supplier_cost"]), _markup(args.get("markup_percentage", 40))
    except (TypeError, ValueError):
        raise CopilotError("Cost and markup must be numbers")

    known = _part_categories()
    match = next((c for c in known if c.lower() == category.lower()), None)
    if not match:
        raise CopilotError("Choose an existing category: " + ", ".join(known))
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


def _technician_form(action: str, args: dict) -> ToolResult:
    fields = {}
    for source, dest in (("full_name", "name"), ("email", "email"), ("phone", "phoneNumber"),
                         ("specialty", "specialty"), ("zone", "zone"), ("certifications", "certifications"),
                         ("status", "status")):
        value = str(args.get(source) or "").strip()
        if value:
            fields[dest] = value
    if "status" in fields:
        status = fields["status"].upper().replace(" ", "_").replace("-", "_")
        if status not in {"AVAILABLE", "BUSY", "OFFLINE", "ON_JOB"}:
            raise CopilotError("Choose an available, busy, on-job or offline status.")
        fields["status"] = status
    request = {"action": action, "fields": fields}
    if action != "create":
        tech = find_tech(args.get("employee_code", ""))
        request.update(id=tech["id"], code=tech["employee_code"])
    elif args.get("employee_code"):
        fields["code"] = _clean_code(args["employee_code"]).upper()
    return ToolResult(reply="Review the details in Technicians and confirm the change there.",
                      technician_action=request)


def tool_add_technician(args: dict, prompt: str = "") -> ToolResult:
    return _technician_form("create", args)


def _existing_technician_form(action: str, args: dict, prompt: str) -> ToolResult:
    code = str(args.get("employee_code") or "").strip()
    if not code or not re.search(r"(?<![\w-])" + re.escape(code) + r"(?![\w-])", prompt, re.I):
        return ToolResult(reply="Enter the technician's exact employee code to review the account.")
    return _technician_form(action, args)


def tool_edit_technician(args: dict, prompt: str = "") -> ToolResult:
    return _existing_technician_form("edit", args, prompt)


def tool_delete_technician(args: dict, prompt: str = "") -> ToolResult:
    return _existing_technician_form("delete", args, prompt)


def tool_delete_spare_part(args: dict, prompt: str = "") -> ToolResult:
    part = get_part(args.get("sku", ""))
    return _write(prompt, f"Delete spare part {part['sku']} ({part['name']})",
                  [{"table": "spare_parts_catalog", "op": "delete", "key": part["sku"]}],
                  " You can undo it afterwards.")


def tool_dispatch_technician(args: dict, prompt: str = "") -> ToolResult:
    req = find_request(args.get("booking_number", ""))
    tech = find_tech(args.get("employee_code", ""))
    if req["status"] not in ("pending", "awaiting_assignment", "scheduled", "offered"):
        raise CopilotError(f"{req['booking_number']} cannot be dispatched at its current stage")
    if not tech.get("user_id"):
        raise CopilotError("This technician has no linked account for job offers.")
    if not tech["is_dispatchable"] or tech["availability_status"] in ("offline", "on_leave"):
        raise CopilotError(f"{tech['employee_code']} is {tech['availability_status']} / not dispatchable right now")
    active = _run(supabase.table("job_assignments").select("id,assignment_status,technician_id")
                  .eq("repair_request_id", req["id"]).in_("assignment_status", ["offered", "accepted"])).data or []
    if any(a["technician_id"] == tech["user_id"] for a in active):
        raise CopilotError(f"{tech['employee_code']} already holds an active assignment for {req['booking_number']}")
    ops = []
    prev = None
    for a in active:
        prev = a["technician_id"]
        ops.append({"table": "job_assignments", "op": "update", "key": a["id"], "set": {"assignment_status": "reassigned"},
                    "display": {"rows": []}})
    ops.append({"table": "job_assignments", "op": "insert",
                "values": {"repair_request_id": req["id"], "technician_id": tech["user_id"], "assignment_status": "offered"},
                "display": {"rows": [
                    {"label": "Technician", "from": prev or "Unassigned", "to": f"{tech['employee_code']} ({_pname(tech)})"},
                    {"label": "Offer", "from": "—", "to": "New job offer"}]}})
    if req["status"] != "offered":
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
    rows = _run(supabase.table("certifications").select("id,title,verification_status,technician_id")
                .eq("id", args.get("certification_id", ""))).data
    if not rows:
        raise CopilotError("Certification not found (use query_rows on certifications to get its id)")
    c = rows[0]
    return _write(prompt, f"Mark '{c['title']}' ({c['technician_id']}) as {status}",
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
        return ToolResult(reply=f"No dispatchable technicians found matching skill/zone requirements for {booking}.")

    lines = [f"Recommended technicians for order {res.booking_number} ({res.urgency} urgency):"]
    for c in res.candidates:
        bd = c.breakdown
        dist_str = f"{bd.distance_km:.1f} km away" if bd.distance_km is not None else "distance unavailable"
        lines.append(f"• **{c.full_name}** ({c.employee_code}) — Score: {int(c.score * 100)}% | {dist_str} | {c.explanation}")

    top = res.candidates[0]
    lines.append(f"\nTop recommendation: **{top.employee_code}** ({top.full_name}). Say *'Dispatch {top.employee_code} to {res.booking_number}'* to prepare the assignment.")
    return ToolResult(reply="\n".join(lines))


def tool_send_chat_message(args: dict, prompt: str = "") -> ToolResult:
    recipient = str(args.get("recipient") or "").strip()
    message = str(args.get("message") or "").strip()
    if not recipient or not message:
        raise CopilotError("Specify both a recipient (e.g. T-101 or customer name) and a message.")

    db = get_db()
    clean = re.sub(r"^(?:technician|tech|customer|client|order)\s+", "", recipient, flags=re.I).strip()
    thread_id = None
    target_label = clean

    m_tech = re.match(r"^(?:t(?:ech)?-?)?(\d+)$", clean, re.I)
    if m_tech or clean.upper().startswith("T-"):
        code = f"T-{int(m_tech.group(1)):03d}" if m_tech else clean.upper()
        tech = find_tech(code)
        thread_id = f"tech:{tech['employee_code']}"
        target_label = f"{tech.get('full_name') or code} ({tech['employee_code']})"
    elif clean.upper().startswith("ORD-") or clean.upper().startswith("CH-"):
        req = find_request(clean.upper())
        thread_id = f"order:{req['booking_number']}"
        target_label = req["booking_number"]
    else:
        # Try matching technician by full name first, then customer by name/email
        tech_rows = _select("technician_profiles", "employee_code,full_name", full_name=f"ilike:%{clean}%", limit=1)
        if tech_rows:
            thread_id = f"tech:{tech_rows[0]['employee_code']}"
            target_label = f"{tech_rows[0].get('full_name')} ({tech_rows[0]['employee_code']})"
        else:
            cust_rows = _select("customers", "id,user_id,name,full_name,email", name=f"ilike:%{clean}%", limit=1)
            if not cust_rows:
                cust_rows = _select("customers", "id,user_id,name,full_name,email", email=f"ilike:%{clean}%", limit=1)
            if cust_rows and (cust_rows[0].get("user_id") or cust_rows[0].get("id")):
                uid = str(cust_rows[0].get("user_id") or cust_rows[0]["id"])
                thread_id = f"client:{uid}"
                target_label = cust_rows[0].get("name") or cust_rows[0].get("full_name") or clean

    if not thread_id:
        raise CopilotError(f'Could not find a chat recipient matching "{recipient}".')

    actor_id = args.get("_actor_id")
    row = {
        "thread_id": thread_id,
        "sender_role": "super_admin",
        "sender_name": "Admin Copilot",
        "text": message,
        "message_type": "text",
    }
    if actor_id:
        row["sender_id"] = actor_id
    saved = db.table("chat_messages").insert(row).execute().data
    if not saved:
        raise CopilotError("Message delivery could not be confirmed.", 502)

    try:
        from core.security import log_audit_event
        log_audit_event(
            event_type="copilot.send_message",
            actor_id=actor_id,
            details={
                "target": target_label,
                "details": f"Sent message to {target_label}: {message[:120]}",
                "actor_role": "super_admin",
                "actor_name": "Admin Copilot",
                "source": "copilot",
                "reversible": True,
                "revert_data": {
                    "type": "chatMessageDelete",
                    "messageId": saved[0]["id"],
                    "threadId": thread_id,
                    "text": message,
                    "target": target_label,
                },
            },
        )
    except Exception:
        pass

    return ToolResult(
        reply=f'Message sent to **{target_label}** (`{thread_id}`): "{message}"',
        a2ui=[
            {"type": "badge_row", "items": [{"label": "Delivered", "tone": "green"}, {"label": thread_id, "tone": "blue"}]},
            {"type": "action_buttons", "buttons": [{"label": "Open Chats", "navigate": "/chats"}]},
        ],
    )


TOOLS = {
    "db_summary": tool_db_summary, "query_rows": tool_query_rows, "count_rows": tool_count_rows,
    "last_change": tool_last_change, "apply_latest": tool_apply_latest,
    "set_global_setting": tool_set_global_setting, "update_spare_part": tool_update_spare_part,
    "add_spare_part": tool_add_spare_part, "delete_spare_part": tool_delete_spare_part,
    "add_technician": tool_add_technician,
    "edit_technician": tool_edit_technician, "delete_technician": tool_delete_technician,
    "set_technician_status": tool_edit_technician, "dispatch_technician": tool_dispatch_technician,
    "dispatch_recommend": tool_dispatch_recommend,
    "cancel_order": tool_cancel_order, "set_certification_status": tool_set_certification_status,
    "set_review_visibility": tool_set_review_visibility,
    "send_chat_message": tool_send_chat_message,
}


READ_TOOLS = {"db_summary", "query_rows", "count_rows", "last_change", "dispatch_recommend"}

ROLE_TOOL_ALLOWLIST = {
    "super_admin": {"*"},
    "admin": {
        "db_summary", "query_rows", "count_rows", "last_change", "apply_latest",
        "add_technician", "edit_technician", "delete_technician", "set_technician_status",
        "dispatch_technician", "dispatch_recommend", "cancel_order",
        "set_certification_status", "set_review_visibility", "send_chat_message",
    },
    "branch_admin": {
        "db_summary", "query_rows", "count_rows", "last_change",
        "add_technician", "edit_technician", "delete_technician", "set_technician_status",
        "dispatch_technician", "dispatch_recommend", "cancel_order",
        "set_certification_status", "send_chat_message",
    },
    "hr_manager": {
        "db_summary", "query_rows", "count_rows",
        "add_technician", "edit_technician", "delete_technician", "set_certification_status",
    },
    "executive": set(READ_TOOLS),
    "technician": {"db_summary", "query_rows", "count_rows"},
}


def allowed_tools_for_role(role: Optional[str]) -> List[str]:
    norm = (role or "executive").strip().lower()
    allowed = ROLE_TOOL_ALLOWLIST.get(norm, set())
    if "*" in allowed:
        return sorted(TOOLS.keys())
    return sorted(t for t in TOOLS.keys() if t in allowed)


def run_tool(
    name: str,
    args: dict,
    prompt: str = "",
    *,
    can_write: bool = True,
    actor_id: Optional[str] = None,
    actor_role: Optional[str] = None,
) -> ToolResult:
    if not can_write and name not in READ_TOOLS:
        raise CopilotError("Administrator access is required for this command.", 403)
    if actor_role:
        norm = actor_role.strip().lower()
        allowed = ROLE_TOOL_ALLOWLIST.get(norm, set())
        if "*" not in allowed and name not in allowed:
            raise CopilotError(f"Role '{norm}' is not authorized to run '{name}'.", 403)
    fn = TOOLS.get(name)
    if not fn:
        raise CopilotError(f'Unknown tool "{name}"')
    merged_args = dict(args or {})
    if actor_id:
        merged_args["_actor_id"] = actor_id
    return fn(merged_args, prompt)


def build_plan(
    goal: str,
    steps: List[Dict[str, Any]],
    *,
    actor_id: Optional[str] = None,
    actor_role: Optional[str] = None,
    can_write: bool = True,
) -> Dict[str, Any]:
    """Execute a multi-step Copilot plan, returning individually approvable proposals and an a2ui.v1 timeline."""
    from backend.ai.a2ui import build_a2ui_v1

    ordered_steps = []
    proposals: List[Dict[str, Any]] = []
    timeline_items: List[Dict[str, Any]] = []
    for idx, step in enumerate(steps or [], start=1):
        tool_name = str(step.get("tool") or "").strip()
        tool_args = dict(step.get("args") or {})
        label = str(step.get("label") or tool_name or f"Step {idx}")
        res = run_tool(tool_name, tool_args, label, can_write=can_write, actor_id=actor_id, actor_role=actor_role)
        step_props = list(res.proposals or [])
        proposals.extend(step_props)
        timeline_items.append({
            "title": f"Step {idx}: {label}",
            "detail": res.reply,
        })
        ordered_steps.append({
            "step": idx,
            "tool": tool_name,
            "label": label,
            "reply": res.reply,
            "proposal_ids": [p.get("id") for p in step_props if p.get("id")],
        })

    components: List[Dict[str, Any]] = [
        {"type": "text", "text": f"Plan: {goal} ({len(ordered_steps)} steps)"},
        {"type": "timeline", "items": timeline_items},
    ]
    for p in proposals:
        if p.get("id"):
            components.append({
                "type": "confirm_card",
                "title": p.get("summary") or "Pending step approval",
                "text": f"Proposal {p['id']} ({p.get('status', 'pending')})",
                "action": {
                    "intent": "approve_change",
                    "label": "Approve Step",
                    "payload": {"changeId": p["id"]},
                },
            })

    return {
        "goal": goal,
        "steps": ordered_steps,
        "proposals": proposals,
        "ui": build_a2ui_v1(components, surface_id="copilot-plan"),
    }
