"""AI Copilot API.

  POST /chat                        ask / command (read, or *propose* a change)
  GET  /changes                     history of proposed / applied / undone changes
  POST /changes/{id}/apply          approve a proposal  (atomic, conflict-checked)
  POST /changes/{id}/undo           revert an applied change ({"force": true} to override newer edits)
  POST /changes/{id}/reject         discard a proposal
  GET  /status                      model + database readiness
"""
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from copilot import engine, intents, llm
from copilot.engine import CopilotError, ToolResult
from core.database import supabase
from core.security import AuthenticatedUser, current_user, require_mfa_write, require_role

router = APIRouter(
    prefix="/api/admin/copilot",
    tags=["AI Copilot"],
    dependencies=[Depends(require_role("super_admin", "admin", "executive"))],
)

HELP = (
    "I can read and edit the database. Changes are always previewed first and can be undone. Try:\n"
    "• \"Check DB\"  • \"Show pending orders\"  • \"Check PRT-045\"\n"
    "• \"Set diagnostic fee to RM 65\"  • \"Update PRT-045 markup to 55%\"\n"
    "• \"Dispatch T-101 to ORD-105\"  • \"Set T-101 offline\"  • \"Cancel order ORD-105\"  • \"Undo\""
)


class ChatRequest(BaseModel):
    messages: List[Dict[str, str]]
    current_page: str = ""


class UndoRequest(BaseModel):
    force: bool = False


def _http(e: CopilotError) -> HTTPException:
    return HTTPException(status_code=e.status_code, detail={"message": e.message, **e.payload})


def _payload(res: ToolResult, model_used: bool) -> dict:
    return {"reply": res.reply, "proposals": res.proposals, "table": res.table, "db_report": res.report,
            "ui_triggers": [], "model": model_used}


@router.post("/chat")
def process_admin_command(req: ChatRequest, user: AuthenticatedUser = Depends(current_user)):
    last = next((m.get("content", "").strip() for m in reversed(req.messages) if m.get("role") == "user"), "")
    if not last:
        return {"reply": HELP, "proposals": [], "table": None, "db_report": None, "ui_triggers": [], "model": False}
    # Expand admin prompt shortcuts (T = technicians, SO = smart orders, SA = service analytics, D = diagnostics, P = parts)
    expanded = intents.expand_shortcuts(last)
    try:
        call = intents.parse(expanded)
        if call:
            tool_name, tool_args = call[0], call[1]
            # Role check: only super_admin or admin can trigger proposal tools
            if tool_name == "propose" and not user.has_role("super_admin", "admin"):
                return {
                    "reply": "⚠️ Permission denied: Modifying settings or proposing database changes requires Administrator or Super Admin privileges.",
                    "proposals": [],
                    "table": None,
                    "db_report": None,
                    "ui_triggers": [],
                    "model": False,
                }
            return _payload(engine.run_tool(tool_name, tool_args, expanded), False)
        res = llm.chat_with_model(req.messages, expanded)
        if res is not None:
            # If model generated proposals but user is not admin, strip them
            if res.proposals and not user.has_role("super_admin", "admin"):
                res.proposals = []
                res.reply = (res.reply or "") + "\n\n*(Note: Proposed database modifications were omitted because your role is read-only)*"
            return _payload(res, True)
        return {"reply": "I didn't recognise that command and the AI model is offline (start Ollama to enable free-form requests).\n\n" + HELP,
                "proposals": [], "table": None, "db_report": None, "ui_triggers": [], "model": False}
    except CopilotError as e:
        if e.status_code >= 500:
            raise _http(e)
        return {"reply": f"⚠️ {e.message}", "proposals": [], "table": None, "db_report": None, "ui_triggers": [], "model": False}


@router.get("/changes")
def changes(limit: int = 30):
    try:
        return engine.list_changes(limit)
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/apply", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def apply_change(change_id: str):
    try:
        return engine.apply_change(change_id)
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/undo", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def undo_change(change_id: str, body: Optional[UndoRequest] = None):
    try:
        return engine.undo_change(change_id, bool(body and body.force))
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/reject", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def reject_change(change_id: str):
    try:
        return engine.reject_change(change_id)
    except CopilotError as e:
        raise _http(e)


@router.get("/changes/{change_id}/verify")
def verify_change(change_id: str):
    try:
        return engine.verify_change(change_id)
    except Exception as e:
        return {"verified": False, "detail": str(e)}


