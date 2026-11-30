-- Migration: Cryptography, API Keys, and Tamper-Evident Merkle-Chained Audit Logs (C5)
-- UTC Timestamp: 20261110234500
-- Idempotent: Safe to execute repeatedly without side effects.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. Table: public.api_keys (Hashed Integration & Partner API Tokens)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.api_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    key_prefix text NOT NULL, -- First 8 chars for efficient lookup
    key_hash bytea NOT NULL,  -- HMAC-SHA256(pepper, secret_token)
    scopes text[] NOT NULL DEFAULT '{}'::text[],
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL,
    last_used_at timestamptz,
    revoked_at timestamptz,
    expires_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_api_keys_lookup ON public.api_keys(key_prefix) WHERE revoked_at IS NULL;

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.api_keys TO service_role;
    END IF;
END $$;

-- ============================================================================
-- 1b. File Integrity (Tamper-Evident SHA-256) & Payment Event Idempotency
-- ============================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'repair_media') THEN
        ALTER TABLE public.repair_media ADD COLUMN IF NOT EXISTS sha256 text;
        CREATE INDEX IF NOT EXISTS idx_repair_media_sha256 ON public.repair_media(sha256);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'appliance_documents') THEN
        ALTER TABLE public.appliance_documents ADD COLUMN IF NOT EXISTS sha256 text;
        CREATE INDEX IF NOT EXISTS idx_appliance_documents_sha256 ON public.appliance_documents(sha256);
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'payments') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'uq_payments_gateway_event'
        ) THEN
            -- Only add if both columns exist
            IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'gateway_event_id') THEN
                ALTER TABLE public.payments ADD CONSTRAINT uq_payments_gateway_event UNIQUE (gateway_name, gateway_event_id);
            END IF;
        END IF;
    END IF;
END $$;

-- ============================================================================
-- 2. Extend public.audit_logs with Tamper-Evident Chaining Columns
-- ============================================================================
ALTER TABLE public.audit_logs
    ADD COLUMN IF NOT EXISTS prev_hash bytea,
    ADD COLUMN IF NOT EXISTS row_hash bytea;

-- ============================================================================
-- 3. Tamper-Evident BEFORE INSERT Trigger for public.audit_logs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.process_audit_log_hash_chain()
RETURNS trigger AS $$
DECLARE
    v_prev_hash bytea;
BEGIN
    -- 1. Take advisory transaction lock to serialize hash chaining
    PERFORM pg_advisory_xact_lock(hashtext('cyberhub_audit_chain_lock'));

    -- 2. Fetch latest row_hash from previous row
    SELECT row_hash INTO v_prev_hash
    FROM public.audit_logs
    WHERE row_hash IS NOT NULL
    ORDER BY created_at DESC, id DESC
    LIMIT 1;

    -- If initial row, use 32-byte zero seed
    IF v_prev_hash IS NULL THEN
        v_prev_hash := decode(repeat('00', 32), 'hex');
    END IF;

    NEW.prev_hash := v_prev_hash;

    -- 3. Compute row_hash = SHA256(prev_hash || canonical_text)
    NEW.row_hash := digest(
        v_prev_hash ||
        convert_to(
            COALESCE(NEW.id::text, '') || '|' ||
            COALESCE(NEW.actor_id::text, '') || '|' ||
            COALESCE(NEW.event_type, '') || '|' ||
            COALESCE(NEW.details::text, '{}') || '|' ||
            COALESCE(NEW.created_at::text, ''),
            'UTF8'
        ),
        'sha256'
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_audit_logs_hash_chain ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_hash_chain
    BEFORE INSERT ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.process_audit_log_hash_chain();

-- ============================================================================
-- 4. Immutability Trigger: Prohibit UPDATE and DELETE on audit_logs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prohibit_audit_log_mutation()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'Audit Log Immutability: Modifications (UPDATE/DELETE) to audit_logs are strictly prohibited.';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_prohibit_audit_log_mutation ON public.audit_logs;
CREATE TRIGGER trg_prohibit_audit_log_mutation
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prohibit_audit_log_mutation();

-- Revoke mutation grants
REVOKE UPDATE, DELETE ON public.audit_logs FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE UPDATE, DELETE ON public.audit_logs FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated;
    END IF;
END $$;

-- ============================================================================
-- 5. Verification Function: verify_audit_chain(from_id, to_id)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.verify_audit_chain(
    from_id uuid DEFAULT NULL,
    to_id uuid DEFAULT NULL
)
RETURNS boolean AS $$
DECLARE
    rec record;
    expected_hash bytea;
    last_hash bytea := decode(repeat('00', 32), 'hex');
    chain_valid boolean := true;
BEGIN
    FOR rec IN
        SELECT id, actor_id, event_type, details, created_at, prev_hash, row_hash
        FROM public.audit_logs
        WHERE row_hash IS NOT NULL
        ORDER BY created_at ASC, id ASC
    LOOP
        -- Check prev_hash links to last_hash
        IF rec.prev_hash IS DISTINCT FROM last_hash THEN
            RAISE WARNING 'Audit chain broken at id %: expected prev_hash %, got %',
                rec.id, encode(last_hash, 'hex'), encode(rec.prev_hash, 'hex');
            RETURN false;
        END IF;

        -- Recompute hash
        expected_hash := digest(
            rec.prev_hash ||
            convert_to(
                COALESCE(rec.id::text, '') || '|' ||
                COALESCE(rec.actor_id::text, '') || '|' ||
                COALESCE(rec.event_type, '') || '|' ||
                COALESCE(rec.details::text, '{}') || '|' ||
                COALESCE(rec.created_at::text, ''),
                'UTF8'
            ),
            'sha256'
        );

        IF rec.row_hash IS DISTINCT FROM expected_hash THEN
            RAISE WARNING 'Audit row tampered at id %: expected %, got %',
                rec.id, encode(expected_hash, 'hex'), encode(rec.row_hash, 'hex');
            RETURN false;
        END IF;

        last_hash := rec.row_hash;
    END LOOP;

    RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp STABLE;
