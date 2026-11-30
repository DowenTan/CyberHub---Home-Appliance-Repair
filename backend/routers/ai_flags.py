"""AI Feature Flags Router (/api/admin/ai/flags)."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.core.ai_logging import DEFAULT_FEATURE_FLAGS, get_feature_flags, set_feature_flag
from backend.core.security import AuthenticatedUser, log_audit_event, require_mfa_write, require_role

router = APIRouter(prefix="/api/admin/ai", tags=["AI Feature Flags"])


class FeatureFlagUpdate(BaseModel):
    enabled: bool


@router.get("/flags")
def list_ai_feature_flags(
    user: AuthenticatedUser = Depends(require_role("super_admin", "admin", "executive", "hr_manager")),
):
    return {"flags": get_feature_flags()}


@router.put("/flags/{flag_key}", dependencies=[Depends(require_mfa_write)])
def update_ai_feature_flag(
    flag_key: str,
    payload: FeatureFlagUpdate,
    user: AuthenticatedUser = Depends(require_role("super_admin")),
):
    if flag_key not in DEFAULT_FEATURE_FLAGS:
        raise HTTPException(404, f"Unknown AI feature flag: {flag_key}")
    updated = set_feature_flag(flag_key, payload.enabled, actor_id=user.id)
    log_audit_event(
        event_type="ai.flag.update",
        actor_id=user.id,
        details={
            "target": f"AI Flag {flag_key}",
            "details": f"Set {flag_key} = {payload.enabled}",
            "actor_role": "super_admin",
            "actor_name": user.email or "Super Admin",
        },
    )
    return {"flag": updated}
