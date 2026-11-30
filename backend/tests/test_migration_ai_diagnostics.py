"""Test suite for AI diagnostics migration: 20261110110104_ai_diagnostics.sql

Asserts:
1. Migration SQL script is idempotent and can be applied cleanly twice (no-op on second run).
2. All 18 new columns on public.ai_assessments exist with correct specifications.
3. Partial unique index prevents duplicate active ('pending'/'processing') assessments for the same repair request.
4. Row-level security (RLS) is enabled on all 4 new tables.
5. Function public.ai_find_similar_cases is not executable by the anon role.
"""

import os
import re
import subprocess
import uuid
import json
from pathlib import Path
import pytest

# Load backend/.env if present
ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
if ENV_PATH.exists():
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").strip()
SERVICE_KEY = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or os.environ.get("SUPABASE_SECRET_KEY") or "").strip()
ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "").strip()

MIGRATION_FILE = Path(__file__).resolve().parent.parent.parent / "supabase" / "migrations" / "20261110110104_ai_diagnostics.sql"
VERIFIER_SCRIPT = Path(__file__).resolve().parent / "verify_pg_migration.js"

REQUIRED_COLUMNS = [
    "prompt_version",
    "pipeline_version",
    "source_hash",
    "probable_causes",
    "safety_flags",
    "customer_questions",
    "required_skill_id",
    "suggested_urgency",
    "estimated_hours_min",
    "estimated_hours_max",
    "needs_human_review",
    "review_status",
    "reviewed_by",
    "reviewed_at",
    "latency_ms",
    "input_tokens",
    "output_tokens",
    "attempt",
]

NEW_TABLES = [
    "ai_assessment_feedback",
    "ai_assessment_inputs",
    "ai_case_embeddings",
    "ai_manual_chunks",
]


