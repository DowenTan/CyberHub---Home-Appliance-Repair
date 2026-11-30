# Cryptographic Decisions and Architecture (C5)

This document explains the cryptographic algorithms, parameter selections, and architectural rationale adopted across CyberHub.

---

## 1. Passwords (Supabase Auth)
- **Mechanism**: Delegated entirely to Supabase Auth (GoTrue).
- **Rationale**: Custom password hashing introduces significant risk of timing vulnerabilities, poor parameter tuning, and maintenance burden. Supabase Auth natively leverages hardened bcrypt with per-user salt and provides enterprise features.
- **Recommended Supabase Auth Settings**:
  - Minimum password length: **12 characters**.
  - Leaked password protection: **Enabled** (HIBP check).
  - Email confirmation: **Required** for customer self-signup.
  - Multi-Factor Authentication: **Enforced** (`aal2` TOTP) for administrative write operations.
  - Seed users: No fake bcrypt hashes in seed files. Production/admin users must be provisioned via `scripts/create_first_super_admin.py` or the Supabase Admin API.

---

## 2. API Keys & Integration Tokens
- **Algorithm**: `secrets.token_urlsafe(32)` generated token; **HMAC-SHA256(server_pepper, token)** for storage.
- **Lookup**: Truncated 8-character prefix (`key_prefix = token[:8]`).
- **Comparison**: `hmac.compare_digest` (constant-time).
- **Rationale**:
  - Full API keys are 256 bits of CSPRNG entropy (`secrets.token_urlsafe(32)`).
  - High-entropy tokens do not require computationally slow memory-hard key derivation functions like Argon2 or bcrypt. Instead, a fast keyed hash (HMAC-SHA256) with a server pepper stored in environment variables (`API_KEY_PEPPER`) provides pre-image resistance and database breach resilience without causing CPU denial-of-service under heavy API load.
  - Prefix-based lookup prevents full-table scanning while only storing HMAC hashes.

---

## 3. Human-Chosen Secrets (Technician PINs)
- **Algorithm**: **Argon2id** (`cryptography.hazmat.primitives.kdf.argon2.Argon2id`).
- **OWASP Recommended Parameters**:
  - Memory cost: **65,536 KiB (64 MB)**
  - Iterations: **3**
  - Parallelism: **4 lanes**
  - Tag length: **32 bytes**
  - Salt: **16 CSPRNG bytes** per user (`secrets.token_bytes(16)`)
- **Rationale**:
  - Human-chosen PINs and passcodes possess extremely low entropy (often 4-8 digits or simple words).
  - Fast hashes (like SHA-256 or MD5) allow billions of guesses per second on consumer GPUs. Argon2id is memory-hard and GPU-resistant, providing optimal resistance against offline dictionary and rainbow-table attacks.
  - Constant-time verification is enforced via `kdf.verify()`.

---

## 4. Payment Gateway Webhook Verification
- **Algorithm**: **HMAC-SHA256** over raw payload bytes (`timestamp + "." + raw_body`).
- **Timestamp Tolerance**: **300 seconds (5 minutes)** sliding window.
- **Replay Protection**:
  - Composite unique constraint `UNIQUE (gateway_name, gateway_event_id)` in `public.payments`.
  - In-memory event cache and DB-backed deduplication.
- **Timing Attack Defense**: `hmac.compare_digest` ensures constant-time verification.
- **Fail Closed**: Any missing header, unparseable timestamp, or signature discrepancy immediately returns HTTP 401 without parsing payload details.

---

## 5. File Integrity & Media Evidence
- **Algorithm**: **SHA-256** computed streaming server-side.
- **Application**:
  - Repair evidence media (`repair_media.sha256`).
  - Appliance schematics and compliance documents (`appliance_documents.sha256`).
- **Rationale**:
  - In dispute or warranty claims, repair photographs serve as legal evidence.
  - Streaming SHA-256 calculation guarantees tamper evidence without loading large video/photo files entirely into RAM.
  - Recomputable on demand via `GET /api/media/verify/{media_id}`.
  - Rejects duplicate uploads per repair request to save storage and prevent duplicate evidence injection.

---

## 6. Tamper-Evident Merkle-Chained Audit Log
- **Mechanism**: Recursive SHA-256 Merkle chain computed in a PostgreSQL `BEFORE INSERT` trigger.
- **Chain Formula**:
  $$\text{row\_hash} = \text{SHA256}(\text{prev\_hash} \,||\, \text{id} \,||\, \text{actor\_id} \,||\, \text{event\_type} \,||\, \text{details} \,||\, \text{created\_at})$$
- **Concurrency**: `pg_advisory_xact_lock(hashtext('cyberhub_audit_chain_lock'))` serializes chain updates without deadlocks.
- **Immutability**:
  - Trigger `trg_prohibit_audit_log_mutation` raises an exception on any `UPDATE` or `DELETE`.
  - `REVOKE UPDATE, DELETE ON public.audit_logs FROM PUBLIC, anon, authenticated;`
- **Verification**: `verify_audit_chain(from_id, to_id)` recomputes hashes chronologically and detects any deleted rows (gap in prev_hash link) or altered rows (hash mismatch).

---

## 7. Log Redaction
- **Filter**: `backend.core.logging_filter.RedactingFilter`.
- **Target Fields**: Bearer tokens, API keys, passwords, email addresses, credit card numbers, phone numbers.
- **Rationale**: Prevents accidental leakage of credential tokens or PII into standard output, centralized log forwarders (e.g. Datadog, CloudWatch), or exception trackers (e.g. Sentry).
