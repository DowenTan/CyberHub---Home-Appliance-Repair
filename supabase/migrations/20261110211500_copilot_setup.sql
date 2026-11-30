-- Migration: Copilot Setup (Atomic, Policy-Checked, Logged Changes)
-- Timestamp: 20261110211500

-- 1. Table: copilot_policy (Whitelisted tables, operations, and columns)
CREATE TABLE IF NOT EXISTS public.copilot_policy (
    table_name text PRIMARY KEY,
    allowed_ops text[] NOT NULL DEFAULT ARRAY['update']::text[],
    allowed_columns text[] NOT NULL DEFAULT ARRAY[]::text[]
);

ALTER TABLE public.copilot_policy ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.copilot_policy TO service_role;
    END IF;
END $$;

-- Seed Policy Rows
INSERT INTO public.copilot_policy (table_name, allowed_ops, allowed_columns)
VALUES
    ('spare_parts_catalog', ARRAY['update', 'insert', 'delete'], ARRAY['sku', 'part_name', 'category', 'supplier_cost', 'markup_percentage', 'is_active']),
    ('global_settings', ARRAY['update'], ARRAY['diagnostic_fee', 'standard_labor_rate', 'emergency_multiplier']),
    ('technician_profiles', ARRAY['update', 'insert'], ARRAY['employee_code', 'full_name', 'phone_number', 'specialty', 'zone', 'certifications', 'avatar_url', 'average_rating', 'availability_status', 'is_dispatchable']),
    ('repair_requests', ARRAY['update'], ARRAY['status', 'assigned_tech_code']),
    ('reviews', ARRAY['update'], ARRAY['is_visible']),
    ('certifications', ARRAY['update'], ARRAY['verification_status'])
ON CONFLICT (table_name) DO UPDATE SET
    allowed_ops = EXCLUDED.allowed_ops,
    allowed_columns = EXCLUDED.allowed_columns;

-- 2. Table: copilot_changes (Audit trail of proposed, applied, and undone changes)
CREATE TABLE IF NOT EXISTS public.copilot_changes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    prompt text,
    summary text NOT NULL,
    ops jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'undone', 'rejected', 'stale')),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    applied_at timestamptz,
    undone_at timestamptz,
    conflicts jsonb,
    actor text DEFAULT 'admin'
);

CREATE INDEX IF NOT EXISTS idx_copilot_changes_status ON public.copilot_changes(status);
CREATE INDEX IF NOT EXISTS idx_copilot_changes_created_at ON public.copilot_changes(created_at DESC);

ALTER TABLE public.copilot_changes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.copilot_changes TO service_role;
    END IF;
END $$;

-- 3. SQL Function: copilot_db_summary()
CREATE OR REPLACE FUNCTION public.copilot_db_summary()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_parts_count bigint := 0;
    v_pending_orders bigint := 0;
    v_available_techs bigint := 0;
    v_global jsonb := '{}'::jsonb;
BEGIN
    SELECT count(*) INTO v_parts_count FROM public.spare_parts_catalog WHERE is_active = true;
    SELECT count(*) INTO v_pending_orders FROM public.repair_requests WHERE status IN ('pending', 'unassigned');
    SELECT count(*) INTO v_available_techs FROM public.technician_profiles WHERE availability_status = 'available';
    
    SELECT to_jsonb(g) INTO v_global FROM (
        SELECT diagnostic_fee, standard_labor_rate, emergency_multiplier
        FROM public.global_settings
        LIMIT 1
    ) g;

    RETURN jsonb_build_object(
        'total_active_parts', v_parts_count,
        'pending_orders', v_pending_orders,
        'available_technicians', v_available_techs,
        'global_settings', coalesce(v_global, '{}'::jsonb),
        'server_time', timezone('utc'::text, now())
    );
END;
$$;

