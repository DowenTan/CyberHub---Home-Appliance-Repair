# CyberHub Key Rotation & Secrets Runbook (C7.5)

This runbook specifies the step-by-step procedures to rotate each credential type used in the CyberHub platform. Treat any credential that appeared in code repositories, archives (`.7z`, `.zip`), or communication logs as permanently compromised.

---

## Quick Reference: Credential Types & Rotation Matrix

| # | Credential Type | Location / Scope | Impact of Compromise | Rotation Cadence |
|---|-----------------|------------------|----------------------|------------------|
| 1 | **Supabase Service Key** (`sb_secret_...`) | Backend only (`SUPABASE_SERVICE_ROLE_KEY`) | Critical: Full RLS bypass on database | Immediate on exposure; 90 days regular |
| 2 | **Supabase Anon / Publishable Key** | Frontend (`VITE_SUPABASE_ANON_KEY`) | Low: Client access bounded by RLS | On project migration or leak |
| 3 | **JWT Signing Secret / JWKS** | Backend (`JWT_SECRET`) & Supabase Auth | High: Forge arbitrary user tokens & roles | Immediate on exposure; 180 days regular |
| 4 | **Postgres Database Password** | Direct DB connection string (`postgres://...`) | Critical: Direct root database access | Immediate on exposure; 90 days regular |
| 5 | **Hosted Model API Keys** (e.g. Gemini) | Backend only (`GEMINI_API_KEY`) | Medium: API spend & quota exhaustion | Immediate on exposure; 90 days regular |
| 6 | **Payment Gateway Secrets** | Backend only (e.g. Curlec, ToyyibPay, Stripe) | High: Unauthorized refund/dispute manipulation | Immediate on exposure; 90 days regular |
| 7 | **Expo Push Notification Credentials** | Backend only (`EXPO_ACCESS_TOKEN`) | Medium: Spam notifications to app users | Immediate on exposure |

---

## 1. Supabase Service Role Secret Key

1. **Dashboard**: Go to [Supabase Dashboard](https://supabase.com/dashboard) → Project `vmyqaamoejjkwfahbpxr` → **Project Settings** → **API**.
2. **Rotate**: In **Project API keys**, click **Rotate** on the `service_role` key.
3. **Deploy Backend**: Update `SUPABASE_SERVICE_ROLE_KEY` in backend hosting environment variables (or `backend/.env` in dev) and restart FastAPI.
4. **Verify**:
   ```bash
   python scripts/doctor.py
   # Must return status ok
   ```
5. **Verify Revocation**: Test old key via curl; ensure it receives `401 Unauthorized`.

---

## 2. Supabase Publishable / Anon Key

1. **Dashboard**: Navigate to **Project Settings** → **API** → Click **Rotate** on the `anon` / `publishable` key.
2. **Deploy Frontend**: Update `VITE_SUPABASE_ANON_KEY` in frontend build pipeline / environment variables and trigger rebuild:
   ```bash
   npm run build --prefix client
   ```
3. **Verify**: Open dashboard login page; verify connection and public session fetch.

---

## 3. JWT Signing Secret

1. **Dashboard**: Navigate to **Project Settings** → **API** → **JWT Settings**.
2. **Generate**: Click **Generate new JWT Secret**.
3. **Deploy Backend**: Update `JWT_SECRET` in backend host environment variables.
4. **Notice**: Rotating the JWT secret immediately invalidates all active sessions. Users will be required to re-authenticate on their next request.

---

## 4. PostgreSQL Database Password

1. **Dashboard**: Navigate to **Project Settings** → **Database** → **Database password**.
2. **Reset**: Click **Reset database password**; generate a high-entropy string (≥ 32 chars).
3. **Deploy Backend / Migration Runners**: Update `DATABASE_URL` in backend and CI migration secrets.
4. **Verify**: Run `python scripts/doctor.py` and run local migration verification test:
   ```bash
   pytest backend/tests/test_migration_ai_diagnostics.py -v
   ```

---

## 5. Hosted Model Keys (e.g. Google Gemini API)

1. **Console**: Navigate to [Google AI Studio](https://aistudio.google.com/) → **Get API key**.
2. **Create & Revoke**: Generate a new API key, restrict it to Gemini API, and delete the prior key.
3. **Deploy Backend**: Update `GEMINI_API_KEY` in backend hosting environment.
4. **Verify**: Trigger `/api/admin/diagnostics/health` and verify provider returns `healthy`.

---

## 6. Payment Gateway Secrets

1. **Gateway Portal**: Log in to payment gateway merchant portal (e.g., Stripe, Curlec, ToyyibPay).
2. **API Keys**: Under **Developers / API Keys**, generate a new Restricted Secret Key (permissions: charges, refunds).
3. **Webhooks**: Create a new Webhook endpoint signing secret.
4. **Deploy Backend**: Update `PAYMENT_GATEWAY_SECRET` and `PAYMENT_WEBHOOK_SECRET`.
5. **Revoke**: Revoke old gateway key once the new key processes the first live transaction.

---

## 7. Expo Push Notification Credentials

1. **Expo Portal**: Navigate to [expo.dev](https://expo.dev/) → Project settings → **Access Tokens**.
2. **Generate Token**: Create new token named `CyberHub-Production-Push`.
3. **Revoke Old**: Delete the exposed token.
4. **Deploy Backend**: Set `EXPO_ACCESS_TOKEN` in backend environment.
5. **Verify**: Send a test notification to admin device via `/api/admin/notifications/test`.

---

## 8. Git History Scrubbing (`git filter-repo`)

If any secret was committed to git history:
```bash
# 1. Install tool
pip install git-filter-repo

# 2. Scrub specific string
git filter-repo --replace-text expressions.txt --force

# 3. Force push all branches and tags
git push origin --force --all
git push origin --force --tags
```
*(Always rotate the active key in the provider first; scrubbing history does not protect already-leaked credentials).*
