-- Migration: Privacy (PDPA) & AI Governance Tables (C13)
-- UTC Timestamp: 20261111010000
-- Idempotent: Safe to execute repeatedly without side effects.

-- ----------------------------------------------------------------------------
-- 1. Consent Tracking Columns on public.profiles
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'profiles'
    ) THEN
        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'service_consent_at'
        ) THEN
            ALTER TABLE public.profiles ADD COLUMN service_consent_at timestamptz DEFAULT timezone('utc'::text, now());
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'ai_consent_at'
        ) THEN
            ALTER TABLE public.profiles ADD COLUMN ai_consent_at timestamptz;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'marketing_consent'
        ) THEN
            ALTER TABLE public.profiles ADD COLUMN marketing_consent boolean DEFAULT false;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'marketing_consent_at'
        ) THEN
            ALTER TABLE public.profiles ADD COLUMN marketing_consent_at timestamptz;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'terms_version'
        ) THEN
            ALTER TABLE public.profiles ADD COLUMN terms_version text DEFAULT '2026.1';
        END IF;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Privacy Requests (DSAR 30-Day SLA Tracker)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.privacy_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    request_type text NOT NULL CHECK (request_type IN ('export', 'anonymize', 'correction')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    due_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now() + interval '30 days'),
    completed_at timestamptz,
    details jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.privacy_requests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' AND tablename = 'privacy_requests' AND policyname = 'Users can view own privacy requests'
    ) THEN
        CREATE POLICY "Users can view own privacy requests"
            ON public.privacy_requests
            FOR SELECT
            TO authenticated
            USING (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE schemaname = 'public' AND tablename = 'privacy_requests' AND policyname = 'Users can insert own privacy requests'
    ) THEN
        CREATE POLICY "Users can insert own privacy requests"
            ON public.privacy_requests
            FOR INSERT
            TO authenticated
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. AI Decision Logs (Audit Trail for Automated Predictions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_decision_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    feature text NOT NULL,
    input_hash text NOT NULL,
    model_version text NOT NULL,
    raw_output jsonb NOT NULL,
    human_reviewer_id uuid,
    human_decision text CHECK (human_decision IN ('approved', 'overridden', 'rejected', 'pending')),
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.ai_decision_logs ENABLE ROW LEVEL SECURITY;

-- Grants
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.privacy_requests TO service_role;
        GRANT ALL ON TABLE public.ai_decision_logs TO service_role;
    END IF;
END $$;
