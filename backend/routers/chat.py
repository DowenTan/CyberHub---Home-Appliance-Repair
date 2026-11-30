"""Shared support conversations for the mobile app and dashboard."""

import os
import re
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query, status
from pydantic import BaseModel, Field

from copilot.llm import get_llm
from core.database import supabase
from core.mobile_workflow import active_mobile_user
from core.security import AuthenticatedUser, current_user

router = APIRouter(prefix="/api/chat", tags=["Chat & Live Messaging"])


class ChatMessageCreate(BaseModel):
    thread_id: str = Field(min_length=1, max_length=200)
    repair_request_id: Optional[UUID] = None
    sender_name: str = Field(min_length=1, max_length=200)
    text: str = Field(default="", max_length=8000)
    message_type: Literal["text", "photo", "document", "gif", "quotation", "estimate", "call_event"] = "text"
    attachment_url: Optional[str] = None
    ciphertext: Optional[str] = None


class ChatReadRequest(BaseModel):
    thread_id: str = Field(min_length=1, max_length=200)


class ChatMessageUpdate(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class AITriageRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    appliance_type: Optional[str] = Field(default=None, max_length=120)


def _technician_code(column: str, value: str) -> str:
    try:
        rows = (supabase.table("technician_profiles").select("employee_code")
                .eq(column, value).limit(1).execute().data)
    except Exception as exc:
        raise HTTPException(503, "Could not load the linked technician profile.") from exc
    if not rows or not rows[0].get("employee_code"):
        raise HTTPException(404, "No technician profile is linked to this account.")
    return rows[0]["employee_code"].strip().upper()


def _is_chat_admin(user: AuthenticatedUser) -> bool:
    return bool(user.is_super_admin or any(r in ("admin", "branch_admin") for r in (user.roles or [])))


def _thread_for(raw: str, user: AuthenticatedUser) -> str:
    kind, separator, identifier = raw.strip().partition(":")
    identifier = identifier.strip()
    is_admin_actor = _is_chat_admin(user)
    if kind == "archived-tech" and identifier and is_admin_actor:
        return raw.strip()
    if not separator or not identifier or kind not in {"client", "tech", "order"}:
        raise HTTPException(422, "Invalid conversation identifier.")
    if kind == "client":
        if not is_admin_actor and identifier != user.id:
            raise HTTPException(403, "This conversation belongs to another account.")
        try:
            return f"client:{UUID(identifier)}"
        except ValueError as exc:
            raise HTTPException(422, "Invalid client identifier.") from exc
    if kind == "tech":
        if not is_admin_actor:
            code = _technician_code("user_id", user.id)
            if identifier != user.id and identifier.upper() != code:
                raise HTTPException(403, "This conversation belongs to another technician.")
        else:
            try:
                uid = UUID(identifier)
            except ValueError:
                code = _technician_code("id", identifier) if identifier.isdigit() else identifier.upper()
            else:
                code = _technician_code("user_id", str(uid))
        return f"tech:{code}"
    if not is_admin_actor:
        raise HTTPException(403, "Order conversations are accessible through the support dashboard.")
    return f"order:{identifier}"


@router.get("/messages")
def get_thread_messages(thread_id: str = Query(..., max_length=200), user: AuthenticatedUser = Depends(current_user)):
    canonical = _thread_for(thread_id, user)
    try:
        # Mark incoming unread messages as read when the participant views the thread.
        try:
            supabase.table("chat_messages").update({"is_read": True}).eq("thread_id", canonical).neq("sender_id", user.id).eq("is_read", False).execute()
        except Exception:
            pass
        newest = (supabase.table("chat_messages").select("*").eq("thread_id", canonical)
                  .order("created_at", desc=True).order("id", desc=True).limit(150).execute().data)
    except Exception as exc:
        raise HTTPException(503, "Could not load conversation history.") from exc
    messages = list(reversed(newest))
    return {"thread_id": canonical, "messages": messages, "count": len(messages)}


@router.post("/read")
def mark_thread_read(payload: ChatReadRequest, user: AuthenticatedUser = Depends(current_user)):
    canonical = _thread_for(payload.thread_id, user)
    try:
        supabase.table("chat_messages").update({"is_read": True}).eq("thread_id", canonical).neq("sender_id", user.id).eq("is_read", False).execute()
    except Exception as exc:
        raise HTTPException(503, "Could not update read status.") from exc
    return {"status": "read", "thread_id": canonical, "read_at": datetime.now(timezone.utc).isoformat()}


_CURATED_GIFS = [
    {"id": "hello", "title": "Hello", "category": "Greetings", "tags": "hi wave greet", "url": "https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif"},
    {"id": "thank-you", "title": "Thank You", "category": "Greetings", "tags": "thanks appreciate grateful", "url": "https://media.giphy.com/media/3oz8xIsloV7zOmt81G/giphy.gif"},
    {"id": "on-my-way", "title": "On My Way", "category": "Status & ETA", "tags": "driving car eta coming", "url": "https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif"},
    {"id": "thinking", "title": "Checking", "category": "Status & ETA", "tags": "check inspect wait hmm", "url": "https://media.giphy.com/media/a5viI92PAF89q/giphy.gif"},
    {"id": "fixing", "title": "Fixing It", "category": "Work & Repair", "tags": "repair tool work wrench", "url": "https://media.giphy.com/media/3oKIPnAiaMCws8nOsE/giphy.gif"},
    {"id": "celebrate", "title": "Job Done", "category": "Work & Repair", "tags": "done complete party yay", "url": "https://media.giphy.com/media/26u4cqiYI30juCOGY/giphy.gif"},
    {"id": "thumbs-up", "title": "Thumbs Up", "category": "Reactions", "tags": "ok yes good job approve", "url": "https://media.giphy.com/media/111ebonMs90YLu/giphy.gif"},
    {"id": "perfect", "title": "Perfect", "category": "Reactions", "tags": "great awesome nice", "url": "https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif"},
]


@router.get("/giphy")
def search_giphy(
    q: str = Query("", max_length=100),
    category: str = Query("", max_length=50),
    user: AuthenticatedUser = Depends(current_user),
):
    api_key = os.getenv("GIPHY_API_KEY", "").strip()
    query = q.strip()
    cat = category.strip()
    if api_key and not cat:
        try:
            import httpx
            endpoint = "https://api.giphy.com/v1/gifs/search" if query else "https://api.giphy.com/v1/gifs/trending"
            params = {"api_key": api_key, "limit": 12, "rating": "g"}
            if query:
                params["q"] = query
            resp = httpx.get(endpoint, params=params, timeout=5.0)
            if resp.status_code == 200:
                items = [
                    {
                        "id": g.get("id"),
                        "title": g.get("title") or "GIF",
                        "category": "Giphy",
                        "url": ((g.get("images") or {}).get("fixed_height") or {}).get("url")
                        or ((g.get("images") or {}).get("original") or {}).get("url"),
                    }
                    for g in (resp.json().get("data") or [])
                ]
                items = [i for i in items if i.get("url")]
                if items:
                    return {"gifs": items}
        except Exception:
            pass
    pool = _CURATED_GIFS
    if cat and cat.lower() != "all":
        pool = [g for g in pool if g["category"].lower() == cat.lower()]
    if not query:
        return {"gifs": pool}
    ql = query.lower()
    matched = [g for g in pool if ql in g["title"].lower() or ql in g["tags"].lower() or ql in g["category"].lower()]
    return {"gifs": matched or pool[:4]}


@router.post("/upload", status_code=status.HTTP_201_CREATED)
def upload_chat_attachment(
    file_bytes: bytes = Body(...),
    x_thread_id: Optional[str] = Header(None, alias="X-Thread-Id"),
    thread_id: Optional[str] = Query(None),
    x_filename: Optional[str] = Header(None, alias="X-Filename"),
    filename: Optional[str] = Query(None),
    content_type: Optional[str] = Header("application/octet-stream", alias="Content-Type"),
    user: AuthenticatedUser = Depends(current_user),
):
    raw_thread = (x_thread_id or thread_id or "").strip()
    if not raw_thread:
        raise HTTPException(422, "Conversation thread_id is required for uploads.")
    canonical = _thread_for(raw_thread, user)
    if not file_bytes:
        raise HTTPException(400, "Cannot upload an empty file.")
    if len(file_bytes) > 10 * 1024 * 1024:
        raise HTTPException(413, "Attachment exceeds 10 MB limit.")
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", (x_filename or filename or "attachment.bin").strip())[:120] or "attachment.bin"
    safe_thread = re.sub(r"[^A-Za-z0-9._-]+", "_", canonical)
    storage_path = f"chat-attachments/{safe_thread}/{uuid.uuid4().hex[:12]}_{safe_name}"
    mime = (content_type or "application/octet-stream").split(";")[0].strip().lower()
    kind = "photo" if mime.startswith("image/") else "document"
    try:
        bucket = supabase.storage.from_("chat-attachments")
        bucket.upload(storage_path, file_bytes, {"content-type": mime})
        signed = bucket.create_signed_url(storage_path, 31536000)
        url = signed.get("signedURL") or signed.get("signedUrl") or (signed.get("data") or {}).get("signedUrl")
        if not url:
            raise ValueError("Missing signed URL")
    except Exception as exc:
        raise HTTPException(503, f"Could not upload chat attachment: {exc}") from exc
    return {"url": url, "name": safe_name, "type": kind, "size": len(file_bytes), "content_type": mime}


@router.post("/messages", status_code=status.HTTP_201_CREATED)
def send_chat_message(payload: ChatMessageCreate, user: AuthenticatedUser = Depends(current_user)):
    canonical = _thread_for(payload.thread_id, user)
    if canonical.startswith("archived-tech:"):
        raise HTTPException(409, "This technician conversation is archived.")
    role = "super_admin" if user.is_super_admin else "technician" if canonical.startswith("tech:") else "customer"
    text = (payload.text or "").strip()
    if not text and not payload.attachment_url:
        raise HTTPException(422, "Enter a message before sending.")
    # chat_messages_message_type_check allows: text, photo, quotation, estimate, call_event
    db_message_type = "photo" if payload.message_type in ("photo", "gif") else ("text" if payload.message_type == "document" else payload.message_type)
    row = {
        "thread_id": canonical, "sender_id": user.id, "sender_role": role,
        "sender_name": payload.sender_name.strip() or role, "text": text, "message_type": db_message_type,
        "attachment_url": payload.attachment_url, "ciphertext": payload.ciphertext,
    }
    if payload.repair_request_id:
        row["repair_request_id"] = str(payload.repair_request_id)
    try:
        saved = supabase.table("chat_messages").insert(row).execute().data
    except Exception as exc:
        raise HTTPException(503, "Could not save the message.") from exc
    if not saved:
        raise HTTPException(503, "Message delivery could not be confirmed.")
    return {"status": "sent", "message": saved[0]}


@router.patch("/messages/{message_id}")
def edit_chat_message(message_id: str, payload: ChatMessageUpdate, user: AuthenticatedUser = Depends(current_user)):
    rows = supabase.table("chat_messages").select("*").eq("id", message_id).limit(1).execute().data or []
    if not rows:
        raise HTTPException(404, "Message not found.")
    row = rows[0]
    if str(row.get("sender_id") or "") != user.id and not user.is_super_admin:
        raise HTTPException(403, "You can only edit your own messages.")
    text = payload.text.strip()
    if not text:
        raise HTTPException(422, "Message text cannot be empty.")
    updated = supabase.table("chat_messages").update({"text": text}).eq("id", message_id).execute().data
    if not updated:
        raise HTTPException(503, "Could not update the message.")
    return {"status": "updated", "message": updated[0]}


@router.delete("/messages/{message_id}")
def delete_chat_message(message_id: str, user: AuthenticatedUser = Depends(current_user)):
    rows = supabase.table("chat_messages").select("*").eq("id", message_id).limit(1).execute().data or []
    if not rows:
        raise HTTPException(404, "Message not found.")
    row = rows[0]
    if str(row.get("sender_id") or "") != user.id and not user.is_super_admin:
        raise HTTPException(403, "You can only delete your own messages.")
    supabase.table("chat_messages").delete().eq("id", message_id).execute()
    return {"status": "deleted", "id": message_id}


@router.get("/threads")
def list_active_threads(user: AuthenticatedUser = Depends(current_user)):
    if not _is_chat_admin(user):
        raise HTTPException(403, "The shared inbox requires an admin or superadmin account.")
    threads = []
    page_size = 500
    try:
        while True:
            offset = len(threads)
            page = (supabase.table("dashboard_chat_threads").select("*")
                    .order("last_message_time", desc=True).order("thread_id")
                    .range(offset, offset + page_size - 1).execute().data)
            threads.extend(page)
            if len(page) < page_size:
                break
    except Exception as exc:
        raise HTTPException(503, "Could not load the shared inbox.") from exc
    return {"threads": threads}


@router.post("/ai-triage")
def ai_chat_triage(
    payload: AITriageRequest,
    user: AuthenticatedUser = Depends(active_mobile_user),
):
    """Offer general guidance using the local model without dispatch or billing access."""
    try:
        model = get_llm()
        if model is None:
            raise RuntimeError("Model unavailable")
        reply = model.invoke([
            ("system", "Give short general appliance troubleshooting guidance. Ask for missing symptoms. "
             "Limit suggestions to safe external observations. For dangerous symptoms advise stopping use and "
             "contacting a qualified technician. Do not claim to diagnose, record, assign, schedule or charge."),
            ("human", f"Appliance: {payload.appliance_type or 'unspecified'}\nSymptoms: {payload.message}"),
        ])
        if not isinstance(reply.content, str) or not reply.content.strip():
            raise ValueError("Empty model response")
    except Exception as exc:
        raise HTTPException(503, "The diagnostic assistant is currently unavailable.") from exc
    return {"status": "success", "guidance": reply.content.strip(), "timestamp": datetime.now(timezone.utc).isoformat()}
