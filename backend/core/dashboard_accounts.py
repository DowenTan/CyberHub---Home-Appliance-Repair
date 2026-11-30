"""Supabase Auth provisioning for dashboard account forms."""

import base64
import hashlib
import logging
import secrets
from contextlib import contextmanager

from fastapi import HTTPException
from postgrest.exceptions import APIError

logger = logging.getLogger(__name__)


def hash_password(password: str) -> str:
    """Return a salted PBKDF2-HMAC-SHA256 password hash for storage."""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 600_000)
    salt_b64 = base64.b64encode(salt).decode("ascii")
    digest_b64 = base64.b64encode(digest).decode("ascii")
    return f"pbkdf2_sha256$600000${salt_b64}${digest_b64}"


@contextmanager
def new_auth_account(admin, email, password, name):
    """Create a fresh identity. A duplicate email never authorizes changing the existing account."""
    try:
        response = admin.create_user({
            "email": email.strip().lower(),
            "password": password or secrets.token_urlsafe(24),
            "email_confirm": True,
            "user_metadata": {"full_name": name},
        })
    except Exception as exc:
        code = getattr(exc, "code", None)
        msg_lower = str(exc).lower()
        if code in ("email_exists", "user_already_exists") or "already registered" in msg_lower or "already exists" in msg_lower:
            raise HTTPException(409, "This email is already registered") from exc
        logger.warning("Supabase Auth create_user failed (status=%s, code=%s): %s", getattr(exc, "status", None), code, exc)
        raise HTTPException(422 if getattr(exc, "status", 500) in (400, 422) else 502,
                            f"Supabase Auth could not create this account: {exc}") from exc
    if not response.user or not response.user.id:
        raise HTTPException(502, "Supabase Auth did not confirm the new account")
    uid = str(response.user.id)
    try:
        yield uid
    except (APIError, HTTPException):
        # Postgres rejected the write. The newly created identity owns the initial profile and role.
        try:
            admin.delete_user(uid)
        except Exception:
            logger.exception("Could not roll back newly provisioned account %s", uid)
        raise


def update_credentials(admin, uid, changes):
    credentials = {}
    if changes.get("email"):
        credentials["email"] = changes["email"].strip().lower()
        credentials["email_confirm"] = True
    if changes.get("password"):
        credentials["password"] = changes["password"]
    if credentials:
        try:
            admin.update_user_by_id(uid, credentials)
        except Exception as exc:
            if getattr(exc, "status", None) in (400, 401, 403, 404, 409, 422):
                raise HTTPException(422, "Supabase Auth rejected the credential change. Check the email and password.") from exc
            raise HTTPException(503, "Could not confirm the credential update. Retry with the intended credentials.") from exc


def saved_row(result, *, missing=False):
    if not result.data:
        raise HTTPException(404 if missing else 502, "Record not found" if missing else "Database did not confirm the save")
    return result.data[0]


def save_account_edits(db, table, current, data, admin, credentials):
    """Save public fields together. Revert this exact version if Auth rejects the credentials."""
    uid = current.get("user_id")
    changes = {key: value for key, value in data.items() if current.get(key) != value}
    saved = current
    if changes:
        # Avoid applying an edit to a row whose linked identity changed since lookup.
        write = db.table(table).update(changes).eq("id", current["id"])
        write = write.eq("user_id", uid) if uid else write.is_("user_id", "null")
        if current.get("updated_at"):
            write = write.eq("updated_at", current["updated_at"])
        saved = saved_row(write.execute(), missing=True)
    if credentials:
        try:
            update_credentials(admin, uid, credentials)
        except HTTPException as exc:
            if exc.status_code == 422 and changes:
                rollback = db.table(table).update({key: current.get(key) for key in changes}).eq("id", current["id"])
                if saved.get("updated_at"):
                    rollback = rollback.eq("updated_at", saved["updated_at"])
                for key in changes:
                    value = saved.get(key)
                    rollback = rollback.is_(key, "null") if value is None else rollback.eq(key, value)
                if not rollback.execute().data:
                    raise HTTPException(409, "The account changed during the save. Refresh and check its details.") from exc
            raise
    return saved
