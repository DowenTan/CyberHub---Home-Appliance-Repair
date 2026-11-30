"""Comprehensive tests for Cryptography, API Keys, Webhook Anti-Replay, and Audit Chains (C5)."""

import hashlib
import hmac
import time
import uuid
import pytest
from fastapi.testclient import TestClient

from backend.core.crypto import (
    generate_api_key,
    verify_api_key,
    hash_pin,
    verify_pin,
    verify_webhook_signature,
    compute_sha256,
    API_KEY_PEPPER,
    WEBHOOK_SECRET,
)
from backend.core.logging_filter import redact_sensitive_string, RedactingFilter
import logging


# =============================================================================
# 1. API Key Generation, Hashing & Verification Tests
# =============================================================================

def test_api_key_generation_and_hashing():
    record, raw_token = generate_api_key(name="test_partner")
    prefix = record["key_prefix"]
    token_hash = record["key_hash"]

    # Token must have high entropy (32 bytes urlsafe -> ~43-44 chars)
    assert len(raw_token) >= 40
    assert prefix == raw_token[:8]
    assert len(token_hash) == 32  # SHA-256 produces 32 bytes

    # Verify against correct pepper
    assert verify_api_key(raw_token, token_hash) is True

    # Verify invalid token fails
    assert verify_api_key(raw_token + "tamper", token_hash) is False
    assert verify_api_key("wrong_token_entirely", token_hash) is False


def test_api_key_pepper_isolation():
    record, raw_token = generate_api_key(name="test_partner")
    token_hash = record["key_hash"]
    wrong_pepper = b"completely_different_server_pep"
    assert verify_api_key(raw_token, token_hash, pepper=wrong_pepper) is False


# =============================================================================
# 2. Human-Chosen Secrets (Argon2id PINs)
# =============================================================================

def test_argon2id_pin_hashing_and_verification():
    pin = "982341"
    hash_hex, salt_hex = hash_pin(pin)

    assert len(salt_hex) == 32  # 16 bytes hex-encoded
    assert len(hash_hex) == 64  # 32 bytes hex-encoded

    # Valid PIN succeeds
    assert verify_pin(pin, salt_hex, hash_hex) is True

    # Incorrect PIN fails
    assert verify_pin("982342", salt_hex, hash_hex) is False
    assert verify_pin("000000", salt_hex, hash_hex) is False

    # Tampered salt fails
    tampered_salt = "00" * 16
    assert verify_pin(pin, tampered_salt, hash_hex) is False


# =============================================================================
# 3. Webhook Signature Verification Matrix (Anti-Replay & Timing Safety)
# =============================================================================

def test_webhook_signature_valid():
    raw_body = b'{"gateway_name": "stripe", "id": "evt_test123", "amount": 100.0}'
    now_ts = str(int(time.time()))
    to_sign = f"{now_ts}.".encode("utf-8") + raw_body
    valid_sig = hmac.new(WEBHOOK_SECRET.encode("utf-8"), to_sign, hashlib.sha256).hexdigest()

    assert verify_webhook_signature(
        raw_body=raw_body,
        signature_header=valid_sig,
        timestamp_header=now_ts,
    ) is True

    # Test with sha256= prefix
    assert verify_webhook_signature(
        raw_body=raw_body,
        signature_header=f"sha256={valid_sig}",
        timestamp_header=now_ts,
    ) is True


def test_webhook_signature_invalid_fails():
    raw_body = b'{"gateway_name": "stripe", "id": "evt_test123"}'
    now_ts = str(int(time.time()))

    assert verify_webhook_signature(
        raw_body=raw_body,
        signature_header="deadbeefcafebabe00112233445566778899aabbccddeeff0011223344556677",
        timestamp_header=now_ts,
    ) is False


