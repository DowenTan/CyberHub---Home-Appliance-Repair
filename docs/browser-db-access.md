# Browser Database Access Inventory & Migration Plan (C2)

## 1. Executive Summary

A critical security vulnerability exists where the Supabase service role key (`sb_secret_...`) was exposed in the browser bundle via `client/.env` (`VITE_SUPABASE_SERVICE_ROLE_KEY`) and `client/src/lib/supabaseClient.js`. In Vite applications, any variable prefixed with `VITE_` is statically inlined into public client JavaScript chunks during build.

Furthermore, `client/src/store/useDashboardStore.js` performs direct client-side database reads, updates, inserts, and deletes against multiple tables (`global_settings`, `spare_parts_catalog`, `profiles`, `repair_requests`, `technician_profiles`), bypassing backend validation, business logic, and audit trails.

This document inventories every direct browser database access and outlines the plan to move all data access behind typed FastAPI endpoints.

---

## 2. Direct Browser Database Access Inventory

| # | File | Line | Table / Target | Operation | Columns / Parameters | Current Backend Alternative / Status |
|---|------|------|----------------|-----------|----------------------|--------------------------------------|
| 1 | `client/src/lib/supabaseClient.js` | 1 | `@supabase/supabase-js` | `createClient` | Client initialization with `SUPABASE_URL` and `SUPABASE_KEY` (with service_role fallback) | To be restricted strictly to URL + anon/publishable key for Auth only |
| 2 | `client/src/store/useDashboardStore.js` | 199 | `global_settings` | `SELECT` (read) | `*` (diagnostic_fee, standard_labor_rate, emergency_multiplier) | `GET /api/admin/pricing/global` (exists in `price_settings.py`) |
| 3 | `client/src/store/useDashboardStore.js` | 220 | `spare_parts_catalog` | `SELECT` (read) | `*` ordered by `sku ASC` | `GET /api/admin/pricing/parts` (exists in `price_settings.py`) |
| 4 | `client/src/store/useDashboardStore.js` | 224 | `service_prices_matrix` | `SELECT` (fallback read) | `*` | Fallback legacy table; covered by `GET /api/admin/pricing/parts` |
| 5 | `client/src/store/useDashboardStore.js` | 343 | `profiles` | `SELECT` (read) | `id, full_name, phone, home_address` for technician user IDs | Include in `GET /api/admin/technicians` response (already joined in backend) |
| 6 | `client/src/store/useDashboardStore.js` | 449 | `global_settings` | `UPDATE` (write) | `diagnostic_fee`, `standard_labor_rate`, `emergency_multiplier` where `id = 1` | `PUT /api/admin/pricing/global` (exists in `price_settings.py`) |
| 7 | `client/src/store/useDashboardStore.js` | 490 | `spare_parts_catalog` | `UPDATE` (write) | `name, category, supplier_cost, markup_percentage, final_price, is_active` where `sku = ?` | `PATCH /api/admin/pricing/parts/{sku}` (exists in `price_settings.py`) |
| 8 | `client/src/store/useDashboardStore.js` | 520 | `spare_parts_catalog` | `INSERT` (write) | `sku, name, category, supplier_cost, markup_percentage, final_price, is_active` | `POST /api/admin/pricing/parts` (to be verified/added) |
| 9 | `client/src/store/useDashboardStore.js` | 541 | `profiles` | `SELECT` (read) | `id` (first customer id for dummy order creation) | Handled server-side in `POST /api/admin/orders` |
| 10 | `client/src/store/useDashboardStore.js` | 543 | `appliances` | `SELECT` (read) | `id` (first appliance id for dummy order creation) | Handled server-side in `POST /api/admin/orders` |
| 11 | `client/src/store/useDashboardStore.js` | 559 | `repair_requests` | `INSERT` (write) | `booking_number, issue_title, issue_description, urgency, status, customer_id, appliance_id` | `POST /api/admin/orders` (to be added) |
| 12 | `client/src/store/useDashboardStore.js` | 604 | `technician_profiles` | `INSERT` (write) | `employee_code, full_name, specialty, zone, phone_number, customer_comment, ...` | `POST /api/admin/technicians` (exists in `technicians.py`) |
| 13 | `client/src/store/useDashboardStore.js` | 634 | `repair_requests` | `UPDATE` (write) | `status = 'dispatched'` where `booking_number = ?` | `POST /api/admin/dispatch/assign` (exists in `dispatch.py`) |
| 14 | `client/src/store/useDashboardStore.js` | 635 | `technician_profiles` | `UPDATE` (write) | `availability_status = 'busy'` where `employee_code = ?` | `POST /api/admin/dispatch/assign` (exists in `dispatch.py`) |
| 15 | `client/src/store/useDashboardStore.js` | 655 | `repair_requests` | `DELETE` (delete) | where `booking_number = ?` | `DELETE /api/admin/orders/{id}` or `POST /api/admin/orders/{id}/cancel` |
| 16 | `client/src/store/useDashboardStore.js` | 680 | `repair_requests` | `UPDATE` (write) | `issue_description, status, urgency` where `booking_number = ?` | `PATCH /api/admin/orders/{id}` |
| 17 | `client/src/store/useDashboardStore.js` | 698 | `technician_profiles` | `DELETE` (delete) | where `employee_code = ?` | `DELETE /api/admin/technicians/{code}` (exists in `technicians.py`) |
| 18 | `client/src/store/useDashboardStore.js` | 735 | `technician_profiles` | `UPDATE` (write) | `full_name, specialty, zone, phone_number, certifications, bio, ...` | `PATCH /api/admin/technicians/{code}` (exists in `technicians.py`) |
| 19 | `client/src/store/useDashboardStore.js` | 753 | `spare_parts_catalog` | `DELETE` (delete) | where `sku = ?` | `DELETE /api/admin/pricing/parts/{sku}` (exists in `price_settings.py`) |

