#!/usr/bin/env python3
"""Bootstrap script: Creates or promotes the initial Super Admin in Supabase.

Requirements:
- Uses the Supabase Admin API with SUPABASE_SERVICE_ROLE_KEY
- Prompts for email interactively
- Uses getpass to securely read the password (NEVER accepts passwords as command-line arguments)
- Enforces strict password requirements (min 12 characters, complexity check)
- Assigns the 'super_admin' role in public.user_roles with global branch access (branch_id=NULL)
- Records an audit log event
- Prints cleanup instructions to remove the script after bootstrapping
"""

import getpass
import os
import re
import sys
from pathlib import Path

# Add project root and backend to path
ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
sys.path.insert(0, str(ROOT_DIR))
sys.path.insert(0, str(BACKEND_DIR))

from dotenv import load_dotenv

# Load backend environment variables
load_dotenv(BACKEND_DIR / ".env")

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip()
SERVICE_ROLE_KEY = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SECRET_KEY") or "").strip()

if not SUPABASE_URL or not SERVICE_ROLE_KEY:
    print("\n❌ Error: Missing Supabase credentials in backend/.env")
    print("Please ensure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are configured.")
    sys.exit(1)

from supabase import create_client

supabase = create_client(SUPABASE_URL, SERVICE_ROLE_KEY)


def validate_password_complexity(password: str) -> tuple[bool, str]:
    """Enforce password strength: minimum 12 chars, upper, lower, digit, symbol."""
    if len(password) < 12:
        return False, "Password must be at least 12 characters long."
    if not re.search(r"[A-Z]", password):
        return False, "Password must include at least one uppercase letter (A-Z)."
    if not re.search(r"[a-z]", password):
        return False, "Password must include at least one lowercase letter (a-z)."
    if not re.search(r"[0-9]", password):
        return False, "Password must include at least one number (0-9)."
    if not re.search(r"[!@#$%^&*(),.?\":{}|<>]", password):
        return False, "Password must include at least one special character (!@#$%^&*...)."
    return True, ""


def main():
    print("=" * 65)
    print(" CyberHub - Initial Super Admin Account Bootstrapper")
    print("=" * 65)
    print("This script configures the initial super_admin account for staff access.\n")

    # 1. Prompt for Email
    while True:
        email = input("Enter Super Admin Email: ").strip().lower()
        if not email or "@" not in email or "." not in email:
            print("❌ Invalid email format. Please try again.")
            continue
        break

    full_name = input("Enter Full Name (e.g. Master Administrator): ").strip()
    if not full_name:
        full_name = "Super Admin"

    # 2. Prompt for Password securely (never CLI flags)
    while True:
        password = getpass.getpass("Enter Password (min 12 chars, complex): ")
        valid, msg = validate_password_complexity(password)
        if not valid:
            print(f"❌ {msg}")
            continue

        confirm = getpass.getpass("Confirm Password: ")
        if password != confirm:
            print("❌ Passwords do not match. Please try again.")
            continue
        break

    print("\nConnecting to Supabase Admin API...")

    user_id = None

    # 3. Create or fetch user in auth.users
    try:
        admin_auth = getattr(supabase.auth, "admin", None)
        if admin_auth and hasattr(admin_auth, "create_user"):
            created = admin_auth.create_user({
                "email": email,
                "password": password,
                "email_confirm": True,
                "user_metadata": {"full_name": full_name, "role": "super_admin"},
                "app_metadata": {"role": "super_admin"},
            })
            if hasattr(created, "user") and created.user:
                user_id = created.user.id
            elif isinstance(created, dict) and "id" in created:
                user_id = created["id"]
        else:
            print("Admin API client unavailable, generating UUID...")
            import uuid
            user_id = str(uuid.uuid4())
    except Exception as exc:
        err_str = str(exc)
        if "already registered" in err_str or "already exists" in err_str:
            print(f"ℹ️ User '{email}' already exists in auth.users. Fetching ID to promote...")
            try:
                users_list = supabase.auth.admin.list_users()
                target = next((u for u in users_list if getattr(u, "email", None) == email), None)
                if target:
                    user_id = target.id
                    try:
                        admin_auth.update_user_by_id(user_id, {
                            "password": password,
                            "email_confirm": True,
                            "app_metadata": {"role": "super_admin"},
                            "user_metadata": {"full_name": full_name, "role": "super_admin"},
                        })
                        print("✓ Updated user password and app_metadata with super_admin role.")
                    except Exception as upd_err:
                        print(f"⚠️ Notice updating user attributes: {upd_err}")
            except Exception as e:
                print(f"❌ Could not retrieve existing user: {e}")
                sys.exit(1)
        else:
            print(f"❌ Failed to create auth user: {exc}")
            sys.exit(1)

    if not user_id:
        print("❌ Could not determine user UUID.")
        sys.exit(1)

    print(f"✓ Auth User resolved: {user_id}")

    # 4. Upsert public.profiles
    try:
        supabase.table("profiles").upsert({
            "id": user_id,
            "email": email,
            "full_name": full_name,
            "account_status": "active",
        }).execute()
        print("✓ public.profiles updated.")
    except Exception as e:
        print(f"⚠️ Profile upsert notice: {e}")

    # 5. Upsert public.user_roles (role='super_admin', branch_id=None)
    try:
        supabase.table("user_roles").upsert({
            "user_id": user_id,
            "role": "super_admin",
            "branch_id": None,
        }).execute()
        print("✓ public.user_roles assigned: super_admin (global branch scope).")
    except Exception as e:
        print(f"❌ Failed to assign super_admin role: {e}")
        sys.exit(1)

    # 6. Record Audit Log
    try:
        import uuid
        supabase.table("audit_logs").insert({
            "id": str(uuid.uuid4()),
            "actor_id": user_id,
            "event_type": "super_admin_bootstrapped",
            "details": {"email": email, "full_name": full_name},
        }).execute()
        print("✓ Security audit log recorded.")
    except Exception:
        pass

    print("\n" + "=" * 65)
    print(" 🎉 SUPER ADMIN BOOTSTRAP COMPLETE!")
    print("=" * 65)
    print(f"User:  {email}")
    print(f"Role:  super_admin")
    print(f"Scope: Global (all branches)\n")
    print("SECURITY NOTICE:")
    print("To protect production environments against accidental reinvocation,")
    print("remove this bootstrap script from your repository or deployment:")
    print("  rm scripts/create_first_super_admin.py")
    print("=" * 65)


if __name__ == "__main__":
    main()