def test_webhook_signature_expired_timestamp():
    raw_body = b'{"gateway_name": "stripe", "id": "evt_test123"}'
    old_ts = str(int(time.time() - 360))  # 6 minutes old (exceeds 300s window)
    to_sign = f"{old_ts}.".encode("utf-8") + raw_body
    sig = hmac.new(WEBHOOK_SECRET.encode("utf-8"), to_sign, hashlib.sha256).hexdigest()

    # Must fail due to timestamp expiry
    assert verify_webhook_signature(
        raw_body=raw_body,
        signature_header=sig,
        timestamp_header=old_ts,
        tolerance_seconds=300,
    ) is False


def test_webhook_signature_future_timestamp_rejected():
    raw_body = b'{"gateway_name": "stripe", "id": "evt_test123"}'
    future_ts = str(int(time.time() + 600))  # 10 minutes in future
    to_sign = f"{future_ts}.".encode("utf-8") + raw_body
    sig = hmac.new(WEBHOOK_SECRET.encode("utf-8"), to_sign, hashlib.sha256).hexdigest()

    assert verify_webhook_signature(
        raw_body=raw_body,
        signature_header=sig,
        timestamp_header=future_ts,
        tolerance_seconds=300,
    ) is False


# =============================================================================
# 4. Webhook Endpoint Direct Invocation Test (Replay Attack Prevention)
# =============================================================================

def test_webhook_http_endpoint_and_replay_rejection():
    from fastapi import HTTPException
    from backend.routers.webhooks import handle_payment_webhook, _PROCESSED_EVENTS

    _PROCESSED_EVENTS.clear()

    unique_event_id = f"evt_{uuid.uuid4().hex[:12]}"
    raw_body = f'{{"gateway_name": "stripe", "gateway_event_id": "{unique_event_id}", "amount": 250.0}}'.encode("utf-8")
    now_ts = str(int(time.time()))
    to_sign = f"{now_ts}.".encode("utf-8") + raw_body
    sig = hmac.new(WEBHOOK_SECRET.encode("utf-8"), to_sign, hashlib.sha256).hexdigest()

    # 1. First invocation succeeds
    resp1 = handle_payment_webhook(raw_body=raw_body, x_signature=sig, x_timestamp=now_ts)
    assert resp1["status"] == "success"
    assert resp1["gateway_event_id"] == unique_event_id

    # 2. Second invocation with same event id must be rejected as replay (HTTP 409)
    with pytest.raises(HTTPException) as exc_info:
        handle_payment_webhook(raw_body=raw_body, x_signature=sig, x_timestamp=now_ts)
    assert exc_info.value.status_code == 409
    assert exc_info.value.detail["error"] == "duplicate_event"


# =============================================================================
# 5. File Integrity & Deduplication Tests
# =============================================================================

def test_streaming_sha256_computation():
    data = b"Sample Evidence Photo Binary Stream Content 2026"
    expected_hash = hashlib.sha256(data).hexdigest()
    assert compute_sha256(data) == expected_hash


def test_media_upload_and_deduplication():
    from fastapi import HTTPException
    from backend.routers.media import upload_repair_media, verify_media_integrity, _MEDIA_REGISTRY

    _MEDIA_REGISTRY.clear()

    req_id = f"req_{uuid.uuid4().hex[:8]}"
    file_content = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01" + b"Critical evidence photo bytes"
    expected_hash = hashlib.sha256(file_content).hexdigest()

    # 1. First upload succeeds
    resp1 = upload_repair_media(
        file_bytes=file_content,
        x_repair_request_id=req_id,
        x_filename="photo.jpg",
        content_type="image/jpeg",
        user={"id": "admin-1", "roles": ["admin"]},
    )
    assert resp1["sha256"] == expected_hash
    media_id = resp1["id"]

    # 2. Verification endpoint confirms tamper evidence
    verify_resp = verify_media_integrity(media_id, user={"id": "admin-1"})
    assert verify_resp["is_tamper_evident_valid"] is True
    assert verify_resp["recomputed_sha256"] == expected_hash

    # 3. Duplicate upload of identical file for same request must be rejected (HTTP 409)
    with pytest.raises(HTTPException) as exc_info:
        upload_repair_media(
            file_bytes=file_content,
            x_repair_request_id=req_id,
            x_filename="photo_dup.jpg",
            content_type="image/jpeg",
            user={"id": "admin-1", "roles": ["admin"]},
        )
    assert exc_info.value.status_code == 409
    assert exc_info.value.detail["error"] == "duplicate_file"


