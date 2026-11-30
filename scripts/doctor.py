"""CyberHub System Doctor: Verifies deployed state, schema readiness, and Copilot SQL.

Ensures no secrets or keys are ever printed in outputs or logs.
"""

import os
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))
if str(ROOT_DIR / "backend") not in sys.path:
    sys.path.insert(0, str(ROOT_DIR / "backend"))

# Load backend environment variables
env_file = ROOT_DIR / "backend" / ".env"
if env_file.exists():
    with open(env_file, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())

import httpx

SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
BACKEND_URL = os.environ.get("BACKEND_URL", "http://127.0.0.1:8000")


def mask_ref(url: str) -> str:
    """Extracts and displays only the project reference, never tokens or keys."""
    if not url:
        return "Not configured"
    import urllib.parse
    parsed = urllib.parse.urlparse(url)
    return parsed.netloc or "Configured"


def check_status() -> dict:
    print("=" * 60)
    print("CYBERHUB DEPLOYMENT & COPILOT DOCTOR")
    print("=" * 60)
    print(f"Supabase Endpoint: {mask_ref(SUPABASE_URL)}")
    print(f"Target Backend   : {BACKEND_URL}")
    print("-" * 60)

    report = {"backend_reachable": False, "status_json": None, "checks": {}}

    # 1. Backend liveness & /status
    try:
        with httpx.Client(timeout=3.0) as client:
            resp = client.get(f"{BACKEND_URL}/api/admin/copilot/status")
            if resp.status_code == 200:
                report["backend_reachable"] = True
                report["status_json"] = resp.json()
                print("✓ Backend /status reachable:", report["status_json"])
            else:
                print(f"✗ Backend returned HTTP {resp.status_code}")
    except Exception as e:
        print(f"✗ Backend not reachable on {BACKEND_URL} ({type(e).__name__})")

    # 2. Database direct check (via Supabase client)
    from backend.core.database import supabase
    if not supabase:
        print("✗ Supabase database client not initialized.")
        return report

    # 2a. Check copilot_changes table
    try:
        res = supabase.table("copilot_changes").select("id").limit(1).execute()
        report["checks"]["copilot_changes_table"] = True
        print("✓ Table public.copilot_changes exists and accessible.")
    except Exception as e:
        report["checks"]["copilot_changes_table"] = False
        print(f"✗ Table public.copilot_changes check failed: {e}")

    # 2b. Check copilot_policy table
    try:
        res = supabase.table("copilot_policy").select("table_name").execute()
        count = len(res.data or [])
        report["checks"]["copilot_policy_rows"] = count
        print(f"✓ Table public.copilot_policy exists ({count} policies registered).")
    except Exception as e:
        report["checks"]["copilot_policy_rows"] = 0
        print(f"✗ Table public.copilot_policy check failed: {e}")

    # 2c. Check SQL functions via RPC
    functions = ["copilot_db_summary"]
    for fn in functions:
        try:
            res = supabase.rpc(fn).execute()
            report["checks"][fn] = True
            print(f"✓ SQL Function {fn}() callable via RPC.")
        except Exception as e:
            report["checks"][fn] = False
            print(f"✗ SQL Function {fn}() failed: {e}")

    print("=" * 60)
    return report


if __name__ == "__main__":
    check_status()
