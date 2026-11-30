-- Phase 1: AI Platform F1-F7 Idempotent Schema Migration
-- Tables: ai_interactions, ai_chat_suggestions, ai_assist_preferences,
--         ai_copilot_memory, ai_retrieval_log, ai_feature_flags
-- Guarded pgvector vs tsvector + GIN indexes.

-- 1. ai_interactions
CREATE TABLE IF NOT EXISTS public.ai_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  user_role text NOT NULL DEFAULT 'staff',
  feature text NOT NULL,
  tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  latency_ms integer NOT NULL DEFAULT 0,
  tokens_used integer NOT NULL DEFAULT 0,
  outcome text NOT NULL DEFAULT 'ok',
  feedback_status text,
  masked_input text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_feature_created ON public.ai_interactions (feature, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_interactions_user_created ON public.ai_interactions (user_id, created_at DESC);

-- 2. ai_chat_suggestions
CREATE TABLE IF NOT EXISTS public.ai_chat_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id text NOT NULL,
  message_window jsonb NOT NULL DEFAULT '[]'::jsonb,
  kind text NOT NULL,
  label text NOT NULL,
  rationale text,
  evidence_message_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  proposed_action jsonb NOT NULL DEFAULT '{}'::jsonb,
  feedback text,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_chat_suggestions_thread ON public.ai_chat_suggestions (thread_id, created_at DESC);

-- 3. ai_assist_preferences
CREATE TABLE IF NOT EXISTS public.ai_assist_preferences (
  user_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. ai_copilot_memory (30-day TTL)
CREATE TABLE IF NOT EXISTS public.ai_copilot_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role text NOT NULL,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_copilot_memory_user_exp ON public.ai_copilot_memory (user_id, expires_at DESC);

-- 5. ai_retrieval_log (query hash only, no raw PII)
CREATE TABLE IF NOT EXISTS public.ai_retrieval_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  query_hash text NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  user_id uuid,
  search_mode text NOT NULL DEFAULT 'tsvector',
  latency_ms integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_retrieval_log_created ON public.ai_retrieval_log (created_at DESC);

-- 6. ai_feature_flags
CREATE TABLE IF NOT EXISTS public.ai_feature_flags (
  flag_key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  description text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.ai_feature_flags (flag_key, enabled, description) VALUES
  ('ai_diagnosis', true, 'AI Diagnosis pipeline and technician mobile checklist'),
  ('copilot_plans', true, 'Multi-step Copilot plans and role-gated tools'),
  ('chat_assist', true, 'Live chat listening and Offer to Help suggestions'),
  ('reports', true, 'Grounded natural-language reports with number verifier')
ON CONFLICT (flag_key) DO NOTHING;

-- Guarded tsvector + GIN or pgvector indexes on ai_manual_chunks and ai_case_embeddings
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'ai_manual_chunks') THEN
    ALTER TABLE public.ai_manual_chunks ADD COLUMN IF NOT EXISTS brand text;
    ALTER TABLE public.ai_manual_chunks ADD COLUMN IF NOT EXISTS model text;
    ALTER TABLE public.ai_manual_chunks ADD COLUMN IF NOT EXISTS category text;
    ALTER TABLE public.ai_manual_chunks ADD COLUMN IF NOT EXISTS page_number integer DEFAULT 1;
    ALTER TABLE public.ai_manual_chunks ADD COLUMN IF NOT EXISTS document_title text;
    ALTER TABLE public.ai_manual_chunks ADD COLUMN IF NOT EXISTS content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(content, ''))) STORED;
    CREATE INDEX IF NOT EXISTS idx_ai_manual_chunks_tsv ON public.ai_manual_chunks USING GIN (content_tsv);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'ai_case_embeddings') THEN
    ALTER TABLE public.ai_case_embeddings ADD COLUMN IF NOT EXISTS summary_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(summary_text, ''))) STORED;
    CREATE INDEX IF NOT EXISTS idx_ai_case_embeddings_tsv ON public.ai_case_embeddings USING GIN (summary_tsv);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- RLS, Grants, and Explicit Policies (no anon access)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ai_interactions',
    'ai_chat_suggestions',
    'ai_assist_preferences',
    'ai_copilot_memory',
    'ai_retrieval_log',
    'ai_feature_flags'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon;', tbl);
    EXECUTE format('GRANT ALL ON public.%I TO service_role;', tbl);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_interactions' AND policyname = 'super_admin_read_ai_interactions') THEN
    CREATE POLICY super_admin_read_ai_interactions ON public.ai_interactions
      FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role = 'super_admin'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_assist_preferences' AND policyname = 'user_own_assist_pref') THEN
    CREATE POLICY user_own_assist_pref ON public.ai_assist_preferences
      FOR ALL TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_copilot_memory' AND policyname = 'user_own_copilot_memory') THEN
    CREATE POLICY user_own_copilot_memory ON public.ai_copilot_memory
      FOR ALL TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_feature_flags' AND policyname = 'staff_read_ai_flags') THEN
    CREATE POLICY staff_read_ai_flags ON public.ai_feature_flags
      FOR SELECT TO authenticated
      USING (EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role IN ('super_admin', 'admin', 'executive', 'hr_manager')));
  END IF;
END $$;
