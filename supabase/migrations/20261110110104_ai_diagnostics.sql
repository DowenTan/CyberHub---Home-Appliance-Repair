-- Migration: AI Diagnostics Pipeline Extension
-- UTC Timestamp: 20261110110104
-- Idempotent: Safe to execute repeatedly without side effects.

-- ============================================================================
-- NOTE ON PGVECTOR:
-- pgvector is required for RAG embeddings (ai_case_embeddings & ai_manual_chunks).
-- On Supabase / PostgreSQL instances, enabling vector requires the extension:
-- `CREATE EXTENSION IF NOT EXISTS vector;`
-- (Must be explicitly verified or enabled before production deployment)
-- ============================================================================

-- Constant: EMBEDDING_DIM = 1024
-- If modifying the embedding dimension, update all vector(1024) occurrences below.

CREATE EXTENSION IF NOT EXISTS vector;

-- Ensure urgency_level enum exists (idempotent guard)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'urgency_level') THEN
        CREATE TYPE public.urgency_level AS ENUM ('normal', 'urgent', 'emergency');
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. Extend public.ai_assessments
-- ----------------------------------------------------------------------------
ALTER TABLE public.ai_assessments
    ADD COLUMN IF NOT EXISTS prompt_version text,
    ADD COLUMN IF NOT EXISTS pipeline_version text,
    ADD COLUMN IF NOT EXISTS source_hash text,
    ADD COLUMN IF NOT EXISTS probable_causes jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS safety_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS customer_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS required_skill_id uuid REFERENCES public.skills(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS suggested_urgency public.urgency_level,
    ADD COLUMN IF NOT EXISTS estimated_hours_min numeric(5,2),
    ADD COLUMN IF NOT EXISTS estimated_hours_max numeric(5,2),
    ADD COLUMN IF NOT EXISTS needs_human_review boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'not_required',
    ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
    ADD COLUMN IF NOT EXISTS latency_ms integer,
    ADD COLUMN IF NOT EXISTS input_tokens integer,
    ADD COLUMN IF NOT EXISTS output_tokens integer,
    ADD COLUMN IF NOT EXISTS attempt smallint NOT NULL DEFAULT 1;

-- Add check constraint for review_status idempotently
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_ai_assessments_review_status'
    ) THEN
        ALTER TABLE public.ai_assessments
        ADD CONSTRAINT chk_ai_assessments_review_status
        CHECK (review_status IN ('not_required', 'pending', 'approved', 'edited', 'rejected'));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Partial unique index: only ONE active assessment per repair request
-- ----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_assessments_active_request
ON public.ai_assessments (repair_request_id)
WHERE status IN ('pending', 'processing');

