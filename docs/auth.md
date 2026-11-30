# CyberHub Authentication & JWT Verification Specification

## 1. Overview & Architecture

CyberHub employs **Supabase Auth (GoTrue)** as its central identity provider. User identities are registered in `auth.users`, synchronized with `public.profiles`, and assigned granular operational privileges via `public.user_roles`.

All staff data traffic between the Vite frontend and FastAPI backend is authenticated via cryptographically verified JSON Web Tokens (JWTs).

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Staff Member
    participant Browser as Browser Client
    participant Supa as Supabase Auth (GoTrue)
    participant API as FastAPI Backend
    participant DB as PostgreSQL DB

    Staff->>Browser: Enters email & password
    Browser->>Supa: auth.signInWithPassword()
    Supa-->>Browser: Session { access_token (JWT), refresh_token }
    Browser->>API: GET /api/me (Bearer JWT)
    API->>API: Verify JWT signature (HS256 / JWKS) & exp (leeway=30s)
    API->>DB: Query user_roles (Cached 60s)
    DB-->>API: roles: ['admin'], branch: ['SEL-01']
    API-->>Browser: UserMeResponse { is_staff: true, roles: ['admin'] }
    Browser->>Staff: Render Dashboard View
```

---

## 2. Token Structure & Verification (`backend/core/security.py`)

### 2.1. Signature Verification
- **Symmetric Verification**: Signs and verifies tokens using `SUPABASE_JWT_SECRET` using `HS256`.
- **Asymmetric Support (JWKS)**: Configurable against `<SUPABASE_URL>/auth/v1/.well-known/jwks.json` using `RS256`.
- **Constant-Time Cryptography**: HMAC comparisons use `hmac.compare_digest` to prevent timing attacks.

### 2.2. Claims Validation
1. **Clock Skew Tolerance**: `leeway=30` (30 seconds) accounts for microsecond time drift between Supabase auth servers and API clusters.
2. **Expiration (`exp`)**: Strict timestamp check. Expired tokens yield `401 Unauthorized` with `WWW-Authenticate: Bearer error="invalid_token"`.
3. **Audience (`aud`)**: Verifies audience contains `'authenticated'`.
4. **Subject (`sub`)**: Validates presence of user UUID.

### 2.3. Role & Branch Resolution Caching
To maintain sub-millisecond API response times and avoid querying `public.user_roles` on every request, roles and branch assignments are cached in an in-memory TTL dictionary for **60 seconds**:
```python
_ROLES_CACHE[user_id] = (time.time(), roles_list, branch_ids_list)
```
The cache is cleared immediately whenever an administrator changes user roles via `clear_roles_cache(user_id)`.

---

## 3. Multi-Factor Authentication (MFA / TOTP)

Supabase Auth tracks the Authenticator Assurance Level in the `aal` claim:
- `aal1`: Authenticated via primary factor (email + password).
- `aal2`: Authenticated via secondary factor (Time-based One-Time Password / TOTP).

### Server-Side Enforcement
Write endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) executed by users holding `super_admin` or `admin` roles enforce `user.aal == "aal2"` via the `require_mfa_write` dependency:
```python
@router.post("/global", dependencies=[Depends(require_role("super_admin", "admin")), Depends(require_mfa_write)])
async def update_global_prices(...):
    ...
```
If an administrative write operation is attempted without a valid TOTP session, the server returns:
```json
{
  "detail": "Forbidden: Multi-Factor Authentication (aal2) is required for administrative write operations"
}
```

---

## 4. Frontend Session Management & Idle Timeout

### 4.1. Browser Isolation
- Browser client imports `@supabase/supabase-js` using **strictly** the public publishable/anon key (`VITE_SUPABASE_ANON_KEY`).
- Secret role keys (`SUPABASE_SERVICE_ROLE_KEY`) are permanently banished from the client bundle (enforced by `scripts/check-no-secrets.mjs`).

### 4.2. 15-Minute Idle Timeout Guard
- Staff members handling confidential customer and financial records must not leave active sessions unattended.
- The `useIdleTimeout` hook tracks user input events (`mousemove`, `keydown`, `mousedown`, `touchstart`, `scroll`).
- **13 Minutes**: A neon warning modal (`IdleTimeoutModal`) appears displaying a 2-minute countdown timer.
- **Action**: The user can click *"Stay Signed In"* to reset activity timers and refresh token validity.
- **15 Minutes**: If no activity occurs, the session is terminated via `supabase.auth.signOut()`, and the user is redirected to `/login?reason=idle_timeout`.

---

## 5. Dev Mode Bypass Header (`X-Dev-User`)

In local development, automated integration tests and mock browsers can pass an `X-Dev-User` header.

**Strict Production Guardrail**:
```python
if ENV == "production":
    raise HTTPException(
        status_code=401,
        detail="Unauthorized: X-Dev-User bypass is strictly forbidden in production"
    )
