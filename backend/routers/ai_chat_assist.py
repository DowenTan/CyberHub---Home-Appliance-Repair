"""Chat Assist & Preference Router (F4)."""

from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from backend.ai.chat_assist import (
    analyze_thread_for_assist,
    get_assist_preference,
    record_suggestion_feedback,
    set_assist_preference,
)
from backend.core.security import AuthenticatedUser, current_user, require_role

router = APIRouter(prefix="/api/ai", tags=["AI Chat Assist"])


class ChatAssistRequest(BaseModel):
    thread_id: str
    since_message_id: Optional[str] = None
    messages: Optional[List[Dict[str, Any]]] = None
    limit: int = Field(default=10, ge=1, le=25)


class ChatAssistFeedbackRequest(BaseModel):
    feedback: Literal["accepted", "dismissed", "not_useful"]


class AssistPreferenceRequest(BaseModel):
    enabled: bool


@router.post("/chat-assist")
def chat_assist(
    req: ChatAssistRequest,
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin", "branch_admin", "executive", "hr_manager")),
):
    role = "super_admin" if getattr(user, "is_super_admin", False) else (user.roles[0] if user.roles else "admin")
    return analyze_thread_for_assist(
        thread_id=req.thread_id,
        since_message_id=req.since_message_id,
        messages=req.messages,
        user_id=user.id,
        user_role=role,
        limit=req.limit,
    )


@router.post("/chat-assist/{suggestion_id}/feedback")
def chat_assist_feedback(
    suggestion_id: str,
    req: ChatAssistFeedbackRequest,
    user: AuthenticatedUser = Depends(current_user),
):
    return record_suggestion_feedback(suggestion_id, req.feedback, user.id)


@router.get("/assist-preference")
def read_assist_preference(user: AuthenticatedUser = Depends(current_user)):
    return {"enabled": get_assist_preference(user.id)}


@router.put("/assist-preference")
def update_assist_preference(req: AssistPreferenceRequest, user: AuthenticatedUser = Depends(current_user)):
    return {"enabled": set_assist_preference(user.id, req.enabled)}
