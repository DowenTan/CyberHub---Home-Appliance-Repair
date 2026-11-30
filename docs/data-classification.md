# Data Classification & Protection Architecture (C5)

This document establishes the data sensitivity tiers across CyberHub, the encryption requirements, and blind indexing rules.

---

## 1. Sensitivity Levels

| Level | Classification | Description | Handling & Storage Rules | Examples |
|---|---|---|---|---|
| **L4** | **Restricted / Critical PII** | Secrets, authentication credentials, government IDs, and payment card details. | **Do NOT store raw in application database.**<br>Use Supabase Auth, Vault, or PCI-DSS certified payment processors (Stripe/PayNet). | Passwords, TOTP seeds, full credit card numbers, CVVs, NRIC/MyKad IC numbers. |
| **L3** | **Confidential / Sensitive PII** | Customer financial data, API keys, bank account numbers, exact physical addresses. | Encrypt at rest; store hashed keys (HMAC-SHA256) or encrypted with Vault/pgcrypto. Exact match searches must use HMAC blind index. | API keys (`api_keys.key_hash`), technician payout bank details, exact customer street addresses. |
| **L2** | **Internal Operational** | Business-critical operational data, customer profiles, technician performance, repair records. | RLS enforced; tenant/branch isolation; access restricted to authenticated staff with role-based policies. | `profiles.email`, `repair_requests`, `invoices.amount`, `spare_parts.supplier_cost`. |
| **L1** | **Public** | Unrestricted public information. | Publicly readable or accessible via unauthenticated / customer discovery endpoints. | Public spare parts catalog (`spare_parts_public`), branch public addresses, repair categories. |

---

## 2. PII Minimization and Elimination Policy

1. **Payment Instruments**: CyberHub NEVER stores raw Credit/Debit card numbers (PANs) or Card Verification Values (CVV). All transactions occur via payment gateways (e.g. Stripe, FPX). Only gateway reference IDs (`gateway_event_id`, `charge_id`) and last 4 digits are recorded.
2. **National Identity Cards (NRIC / MyKad / IC)**:
   - System design strictly avoids collecting or storing national IC numbers for general customer accounts.
   - For technician onboarding verification, if ID verification is required by local Malaysian regulations, identity documents are verified via an ephemeral KYC provider (e.g. Onfido / Veriff) or stored in private encrypted object storage (`certifications` bucket) with signed expiring URLs (max 15 minutes TTL).

---

## 3. Cryptographic Blind Indexing Pattern

When an encrypted sensitive field (e.g., bank account number or phone number) must support exact-match searches without decrypting the entire table:

```
+-----------------------------------+
|  Original Value: "1234-5678-90"    |
+-----------------------------------+
                  |
        [HMAC-SHA256(blind_index_key)]
                  v
+-------------------------------------------------------+
|  Blind Index Column: "a1b2c3d4e5f6... (hex hash)"     |
+-------------------------------------------------------+
```

### Rules for Blind Indexing:
1. **Dedicated Key**: The blind indexing key MUST be distinct from table encryption keys and stored securely in environment variables (never committed to repository).
2. **Search Queries**: When looking up a record by value $V$, compute $\text{HMAC-SHA256}(K_{blind}, V)$ and execute an indexed exact-match lookup on the blind index column.
3. **No Range Queries**: Blind indexes preserve zero ordering or mathematical properties, completely mitigating frequency and sorting analysis attacks.

---

## 4. Column Classification Matrix

| Table | Column | Sensitivity Level | Protection Strategy |
|---|---|---|---|
| `public.api_keys` | `key_hash` | **L3** | HMAC-SHA256 with server pepper; token never stored. |
| `public.audit_logs` | `prev_hash`, `row_hash` | **L3** | SHA-256 Merkle chain; immutable triggers; no update/delete. |
| `public.spare_parts` | `supplier_cost` | **L2** | Hidden from public/customer via `public.spare_parts_public` view. |
| `public.repair_media` | `sha256` | **L2** | Streaming SHA-256; deduplication; tamper-evident verification. |
| `public.profiles` | `email`, `phone` | **L2** | Protected by RLS; tenant isolation; log redaction filter active. |
| `public.payments` | `gateway_event_id` | **L2** | Deduplicated via unique constraint to prevent replay attacks. |
