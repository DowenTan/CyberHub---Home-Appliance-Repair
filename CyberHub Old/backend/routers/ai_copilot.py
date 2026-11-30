"""AI Copilot API.

  POST /chat                        ask / command (read, or *propose* a change)
  GET  /changes                     history of proposed / applied / undone changes
  POST /changes/{id}/apply          approve a proposal  (atomic, conflict-checked)
  POST /changes/{id}/undo           revert an applied change ({"force": true} to override newer edits)
  POST /changes/{id}/reject         discard a proposal
  GET  /status                      model + database readiness
"""
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from copilot import engine, intents, llm
from copilot.engine import CopilotError, ToolResult
from core.database import supabase

router = APIRouter(prefix="/api/admin/copilot", tags=["AI Copilot"])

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
def process_admin_command(req: ChatRequest):
    last = next((m.get("content", "").strip() for m in reversed(req.messages) if m.get("role") == "user"), "")
    if not last:
        return {"reply": HELP, "proposals": [], "table": None, "db_report": None, "ui_triggers": [], "model": False}
    # Expand admin prompt shortcuts (T = technicians, SO = smart orders, SA = service analytics, D = diagnostics, P = parts)
    expanded = intents.expand_shortcuts(last)
    try:
        call = intents.parse(expanded)
        if call:
            return _payload(engine.run_tool(call[0], call[1], expanded), False)
        res = llm.chat_with_model(req.messages, expanded)
        if res is not None:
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


@router.post("/changes/{change_id}/apply")
def apply_change(change_id: str):
    try:
        return engine.apply_change(change_id)
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/undo")
def undo_change(change_id: str, body: Optional[UndoRequest] = None):
    try:
        return engine.undo_change(change_id, bool(body and body.force))
    except CopilotError as e:
        raise _http(e)


@router.post("/changes/{change_id}/reject")
def reject_change(change_id: str):
    try:
        return engine.reject_change(change_id)
    except CopilotError as e:
        raise _http(e)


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