if not is_localhost(client_host):
    raise HTTPException(
        status_code=403,
        detail="Forbidden: X-Dev-User is only accepted from localhost in development"
    )
```
- In production, `X-Dev-User` is completely ignored and blocked.
- In development, it only functions when the client IP is loopback (`127.0.0.1`, `localhost`, `::1`).

---

## 6. Supabase Project Dashboard Settings to Check

To ensure complete compliance with security policies, verify the following in the Supabase Dashboard:

1. **Disable Public Sign-ups**:
   - Navigate to **Authentication** -> **Providers** -> **Email**.
   - Ensure **"Enable Signups"** is **DISABLED / OFF**.
   - *Reason*: Staff accounts are invite-only. Staff must be invited via `POST /api/admin/users/invite` or `scripts/create_first_super_admin.py`.
2. **Password Security**:
   - Set **Minimum password length** to **12**.
   - Enable **"Prevent use of leaked passwords"** (validates against HaveIBeenPwned).
3. **MFA Configuration**:
   - Enable **App Authenticator (TOTP)** under **Authentication** -> **MFA**.
4. **Rate Limits**:
   - Default GoTrue rate limits: 30 email sign-in attempts per hour, 30 password reset emails per hour.

---

## 7. Role Walkthrough: Login -> Protected Call -> Forbidden Call

### 7.1. Walkthrough: `super_admin`
1. **Login**: User logs in as `superadmin@cyberhub.com` with password and TOTP code.
2. **Protected Call**: `GET /api/me` returns `{ "roles": ["super_admin"], "is_super_admin": true, "is_staff": true }`.
3. **Protected Mutation**: `PUT /api/admin/pricing/global` returns `200 OK` (prices updated).
4. **Scope**: Global (can access all branches).

### 7.2. Walkthrough: `admin` (Scoped to Selangor Branch)
1. **Login**: User logs in as `admin.selangor@cyberhub.com`.
2. **Protected Call**: `GET /api/admin/orders` returns orders for Selangor (`SEL-01`).
3. **Protected Mutation**: `POST /api/admin/dispatch/assign` succeeds for a Selangor job.
4. **Forbidden Call**: Attempting `POST /api/admin/users/invite` with `role: 'super_admin'` returns `403 Forbidden: Only super_admin can invite administrative personnel`.

### 7.3. Walkthrough: `executive`
1. **Login**: User logs in as `exec@cyberhub.com`.
2. **Protected Call**: `GET /api/admin/analytics/revenue` returns `200 OK` with full revenue history.
3. **Forbidden Call**: Attempting `POST /api/admin/pricing/global` returns `403 Forbidden: Insufficient privileges. Required role: super_admin, admin`.

### 7.4. Walkthrough: `hr_manager`
1. **Login**: User logs in as `hr@cyberhub.com`.
2. **Protected Call**: `GET /api/admin/technicians` and `PATCH /api/admin/technicians/TECH-01` return `200 OK`.
3. **Forbidden Call**: Attempting `GET /api/admin/analytics/revenue` returns `403 Forbidden`.

### 7.5. Walkthrough: `customer` (External)
1. **Login**: External customer logs in using mobile client credentials.
2. **Staff Call**: Attempting `GET /api/me` or any `/api/admin/*` endpoint returns `403 Forbidden: Insufficient privileges`.
3. **Dashboard Redirect**: Browser automatically routes to Access Denied view.