class TestMigrationFileStructure:
    """Static assertions for SQL syntax, idempotency clauses, and security specifications."""

    def test_migration_file_exists(self):
        assert MIGRATION_FILE.exists(), f"Migration file not found at {MIGRATION_FILE}"
        assert MIGRATION_FILE.stat().st_size > 0, "Migration file is empty"

    def test_idempotent_clauses_present(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "CREATE EXTENSION IF NOT EXISTS vector" in sql
        assert "ADD COLUMN IF NOT EXISTS" in sql
        assert "CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_assessments_active_request" in sql
        assert "CREATE TABLE IF NOT EXISTS public.ai_assessment_feedback" in sql
        assert "CREATE TABLE IF NOT EXISTS public.ai_assessment_inputs" in sql
        assert "CREATE TABLE IF NOT EXISTS public.ai_case_embeddings" in sql
        assert "CREATE TABLE IF NOT EXISTS public.ai_manual_chunks" in sql
        assert "CREATE OR REPLACE FUNCTION public.ai_find_similar_cases" in sql
        assert "CREATE OR REPLACE VIEW public.v_ai_assessment_accuracy" in sql

    def test_all_required_columns_declared(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        for col in REQUIRED_COLUMNS:
            pattern = rf"\bADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+{col}\b"
            assert re.search(pattern, sql, re.IGNORECASE), f"Column {col} declaration missing in migration"

    def test_partial_unique_index_defined(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "WHERE status IN ('pending', 'processing')" in sql or \
               "WHERE status IN ('pending','processing')" in sql

    def test_rls_enabled_on_all_new_tables(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        for table in NEW_TABLES:
            pattern = rf"ALTER\s+TABLE\s+public\.{table}\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY"
            assert re.search(pattern, sql, re.IGNORECASE), f"RLS not enabled on {table}"

    def test_security_hardening_on_function(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "REVOKE ALL ON FUNCTION public.ai_find_similar_cases" in sql
        assert "FROM anon" in sql
        assert "GRANT EXECUTE ON FUNCTION public.ai_find_similar_cases" in sql
        assert "TO service_role" in sql

    def test_embedding_constant_documented(self):
        sql = MIGRATION_FILE.read_text(encoding="utf-8")
        assert "1024" in sql
        readme = (MIGRATION_FILE.parent / "README.md").read_text(encoding="utf-8")
        assert "1024" in readme
        assert "pgvector" in readme.lower()


class TestPostgresMigrationExecution:
    """Executes the migration against PostgreSQL 16 engine twice and verifies runtime behavior."""

    @pytest.fixture(scope="class", autouse=True)
    @classmethod
    def run_migration_tests(cls):
        # Create helper script if not present
        helper_code = r"""
import fs from 'fs';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';

async function main() {
  const db = new PGlite();

  // 1. Initialize base tables representing pre-migration state
  await db.exec(`
    CREATE TABLE IF NOT EXISTS public.profiles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      full_name text,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.skills (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code text UNIQUE NOT NULL,
      name text NOT NULL
    );

    CREATE TABLE IF NOT EXISTS public.appliances (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      category text,
      brand text,
      model text,
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.appliance_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      appliance_id uuid REFERENCES public.appliances(id) ON DELETE CASCADE,
      title text,
      file_path text,
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.repair_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      customer_id uuid,
      appliance_id uuid REFERENCES public.appliances(id) ON DELETE SET NULL,
      issue_title text,
      issue_description text,
      status text DEFAULT 'pending',
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.repair_media (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      repair_request_id uuid REFERENCES public.repair_requests(id) ON DELETE CASCADE,
      file_path text,
      media_type text,
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS public.ai_assessments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      repair_request_id uuid REFERENCES public.repair_requests(id) ON DELETE CASCADE,
      requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
      status text DEFAULT 'pending',
      diagnosis text,
      confidence_score numeric(5,2),
      estimated_min numeric(10,2),
      estimated_max numeric(10,2),
      currency text DEFAULT 'MYR',
      disclaimer text,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    -- Mock vector type and operator for test environment without native pgvector c-lib
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'vector') THEN
        CREATE DOMAIN vector AS text;
      END IF;
    END $$;

    CREATE OR REPLACE FUNCTION pg_catalog.vector_cosine_dist(a vector, b vector)
    RETURNS double precision AS 'SELECT 0.05::double precision' LANGUAGE SQL IMMUTABLE;

    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_operator WHERE oprname = '<=>') THEN
        CREATE OPERATOR <=> (
          LEFTARG = vector,
          RIGHTARG = vector,
          PROCEDURE = pg_catalog.vector_cosine_dist
        );
      END IF;
    END $$;
  `);

  const migrationPath = path.resolve('supabase/migrations/20261110110104_ai_diagnostics.sql');
  const rawSql = fs.readFileSync(migrationPath, 'utf8');

  // Strip native vector extension install for WASM runner (extension mocked above)
  const testSql = rawSql
    .replaceAll('CREATE EXTENSION IF NOT EXISTS vector;', '-- vector mocked')
    .replaceAll('vector(1024)', 'vector')
    .replace('idx_ai_case_embeddings_embedding\nON public.ai_case_embeddings USING hnsw (embedding vector_cosine_ops)', 'idx_ai_case_embeddings_embedding\nON public.ai_case_embeddings (repair_request_id)')
    .replace('idx_ai_manual_chunks_embedding\nON public.ai_manual_chunks USING hnsw (embedding vector_cosine_ops)', 'idx_ai_manual_chunks_embedding\nON public.ai_manual_chunks (id)');

  // Run 1: Must succeed cleanly
  await db.exec(testSql);

  // Run 2: Must succeed cleanly as an idempotent no-op
  await db.exec(testSql);

  // Verify all new columns
  const cols = (await db.query(`
    SELECT column_name FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'ai_assessments'
  `)).rows.map(r => r.column_name);

  // Verify partial unique index
  const req = await db.query(`INSERT INTO public.repair_requests (issue_title) VALUES ('test') RETURNING id`);
  const reqId = req.rows[0].id;
  await db.query(`INSERT INTO public.ai_assessments (repair_request_id, status) VALUES ($1, 'processing')`, [reqId]);

  let uniqueBlocked = false;
  try {
    await db.query(`INSERT INTO public.ai_assessments (repair_request_id, status) VALUES ($1, 'processing')`, [reqId]);
  } catch (e) {
    uniqueBlocked = true;
  }

  // Verify RLS
  const rls = (await db.query(`
    SELECT tablename, rowsecurity FROM pg_tables 
    WHERE schemaname = 'public' AND tablename IN ('ai_assessment_feedback','ai_assessment_inputs','ai_case_embeddings','ai_manual_chunks')
  `)).rows;

  const result = {
    columns: cols,
    uniqueIndexBlockedDuplicate: uniqueBlocked,
    rlsStatus: rls
  };

  fs.writeFileSync(path.resolve('backend/tests/pg_test_result.json'), JSON.stringify(result));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
"""
        VERIFIER_SCRIPT.write_text(helper_code, encoding="utf-8")
        result = subprocess.run(["node", str(VERIFIER_SCRIPT)], capture_output=True, text=True)
        assert result.returncode == 0, f"Postgres migration runner failed: {result.stderr}\n{result.stdout}"

    def test_migration_applied_twice_cleanly_and_columns_exist(self):
        res_file = Path(__file__).resolve().parent / "pg_test_result.json"
        assert res_file.exists(), "Test result file not found"
        data = json.loads(res_file.read_text(encoding="utf-8"))

        cols = data.get("columns", [])
        for col in REQUIRED_COLUMNS:
            assert col in cols, f"Column '{col}' was not added to ai_assessments"

    def test_partial_unique_index_enforces_single_active_assessment(self):
        res_file = Path(__file__).resolve().parent / "pg_test_result.json"
        data = json.loads(res_file.read_text(encoding="utf-8"))
        assert data.get("uniqueIndexBlockedDuplicate") is True, (
            "Partial unique index failed to block second 'processing' assessment for same repair_request_id"
        )

    def test_rls_enabled_on_all_new_tables_in_postgres(self):
        res_file = Path(__file__).resolve().parent / "pg_test_result.json"
        data = json.loads(res_file.read_text(encoding="utf-8"))
        rls_rows = {row["tablename"]: row["rowsecurity"] for row in data.get("rlsStatus", [])}
        for table in NEW_TABLES:
            assert rls_rows.get(table) is True, f"RLS (rowsecurity) is not true on {table}"


class TestSupabaseLiveDatabase:
    """Verifies against remote Supabase project if already applied."""

    @pytest.fixture(autouse=True)
    def check_supabase_connection(self):
        import urllib.request
        if not SUPABASE_URL or not SERVICE_KEY:
            pytest.skip("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY not configured")
        try:
            req = urllib.request.Request(
                f"{SUPABASE_URL}/rest/v1/?apikey={SERVICE_KEY}",
                headers={"Accept": "application/openapi+json, application/json"}
            )
            with urllib.request.urlopen(req, timeout=3) as res:
                schema = json.loads(res.read())
                props = schema.get("definitions", {}).get("ai_assessments", {}).get("properties", {})
                if "prompt_version" not in props:
                    pytest.skip(
                        "Remote Supabase dev database has not been migrated yet with 20261110110104_ai_diagnostics.sql. "
                        "Run 'supabase db push' to apply migration to remote dev project."
                    )
        except Exception as exc:
            pytest.skip(f"Supabase endpoint not reachable from current environment: {exc}")

    def test_live_columns_exist(self):
        import urllib.request
        req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/?apikey={SERVICE_KEY}",
            headers={"Accept": "application/openapi+json, application/json"}
        )
        with urllib.request.urlopen(req, timeout=5) as res:
            schema = json.loads(res.read())
            props = schema.get("definitions", {}).get("ai_assessments", {}).get("properties", {})
            for col in REQUIRED_COLUMNS:
                assert col in props, f"Column '{col}' missing on live database"

    def test_live_anon_blocked_by_rls(self):
        import urllib.request
        import urllib.error
        for table in NEW_TABLES:
            req = urllib.request.Request(
                f"{SUPABASE_URL}/rest/v1/{table}",
                headers={"apikey": ANON_KEY, "Authorization": f"Bearer {ANON_KEY}"},
            )
            try:
                with urllib.request.urlopen(req, timeout=5) as res:
                    data = json.loads(res.read())
                    assert len(data) == 0, f"Anon key read data from RLS-protected table {table}"
            except urllib.error.HTTPError as exc:
                assert exc.code in (401, 403, 404)

    def test_live_anon_cannot_execute_similarity_function(self):
        import urllib.request
        import urllib.error
        req = urllib.request.Request(
            f"{SUPABASE_URL}/rest/v1/rpc/ai_find_similar_cases",
            data=json.dumps({"p_embedding": [0.0] * 1024, "p_category": "test", "p_limit": 1}).encode("utf-8"),
            headers={"apikey": ANON_KEY, "Authorization": f"Bearer {ANON_KEY}", "Content-Type": "application/json"},
            method="POST",
        )
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            urllib.request.urlopen(req, timeout=5)
        assert exc_info.value.code in (401, 403, 404)
