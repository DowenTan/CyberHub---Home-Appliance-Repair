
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
