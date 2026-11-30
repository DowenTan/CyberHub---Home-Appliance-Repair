# Row-Level Security (RLS) & Storage Access Control Specification

## 1. Overview & Security Model

CyberHub enforces a strict defense-in-depth posture:
1. **API Layer**: FastAPI endpoints authenticate requests, resolve user roles, and enforce RBAC and MFA policies before database queries occur.
2. **Database Layer (RLS)**: PostgreSQL Row-Level Security (RLS) is enabled on **100% of tables in the `public` schema**. Even if an attacker directly accesses the Supabase REST or GraphQL endpoint using the publishable/anon key, they cannot view, modify, or delete data belonging to other users.
3. **Backend Bypass**: The FastAPI backend communicates using the Supabase `service_role` key, which legitimately bypasses RLS for system operations.

---

## 2. Row-Level Security Policy Matrix

| Table Name | Operations | Allowed Roles / Scope | Condition / USING Clause |
| :--- | :---: | :---: | :--- |
| `public.profiles` | `SELECT` | Owner or Staff | `id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.profiles` | `UPDATE` | Owner (self) | `id = (SELECT auth.uid())` *(Prevented from altering `account_status`)* |
| `public.user_roles` | `SELECT` | Owner (self) | `user_id = (SELECT auth.uid())` |
| `public.user_roles` | Writes | Backend Service Role | *No client policies; protected by trigger* |
| `public.addresses` | `ALL` | Owner (self) | `user_id = (SELECT auth.uid())` |
| `public.appliances` | `SELECT` | Owner or Staff | `owner_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.appliances` | `INSERT`, `UPDATE`| Owner (self) | `owner_id = (SELECT auth.uid())` |
| `public.appliance_documents` | `SELECT` | Owner or Staff | `user_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.appliance_documents` | `INSERT` | Owner (self) | `user_id = (SELECT auth.uid())` |
| `public.repair_requests` | `SELECT` | Customer or Staff | `customer_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.repair_requests` | `INSERT` | Customer (own) | `customer_id = (SELECT auth.uid())` |
| `public.repair_requests` | `UPDATE` | Admin / Super Admin | Branch-scoped via `public.branch_in_scope(branch_id)` |
| `public.repair_requests` | `DELETE` | Backend Service Role | *No client policy* |
| `public.repair_media` | `SELECT` | Uploader or Staff | `uploader_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.repair_media` | `INSERT` | Uploader (own) | `uploader_id = (SELECT auth.uid())` |
| `public.reviews` | `SELECT` | Public / Staff | `is_visible = true OR user_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.reviews` | `INSERT`, `UPDATE`| Author (self) | `user_id = (SELECT auth.uid())` |
| `public.notifications` | `ALL` | Recipient (self) | `user_id = (SELECT auth.uid())` |
| `public.user_devices` | `ALL` | Device Owner | `user_id = (SELECT auth.uid())` |
| `public.records` | `SELECT` | Owner or Staff | `user_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.job_assignments` | `SELECT` | Assigned Tech or Staff| `public.is_assigned_technician(repair_request_id) OR public.is_staff()` |
| `public.job_status_events` | `SELECT` | Assigned Tech or Staff| `public.is_assigned_technician(repair_request_id) OR public.is_staff()` |
| `public.technician_live_locations` | `SELECT` | Staff | `public.is_staff()` |
| `public.invoices` | `SELECT` | Customer or Staff | `customer_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.invoices` | Writes | Backend Service Role | *No client write policy* |
| `public.invoice_items` | `SELECT` | Customer or Staff | Tied to parent invoice owner |
| `public.payments` | `SELECT` | Customer or Staff | `customer_id = (SELECT auth.uid()) OR public.is_staff()` |
| `public.payments` | Writes | Backend Webhook Only | *No client write policy* |
| `public.technician_profiles` | `SELECT` | Authenticated | `(SELECT auth.role()) = 'authenticated'` |
| `public.technician_profiles` | `UPDATE` | Self or HR/Admin | `user_id = (SELECT auth.uid()) OR public.has_role('hr_manager') OR public.has_role('admin')` |
| `public.service_prices` | `SELECT` | Authenticated | Read-only matrix |
| `public.spare_parts_catalog`| `SELECT` | Authenticated | Read-only; clients view `spare_parts_public` (hiding cost) |
| `public.global_settings` | `SELECT` | Authenticated | Diagnostic fees & labor rates |
| `public.branches` | `SELECT` | Public / Authenticated | Regional hubs & branch directory |
| `public.appliance_categories` | `SELECT` | Public / Authenticated | Category registry |
| `public.skills` | `SELECT` | Public / Authenticated | Technician certification taxonomy |
| `public.audit_logs` | None | Service Role Only | **Zero client access** |
| `public.ai_*` | None | Service Role Only | **Zero client access** |
| `public.copilot_*` | None | Service Role Only | **Zero client access** |

