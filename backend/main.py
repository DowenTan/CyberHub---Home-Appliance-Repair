import os
import sys
from pathlib import Path

backend_dir = str(Path(__file__).resolve().parent)
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from dotenv import load_dotenv
load_dotenv(Path(backend_dir) / ".env")


def validate_environment():
    """Startup check: fails fast with a clear message if required variables are missing (without printing values)."""
    required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]
    missing = [var for var in required if not os.environ.get(var, "").strip()]
    if missing:
        raise RuntimeError(
            f"Startup Error: Missing required environment variable(s): {', '.join(missing)}.\n"
            f"Please ensure backend/.env exists and defines these variables (see backend/.env.example)."
        )


validate_environment()

import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from backend.core.hardening import SecurityHardeningMiddleware, register_exception_handlers
from backend.core.logging_filter import RedactingFilter
from backend.routers import (
    auth,
    price_settings,
    analytics,
    technicians,
    smart_orders,
    diagnostics,
    dispatch,
    api_keys,
    webhooks,
    media,
    health,
    jobs,
    privacy,
    payments,
    ai_features,
    repairs,
    technician_app,
    chat,
    membership,
    ai_flags,
    ai_chat_assist,
    ai_reports,
)

# Attach redaction filter to logging system
root_logger = logging.getLogger()
root_logger.addFilter(RedactingFilter())
for handler in root_logger.handlers:
    handler.addFilter(RedactingFilter())

ENV = os.environ.get("ENV", "development").lower()
IS_PROD = ENV == "production"

# In production, disable public OpenAPI schema and docs
app = FastAPI(
    title="CyberHub Admin API",
    docs_url=None if IS_PROD else "/docs",
    redoc_url=None if IS_PROD else "/redoc",
    openapi_url=None if IS_PROD else "/openapi.json",
)

# Security hardening middleware (Headers, Content-Length caps, Rate Limiting, Request ID)
app.add_middleware(SecurityHardeningMiddleware)
# Response compression for payloads > 1KB (C15)
app.add_middleware(GZipMiddleware, minimum_size=1000)

# CORS configuration
if IS_PROD:
    # Strict exact origins only from CORS_ORIGINS
    origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    allow_origin_regex = None
else:
    # Development: allow localhost, 127.0.0.1, and dev ports
    origins = ["http://localhost:3000", "http://localhost:5173", "http://127.0.0.1:5173"]
    origins += [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    allow_origin_regex = r"http://(localhost|127\.0\.0\.1):\d+"

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=allow_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

# Register safe exception handlers (masks internal DB/SQL details)
register_exception_handlers(app)

# Register dashboard modules
app.include_router(auth.public_router)
app.include_router(auth.router)
app.include_router(price_settings.router)
app.include_router(analytics.router)
app.include_router(technicians.router)
app.include_router(smart_orders.router)
app.include_router(diagnostics.router)
app.include_router(dispatch.router)
app.include_router(api_keys.router)
app.include_router(webhooks.router)
app.include_router(media.router)
app.include_router(health.router)
app.include_router(jobs.router)
app.include_router(privacy.router)
app.include_router(payments.router)
app.include_router(ai_features.router)
app.include_router(repairs.router)
app.include_router(repairs.items_router)
app.include_router(technician_app.router)
app.include_router(chat.router)
app.include_router(membership.router)
app.include_router(ai_flags.router)
app.include_router(ai_chat_assist.router)
app.include_router(ai_reports.router)

# The AI Copilot needs langchain + a running Ollama model; skip it if they are not installed.
try:
    from routers import ai_copilot
    app.include_router(ai_copilot.router)
except ImportError as exc:
    print(f"[warn] AI Copilot router not loaded: {exc}")

@app.get("/")
def root():
    return {"status": "CyberHub Backend Online"}

@app.get("/health")
def health():
    return {"status": "ok"}