# =============================================================================
# 6. Tamper-Evident Merkle Audit Log Chain Algorithm
# =============================================================================

def test_tamper_evident_audit_chain_logic():
    """Verify the Merkle chain logic in pure python to simulate postgres trigger."""
    rows = []
    prev_hash = bytes.fromhex("00" * 32)

    # Insert 3 chained audit log entries
    for i in range(3):
        row_id = str(uuid.uuid4())
        actor_id = "user_123"
        event_type = f"action_{i}"
        details = '{"key": "val"}'
        created_at = f"2026-11-10T22:00:0{i}Z"

        content = f"{row_id}|{actor_id}|{event_type}|{details}|{created_at}".encode("utf-8")
        row_hash = hashlib.sha256(prev_hash + content).digest()

        rows.append({
            "id": row_id,
            "actor_id": actor_id,
            "event_type": event_type,
            "details": details,
            "created_at": created_at,
            "prev_hash": prev_hash,
            "row_hash": row_hash,
        })
        prev_hash = row_hash

    # 1. Verification of pristine chain succeeds
    current_hash = bytes.fromhex("00" * 32)
    for row in rows:
        assert row["prev_hash"] == current_hash
        expected = hashlib.sha256(
            row["prev_hash"] +
            f"{row['id']}|{row['actor_id']}|{row['event_type']}|{row['details']}|{row['created_at']}".encode("utf-8")
        ).digest()
        assert row["row_hash"] == expected
        current_hash = row["row_hash"]

    # 2. Tampering detection: Altering one row breaks the chain
    tampered_rows = [dict(r) for r in rows]
    tampered_rows[1]["details"] = '{"tampered": true}'

    is_broken = False
    current_hash = bytes.fromhex("00" * 32)
    for row in tampered_rows:
        if row["prev_hash"] != current_hash:
            is_broken = True
            break
        expected = hashlib.sha256(
            row["prev_hash"] +
            f"{row['id']}|{row['actor_id']}|{row['event_type']}|{row['details']}|{row['created_at']}".encode("utf-8")
        ).digest()
        if row["row_hash"] != expected:
            is_broken = True
            break
        current_hash = row["row_hash"]

    assert is_broken is True, "Tampered row should have broken chain validation"

    # 3. Deletion detection: Removing middle row breaks prev_hash link
    deleted_chain = [rows[0], rows[2]]
    gap_detected = (deleted_chain[1]["prev_hash"] != deleted_chain[0]["row_hash"])
    assert gap_detected is True, "Deleted row should cause prev_hash gap"


# =============================================================================
# 7. Sensitive Data Redaction in Logging
# =============================================================================

def test_logging_redaction_filter():
    raw_message = (
        "User john.doe@cyberhub.my (phone: +6012-3456789) authenticated with "
        "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-ID and "
        'password="SecretPassword123!"'
    )
    redacted = redact_sensitive_string(raw_message)

    assert "john.doe@cyberhub.my" not in redacted
    assert "[EMAIL_REDACTED]" in redacted
    assert "+6012-3456789" not in redacted
    assert "[PHONE_REDACTED]" in redacted
    assert "Bearer eyJ" not in redacted
    assert "Bearer [TOKEN_REDACTED]" in redacted
    assert "SecretPassword123!" not in redacted
    assert "[REDACTED]" in redacted


def test_redacting_filter_log_record():
    record = logging.LogRecord(
        name="test",
        level=logging.INFO,
        pathname="",
        lineno=0,
        msg="API Key cyb_live_12345678abcdef leaked!",
        args=(),
        exc_info=None,
    )
    flt = RedactingFilter()
    flt.filter(record)
    assert "cyb_live_12345678abcdef" not in record.msg
    assert "[API_KEY_REDACTED]" in record.msg
