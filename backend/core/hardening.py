"""Backend Hardening Middleware, Rate Limiting, and Security Protections for FastAPI (C6)."""

import collections
import logging
import os
import sys
import time
import uuid
from typing import Dict, List, Optional, Tuple
from fastapi import FastAPI, HTTPException, Request, Response, status
from fastapi.exceptions import RequestValidationError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

logger = logging.getLogger("cyberhub.hardening")

ENV = os.environ.get("ENV", "development").lower()
IS_PROD = ENV == "production"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://*.supabase.co")

# Limits
MAX_JSON_BODY_BYTES = 1 * 1024 * 1024   # 1 MB
MAX_UPLOAD_BODY_BYTES = 10 * 1024 * 1024  # 10 MB

# Magic byte signatures
MAGIC_SIGNATURES = {
    "image/jpeg": [b"\xff\xd8\xff"],
    "image/png": [b"\x89PNG\r\n\x1a\n"],
    "image/webp": [b"RIFF"],  # With WEBP at offset 8
    "application/pdf": [b"%PDF"],
}


def validate_magic_bytes(content: bytes, content_type: Optional[str]) -> bool:
    """Validate binary magic bytes against declared MIME type."""
    if not content_type:
        return True  # octet-stream or unspecified allowed

    mime = content_type.lower().split(";")[0].strip()
    if mime not in MAGIC_SIGNATURES:
        return True  # Not in inspected subset

    if mime == "image/webp":
        return content.startswith(b"RIFF") and len(content) > 12 and content[8:12] == b"WEBP"

    for sig in MAGIC_SIGNATURES[mime]:
        if content.startswith(sig):
            return True
    return False


# =============================================================================
# 1. Rate Limiting (Token Bucket / Sliding Window)
# =============================================================================

class InMemoryRateLimiter:
    """In-memory rate limiter per IP / User with sliding window counters."""

    def __init__(self):
        # map: key -> list of timestamps
        self._history: Dict[str, collections.deque] = collections.defaultdict(collections.deque)

    def is_allowed(self, key: str, max_requests: int, window_seconds: int = 60) -> Tuple[bool, int]:
        """Check if request is allowed under rate limit.

        Returns:
            (allowed: bool, retry_after: int)
        """
        now = time.time()
        q = self._history[key]

        # Purge timestamps outside sliding window
        while q and (now - q[0]) > window_seconds:
            q.popleft()

        if len(q) >= max_requests:
            earliest = q[0]
            retry_after = max(1, int(window_seconds - (now - earliest)))
            return False, retry_after

        q.append(now)
        return True, 0

    def clear(self):
        self._history.clear()


limiter = InMemoryRateLimiter()


def get_rate_limit_tier(path: str) -> Tuple[int, int]:
    """Returns (max_requests, window_seconds) based on route sensitivity."""
    if "/api/auth" in path or "/api/admin/users/invite" in path:
        return 10, 60  # Stricter auth limits (10 req/min)
    if "/api/copilot" in path or "/api/diagnostics" in path:
        return 20, 60  # AI & diagnostics (20 req/min)
    if "/api/media" in path:
        return 30, 60  # Media uploads (30 req/min)
    return 120, 60     # General API limit (120 req/min)


# =============================================================================
# 2. Hardening Middleware (Security Headers, Body Size, Rate Limiting, Request ID)
# =============================================================================

class SecurityHardeningMiddleware(BaseHTTPMiddleware):
    """Unified ASGI middleware for security headers, payload capping, tracing, and rate limiting."""

    async def dispatch(self, request: Request, call_next):
        start_time = time.time()

        # 1. Correlation ID
        request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        request.state.request_id = request_id

        # 2. Content-Length & Body Size Cap
        content_length_header = request.headers.get("Content-Length")
        if content_length_header:
            try:
                content_length = int(content_length_header)
                path = request.url.path
                max_allowed = MAX_UPLOAD_BODY_BYTES if "/api/media" in path else MAX_JSON_BODY_BYTES
                if content_length > max_allowed:
                    return JSONResponse(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        content={
                            "error": "payload_too_large",
                            "message": f"Payload size {content_length} bytes exceeds maximum allowed limit ({max_allowed} bytes).",
                            "status_code": 413,
                            "request_id": request_id,
                        },
                        headers={"X-Request-ID": request_id},
                    )
            except ValueError:
                pass

        # 3. Rate Limiting Check
        is_test = "pytest" in sys.modules or os.environ.get("ENV") == "test"
        if not is_test:
            client_ip = request.client.host if request.client else "127.0.0.1"
            auth_header = request.headers.get("Authorization", "")
            rate_key = f"{client_ip}:{request.url.path}"

            max_req, window_sec = get_rate_limit_tier(request.url.path)
            allowed, retry_after = limiter.is_allowed(rate_key, max_req, window_sec)
            if not allowed:
                return JSONResponse(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    content={
                        "error": "rate_limit_exceeded",
                        "message": f"Too many requests. Please retry after {retry_after} seconds.",
                        "retry_after": retry_after,
                        "status_code": 429,
                        "request_id": request_id,
                    },
                    headers={
                        "X-Request-ID": request_id,
                        "Retry-After": str(retry_after),
                    },
                )

        # 4. Process Request
        response: Response = await call_next(request)

        # 5. Inject Security Headers
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"

        # CSP for SPA and API
        csp = (
            f"default-src 'self'; "
            f"script-src 'self'; "
            f"connect-src 'self' {SUPABASE_URL}; "
            f"frame-ancestors 'none'; "
            f"object-src 'none';"
        )
        response.headers["Content-Security-Policy"] = csp

        if IS_PROD:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload"

        return response


# =============================================================================
# 3. Centralized Exception Handlers (Never Leak Stack Traces or SQL)
# =============================================================================

def register_exception_handlers(app: FastAPI):
    """Register uniform, safe exception handlers that prevent information leakage."""

    @app.exception_handler(HTTPException)
    def http_exception_handler(request: Request, exc: HTTPException):
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        detail = exc.detail
        if isinstance(detail, dict):
            error_code = detail.get("error", "http_error")
            message = detail.get("message", str(detail))
        else:
            error_code = "http_error"
            message = str(detail)

        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": error_code,
                "message": message,
                "status_code": exc.status_code,
                "request_id": req_id,
            },
            headers={"X-Request-ID": req_id},
        )

    @app.exception_handler(RequestValidationError)
    def validation_exception_handler(request: Request, exc: RequestValidationError):
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        errors = []
        for err in exc.errors():
            loc = " -> ".join(str(l) for l in err.get("loc", []))
            errors.append({"field": loc, "message": err.get("msg", "Invalid value")})

        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={
                "error": "validation_error",
                "message": "Request validation failed.",
                "details": errors,
                "status_code": 422,
                "request_id": req_id,
            },
            headers={"X-Request-ID": req_id},
        )

    @app.exception_handler(Exception)
    def global_exception_handler(request: Request, exc: Exception):
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        # Log full exception details internally with request_id
        logger.error(f"[Ref: {req_id}] Unhandled Exception: {type(exc).__name__}: {exc}", exc_info=True)

        # Return sanitized customer-facing response with zero internal traces/SQL
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": "internal_server_error",
                "message": "An unexpected server error occurred. Please contact support with the reference ID.",
                "status_code": 500,
                "request_id": req_id,
            },
            headers={"X-Request-ID": req_id},
        )
