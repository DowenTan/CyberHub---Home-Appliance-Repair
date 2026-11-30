# Database Migrations

This directory contains database schema migrations managed via the Supabase CLI workflow.

---

> [!WARNING]
> ### Critical Production Notice Regarding pgvector
> Migration `20261110110104_ai_diagnostics.sql` executes:
> ```sql
> CREATE EXTENSION IF NOT EXISTS vector;
> ```
> **Do not enable or deploy `pgvector` on the production database without prior confirmation and review.**
> On managed PostgreSQL / Supabase production instances, confirm that the `vector` extension is enabled in your database settings before running the migration, or ensure adequate memory / CPU sizing for HNSW vector index builds.

---

## Configuration & Constants

### Embedding Dimension Constant
The vector embedding dimension used across RAG tables is set to:
- **`EMBEDDING_DIM = 1024`**

Used in:
- `public.ai_case_embeddings.embedding` (`vector(1024)`)
- `public.ai_manual_chunks.embedding` (`vector(1024)`)

To change the embedding dimension to another model's output size (e.g., 768 for `nomic-embed-text` or 1536 for OpenAI `text-embedding-3-small`):
1. In `supabase/migrations/20261110110104_ai_diagnostics.sql`, replace all occurrences of `vector(1024)` with `vector(<NEW_DIM>)`.
2. Ensure any existing data is re-embedded accordingly before running index recreation.

---

## Applying Migrations to Dev Supabase Project

To apply this migration to your dev Supabase project (`https://vmyqaamoejjkwfahbpxr.supabase.co`):

### Option 1: Via Supabase CLI (Recommended)

1. Link your local repository to your remote Supabase project:
   ```powershell
   $env:USERPROFILE = "C:\Users\User\Code Projects\CyberHub Vite"
   supabase link --project-ref vmyqaamoejjkwfahbpxr
   ```

2. Push all pending migrations to the linked remote database:
   ```powershell
   supabase db push
   ```

### Option 2: Via Direct Database Connection URL

If you have your database connection string:
```powershell
supabase db push --db-url "postgresql://postgres.[PROJECT_REF]:[YOUR_DB_PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres"
```

### Option 3: Via Supabase Dashboard SQL Editor

