# CyberHub Role-Based Access Control (RBAC) Specification

## 1. Role Hierarchy & Matrix

CyberHub defines 7 system roles represented by PostgreSQL enum `public.app_role`. The staff operations dashboard is strictly reserved for staff members (`super_admin`, `admin`, `executive`, `hr_manager`, `technician`). External roles (`customer`, `logistics_partner`) are rejected with 403 Forbidden on staff endpoints.

| Feature / Domain | `super_admin` | `admin` | `executive` | `hr_manager` | `technician` | `customer` | `logistics_partner` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Command Center** | Full Read/Write | Full Read/Write (Scoped) | Read-Only | Read-Only | Denied | Denied | Denied |
| **Smart Orders (Read)** | Full | Branch-scoped | Global Read | Denied | Assigned Only | Denied | Denied |
| **Smart Orders (Write/Create)** | Full | Branch-scoped | Denied | Denied | Status updates only | Denied | Denied |
| **Technicians (Read)** | Full | Branch-scoped | Global Read | Full Read | Read Own | Denied | Denied |
| **Technicians (Write/Manage)** | Full | Branch-scoped | Denied | Full Write | Profile edit only | Denied | Denied |
| **Service Analytics** | Full | Branch-scoped | Full Read | Denied | Denied | Denied | Denied |
| **Price Settings (Read)** | Full | Full Read | Full Read | Denied | Denied | Denied | Denied |
| **Price Settings (Write)** | Full | Full Write | Denied | Denied | Denied | Denied | Denied |
| **Smart Dispatch & Assign** | Full | Branch-scoped | Denied | Denied | Denied | Denied | Denied |
| **AI Diagnostics Queue** | Full | Branch-scoped | Full Read | Denied | Assigned Only | Denied | Denied |
| **AI Copilot (Read/Chat)** | Full | Full | Read-Only | Denied | Denied | Denied | Denied |
| **AI Copilot (Write Proposals)** | Allowed | Allowed | Denied | Denied | Denied | Denied | Denied |
| **Invite Staff Members** | Any role / branch | Scoped role / branch | Denied | Denied | Denied | Denied | Denied |

---

## 2. Detailed Role Definitions

### 2.1. `super_admin`
- **Scope**: Global (bypasses all branch restrictions).
- **Capabilities**: Unrestricted read/write across all modules. Can invite and promote other `admin` and `super_admin` users, modify pricing catalogs, trigger AI self-tests, and execute database changes via Copilot.
- **MFA Requirement**: Authenticator Assurance Level 2 (`aal2` / TOTP) required for administrative write operations.

### 2.2. `admin`
- **Scope**: Scoped to assigned branches (`public.user_roles.branch_id`). If `branch_id IS NULL`, granted global multi-branch access.
- **Capabilities**: Full management of orders, technicians, and dispatch within branch scope. Can view pricing and propose/apply Copilot changes. Can invite staff members (`technician`, `hr_manager`, `executive`) within their assigned branch.
- **MFA Requirement**: `aal2` TOTP required on write endpoints.

### 2.3. `executive`
- **Scope**: Global company-wide read-only visibility.
- **Capabilities**: Can inspect revenue series, category performance, technician utilization, pricing catalogs, and diagnostics queues. All `POST`, `PUT`, `PATCH`, and `DELETE` operations are strictly blocked (403 Forbidden). Copilot operates in read-only informational mode with change proposals disabled.

### 2.4. `hr_manager`
- **Scope**: Human resources, technicians, certifications, and skill verifications.
- **Capabilities**: View, create, update, and manage technician profiles, licenses, and availability statuses. Access to financial data, pricing, customer orders, and smart dispatch is strictly forbidden.

### 2.5. `technician`
- **Scope**: Limited to own assigned jobs and profile.
- **Capabilities**: View repair requests assigned to their employee code; update job execution status via validated transitions; view diagnostic suggestions for active assignments.

### 2.6. `customer` & `logistics_partner`
- **Scope**: External client roles.
- **Capabilities**: Zero access to dashboard endpoints or staff APIs. Attempted dashboard logins are blocked at the edge and in `GET /api/me`.

---

## 3. Branch Scoping Architecture

Branch assignments are stored in `public.user_roles`:
```sql
CREATE TABLE public.user_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role public.app_role NOT NULL,
    branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
    CONSTRAINT uq_user_role_branch UNIQUE (user_id, role, branch_id)
);
```

- When `branch_id IS NULL`, the user is granted unrestricted enterprise-wide access.
- When `branch_id` is set to a UUID (e.g. `Penang Hub`), orders and technician queries are filtered using `require_branch_access()` dependencies:
```python
@router.get("/orders/{branch_id}")
async def list_branch_orders(
    branch_id: str,
    user: AuthenticatedUser = Depends(require_branch_access("branch_id"))
):
    ...
```

---

## 4. AI Copilot Permission Inheritance

The AI Copilot does not operate as an anonymous or elevated service account. It strictly inherits the credentials and permissions of the calling HTTP session:
- **Read commands** (`"Show pending orders"`, `"Check DB"`, `"Check PRT-045"`): Allowed for `super_admin`, `admin`, and `executive`.
- **Write commands** (`"Update markup to 50%"`, `"Set diagnostic fee to 65"`, `"Dispatch T-101"`): Restricted to `super_admin` and `admin`. If an `executive` sends a prompt requesting a database change, Copilot detects the read-only role and explicitly omits write proposals:
  > *"Permission denied: Modifying settings or proposing database changes requires Administrator privileges."*
- **Execution & Undo** (`POST /api/admin/copilot/changes/{id}/apply`, `POST /api/admin/copilot/changes/{id}/undo`): Enforces `require_role('super_admin', 'admin')` plus `require_mfa_write`.
