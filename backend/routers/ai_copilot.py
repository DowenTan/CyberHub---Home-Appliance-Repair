"""AI Copilot API.

  POST /chat                        ask / command (read, or *propose* a change)
  GET  /changes                     history of proposed / applied / undone changes
  POST /changes/{id}/apply          approve a proposal  (atomic, conflict-checked)
  POST /changes/{id}/undo           revert an applied change ({"force": true} to override newer edits)
  POST /changes/{id}/reject         discard a proposal
  GET  /status                      model + database readiness
"""
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from copilot import engine, intents, llm
from copilot.engine import CopilotError, ToolResult
from copilot.memory import append_memory, clear_memory, load_memory
from backend.ai.a2ui import from_legacy_a2ui
from backend.core.ai_logging import log_ai_interaction
from core.database import supabase
from core.security import AuthenticatedUser, current_user, log_audit_event, require_mfa_write, require_role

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
    context: Optional[Dict[str, Any]] = None


class UndoRequest(BaseModel):
    force: bool = False


def _http(e: CopilotError) -> HTTPException:
    return HTTPException(status_code=e.status_code, detail={"message": e.message, **e.payload})


def _build_a2ui(res: ToolResult) -> list:
    blocks = list(res.a2ui or [])
    if not blocks and res.report and res.report.get("stats"):
        blocks.append({
            "type": "metric_grid",
            "title": res.report.get("title") or "Live Metrics",
            "items": [
                {"label": s.get("label", ""), "value": str(s.get("val", "")), "tone": "orange" if i % 2 == 0 else "cyan"}
                for i, s in enumerate(res.report["stats"])
            ],
        })
    if not any(b.get("type") == "action_buttons" for b in blocks):
        buttons = [{"label": "Check DB", "command": "Check DB"}, {"label": "Pending Orders", "command": "Show pending orders"}]
        if res.proposals:
            buttons.append({"label": "Undo", "command": "Undo"})
        blocks.append({"type": "action_buttons", "buttons": buttons})
    return blocks


def _payload(res: ToolResult, model_used: bool, citations: Optional[List[Dict[str, Any]]] = None) -> dict:
    legacy_a2ui = _build_a2ui(res)
    return {
        "reply": res.reply,
        "proposals": res.proposals,
        "table": res.table,
        "db_report": res.report,
        "technician_action": res.technician_action,
        "a2ui": legacy_a2ui,
        "ui": from_legacy_a2ui(legacy_a2ui, surface_id="copilot"),
        "citations": citations or [],
        "ui_triggers": [],
        "model": model_used,
    }


def _effective_role(user: AuthenticatedUser) -> str:
    if getattr(user, "is_super_admin", False):
        return "super_admin"
    roles = getattr(user, "roles", None) or []
    return roles[0] if roles else "admin"


class PlanStepRequest(BaseModel):
    tool: str
    args: Dict[str, Any] = {}
    label: Optional[str] = None


class CopilotPlanRequest(BaseModel):
    goal: str
    steps: List[PlanStepRequest]


@router.post("/chat")
def process_admin_command(req: ChatRequest, user: AuthenticatedUser = Depends(current_user)):
    last = next((m.get("content", "").strip() for m in reversed(req.messages) if m.get("role") == "user"), "")
    if not last:
        return {"reply": HELP, "proposals": [], "table": None, "db_report": None, "ui_triggers": [], "model": False}
    # Expand admin prompt shortcuts (T = technicians, SO = smart orders, SA = service analytics, D = diagnostics, P = parts)
    expanded = intents.expand_shortcuts(last)
    ctx = req.context or {}
    ctx_thread = str(ctx.get("thread_id") or "").strip()
    ctx_name = str(ctx.get("participant_name") or "").strip()
    try:
        call = intents.parse(expanded)
        if not call and ctx_thread.startswith("tech:"):
            tech_code = ctx_thread.split(":", 1)[1].strip().upper()
            if tech_code and tech_code.lower() not in expanded.lower():
                call = intents.parse(f"{expanded} {tech_code}")
                if not call:
                    call = intents.parse(f"set {tech_code} {expanded}")
        if not call and ctx_thread.startswith("client:") and ctx_name and ctx_name.lower() not in expanded.lower():
            call = intents.parse(f"{expanded} {ctx_name}")
        can_write = user.has_role("super_admin", "admin")
        actor_role = _effective_role(user)
        append_memory(user.id, "user", expanded)
        if call:
            res = engine.run_tool(*call, expanded, can_write=can_write, actor_id=user.id, actor_role=actor_role)
            append_memory(user.id, "assistant", res.reply)
            log_ai_interaction(
                user_id=user.id,
                user_role=actor_role,
                feature="copilot",
                tools=[call[0]],
                raw_input=expanded,
                outcome="ok",
            )
            return _payload(res, False)
        llm_prompt = f"[Active chat: {ctx_name or ctx_thread}] {expanded}" if ctx_thread else expanded
        mem_history = [{"role": m["role"], "content": m["message"]} for m in load_memory(user.id, limit=8)]
        res = llm.chat_with_model(mem_history or req.messages, llm_prompt, can_write=can_write)
        if res is not None:
            append_memory(user.id, "assistant", res.reply)
            log_ai_interaction(user_id=user.id, user_role=actor_role, feature="copilot", raw_input=expanded, outcome="ok")
            return _payload(res, True)
        return {"reply": "I didn't recognise that command and the AI model is offline (start Ollama to enable free-form requests).\n\n" + HELP,
                "proposals": [], "table": None, "db_report": None, "ui": from_legacy_a2ui([], surface_id="copilot"), "citations": [], "ui_triggers": [], "model": False}
    except CopilotError as e:
        if e.status_code >= 500:
            return {
                "reply": f"⚠️ Copilot could not complete that request: {e.message}",
                "proposals": [], "table": None, "db_report": None,
                "a2ui": [{"type": "action_buttons", "buttons": [{"label": "Check DB", "command": "Check DB"}, {"label": "Retry", "command": last}]}],
                "ui_triggers": [], "model": False,
            }
        return {"reply": f"⚠️ {e.message}", "proposals": [], "table": None, "db_report": None, "a2ui": [], "ui_triggers": [], "model": False}
    except Exception as exc:
        import logging
        logging.getLogger("cyberhub.copilot").exception("Unhandled copilot error: %s", exc)
        return {
            "reply": f"⚠️ Copilot hit a temporary error ({type(exc).__name__}). Try a direct command like `Check DB` or `Show pending orders`.",
            "proposals": [], "table": None, "db_report": None,
            "a2ui": [{"type": "action_buttons", "buttons": [{"label": "Check DB", "command": "Check DB"}, {"label": "Pending Orders", "command": "Show pending orders"}]}],
            "ui_triggers": [], "model": False,
        }


