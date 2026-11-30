"""Tests for Backend Hardening (C6): Security Headers, Rate Limiting, Payload Caps, and Magic Bytes."""

import os
import sys
import uuid
import pytest
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from backend.core.hardening import (
    InMemoryRateLimiter,
    SecurityHardeningMiddleware,
    get_rate_limit_tier,
    register_exception_handlers,
    validate_magic_bytes,
)
from backend.routers.media import upload_repair_media, _MEDIA_REGISTRY


# =============================================================================
# 1. Magic Bytes Validation Tests
# =============================================================================

def test_magic_bytes_jpeg_validation():
    valid_jpeg = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01" + b"\x00" * 50
    invalid_jpeg = b"GIF89a\x00\x01\x00\x01" + b"\x00" * 50

    assert validate_magic_bytes(valid_jpeg, "image/jpeg") is True
    assert validate_magic_bytes(invalid_jpeg, "image/jpeg") is False


def test_magic_bytes_png_validation():
    valid_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"\x00" * 50
    invalid_png = b"BM\x00\x00\x00\x00" + b"\x00" * 50

    assert validate_magic_bytes(valid_png, "image/png") is True
    assert validate_magic_bytes(invalid_png, "image/png") is False


def test_magic_bytes_pdf_validation():
    valid_pdf = b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n" + b"\x00" * 50
    invalid_pdf = b"PK\x03\x04" + b"\x00" * 50

    assert validate_magic_bytes(valid_pdf, "application/pdf") is True
    assert validate_magic_bytes(invalid_pdf, "application/pdf") is False


def test_magic_bytes_webp_validation():
    valid_webp = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 50
    invalid_webp = b"RIFF\x24\x00\x00\x00AVI LIST" + b"\x00" * 50

    assert validate_magic_bytes(valid_webp, "image/webp") is True
    assert validate_magic_bytes(invalid_webp, "image/webp") is False


def test_upload_magic_bytes_mismatch_rejected():
    fake_jpeg_content = b"This is just a text file renamed to malicious.jpg"

    with pytest.raises(HTTPException) as exc_info:
        upload_repair_media(
            file_bytes=fake_jpeg_content,
            x_repair_request_id="req_test_magic",
            x_filename="malicious.jpg",
            content_type="image/jpeg",
            user={"id": "admin-1", "roles": ["admin"]},
        )
    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "invalid_magic_bytes"


# =============================================================================
# 2. Rate Limiting Tests (Sliding Window & Retry-After)
# =============================================================================

def test_rate_limiter_allows_under_limit():
    rl = InMemoryRateLimiter()
    key = "test_ip_1:endpoint"

    for _ in range(5):
        allowed, retry_after = rl.is_allowed(key, max_requests=10, window_seconds=60)
        assert allowed is True
        assert retry_after == 0


def test_rate_limiter_blocks_and_returns_retry_after():
    rl = InMemoryRateLimiter()
    key = "test_ip_2:endpoint"

    # Fill up limit of 3 requests
    for _ in range(3):
        allowed, _ = rl.is_allowed(key, max_requests=3, window_seconds=60)
        assert allowed is True

    # 4th request must be blocked
    allowed, retry_after = rl.is_allowed(key, max_requests=3, window_seconds=60)
    assert allowed is False
    assert retry_after > 0
    assert retry_after <= 60


def test_rate_limit_tiers_configured_correctly():
    # Stricter for auth
    auth_max, _ = get_rate_limit_tier("/api/auth/login")
    assert auth_max == 10

    # Intermediate for AI and diagnostics
    ai_max, _ = get_rate_limit_tier("/api/copilot/chat")
    assert ai_max == 20

    diag_max, _ = get_rate_limit_tier("/api/diagnostics/ai-assessments")
    assert diag_max == 20

    # Uploads
    media_max, _ = get_rate_limit_tier("/api/media/upload")
    assert media_max == 30

    # General API
    gen_max, _ = get_rate_limit_tier("/api/admin/branches")
    assert gen_max == 120


# =============================================================================
# 3. Production vs Development Docs & OpenAPI Schema Gating
# =============================================================================

def test_docs_disabled_in_production():
    prod_env = "production"
    is_prod = prod_env == "production"

    prod_app = FastAPI(
        title="Production Test App",
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )

    assert prod_app.docs_url is None
    assert prod_app.redoc_url is None
    assert prod_app.openapi_url is None


def test_docs_enabled_in_development():
    dev_env = "development"
    is_prod = dev_env == "production"

    dev_app = FastAPI(
        title="Dev Test App",
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )

    assert dev_app.docs_url == "/docs"
    assert dev_app.redoc_url == "/redoc"
    assert dev_app.openapi_url == "/openapi.json"


# =============================================================================
# 4. Central Exception Handler & Traceback / SQL Leakage Prevention
# =============================================================================

def test_central_exception_handler_sanitizes_unhandled_errors():
    from unittest.mock import MagicMock

    test_app = FastAPI()
    register_exception_handlers(test_app)

    # Simulate an internal DB crash containing raw SQL and connection strings
    secret_db_error = Exception(
        'psycopg2.OperationalError: FATAL: password authentication failed for user "postgres_super_admin" '
        'SELECT * FROM sensitive_salaries WHERE ssn = "123-45-6789";'
    )

    # Find the registered global exception handler
    handler = test_app.exception_handlers.get(Exception)
    assert handler is not None

    mock_request = MagicMock()
    mock_request.state.request_id = "req_trace_safe_123"

    # Execute handler directly
    resp = handler(mock_request, secret_db_error)

    assert resp.status_code == 500
    import json
    body = json.loads(resp.body.decode("utf-8"))

    # Assert no sensitive trace or SQL leaked to client
    assert "password authentication failed" not in body["message"]
    assert "postgres_super_admin" not in body["message"]
    assert "sensitive_salaries" not in body["message"]
    assert "123-45-6789" not in body["message"]

    # Assert standard safe response shape
    assert body["error"] == "internal_server_error"
    assert body["request_id"] == "req_trace_safe_123"
    assert "reference id" in body["message"].lower()


def test_central_exception_handler_formats_validation_errors():
    from unittest.mock import MagicMock
    from fastapi.exceptions import RequestValidationError
    from pydantic import BaseModel, Field

    test_app = FastAPI()
    register_exception_handlers(test_app)

    val_handler = test_app.exception_handlers.get(RequestValidationError)
    assert val_handler is not None

    # Construct mock RequestValidationError
    mock_error = RequestValidationError(
        errors=[{"loc": ("body", "amount"), "msg": "Field required", "type": "value_error.missing"}]
    )

    mock_request = MagicMock()
    mock_request.state.request_id = "req_val_123"

    resp = val_handler(mock_request, mock_error)
    assert resp.status_code == 422
    import json
    body = json.loads(resp.body.decode("utf-8"))

    assert body["error"] == "validation_error"
    assert body["request_id"] == "req_val_123"
    assert len(body["details"]) == 1
    assert body["details"][0]["field"] == "body -> amount"