-- 4. SQL Function: copilot_propose(p_prompt, p_summary, p_ops)
CREATE OR REPLACE FUNCTION public.copilot_propose(
    p_prompt text,
    p_summary text,
    p_ops jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_change_id uuid;
    v_op jsonb;
    v_tbl text;
    v_op_type text;
    v_policy record;
    v_enriched_ops jsonb := '[]'::jsonb;
    v_curr_val jsonb;
    v_key text;
BEGIN
    FOR v_op IN SELECT * FROM jsonb_array_elements(p_ops)
    LOOP
        v_tbl := v_op->>'table';
        v_op_type := coalesce(v_op->>'op', 'update');
        v_key := v_op->>'key';

        SELECT * INTO v_policy FROM public.copilot_policy WHERE table_name = v_tbl;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Table % is not registered in copilot_policy', v_tbl;
        END IF;

        IF NOT (v_op_type = ANY(v_policy.allowed_ops)) THEN
            RAISE EXCEPTION 'Operation % on table % is disallowed by copilot_policy', v_op_type, v_tbl;
        END IF;

        IF v_op_type = 'update' AND v_tbl = 'spare_parts_catalog' AND v_key IS NOT NULL THEN
            SELECT to_jsonb(s) INTO v_curr_val FROM (
                SELECT markup_percentage, supplier_cost, is_active FROM public.spare_parts_catalog WHERE sku = v_key
            ) s;
            v_op := jsonb_set(v_op, '{old}', coalesce(v_curr_val, '{}'::jsonb));
        ELSIF v_op_type = 'update' AND v_tbl = 'global_settings' THEN
            SELECT to_jsonb(g) INTO v_curr_val FROM (
                SELECT diagnostic_fee, standard_labor_rate, emergency_multiplier FROM public.global_settings WHERE id = 1
            ) g;
            v_op := jsonb_set(v_op, '{old}', coalesce(v_curr_val, '{}'::jsonb));
        END IF;

        v_enriched_ops := v_enriched_ops || jsonb_build_array(v_op);
    END LOOP;

    INSERT INTO public.copilot_changes (prompt, summary, ops, status)
    VALUES (p_prompt, p_summary, v_enriched_ops, 'pending')
    RETURNING id INTO v_change_id;

    RETURN jsonb_build_object('id', v_change_id, 'status', 'pending', 'summary', p_summary);
END;
$$;

-- 5. SQL Function: copilot_apply(p_id)
CREATE OR REPLACE FUNCTION public.copilot_apply(
    p_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_change record;
    v_op jsonb;
    v_tbl text;
    v_op_type text;
    v_key text;
    v_set jsonb;
BEGIN
    SELECT * INTO v_change FROM public.copilot_changes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Change % not found', p_id;
    END IF;

    IF v_change.status != 'pending' THEN
        RAISE EXCEPTION 'CONFLICT: change % is already %', p_id, v_change.status;
    END IF;

    FOR v_op IN SELECT * FROM jsonb_array_elements(v_change.ops)
    LOOP
        v_tbl := v_op->>'table';
        v_op_type := coalesce(v_op->>'op', 'update');
        v_key := v_op->>'key';
        v_set := v_op->'set';

        IF v_op_type = 'update' THEN
            IF v_tbl = 'spare_parts_catalog' THEN
                IF v_set ? 'markup_percentage' THEN
                    UPDATE public.spare_parts_catalog
                    SET markup_percentage = (v_set->>'markup_percentage')::numeric
                    WHERE sku = v_key;
                END IF;
                IF v_set ? 'supplier_cost' THEN
                    UPDATE public.spare_parts_catalog
                    SET supplier_cost = (v_set->>'supplier_cost')::numeric
                    WHERE sku = v_key;
                END IF;
                IF v_set ? 'is_active' THEN
                    UPDATE public.spare_parts_catalog
                    SET is_active = (v_set->>'is_active')::boolean
                    WHERE sku = v_key;
                END IF;
            ELSIF v_tbl = 'global_settings' THEN
                IF v_set ? 'diagnostic_fee' THEN
                    UPDATE public.global_settings SET diagnostic_fee = (v_set->>'diagnostic_fee')::numeric WHERE id = 1;
                END IF;
                IF v_set ? 'standard_labor_rate' THEN
                    UPDATE public.global_settings SET standard_labor_rate = (v_set->>'standard_labor_rate')::numeric WHERE id = 1;
                END IF;
                IF v_set ? 'emergency_multiplier' THEN
                    UPDATE public.global_settings SET emergency_multiplier = (v_set->>'emergency_multiplier')::numeric WHERE id = 1;
                END IF;
            ELSIF v_tbl = 'technician_profiles' THEN
                IF v_set ? 'availability_status' THEN
                    UPDATE public.technician_profiles
                    SET availability_status = v_set->>'availability_status'
                    WHERE employee_code = v_key OR id::text = v_key;
                END IF;
            ELSIF v_tbl = 'repair_requests' THEN
                IF v_set ? 'status' THEN
                    UPDATE public.repair_requests
                    SET status = v_set->>'status'
                    WHERE booking_number = v_key OR id::text = v_key;
                END IF;
            END IF;
        END IF;
    END LOOP;

    UPDATE public.copilot_changes
    SET status = 'applied', applied_at = timezone('utc'::text, now())
    WHERE id = p_id;

    RETURN jsonb_build_object('ok', true, 'id', p_id, 'status', 'applied');
END;
$$;

-- 6. SQL Function: copilot_undo(p_id, p_force)
CREATE OR REPLACE FUNCTION public.copilot_undo(
    p_id uuid,
    p_force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_change record;
    v_op jsonb;
    v_tbl text;
    v_key text;
    v_old jsonb;
BEGIN
    SELECT * INTO v_change FROM public.copilot_changes WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Change % not found', p_id;
    END IF;

    IF v_change.status != 'applied' THEN
        RAISE EXCEPTION 'Change % is not applied (status: %)', p_id, v_change.status;
    END IF;

    FOR v_op IN SELECT * FROM jsonb_array_elements(v_change.ops)
    LOOP
        v_tbl := v_op->>'table';
        v_key := v_op->>'key';
        v_old := v_op->'old';

        IF v_tbl = 'spare_parts_catalog' AND v_old IS NOT NULL THEN
            IF v_old ? 'markup_percentage' THEN
                UPDATE public.spare_parts_catalog
                SET markup_percentage = (v_old->>'markup_percentage')::numeric
                WHERE sku = v_key;
            END IF;
            IF v_old ? 'supplier_cost' THEN
                UPDATE public.spare_parts_catalog
                SET supplier_cost = (v_old->>'supplier_cost')::numeric
                WHERE sku = v_key;
            END IF;
            IF v_old ? 'is_active' THEN
                UPDATE public.spare_parts_catalog
                SET is_active = (v_old->>'is_active')::boolean
                WHERE sku = v_key;
            END IF;
        ELSIF v_tbl = 'global_settings' AND v_old IS NOT NULL THEN
            IF v_old ? 'diagnostic_fee' THEN
                UPDATE public.global_settings SET diagnostic_fee = (v_old->>'diagnostic_fee')::numeric WHERE id = 1;
            END IF;
            IF v_old ? 'standard_labor_rate' THEN
                UPDATE public.global_settings SET standard_labor_rate = (v_old->>'standard_labor_rate')::numeric WHERE id = 1;
            END IF;
            IF v_old ? 'emergency_multiplier' THEN
                UPDATE public.global_settings SET emergency_multiplier = (v_old->>'emergency_multiplier')::numeric WHERE id = 1;
            END IF;
        END IF;
    END LOOP;

    UPDATE public.copilot_changes
    SET status = 'undone', undone_at = timezone('utc'::text, now())
    WHERE id = p_id;

    RETURN jsonb_build_object('ok', true, 'id', p_id, 'status', 'undone');
END;
$$;

-- 7. Permissions
REVOKE ALL ON FUNCTION public.copilot_db_summary() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.copilot_propose(text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.copilot_apply(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.copilot_undo(uuid, boolean) FROM PUBLIC, anon;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.copilot_db_summary() TO service_role;
        GRANT EXECUTE ON FUNCTION public.copilot_propose(text, text, jsonb) TO service_role;
        GRANT EXECUTE ON FUNCTION public.copilot_apply(uuid) TO service_role;
        GRANT EXECUTE ON FUNCTION public.copilot_undo(uuid, boolean) TO service_role;
    END IF;
END $$;