---

## 3. Migration & Implementation Plan

### Phase A: Complete Typed FastAPI Endpoints
Audit existing routers in `backend/routers/` to ensure all CRUD operations are covered with Pydantic validation:
1. **Pricing**:
   - `GET /api/admin/pricing/global` (exists)
   - `PUT /api/admin/pricing/global` (exists)
   - `GET /api/admin/pricing/parts` (exists)
   - `POST /api/admin/pricing/parts` (ensure exists & tested)
   - `PATCH /api/admin/pricing/parts/{sku}` (exists)
   - `DELETE /api/admin/pricing/parts/{sku}` (exists)
2. **Technicians**:
   - `GET /api/admin/technicians` (exists, returns joined profile info)
   - `POST /api/admin/technicians` (exists)
   - `PATCH /api/admin/technicians/{code}` (exists)
   - `DELETE /api/admin/technicians/{code}` (exists)
3. **Smart Orders & Dispatch**:
   - `GET /api/admin/orders` (exists in `smart_orders.py`)
   - `POST /api/admin/orders` (add typed endpoint with Pydantic schema)
   - `PATCH /api/admin/orders/{id}` (add typed update endpoint)
   - `DELETE /api/admin/orders/{id}` (add typed cancel/delete endpoint)
   - `POST /api/admin/dispatch/assign` (exists in `dispatch.py`)

### Phase B: Frontend API Layer & Store Decoupling
1. **`client/src/lib/api.js`**: Add explicit helper functions:
   - `createOrder(orderData)`
   - `updateOrder(id, orderData)`
   - `deleteOrder(id)`
   - `createSparePart(partData)`
   - `updateSparePart(sku, partData)`
   - `deleteSparePart(sku)`
   - `createTechnician(techData)`
   - `updateTechnician(code, techData)`
   - `deleteTechnician(code)`
   - `assignDispatch(orderId, techCode)`
2. **`useDashboardStore.js`**:
   - Remove all `supabase.from(...)` and `executeBackendCrud(...)` calls.
   - Replace with calls to `api.js` methods.
   - Make `fetchSupabaseData()` call `apiFetch(...)` exclusively.
   - Bump persisted store version to `cyberhub-dashboard-state-v10`.

### Phase C: Secret Key Elimination & Guardrails
1. Remove `VITE_SUPABASE_SERVICE_ROLE_KEY` from `client/.env` and `client/.env.example`.
2. Clean `client/src/lib/supabaseClient.js`:
   - Remove `VITE_SUPABASE_SERVICE_ROLE_KEY` and `VITE_SUPABASE_SECRET_KEY` fallbacks.
   - Ensure it only reads `VITE_SUPABASE_ANON_KEY` / `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Add `scripts/check-no-secrets.mjs`:
   - Scans `client/src`, `client/dist`, and `.env` files for `sb_secret_`, JWT with role `service_role`, or `VITE_*SERVICE_ROLE*` / `VITE_*SECRET*`.
   - Wire into `npm run build` in `client/package.json`.
4. Runbook for Key Rotation & History Cleansing:
   - Document procedure in `docs/key-rotation-runbook.md`.

---

## 4. Acceptance Criteria
- [x] All 19 direct browser table accesses inventoried.
- [ ] No `supabase.from` calls remain in `client/src/store/useDashboardStore.js`.
- [ ] No `sb_secret_` or service role keys present in `client/.env` or client source.
- [ ] Build verification script `scripts/check-no-secrets.mjs` executes and passes cleanly.
- [ ] All client tests pass with `npm run test --prefix client`.