-- ----------------------------------------------------------------------------
-- 3. New table: public.ai_assessment_feedback
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_assessment_feedback (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id uuid NOT NULL REFERENCES public.ai_assessments(id) ON DELETE CASCADE,
    reviewer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    source text NOT NULL CHECK (source IN ('admin', 'technician', 'system')),
    verdict text NOT NULL CHECK (verdict IN ('correct', 'partially_correct', 'incorrect')),
    actual_cause text,
    actual_part_skus text[],
    actual_total numeric(12,2),
    comment text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_assessment_feedback_assessment_id
ON public.ai_assessment_feedback (assessment_id);

CREATE INDEX IF NOT EXISTS idx_ai_assessment_feedback_reviewer_id
ON public.ai_assessment_feedback (reviewer_id);

-- ----------------------------------------------------------------------------
-- 4. New table: public.ai_assessment_inputs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_assessment_inputs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id uuid NOT NULL REFERENCES public.ai_assessments(id) ON DELETE CASCADE,
    repair_media_id uuid REFERENCES public.repair_media(id) ON DELETE SET NULL,
    kind text NOT NULL CHECK (kind IN ('keyframe', 'transcript', 'ocr', 'thumbnail')),
    content text,
    storage_path text,
    meta jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_assessment_inputs_assessment_id
ON public.ai_assessment_inputs (assessment_id);

CREATE INDEX IF NOT EXISTS idx_ai_assessment_inputs_repair_media_id
ON public.ai_assessment_inputs (repair_media_id);

-- ----------------------------------------------------------------------------
-- 5. RAG Retrieval Tables: ai_case_embeddings & ai_manual_chunks
-- Embedding dimension constant: 1024
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_case_embeddings (
    repair_request_id uuid PRIMARY KEY REFERENCES public.repair_requests(id) ON DELETE CASCADE,
    appliance_category text,
    brand text,
    summary text,
    outcome jsonb,
    embedding vector(1024),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_case_embeddings_embedding
ON public.ai_case_embeddings USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_ai_case_embeddings_category
ON public.ai_case_embeddings (appliance_category);

CREATE TABLE IF NOT EXISTS public.ai_manual_chunks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id uuid NOT NULL REFERENCES public.appliance_documents(id) ON DELETE CASCADE,
    chunk_index integer NOT NULL,
    content text NOT NULL,
    content_tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    embedding vector(1024),
    meta jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_ai_manual_chunks_embedding
ON public.ai_manual_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_ai_manual_chunks_tsv
ON public.ai_manual_chunks USING gin (content_tsv);

CREATE INDEX IF NOT EXISTS idx_ai_manual_chunks_document_id
ON public.ai_manual_chunks (document_id);

-- ----------------------------------------------------------------------------
-- 6. Row Level Security & Triggers
-- RLS enabled on all new tables with NO policies (service-role only)
-- ----------------------------------------------------------------------------
ALTER TABLE public.ai_assessment_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_assessment_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_case_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_manual_chunks ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    existing_trigger_fn text := NULL;
BEGIN
    -- Discover existing updated_at trigger function
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
        existing_trigger_fn := 'public.update_updated_at_column';
    ELSIF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'handle_updated_at') THEN
        existing_trigger_fn := 'public.handle_updated_at';
    ELSIF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_current_timestamp_updated_at') THEN
        existing_trigger_fn := 'public.set_current_timestamp_updated_at';
    ELSIF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'moddatetime') THEN
        existing_trigger_fn := 'moddatetime';
    ELSE
        -- Fallback definition if no existing function exists
        CREATE OR REPLACE FUNCTION public.update_updated_at_column()
        RETURNS TRIGGER AS $trg$
        BEGIN
            NEW.updated_at = now();
            RETURN NEW;
        END;
        $trg$ LANGUAGE plpgsql;
        existing_trigger_fn := 'public.update_updated_at_column';
    END IF;

    -- Attach to public.ai_assessments only if updated_at column exists and trigger not already attached
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'ai_assessments'
          AND column_name = 'updated_at'
    ) THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgrelid = 'public.ai_assessments'::regclass
              AND (tgname = 'trg_ai_assessments_updated_at' OR tgname = 'set_ai_assessments_updated_at')
        ) THEN
            EXECUTE format('
                CREATE TRIGGER trg_ai_assessments_updated_at
                BEFORE UPDATE ON public.ai_assessments
                FOR EACH ROW
                EXECUTE FUNCTION %s();
            ', existing_trigger_fn);
        END IF;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 7. Stored Procedure: public.ai_find_similar_cases
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ai_find_similar_cases(
    p_embedding vector,
    p_category text DEFAULT NULL,
    p_limit integer DEFAULT 5
)
RETURNS TABLE (
    repair_request_id uuid,
    summary text,
    outcome jsonb,
    similarity double precision
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    RETURN QUERY
    SELECT
        c.repair_request_id,
        c.summary,
        c.outcome,
        (1 - (c.embedding <=> p_embedding))::double precision AS similarity
    FROM public.ai_case_embeddings c
    WHERE (p_category IS NULL OR c.appliance_category = p_category)
      AND c.embedding IS NOT NULL
    ORDER BY c.embedding <=> p_embedding ASC
    LIMIT p_limit;
END;
$$;

-- Security hardening: only service_role may execute
DO $$
BEGIN
    REVOKE ALL ON FUNCTION public.ai_find_similar_cases(vector, text, integer) FROM PUBLIC;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.ai_find_similar_cases(vector, text, integer) FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.ai_find_similar_cases(vector, text, integer) FROM authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.ai_find_similar_cases(vector, text, integer) TO service_role;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 8. Accuracy View: public.v_ai_assessment_accuracy
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_ai_assessment_accuracy AS
WITH latest_feedback AS (
    SELECT DISTINCT ON (assessment_id)
        assessment_id,
        verdict,
        created_at
    FROM public.ai_assessment_feedback
    ORDER BY assessment_id, created_at DESC
)
SELECT
    COALESCE(app.category, 'Unknown') AS appliance_category,
    date_trunc('month', a.created_at) AS month,
    COUNT(a.id)::bigint AS assessments,
    COUNT(a.id) FILTER (WHERE a.reviewed_at IS NOT NULL OR lf.verdict IS NOT NULL)::bigint AS reviewed,
    ROUND(
        COALESCE(
            100.0 * COUNT(a.id) FILTER (WHERE lf.verdict = 'correct')
            / NULLIF(COUNT(a.id) FILTER (WHERE lf.verdict IS NOT NULL), 0),
            0
        ), 2
    )::numeric(5,2) AS correct_pct,
    ROUND(
        COALESCE(
            100.0 * COUNT(a.id) FILTER (WHERE lf.verdict = 'partially_correct')
            / NULLIF(COUNT(a.id) FILTER (WHERE lf.verdict IS NOT NULL), 0),
            0
        ), 2
    )::numeric(5,2) AS partially_pct,
    ROUND(
        COALESCE(
            100.0 * COUNT(a.id) FILTER (WHERE lf.verdict = 'incorrect')
            / NULLIF(COUNT(a.id) FILTER (WHERE lf.verdict IS NOT NULL), 0),
            0
        ), 2
    )::numeric(5,2) AS incorrect_pct,
    ROUND(AVG(a.confidence_score)::numeric, 2)::numeric(5,2) AS avg_confidence,
    ROUND(AVG(a.latency_ms)::numeric, 2)::numeric(10,2) AS avg_latency_ms
FROM public.ai_assessments a
LEFT JOIN public.repair_requests r ON a.repair_request_id = r.id
LEFT JOIN public.appliances app ON r.appliance_id = app.id
LEFT JOIN latest_feedback lf ON a.id = lf.assessment_id
GROUP BY COALESCE(app.category, 'Unknown'), date_trunc('month', a.created_at)
ORDER BY month DESC, appliance_category ASC;