1. Open your project dashboard at [https://supabase.com/dashboard/project/vmyqaamoejjkwfahbpxr](https://supabase.com/dashboard/project/vmyqaamoejjkwfahbpxr).
2. Navigate to **SQL Editor** -> **New Query**.
3. Paste the full contents of `supabase/migrations/20261110110104_ai_diagnostics.sql`.
4. Click **Run**. The script is fully idempotent and can be safely re-run at any time.

---

## Rollback / Down Script

If you need to roll back migration `20261110110104_ai_diagnostics.sql`, execute the following SQL script in your Supabase SQL Editor.
*(Note: This rollback script is documented for reference only and is not executed automatically).*

```sql
-- ============================================================================
-- DOWN MIGRATION: 20261110110104_ai_diagnostics.sql
-- ============================================================================

-- 1. Drop view
DROP VIEW IF EXISTS public.v_ai_assessment_accuracy CASCADE;

-- 2. Drop similarity search function
DROP FUNCTION IF EXISTS public.ai_find_similar_cases(vector, text, integer);

-- 3. Drop updated_at trigger if attached by this migration
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'trg_ai_assessments_updated_at'
    ) THEN
        DROP TRIGGER trg_ai_assessments_updated_at ON public.ai_assessments;
    END IF;
END $$;

-- 4. Drop RAG retrieval tables and indexes
DROP TABLE IF EXISTS public.ai_manual_chunks CASCADE;
DROP TABLE IF EXISTS public.ai_case_embeddings CASCADE;

-- 5. Drop assessment inputs and feedback tables
DROP TABLE IF EXISTS public.ai_assessment_inputs CASCADE;
DROP TABLE IF EXISTS public.ai_assessment_feedback CASCADE;

-- 6. Drop partial unique index on ai_assessments
DROP INDEX IF EXISTS public.uq_ai_assessments_active_request;

-- 7. Drop check constraint and new columns added to public.ai_assessments
ALTER TABLE public.ai_assessments
    DROP CONSTRAINT IF EXISTS chk_ai_assessments_review_status,
    DROP COLUMN IF EXISTS prompt_version,
    DROP COLUMN IF EXISTS pipeline_version,
    DROP COLUMN IF EXISTS source_hash,
    DROP COLUMN IF EXISTS probable_causes,
    DROP COLUMN IF EXISTS safety_flags,
    DROP COLUMN IF EXISTS customer_questions,
    DROP COLUMN IF EXISTS required_skill_id,
    DROP COLUMN IF EXISTS suggested_urgency,
    DROP COLUMN IF EXISTS estimated_hours_min,
    DROP COLUMN IF EXISTS estimated_hours_max,
    DROP COLUMN IF EXISTS needs_human_review,
    DROP COLUMN IF EXISTS review_status,
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS latency_ms,
    DROP COLUMN IF EXISTS input_tokens,
    DROP COLUMN IF EXISTS output_tokens,
    DROP COLUMN IF EXISTS attempt;

-- 8. Note: The `vector` extension and `urgency_level` enum are NOT dropped
-- to prevent breaking other database objects that may depend on them.
```

---

## Migration 20261110204500_ai_consent_and_calibration.sql

### Rollback / Down Script

To revert `20261110204500_ai_consent_and_calibration.sql`:

```sql
-- 1. Drop public.ai_calibration table
DROP TABLE IF EXISTS public.ai_calibration CASCADE;

-- 2. Drop ai_consent column from public.profiles
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'ai_consent'
    ) THEN
        ALTER TABLE public.profiles DROP COLUMN ai_consent;
    END IF;
END $$;
```

---

## Migration 20261110223000_auth_and_rbac.sql

### Purpose
Establishes the identity and RBAC foundation:
- Roles enum `app_role` (`customer`, `technician`, `admin`, `super_admin`, `logistics_partner`, `hr_manager`, `executive`)
- Multi-branch structure (`public.branches`) with default regional branches
- User profiles (`public.profiles`) tied to `auth.users`
- Role and branch assignments (`public.user_roles`)
- Tamper-evident security audit logs (`public.audit_logs`)
- Updated_at triggers and initial RLS enablement

### Rollback / Down Script

```sql
-- ============================================================================
-- DOWN MIGRATION: 20261110223000_auth_and_rbac.sql
-- ============================================================================

-- 1. Drop audit logs and user roles
DROP TABLE IF EXISTS public.audit_logs CASCADE;
DROP TABLE IF EXISTS public.user_roles CASCADE;

-- 2. Drop triggers
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
DROP TRIGGER IF EXISTS trg_branches_updated_at ON public.branches;

-- 3. Drop profiles and branches
-- Note: Drop profiles only if you are reverting the entire identity structure
DROP TABLE IF EXISTS public.profiles CASCADE;
DROP TABLE IF EXISTS public.branches CASCADE;

-- 4. Drop role enum type
DROP TYPE IF EXISTS public.app_role CASCADE;
```

---

## Migration 20261110231500_rls_and_storage.sql

### Purpose
Implements defense-in-depth Row-Level Security (RLS) across 100% of tables in `public` schema and Supabase Storage:
- Enables RLS on all 30+ public tables.
- Helper SQL functions (`is_staff`, `has_role`, `branch_in_scope`, `is_assigned_technician`, `technician_update_job_status`) with pinned search paths.
- Creates `spare_parts_public` view (omitting sensitive `supplier_cost`).
- Policies ensuring User A cannot read or write User B's rows.
- Hardened storage policies on `repair-media`, `appliance-documents`, `certifications`, `avatars`.
- Privilege escalation triggers on `profiles` (protecting `account_status`) and `user_roles`.

### Zero Tables Without RLS Verification Query
To verify that every single table in `public` has active RLS:

```sql
SELECT 
    schemaname,
    tablename,
    rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND rowsecurity = false;
```
*(Expected output: 0 rows returned)*

### Rollback / Down Script

```sql
-- ============================================================================
-- DOWN MIGRATION: 20261110231500_rls_and_storage.sql
-- ============================================================================

-- 1. Drop public view
DROP VIEW IF EXISTS public.spare_parts_public CASCADE;

-- 2. Drop privilege escalation triggers and functions
DROP TRIGGER IF EXISTS trg_prevent_profile_status_escalation ON public.profiles;
DROP FUNCTION IF EXISTS public.check_profile_status_update();

DROP TRIGGER IF EXISTS trg_prevent_user_roles_client_mutation ON public.user_roles;
DROP FUNCTION IF EXISTS public.check_user_roles_client_mutation();

-- 3. Drop helper security functions
DROP FUNCTION IF EXISTS public.technician_update_job_status(uuid, text, text);
DROP FUNCTION IF EXISTS public.is_assigned_technician(uuid);
DROP FUNCTION IF EXISTS public.branch_in_scope(uuid);
DROP FUNCTION IF EXISTS public.is_staff();
DROP FUNCTION IF EXISTS public.has_role(public.app_role);

-- 4. Drop all custom policies
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END $$;
```