---

## 3. Storage Buckets & Policies

Supabase storage is configured with private buckets using strict folder-level isolation:

| Bucket Name | Access | Max File Size | Allowed MIME Types | Storage Path Convention |
| :--- | :---: | :---: | :--- | :--- |
| `repair-media` | Private | 10 MB | JPEG, PNG, WebP, MP4 | `<user_id>/<repair_request_id>/<file>.<ext>` |
| `appliance-documents`| Private | 20 MB | PDF, JPEG, PNG | `<user_id>/<appliance_id>/<file>.<ext>` |
| `certifications` | Private | 10 MB | PDF, JPEG, PNG | `<user_id>/<cert_id>/<file>.<ext>` |
| `avatars` | Scoped | 5 MB | JPEG, PNG, WebP | `<user_id>/avatar.<ext>` |

### Storage Objects Policy Implementation
Objects enforce ownership by matching the first segment of the object path:
```sql
CREATE POLICY "storage_objects_owner_read" ON storage.objects
    FOR SELECT TO authenticated
    USING (
        (storage.foldername(name))[1] = (SELECT auth.uid())::text OR
        public.is_staff()
    );

CREATE POLICY "storage_objects_owner_insert" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        (storage.foldername(name))[1] = (SELECT auth.uid())::text
    );
```
Staff members generate time-limited HMAC signed URLs (`supabase.storage.createSignedUrl`) to view client evidence and documents.

---

## 4. Helper Security Functions

All helper functions use `SECURITY DEFINER`, pin `search_path = public, pg_temp`, and are declared `STABLE` for optimal query planner caching:

1. `public.has_role(p_role app_role) RETURNS boolean`:
   Evaluates whether the caller holds the specified role or `super_admin`.
2. `public.is_staff() RETURNS boolean`:
   Evaluates whether the caller holds any staff role (`super_admin`, `admin`, `executive`, `hr_manager`, `technician`).
3. `public.branch_in_scope(p_branch_id uuid) RETURNS boolean`:
   Evaluates branch multi-tenancy: returns `true` for `super_admin`, enterprise admins with `branch_id IS NULL`, or administrators assigned to `p_branch_id`.
4. `public.is_assigned_technician(p_repair_request_id uuid) RETURNS boolean`:
   Verifies whether the calling technician user is assigned to the given order.
5. `public.technician_update_job_status(p_repair_request_id, p_new_status, p_notes) RETURNS boolean`:
   Enforces state-machine validation (`dispatched` → `in_progress` → `completed` / `pending_parts`) and logs status transitions in `job_status_events`. Direct client updates on status columns are denied.

---

## 5. Privilege Escalation Prevention

To prevent client-side parameter tampering:
- **Profile Status Escalation Trigger** (`trg_prevent_profile_status_escalation`):
  Blocks non-service-role clients from altering `account_status` (e.g. attempting to unban or elevate accounts).
- **Role Assignment Escalation Trigger** (`trg_prevent_user_roles_client_mutation`):
  Blocks client-side `INSERT`, `UPDATE`, or `DELETE` on `public.user_roles`. Role assignments can only be created via the backend admin API (`POST /api/admin/users/invite`).
- **Financial Table Immutability**:
  Clients have zero write policies on `invoices`, `invoice_items`, and `payments`. All payment states are driven exclusively by verified backend payment gateway webhooks.

---

## 6. Verification: Zero Tables Without RLS

Run this query in Supabase SQL Editor or CI pipeline to verify that no public tables are left unprotected:

```sql
SELECT 
    schemaname,
    tablename,
    rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND rowsecurity = false;
```
**Expected Result**: `0 rows returned`.
