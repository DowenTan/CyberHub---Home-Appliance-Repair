-- Migration: Auth, User Roles, Branches, and Audit Logging
-- UTC Timestamp: 20261110223000
-- Idempotent: Safe to execute repeatedly without side effects.

-- ============================================================================
-- 1. Enum: app_role
-- Roles: customer, technician, admin, super_admin, logistics_partner, hr_manager, executive
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
        CREATE TYPE public.app_role AS ENUM (
            'customer',
            'technician',
            'admin',
            'super_admin',
            'logistics_partner',
            'hr_manager',
            'executive'
        );
    END IF;
END $$;

-- ============================================================================
-- 2. Table: public.branches (Branch Locations for Multi-branch Scoping)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.branches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    code text UNIQUE NOT NULL,
    city text,
    address text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ============================================================================
-- 3. Table: public.profiles (Linked to auth.users in Supabase Auth)
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'profiles'
    ) THEN
        IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'auth') THEN
            CREATE TABLE public.profiles (
                id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
                full_name text,
                email text,
                phone text,
                avatar_url text,
                account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deactivated')),
                created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
                updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
            );
        ELSE
            CREATE TABLE public.profiles (
                id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                full_name text,
                email text,
                phone text,
                avatar_url text,
                account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deactivated')),
                created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
                updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
            );
        END IF;
    END IF;
END $$;

-- ============================================================================
-- 4. Table: public.user_roles (Roles & Branch Scope per User)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role public.app_role NOT NULL,
    branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_user_role_branch UNIQUE (user_id, role, branch_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles(role);
CREATE INDEX IF NOT EXISTS idx_user_roles_branch_id ON public.user_roles(branch_id);

-- ============================================================================
-- 5. Table: public.audit_logs (Security & Auth Event Auditing)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_type text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    ip_address text,
    user_agent text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_event_type ON public.audit_logs(event_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- ============================================================================
-- 6. Trigger: updated_at for branches and profiles
-- Reuses existing public.update_updated_at_column()
-- ============================================================================
DO $$
DECLARE
    existing_trigger_fn text;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'update_updated_at_column') THEN
        existing_trigger_fn := 'public.update_updated_at_column';
    ELSIF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'moddatetime') THEN
        existing_trigger_fn := 'moddatetime';
    ELSE
        CREATE OR REPLACE FUNCTION public.update_updated_at_column()
        RETURNS TRIGGER AS $trg$
        BEGIN
            NEW.updated_at = now();
            RETURN NEW;
        END;
        $trg$ LANGUAGE plpgsql;
        existing_trigger_fn := 'public.update_updated_at_column';
    END IF;

    -- Attach to branches
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.branches'::regclass AND tgname = 'trg_branches_updated_at'
    ) THEN
        EXECUTE format('
            CREATE TRIGGER trg_branches_updated_at
            BEFORE UPDATE ON public.branches
            FOR EACH ROW
            EXECUTE FUNCTION %s();
        ', existing_trigger_fn);
    END IF;

    -- Attach to profiles
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'public.profiles'::regclass AND tgname = 'trg_profiles_updated_at'
    ) THEN
        EXECUTE format('
            CREATE TRIGGER trg_profiles_updated_at
            BEFORE UPDATE ON public.profiles
            FOR EACH ROW
            EXECUTE FUNCTION %s();
        ', existing_trigger_fn);
    END IF;
END $$;

-- ============================================================================
-- 7. Row Level Security (RLS) & Access Permissions
-- ============================================================================
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.branches TO service_role;
        GRANT ALL ON TABLE public.profiles TO service_role;
        GRANT ALL ON TABLE public.user_roles TO service_role;
        GRANT ALL ON TABLE public.audit_logs TO service_role;
    END IF;
END $$;

-- ============================================================================
-- 8. Seed Initial Default Branches (Idempotent)
-- ============================================================================
INSERT INTO public.branches (name, code, city, address)
VALUES
    ('Kuala Lumpur Central HQ', 'KL-HQ', 'Kuala Lumpur', 'Menara CyberHub, Level 18, Jalan Ampang, 50450 KL'),
    ('Selangor Regional Hub', 'SEL-01', 'Petaling Jaya', 'No. 42, Jalan SS2/72, 47300 Petaling Jaya, Selangor'),
    ('Penang Northern Branch', 'PNG-01', 'George Town', '88, Lebuh Bishop, 10200 George Town, Pulau Pinang'),
    ('Johor Southern Hub', 'JHR-01', 'Johor Bahru', '12, Jalan Molek 1/10, Taman Molek, 81100 Johor Bahru, Johor')
ON CONFLICT (code) DO NOTHING;