@router.post("/selftest", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def run_selftest():
    """Runs end-to-end Copilot pipeline self-test and reports step-by-step diagnostic results."""
    import time
    steps = []
    t_start = time.perf_counter()

    # Step a: read lowest SKU from spare_parts_catalog
    t0 = time.perf_counter()
    sku = None
    initial_markup = 40.0
    try:
        parts_res = engine._run(supabase.table("spare_parts_catalog").select("sku,markup_percentage").order("sku").limit(1))
        parts = parts_res.data or []
        if not parts:
            raise ValueError("spare_parts_catalog has no rows")
        sku = parts[0]["sku"]
        initial_markup = float(parts[0]["markup_percentage"])
        steps.append({"name": "read", "ok": True, "detail": f"Read lowest SKU '{sku}' with markup {initial_markup}%", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "read", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step b: sql installed: call copilot_db_summary()
    t0 = time.perf_counter()
    try:
        summary = engine.rpc("copilot_db_summary") or {}
        active_parts = summary.get("total_active_parts", 0)
        steps.append({"name": "sql installed", "ok": True, "detail": f"copilot_db_summary() returned {active_parts} active parts", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "sql installed", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step c: policy rows exist
    t0 = time.perf_counter()
    try:
        policy_res = engine._run(supabase.table("copilot_policy").select("table_name")).data or []
        if not policy_res:
            raise ValueError("No rows found in public.copilot_policy")
        tables = [p["table_name"] for p in policy_res]
        steps.append({"name": "policy rows exist", "ok": True, "detail": f"Found {len(tables)} policy rules ({', '.join(tables[:4])})", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "policy rows exist", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step d: propose: change markup_percentage of the lowest SKU by +1
    t0 = time.perf_counter()
    target_markup = round(initial_markup + 1.0, 2)
    change_id = None
    try:
        prop = engine._propose(
            prompt=f"[SELFTEST] increment {sku} markup to {target_markup}%",
            summary=f"Selftest increment markup of {sku} to {target_markup}%",
            ops=[{"table": "spare_parts_catalog", "op": "update", "key": sku, "set": {"markup_percentage": target_markup}}]
        )
        change_id = prop["id"]
        steps.append({"name": "propose", "ok": True, "detail": f"Created proposal {change_id} for {sku} markup -> {target_markup}%", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "propose", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step e: apply
    t0 = time.perf_counter()
    try:
        applied_card = engine.apply_change(change_id)
        if applied_card.get("status") != "applied":
            raise ValueError(f"Status is '{applied_card.get('status')}', expected 'applied'")
        steps.append({"name": "apply", "ok": True, "detail": f"copilot_apply succeeded on {change_id}", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "apply", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step f: VERIFY by re-reading the row in a separate query
    t0 = time.perf_counter()
    try:
        verify_res = engine._run(supabase.table("spare_parts_catalog").select("markup_percentage").eq("sku", sku)).data or []
        if not verify_res:
            raise ValueError(f"SKU {sku} not found during verification")
        actual_markup = float(verify_res[0]["markup_percentage"])
        if abs(actual_markup - target_markup) > 0.01:
            raise ValueError(f"Database row not changed! Expected {target_markup}%, database has {actual_markup}%")
        steps.append({"name": "verify applied", "ok": True, "detail": f"Re-read confirmed {sku} markup is {actual_markup}% in database", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "verify applied", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step g: undo
    t0 = time.perf_counter()
    try:
        undo_res = engine.undo_change(change_id, force=True)
        if undo_res.get("status") != "undone":
            raise ValueError(f"Undo status is '{undo_res.get('status')}', expected 'undone'")
        steps.append({"name": "undo", "ok": True, "detail": f"copilot_undo succeeded on {change_id}", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "undo", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step h: verify restored
    t0 = time.perf_counter()
    try:
        restored_res = engine._run(supabase.table("spare_parts_catalog").select("markup_percentage").eq("sku", sku)).data or []
        if not restored_res:
            raise ValueError(f"SKU {sku} not found during restore verification")
        restored_markup = float(restored_res[0]["markup_percentage"])
        if abs(restored_markup - initial_markup) > 0.01:
            raise ValueError(f"Database row not restored! Expected {initial_markup}%, database has {restored_markup}%")
        steps.append({"name": "verify restored", "ok": True, "detail": f"Re-read confirmed {sku} markup restored to {restored_markup}%", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "verify restored", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    # Step i: final status of change row
    t0 = time.perf_counter()
    try:
        final_change = engine.get_change(change_id)
        if final_change.get("status") != "undone":
            raise ValueError(f"copilot_changes row status is '{final_change.get('status')}', expected 'undone'")
        steps.append({"name": "final status", "ok": True, "detail": f"Change row {change_id} finalized with status '{final_change['status']}'", "ms": int((time.perf_counter() - t0) * 1000)})
    except Exception as e:
        steps.append({"name": "final status", "ok": False, "detail": str(e), "ms": int((time.perf_counter() - t0) * 1000)})
        return {"ok": False, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}

    return {"ok": True, "steps": steps, "duration_ms": int((time.perf_counter() - t_start) * 1000)}


@router.post("/execute-crud")
def removed_execute_crud():
    """The old open CRUD endpoint (any table, any column, no checks) was removed on purpose."""
    raise HTTPException(
        status_code=410,
        detail="execute-crud was removed. Copilot edits now use /changes (preview -> approve -> undo), "
               "limited to the tables and columns in copilot_policy.",
    )


@router.get("/status")
def status():
    sql_ok = True
    try:
        supabase.table("copilot_changes").select("id").limit(1).execute()
    except Exception:
        sql_ok = False
    return {"model": llm.OLLAMA_MODEL, "model_online": llm.get_llm() is not None, "sql_installed": sql_ok}
