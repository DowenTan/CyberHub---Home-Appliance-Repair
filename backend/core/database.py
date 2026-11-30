import os
from pathlib import Path
from dotenv import load_dotenv
from supabase import create_client, Client

# Always read backend/.env, no matter which folder uvicorn was started from.
ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ENV_PATH)

URL = os.environ.get("SUPABASE_URL", "").strip()
# Service/secret key: server-side only, bypasses RLS. Never put it in the React app.
KEY = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SECRET_KEY") or "").strip()

if not URL or not KEY:
    raise RuntimeError(
        "Supabase credentials are missing.\n"
        f"  Looked for: {ENV_PATH}  ({'file found' if ENV_PATH.exists() else 'FILE NOT FOUND'})\n"
        "  It must contain:\n"
        "    SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co\n"
        "    SUPABASE_SERVICE_ROLE_KEY=your-secret-or-service-role-key\n"
        "  On Windows make sure the file is named exactly .env (not .env.txt or .env.example)."
    )

supabase: Client = create_client(URL, KEY)


def get_db() -> Client:
    """Return the initialized Supabase client singleton."""
    return supabase


def get_admin_client() -> Client:
    """Return a dedicated Supabase client instance with the service role key for administrative tasks."""
    return create_client(URL, KEY)
