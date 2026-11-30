-- Migration: AI Consent & Calibration Table (A7 Specification)
-- UTC Timestamp: 20261110204500
-- Idempotent: Safe to execute repeatedly without side effects.

-- ----------------------------------------------------------------------------
-- 1. Add ai_consent to public.profiles if profiles table exists
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'profiles'
    ) THEN
        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'ai_consent'
        ) THEN
            ALTER TABLE public.profiles ADD COLUMN ai_consent boolean DEFAULT true;
            COMMENT ON COLUMN public.profiles.ai_consent IS 
                'Legal consent flag for customer data processing in AI diagnostic pipelines; default true for existing profiles (pending legal review).';
        END IF;
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Create public.ai_calibration table for Platt scaling parameters
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_calibration (
    category text PRIMARY KEY,
    method text NOT NULL DEFAULT 'platt_scaling',
    params jsonb NOT NULL DEFAULT '{}'::jsonb,
    fitted_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    n integer NOT NULL DEFAULT 0
);

-- Enable Row Level Security (No policies granted to public/anon/authenticated)
ALTER TABLE public.ai_calibration ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.ai_calibration TO service_role;
    END IF;
END $$;
