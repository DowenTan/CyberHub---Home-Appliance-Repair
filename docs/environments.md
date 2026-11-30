# Multi-Environment Architecture & Deployment Guide (C7.4)

CyberHub operates three isolated environments to protect customer production data from development and staging experiments.

---

## 1. Environment Segregation Matrix

| Environment | Purpose | Supabase Project | Hosting & Deployment | Environment Variables Source |
|---|---|---|---|---|
| **Development** (`dev`) | Local iteration, unit tests, fast feedback | Local Supabase Docker or isolated dev cloud project | Localhost (`127.0.0.1:8000`, `127.0.0.1:5173`) | `.env` files (ignored in git) |
| **Staging** (`staging`) | Pre-release QA, end-to-end integration tests | Isolated Staging project (`cyberhub-staging`) | Cloud PaaS / Kubernetes staging namespace | Host/Container injected (e.g. Railway, Cloud Secrets) — **NO `.env` files** |
| **Production** (`production`) | Live operations for Malaysian customers | Isolated Production project (`cyberhub-prod`) | Production cluster behind TLS reverse proxy | Host/Container injected via Secret Manager — **NO `.env` files** |

---

## 2. Host-Injected Secrets in Staging & Production

In Staging and Production:
- **No `.env` files must ever exist on production filesystems or in production containers.**
- Secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, etc.) are injected directly into process environment variables by the container runner (e.g. Docker Secrets, AWS Secrets Manager, Kubernetes Secrets, or Railway Variables).
- FastAPI reads directly from `os.environ`.
- The frontend receives public parameters (`VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_ENV`) during the build step via CI environment flags.

---

## 3. Environment Indicator Banner

To prevent operational mistakes (e.g., executing test operations against production or mistaking development for live data), the dashboard includes an environment banner (`EnvironmentBanner.jsx`):
- **Development**: Displays an amber badge `DEV [vmyqaamoejjkwfahbpxr]` in the top header.
- **Staging**: Displays a blue badge `STAGING`.
- **Production**: Hidden or subtle green indicator to avoid cluttering staff operations.

---

## 4. Promotion & Migration Checklist

Before promoting code from Dev → Staging → Production:
1. All database migrations applied sequentially from `supabase/migrations/`.
2. Tests passing: backend unit tests, vitest suites, migration idempotent dry-run, and `check-no-secrets.mjs`.
3. Gitleaks scan returns 0 violations.
4. Database backups verified (Point-in-Time Recovery enabled on Production).