@router.post("/plan")
def create_copilot_plan(req: CopilotPlanRequest, user: AuthenticatedUser = Depends(current_user)):
    """Create a multi-step Copilot PLAN with individually approvable & reversible steps."""
    actor_role = _effective_role(user)
    can_write = user.has_role("super_admin", "admin")
    try:
        plan = engine.build_plan(
            req.goal,
            [s.model_dump() for s in req.steps],
            actor_id=user.id,
            actor_role=actor_role,
            can_write=can_write,
        )
        log_ai_interaction(
            user_id=user.id,
            user_role=actor_role,
            feature="copilot_plan",
            tools=[s.tool for s in req.steps],
            raw_input=req.goal,
            outcome="ok",
        )
        return plan
    except CopilotError as e:
        raise _http(e)


@router.delete("/memory")
def delete_copilot_memory(user: AuthenticatedUser = Depends(current_user)):
    """Delete the signed-in user's 30-day Copilot conversation memory."""
    deleted = clear_memory(user.id)
    return {"deleted": deleted}


@router.get("/changes")
def changes(limit: int = 30):
    try:
        return engine.list_changes(limit)
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/apply", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def apply_change(change_id: str, user: AuthenticatedUser = Depends(current_user)):
    try:
        card = engine.apply_change(change_id)
        log_audit_event(
            event_type=f"copilot.{str(card.get('actionType') or 'update').lower()}",
            actor_id=user.id,
            details={
                "target": card.get("targetEntity") or card.get("summary") or change_id,
                "details": card.get("summary") or "Applied copilot change",
                "actor_role": user.roles[0] if user.roles else "super_admin",
                "actor_name": user.email or "Copilot",
                "source": "copilot",
                "copilot_change_id": change_id,
                "reversible": True,
                "revert_data": {"type": "copilotChange", "changeId": change_id},
            },
        )
        return card
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/undo", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
def undo_change(change_id: str, body: Optional[UndoRequest] = None, user: AuthenticatedUser = Depends(current_user)):
    try:
        card = engine.undo_change(change_id, bool(body and body.force))
        log_audit_event(
            event_type="copilot.undo",
            actor_id=user.id,
            details={
                "target": card.get("targetEntity") or card.get("summary") or change_id,
                "details": f"Undid copilot change: {card.get('summary') or change_id}",
                "actor_role": user.roles[0] if user.roles else "super_admin",
                "actor_name": user.email or "Copilot",
                "source": "copilot",
                "copilot_change_id": change_id,
                "reverted_change_id": change_id,
                "reversible": False,
            },
        )
        return card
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
    """Check the live read paths without altering pricing or operational records."""
    import time
    steps = []
    started = time.perf_counter()
    checks = (
        ("database summary", lambda: engine.tool_db_summary({}).report["title"]),
        ("proposal history", lambda: f"{len(engine.list_changes(limit=1))} recent change(s) read"),
        ("editable tables", _inspect_policy),
    )
    for name, check in checks:
        t0 = time.perf_counter()
        try:
            detail, ok = check(), True
        except Exception as exc:
            detail, ok = str(exc), False
        steps.append({"name": name, "ok": ok, "detail": detail, "ms": int((time.perf_counter() - t0) * 1000)})
    return {"ok": all(step["ok"] for step in steps), "steps": steps,
            "duration_ms": int((time.perf_counter() - started) * 1000)}


def _inspect_policy():
    rows = engine._run(supabase.table("copilot_policy").select("table_name")).data
    if not rows:
        raise ValueError("No editable table policies found")
    return f"{len(rows)} editable table policies read"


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
