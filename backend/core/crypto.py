"""Cryptographic Primitives & Verification for CyberHub (C5).

Implements:
1. High-entropy API key generation (secrets.token_urlsafe) and HMAC-SHA256 peppering with constant-time verification.
2. Human-chosen PIN hashing using Argon2id (OWASP recommended parameters: 64MB memory, 3 iterations, 4 lanes).
3. Webhook HMAC-SHA256 signature verification over raw body bytes with timestamp tolerance and anti-replay checks.
4. Streaming SHA-256 file hashing for evidentiary media and document integrity.
"""

import hashlib
import hmac
import os
import secrets
import time
from typing import Any, Dict, List, Optional, Tuple, Union

from cryptography.hazmat.primitives.kdf.argon2 import Argon2id

API_KEY_PEPPER = os.environ.get("API_KEY_PEPPER", "cyberhub-static-api-key-pepper-32b-secret-2026")
WEBHOOK_SECRET = os.environ.get("PAYMENT_WEBHOOK_SECRET", "whsec_cyberhub_payment_gateway_sample_secret_key")


# =============================================================================
# 1. API Keys & Token Management (HMAC-SHA256 + Server Pepper)
# =============================================================================

def hash_api_token(token: str, pepper: Union[str, bytes] = API_KEY_PEPPER) -> bytes:
    """Hash an API key using HMAC-SHA256 with a secret server-side pepper."""
    p_bytes = pepper if isinstance(pepper, bytes) else pepper.encode("utf-8")
    return hmac.new(p_bytes, token.encode("utf-8"), hashlib.sha256).digest()


def verify_api_key(token: str, stored_hash: bytes, pepper: Union[str, bytes] = API_KEY_PEPPER) -> bool:
    """Verify raw token against stored HMAC hash in constant time."""
    if not token or not stored_hash:
        return False
    computed = hash_api_token(token, pepper=pepper)
    return hmac.compare_digest(computed, bytes(stored_hash))


def generate_api_key(
    name: str,
    scopes: Optional[List[str]] = None,
    created_by: Optional[str] = None,
    expires_in_days: int = 90,
) -> Tuple[Dict[str, Any], str]:
    """Generate a high-entropy 32-byte API key.

    Returns:
        (record_dict, plaintext_token)
    The plaintext_token is revealed only once and NEVER stored.
    """
    token = f"ch_{secrets.token_urlsafe(32)}"
    key_prefix = token[:8]
    key_hash = hash_api_token(token)

    now = time.time()
    expires_at = now + (expires_in_days * 86400)

    import uuid
    from datetime import datetime, timezone

    record = {
        "id": str(uuid.uuid4()),
        "name": name,
        "key_prefix": key_prefix,
        "key_hash": key_hash,
        "scopes": scopes or ["read:orders"],
        "created_by": created_by,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "expires_at": datetime.fromtimestamp(expires_at, timezone.utc).isoformat(),
        "revoked_at": None,
    }

    return record, token


def verify_api_key_token(token: str, candidate_record: Dict[str, Any]) -> bool:
    """Verify an API key token against a stored record in constant time."""
    if not token or not candidate_record:
        return False

    # Check revocation
    if candidate_record.get("revoked_at") is not None:
        return False

    # Check expiration
    expires_at_str = candidate_record.get("expires_at")
    if expires_at_str:
        from datetime import datetime, timezone
        try:
            expires_dt = datetime.fromisoformat(expires_at_str.replace("Z", "+00:00"))
            if datetime.now(timezone.utc) > expires_dt:
                return False
        except Exception:
            pass

    # Constant-time comparison
    computed_hash = hash_api_token(token)
    stored_hash = candidate_record.get("key_hash")

    if isinstance(stored_hash, str) and stored_hash.startswith("\\x"):
        stored_hash = bytes.fromhex(stored_hash[2:])
    elif isinstance(stored_hash, str):
        stored_hash = bytes.fromhex(stored_hash)

    if not isinstance(stored_hash, (bytes, bytearray)):
        return False

    return hmac.compare_digest(computed_hash, bytes(stored_hash))


# =============================================================================
# 2. Human-Chosen Secrets (Argon2id for PINs)
# =============================================================================

def hash_pin(pin: str, salt: Optional[bytes] = None) -> Tuple[str, str]:
    """Hash a numeric or alphanumeric PIN using Argon2id.

    Parameters:
        length=32, iterations=3, lanes=4, memory_cost=65536 (64 MB)
    Returns:
        (hash_hex, salt_hex)
    """
    if salt is None:
        salt = secrets.token_bytes(16)

    kdf = Argon2id(
        salt=salt,
        length=32,
        iterations=3,
        lanes=4,
        memory_cost=65536,
    )
    derived = kdf.derive(pin.encode("utf-8"))
    return derived.hex(), salt.hex()


def verify_pin(pin: str, salt_hex: str, expected_hash_hex: str) -> bool:
    """Verify an Argon2id PIN in constant time."""
    try:
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(expected_hash_hex)
        kdf = Argon2id(
            salt=salt,
            length=32,
            iterations=3,
            lanes=4,
            memory_cost=65536,
        )
        kdf.verify(pin.encode("utf-8"), expected)
        return True
    except Exception:
        return False


# =============================================================================
# 3. Webhook Signature Verification (HMAC-SHA256 over raw body)
# =============================================================================

def generate_webhook_signature(
    raw_body: bytes,
    timestamp_header: str,
    secret: str = WEBHOOK_SECRET,
) -> str:
    """Compute HMAC-SHA256 signature for test gateway webhooks."""
    to_sign = f"{timestamp_header}.".encode("utf-8") + raw_body
    return hmac.new(secret.encode("utf-8"), to_sign, hashlib.sha256).hexdigest()


def verify_webhook_signature(
    raw_body: bytes,
    signature_header: str,
    timestamp_header: str,
    secret: str = WEBHOOK_SECRET,
    tolerance_seconds: int = 300,
) -> bool:
    """Verify payment gateway webhook signature with 5-minute replay window tolerance."""
    if not signature_header or not timestamp_header:
        return False

    # Timestamp verification
    try:
        req_ts = float(timestamp_header)
        current_ts = time.time()
        if abs(current_ts - req_ts) > tolerance_seconds:
            return False  # Expired or future timestamp (anti-replay)
    except ValueError:
        return False

    # Compute expected signature: HMAC-SHA256(secret, timestamp + "." + raw_body)
    to_sign = f"{timestamp_header}.".encode("utf-8") + raw_body
    expected_sig = hmac.new(secret.encode("utf-8"), to_sign, hashlib.sha256).hexdigest()

    # Clean signature
    sig = signature_header.strip()
    if sig.startswith("sha256="):
        sig = sig[7:]

    # Timing-attack resistant constant-time comparison
    return hmac.compare_digest(expected_sig, sig)


# =============================================================================
# 4. File Integrity & Deduplication (Streaming SHA-256)
# =============================================================================

def compute_sha256(content: bytes) -> str:
    """Compute the SHA-256 hash of a file or byte buffer."""
    return hashlib.sha256(content).hexdigest()
