"""Shared database error handling and identity checks for mobile service routes."""
from fastapi import Depends, HTTPException
from postgrest.exceptions import APIError

from core.database import supabase
from core.security import AuthenticatedUser, get_current_user


def execute(query):
    try:
        return query.execute().data
    except APIError as exc:
        status = {
            "42501": 403, "P0002": 404, "P0001": 409, "23503": 409,
            "23505": 409, "23514": 422, "22023": 422, "22P02": 422,
        }.get(str(exc.code), 503)
        message = "The service could not complete this request."
        if exc.message == "You already have an active on-site job. Finish it before starting another.":
            message = exc.message
        raise HTTPException(status, message) from exc
    except Exception as exc:
        raise HTTPException(503, "Database service unavailable.") from exc


def first(query, required=True):
    data = execute(query)
    if data:
        return data[0]
    if required:
        raise HTTPException(404, "Record unavailable for this account.")
    return None


def active_mobile_user(user: AuthenticatedUser = Depends(get_current_user)):
    if not first(supabase.table("profiles").select("id").eq("id", user.id)
                 .eq("account_status", "active").limit(1), required=False):
        raise HTTPException(403, "An active account is required.")
    return user


def active_technician(user: AuthenticatedUser = Depends(active_mobile_user)):
    if "technician" not in user.roles:
        raise HTTPException(403, "A technician account is required.")
    return user


def apply_action(db, actor, repair_id, action, **values):
    result = execute(db.rpc("mobile_repair_action", {
        "p_actor": actor.id, "p_repair": str(repair_id), "p_action": action, "p_data": values,
    }))
    if not isinstance(result, dict) or not result.get("id"):
        raise HTTPException(503, "The saved change could not be confirmed.")
    return result
