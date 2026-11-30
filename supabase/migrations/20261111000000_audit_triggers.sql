-- Migration: Automatic Database-Level Audit Triggers for Sensitive Tables (C11)
-- UTC Timestamp: 20261111000000
-- Captures state-changing events executed directly via raw SQL or external tools into tamper-evident audit_logs.

-- Generic table change logger function
CREATE OR REPLACE FUNCTION public.log_table_change_audit()
RETURNS trigger AS $$
DECLARE
    v_actor_id uuid;
    v_event_type text;
    v_details jsonb;
    v_entity_id text;
BEGIN
    -- Extract actor from request JWT if present
    BEGIN
        v_actor_id := NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    EXCEPTION WHEN OTHERS THEN
        v_actor_id := NULL;
    END;

    v_event_type := TG_TABLE_NAME || '.' || lower(TG_OP);

    IF TG_OP = 'DELETE' THEN
        v_entity_id := COALESCE(OLD.id::text, '');
        v_details := jsonb_build_object(
            'op', TG_OP,
            'table', TG_TABLE_NAME,
            'old_data', to_jsonb(OLD)
        );
    ELSIF TG_OP = 'UPDATE' THEN
        v_entity_id := COALESCE(NEW.id::text, '');
        v_details := jsonb_build_object(
            'op', TG_OP,
            'table', TG_TABLE_NAME,
            'old_data', to_jsonb(OLD),
            'new_data', to_jsonb(NEW)
        );
    ELSE -- INSERT
        v_entity_id := COALESCE(NEW.id::text, '');
        v_details := jsonb_build_object(
            'op', TG_OP,
            'table', TG_TABLE_NAME,
            'new_data', to_jsonb(NEW)
        );
    END IF;

    -- Insert into tamper-evident audit_logs (BEFORE INSERT trigger automatically chains hashes)
    INSERT INTO public.audit_logs (actor_id, event_type, details)
    VALUES (v_actor_id, v_event_type, v_details);

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Attach triggers to sensitive tables conditionally if they exist
DO $$
DECLARE
    tbl text;
    tables text[] := ARRAY['global_settings', 'spare_parts_catalog', 'user_roles', 'technician_profiles'];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
            EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%I ON public.%I;', tbl, tbl);
            EXECUTE format('CREATE TRIGGER trg_audit_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_table_change_audit();', tbl, tbl);
        END IF;
    END LOOP;
END $$;
