# Backend Hardening Checklist & Security Verification (C6)

This document provides a line-by-line verification checklist for the production hardening applied to the CyberHub FastAPI backend.

---

## Hardening Verification Matrix

| Area | Security Requirement | Status | Implementation Reference | Automated Test Reference |
|---|---|:---:|---|---|
| **Host Binding** | Bind to `127.0.0.1` by default in dev; LAN access via explicit `DEV_HOST=0.0.0.0`. |  | [client/start-dev.js](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/client/start-dev.js#L65-L71) | Verified via `start-dev.js` |
| **CORS Controls** | Strict allow-list from `CORS_ORIGINS`; localhost port wildcard regex disabled in production (`IS_PROD`). |  | [backend/main.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/main.py#L48-L64) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py) |
| **Security Headers** | `nosniff`, `DENY`, `same-origin`, restrictive `Permissions-Policy`, strict `CSP`, and `HSTS` on production. |  | [backend/core/hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/hardening.py#L160-L180) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L70-L110) |
| **Request Correlation** | Unique `X-Request-ID` generated/propagated across all request/response cycles and error logs. |  | [backend/core/hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/hardening.py#L125-L130) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L170-L210) |
| **Payload Size Capping** | 1 MB cap on JSON requests; 10 MB cap on media uploads; returns HTTP 413. |  | [backend/core/hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/hardening.py#L131-L150) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py) |
| **Rate Limiting** | Sliding window rate limiter with tiered limits (Auth 10/min, AI 20/min, Media 30/min, General 120/min) & `Retry-After`. |  | [backend/core/hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/hardening.py#L50-L105) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L70-L105) |
| **Upload Magic Bytes** | Strict binary header inspection for JPEG, PNG, WebP, and PDF; rejects spoofed extensions (HTTP 400). |  | [backend/core/hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/hardening.py#L25-L48) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L20-L65) |
| **Random Storage Names** | Uploaded media stored under CSPRNG UUID names (`<uuid>.<ext>`) to prevent directory traversal and file overwrites. |  | [backend/routers/media.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/routers/media.py#L100-L115) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L60-L65) |
| **API Docs Protection** | `/docs`, `/redoc`, and `/openapi.json` are completely disabled when `ENV=production`. |  | [backend/main.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/main.py#L38-L44) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L120-L155) |
| **Central Exception Safety** | Global exception handlers intercept all database/server errors; zero stack traces, SQL, or passwords leaked. |  | [backend/core/hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/hardening.py#L190-L245) | [test_hardening.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_hardening.py#L160-L230) |
| **Log Redaction** | `RedactingFilter` automatically scrubs Bearer tokens, API keys, passwords, emails, and phone numbers from all log records. |  | [backend/core/logging_filter.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/core/logging_filter.py#L15-L55) | [test_crypto_security.py](file:///c:/Users/User/Code%20Projects/CyberHub%20Vite/backend/tests/test_crypto_security.py#L285-L330) |

---

## Running the Security Smoke Test

To verify a running CyberHub API server against the security baseline:

```bash
# 1. Start the backend
uvicorn main:app --host 127.0.0.1 --port 8000

# 2. Run the security smoke suite
bash scripts/security_smoke.sh http://127.0.0.1:8000
```
