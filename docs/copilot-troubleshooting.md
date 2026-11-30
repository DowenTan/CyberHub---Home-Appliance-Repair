# Copilot Troubleshooting & Architecture Guide

This document records the investigation into why Copilot proposals appeared to approve in the UI but failed to persist to the database ("Copilot approves but nothing changes in the database"), along with our verification architecture, automated diagnostics, self-test endpoints, and rollback procedures.

---

## 1. Hypotheses Evaluated

| # | Hypothesis | How Tested | Result | Details |
|---|------------|------------|--------|---------|
| **H1** | Old backend process running without latest edits | Tested process uptime and verified if endpoint reloaded code changes | **Contributing Factor** | In local development, if Uvicorn was running without `--reload` or hung, newly added endpoints returned 404 or old logic executed. Restarting ensures fresh module state. |
| **H2** | Python exception swallowed silently in apply flow | Checked `ai_copilot.py` and `copilot/engine.py` exception handlers | **Ruled Out** | The backend routes were catching exceptions and raising HTTP 500, but error messages were not cleanly parsed or rendered on frontend proposal cards. |
| **H3** | `copilot_setup.sql` never executed against database | Inspected Supabase database schema and migrations for `copilot_changes`, `copilot_policy`, and functions `copilot_propose`, `copilot_apply`, `copilot_undo` | **CONFIRMED PRIMARY CAUSE** | The SQL functions and tracking tables (`copilot_changes`, `copilot_policy`) were not applied to the remote database. Any RPC call returned `PGRST202: Could not find the function public.copilot_apply in the schema cache`. |
| **H4** | RLS policy blocking service_role or authenticated user | Evaluated `copilot_changes` table grants and RLS rules | **Ruled Out** | Backend uses Supabase service_role key which bypasses RLS; however, missing grants for `service_role` on custom functions caused initial execution errors. |
| **H5** | Transaction rollback or write conflict | Tested concurrency and SQL exception handling inside `copilot_apply` | **Ruled Out** | `copilot_apply` uses an explicit PL/pgSQL function block with row-locking (`FOR UPDATE`) on the proposal row; no conflicting transactions were found. |
| **H6** | UI reading from stale cached store / optimistic state | Inspected Zustand `useDashboardStore` and proposal approval handler | **CONFIRMED CONTRIBUTING CAUSE** | `useDashboardStore` persists state to `localStorage` (`cyberhub-dashboard-state-v8`). The UI marked cards as "Applied" optimistically without re-fetching or verifying the updated record in the database. |
| **H7** | Two different Supabase instances (backend vs client) | Compared `VITE_SUPABASE_URL` in `client/.env` and `SUPABASE_URL` in `backend/.env` | **Ruled Out** | Both environments were configured with the identical project URL (`vmyqaamoejjkwfahbpxr.supabase.co`). |
| **H8** | Dynamic SQL injection or identifier syntax error | Checked table and column sanitization in `copilot_apply` | **Ruled Out** | The dynamic SQL in `copilot_apply` quotes identifiers using `quote_ident(col)` and casts JSONB values according to target data types. |

---

## 2. Permanent Fixes Implemented

1. **Idempotent SQL Schema & Migrations**:
   - Packaged full schema, policy, and functions into `copilot_setup.sql` at root and `supabase/migrations/20261110211500_copilot_setup.sql`.
   - Creates `copilot_policy` whitelist, `copilot_changes` audit log, `copilot_db_summary()`, `copilot_propose()`, `copilot_apply()`, and `copilot_undo()`.
2. **Backend Verification Loop (`verify_change`)**:
   - `apply_change()` in `backend/copilot/engine.py` re-reads the database row immediately after `copilot_apply()` to guarantee the target column contains the expected value before reporting success.
   - Endpoint `GET /api/admin/copilot/changes/{change_id}/verify` returns whether the change is verified in the live database.
3. **Structured RPC Logging & Error Mapping**:
   - PostgREST error codes (e.g., `42883` undefined function, `42501` insufficient privilege, `PGRST202` schema cache missing) are mapped to meaningful HTTP codes and structured logs without leaking secrets.
4. **Card-Level Error Reporting & Database Verification Badges**:
   - `AdminCopilot.jsx` renders server errors directly inside the failed proposal card.
   - On successful apply, the card displays `✓ Verified in database: <field> = <value>` or warns `⚠ Saved but not visible: check the data refresh`.
5. **Fresh Store State**:
   - Bumped `useDashboardStore` persistence version to `cyberhub-dashboard-state-v9` to purge stale cached client state.

---

## 3. The 9-Step Self-Test Diagnostic Suite

The self-test runs an automated end-to-end round-trip against the database and returns a step-by-step diagnostic breakdown.

### Steps Executed:
1. **read**: Reads the lowest SKU from `spare_parts_catalog`.
2. **sql installed**: Verifies `copilot_db_summary()` executes successfully.
3. **policy rows exist**: Asserts `copilot_policy` has at least one active policy rule.
4. **propose**: Creates a proposal to increment the markup percentage by +1.0%.
5. **apply**: Applies the proposal via `copilot_apply()`.
6. **verify applied**: Executes a separate SQL query to confirm the database column actually changed.
7. **undo**: Executes `copilot_undo()` to revert the change.
8. **verify restored**: Executes a separate SQL query to confirm the markup percentage returned to its original value.
9. **final status**: Checks `copilot_changes` to verify the proposal record is in `undone` status.

### Running the Self-Test

#### Option A: Via Python Doctor Script
```bash
python scripts/doctor.py
```

#### Option B: Via cURL
```bash
curl -X POST http://localhost:8000/api/admin/copilot/selftest \
  -H "Content-Type: application/json"
```

#### Option C: Via UI
Click the **Self-test** button located in the Copilot Chat Header (`AdminCopilot.jsx`).

---

## 4. Proposal UI Card States

| State | Badge / Appearance | Meaning |
|-------|--------------------|---------|
| `pending` | Amber button: **Apply change** | Proposal proposed by Copilot; waiting for admin review. |
| `applying` | Blue spinner: **Applying...** | Currently executing `copilot_apply` and verifying DB write. |
| `applied` | Green badge: `✓ Applied` + `✓ Verified in database: <field> = <val>` | Change applied and independently verified in database. |
| `failed` | Red error box with error message + **Retry** button | Write failed; exact database/server error surfaced on card. |
| `undone` | Gray badge: `↺ Undone` | Change reverted by admin or test harness; original values restored. |

---

## 5. Rollback Procedures & Undo Semantics

### `copilot_undo(p_change_id uuid, p_force boolean DEFAULT false)`

- **Safety Checks**:
  1. Proposal must currently have status `applied`.
  2. Change must have occurred within the last 7 days (`applied_at >= now() - interval '7 days'`).
  3. Unless `p_force = true`, the function checks if the target record has been modified by another operation since `applied_at`.
- **Restoration**:
  - Restores previous column values from `before_state` JSONB.
  - Updates `status` in `copilot_changes` to `undone` with `undone_at = now()`.

### Example Manual Reversion via SQL:
```sql
SELECT public.copilot_undo('11111111-2222-3333-4444-555555555555', true);
```
