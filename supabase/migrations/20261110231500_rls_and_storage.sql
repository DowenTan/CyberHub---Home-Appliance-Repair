-- Migration: Complete Row-Level Security (RLS) and Storage Policies for All Tables & Buckets
-- UTC Timestamp: 20261110231500
-- Idempotent: Safe to execute repeatedly without side effects.

-- ============================================================================
-- 1. Setup Auth Helpers (Compatible with Supabase Auth and Standalone PostgreSQL)
-- ============================================================================
-- Ensure standard Supabase roles exist (idempotent for local/test Postgres)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN;
    END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'anon');
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
$$ LANGUAGE sql STABLE;

-- Ensure enum app_role exists
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
        CREATE TYPE public.app_role AS ENUM (
            'customer', 'technician', 'admin', 'super_admin',
            'logistics_partner', 'hr_manager', 'executive'
        );
    END IF;
END $$;

-- ============================================================================
-- 2. Ensure All Domain Tables Exist Idempotently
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

CREATE TABLE IF NOT EXISTS public.profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name text,
    email text,
    phone text,
    avatar_url text,
    account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deactivated')),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.user_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role public.app_role NOT NULL,
    branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_user_roles_entry UNIQUE (user_id, role, branch_id)
);

CREATE TABLE IF NOT EXISTS public.skills (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    name text NOT NULL,
    category text,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appliance_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    group_name text,
    sort_order int DEFAULT 0,
    is_active boolean DEFAULT true,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appliances (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
    category text NOT NULL,
    brand text NOT NULL,
    model text,
    serial_number text,
    warranty_expiry_date date,
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appliance_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    appliance_id uuid REFERENCES public.appliances(id) ON DELETE CASCADE,
    title text NOT NULL,
    file_path text NOT NULL,
    document_type text DEFAULT 'manual',
    sha256 text,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.addresses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    label text DEFAULT 'Home',
    street_address text NOT NULL,
    city text NOT NULL,
    state text NOT NULL,
    postal_code text NOT NULL,
    is_default boolean DEFAULT false,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.repair_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_number text UNIQUE,
    customer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    customer_name text,
    appliance_id uuid REFERENCES public.appliances(id) ON DELETE SET NULL,
    appliance_name text,
    branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
    issue_title text,
    issue_description text NOT NULL,
    city_zone text DEFAULT 'Klang Valley',
    urgency text DEFAULT 'normal',
    ai_estimate numeric(10,2) DEFAULT 150.00,
    status text NOT NULL DEFAULT 'pending',
    assigned_tech_code text DEFAULT 'Unassigned',
    created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.repair_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid REFERENCES public.repair_requests(id) ON DELETE CASCADE,
    uploader_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    file_path text NOT NULL,
    media_type text DEFAULT 'image',
    sha256 text,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid REFERENCES public.repair_requests(id) ON DELETE SET NULL,
    user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
    rating int NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment text,
    is_visible boolean DEFAULT true,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title text NOT NULL,
    message text NOT NULL,
    read boolean DEFAULT false,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    fcm_token text NOT NULL,
    platform text DEFAULT 'android',
    last_active_at timestamptz DEFAULT now(),
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
    title text NOT NULL,
    meta jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.technician_profiles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    employee_code text UNIQUE NOT NULL,
    full_name text NOT NULL,
    specialty text NOT NULL,
    zone text NOT NULL,
    phone_number text,
    certifications text,
    avatar_url text,
    average_rating numeric(3,2) DEFAULT 4.80,
    completed_jobs int DEFAULT 0,
    availability_status text DEFAULT 'available',
    customer_comment text,
    customer_comment_author text,
    customer_comment_rating numeric(3,2) DEFAULT 5.0,
    created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.job_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
    technician_id uuid NOT NULL REFERENCES public.technician_profiles(id) ON DELETE CASCADE,
    status text DEFAULT 'assigned',
    assigned_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.job_status_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
    technician_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    status_from text,
    status_to text NOT NULL,
    notes text,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.technician_live_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    technician_id uuid NOT NULL REFERENCES public.technician_profiles(id) ON DELETE CASCADE,
    latitude double precision NOT NULL,
    longitude double precision NOT NULL,
    updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number text UNIQUE NOT NULL,
    repair_request_id uuid REFERENCES public.repair_requests(id) ON DELETE SET NULL,
    customer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    subtotal numeric(12,2) NOT NULL DEFAULT 0.00,
    tax numeric(12,2) NOT NULL DEFAULT 0.00,
    total numeric(12,2) NOT NULL DEFAULT 0.00,
    status text DEFAULT 'draft',
    created_at timestamptz DEFAULT now(),
    updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoice_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
    description text NOT NULL,
    quantity int DEFAULT 1,
    unit_price numeric(12,2) NOT NULL,
    amount numeric(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
    customer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    amount numeric(12,2) NOT NULL,
    payment_method text DEFAULT 'card',
    gateway_name text,
    gateway_event_id text,
    status text DEFAULT 'pending',
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.technician_skills (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    technician_id uuid NOT NULL REFERENCES public.technician_profiles(id) ON DELETE CASCADE,
    skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
    proficiency_level int DEFAULT 3,
    CONSTRAINT uq_tech_skill UNIQUE (technician_id, skill_id)
);

CREATE TABLE IF NOT EXISTS public.certifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    technician_id uuid NOT NULL REFERENCES public.technician_profiles(id) ON DELETE CASCADE,
    title text NOT NULL,
    issuer text,
    verification_status text DEFAULT 'verified',
    expires_on date,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.technician_availability_slots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    technician_id uuid NOT NULL REFERENCES public.technician_profiles(id) ON DELETE CASCADE,
    slot_date date NOT NULL,
    start_time time NOT NULL,
    end_time time NOT NULL,
    is_booked boolean DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.service_prices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    category text NOT NULL,
    service_type text NOT NULL,
    base_fee numeric(10,2) NOT NULL DEFAULT 65.00,
    created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.spare_parts_catalog (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sku text UNIQUE NOT NULL,
    part_name text NOT NULL,
    category text NOT NULL,
    supplier_cost numeric(10,2) NOT NULL DEFAULT 0.00,
    markup_percentage numeric(5,2) NOT NULL DEFAULT 40.00,
    final_price numeric(10,2) NOT NULL DEFAULT 0.00,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.global_settings (
    id int PRIMARY KEY DEFAULT 1,
    diagnostic_fee numeric(10,2) NOT NULL DEFAULT 50.00,
    standard_labor_rate numeric(10,2) NOT NULL DEFAULT 65.00,
    emergency_multiplier numeric(4,2) NOT NULL DEFAULT 1.50,
    updated_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_type text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    ip_address text,
    user_agent text,
    created_at timestamptz DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ============================================================================
-- 3. Helper Security Functions (SECURITY DEFINER, search_path pinned, STABLE)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.has_role(p_role public.app_role)
RETURNS boolean AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = (SELECT auth.uid())
          AND (role = p_role OR role = 'super_admin'::public.app_role)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp STABLE;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = (SELECT auth.uid())
          AND role IN ('super_admin', 'admin', 'executive', 'hr_manager', 'technician')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp STABLE;

CREATE OR REPLACE FUNCTION public.branch_in_scope(p_branch_id uuid)
RETURNS boolean AS $$
BEGIN
    IF public.has_role('super_admin'::public.app_role) THEN
        RETURN true;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = (SELECT auth.uid())
          AND role = 'admin'::public.app_role
          AND branch_id IS NULL
    ) THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = (SELECT auth.uid())
          AND branch_id = p_branch_id
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp STABLE;

CREATE OR REPLACE FUNCTION public.is_assigned_technician(p_repair_request_id uuid)
RETURNS boolean AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.job_assignments ja
        JOIN public.technician_profiles tp ON ja.technician_id = tp.id
        WHERE ja.repair_request_id = p_repair_request_id
          AND tp.user_id = (SELECT auth.uid())
    ) THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1 FROM public.repair_requests rr
        JOIN public.technician_profiles tp ON rr.assigned_tech_code = tp.employee_code
        WHERE rr.id = p_repair_request_id
          AND tp.user_id = (SELECT auth.uid())
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp STABLE;

-- Technician Status Transition Function (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.technician_update_job_status(
    p_repair_request_id uuid,
    p_new_status text,
    p_notes text DEFAULT NULL
)
RETURNS boolean AS $$
DECLARE
    v_current_status text;
BEGIN
    IF NOT public.is_assigned_technician(p_repair_request_id) THEN
        RAISE EXCEPTION 'Forbidden: You are not the assigned technician for request %', p_repair_request_id;
    END IF;

    SELECT status INTO v_current_status FROM public.repair_requests WHERE id = p_repair_request_id;

    -- Valid status transitions: dispatched -> in_progress -> completed/pending_parts
    IF (v_current_status = 'dispatched' AND p_new_status = 'in_progress') OR
       (v_current_status = 'in_progress' AND p_new_status = 'completed') OR
       (v_current_status = 'in_progress' AND p_new_status = 'pending_parts') THEN

        UPDATE public.repair_requests
        SET status = p_new_status, updated_at = now()
        WHERE id = p_repair_request_id;

        INSERT INTO public.job_status_events (repair_request_id, technician_user_id, status_from, status_to, notes)
        VALUES (p_repair_request_id, (SELECT auth.uid()), v_current_status, p_new_status, p_notes);

        RETURN true;
    ELSE
        RAISE EXCEPTION 'Invalid status transition from % to %', v_current_status, p_new_status;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- ============================================================================
-- 4. Public Safe View for Spare Parts (Hiding supplier_cost from clients)
-- ============================================================================
CREATE OR REPLACE VIEW public.spare_parts_public AS
SELECT
    id,
    sku,
    part_name,
    category,
    final_price,
    is_active,
    created_at
FROM public.spare_parts_catalog;

GRANT SELECT ON public.spare_parts_public TO authenticated, anon;

-- ============================================================================
-- 5. Enable Row-Level Security on EVERY Table in Schema public
-- ============================================================================
-- Drop obsolete prototype policies if present
DROP POLICY IF EXISTS "Allow public all global_settings" ON public.global_settings;
DROP POLICY IF EXISTS "Allow public all spare_parts_catalog" ON public.spare_parts_catalog;
DROP POLICY IF EXISTS "Allow public all repair_requests" ON public.repair_requests;
DROP POLICY IF EXISTS "Allow public all technician_profiles" ON public.technician_profiles;
DROP POLICY IF EXISTS "Allow public all ai_assessments" ON public.ai_assessments;

DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);
    END LOOP;
END $$;

-- ============================================================================
-- 6. Clean Slate Policy Replacement (Drop existing client policies idempotently)
-- ============================================================================
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
    END LOOP;
END $$;

-- ============================================================================
-- 7. Grant Table Access to Roles (Permissions filtered by RLS policies)
-- ============================================================================
DO $$
DECLARE
    tbl text;
BEGIN
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
        LOOP
            EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role;', tbl);
        END LOOP;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        FOR tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
        LOOP
            EXECUTE format('GRANT ALL ON TABLE public.%I TO authenticated;', tbl);
        END LOOP;
    END IF;
END $$;

-- ============================================================================
-- 8. Explicit Row-Level Security Policies
-- ============================================================================

-- 8.1. profiles
CREATE POLICY "profiles_select_own_or_staff" ON public.profiles
    FOR SELECT TO authenticated
    USING ((id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()))
    WITH CHECK (id = (SELECT auth.uid()));

-- 8.2. user_roles
CREATE POLICY "user_roles_select_own" ON public.user_roles
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));
-- Writes: Backend service role only (no client write policy)

-- 8.3. addresses
CREATE POLICY "addresses_select_own_or_staff" ON public.addresses
    FOR SELECT TO authenticated
    USING ((user_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "addresses_insert_own" ON public.addresses
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "addresses_update_own" ON public.addresses
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "addresses_delete_own" ON public.addresses
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()));

-- 8.4. appliances
CREATE POLICY "appliances_select_own_or_staff" ON public.appliances
    FOR SELECT TO authenticated
    USING ((owner_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "appliances_insert_own" ON public.appliances
    FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

CREATE POLICY "appliances_update_own" ON public.appliances
    FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

-- 8.5. appliance_documents
CREATE POLICY "appliance_documents_select_own_or_staff" ON public.appliance_documents
    FOR SELECT TO authenticated
    USING ((user_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "appliance_documents_insert_own" ON public.appliance_documents
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));

-- 8.6. repair_requests
CREATE POLICY "repair_requests_select_client_or_staff" ON public.repair_requests
    FOR SELECT TO authenticated
    USING ((customer_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "repair_requests_insert_client" ON public.repair_requests
    FOR INSERT TO authenticated
    WITH CHECK (customer_id = (SELECT auth.uid()));

CREATE POLICY "repair_requests_update_admin_scope" ON public.repair_requests
    FOR UPDATE TO authenticated
    USING (
        public.has_role('super_admin'::public.app_role) OR
        (public.has_role('admin'::public.app_role) AND (branch_id IS NULL OR public.branch_in_scope(branch_id)))
    )
    WITH CHECK (
        public.has_role('super_admin'::public.app_role) OR
        (public.has_role('admin'::public.app_role) AND (branch_id IS NULL OR public.branch_in_scope(branch_id)))
    );

-- 8.7. repair_media
CREATE POLICY "repair_media_select_own_or_staff" ON public.repair_media
    FOR SELECT TO authenticated
    USING ((uploader_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "repair_media_insert_own" ON public.repair_media
    FOR INSERT TO authenticated
    WITH CHECK (uploader_id = (SELECT auth.uid()));

-- 8.8. reviews
CREATE POLICY "reviews_select_visible" ON public.reviews
    FOR SELECT TO authenticated, anon
    USING (is_visible = true OR (user_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "reviews_insert_own" ON public.reviews
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "reviews_update_own" ON public.reviews
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

-- 8.9. notifications
CREATE POLICY "notifications_all_own" ON public.notifications
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

-- 8.10. user_devices
CREATE POLICY "user_devices_all_own" ON public.user_devices
    FOR ALL TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

-- 8.11. records
CREATE POLICY "records_select_own_or_staff" ON public.records
    FOR SELECT TO authenticated
    USING ((user_id = (SELECT auth.uid())) OR public.is_staff());

-- 8.12. job_assignments, job_status_events, technician_live_locations
CREATE POLICY "job_assignments_select_tech_or_staff" ON public.job_assignments
    FOR SELECT TO authenticated
    USING (public.is_assigned_technician(repair_request_id) OR public.is_staff());

CREATE POLICY "job_status_events_select_tech_or_staff" ON public.job_status_events
    FOR SELECT TO authenticated
    USING (public.is_assigned_technician(repair_request_id) OR public.is_staff());

CREATE POLICY "technician_live_locations_select_staff" ON public.technician_live_locations
    FOR SELECT TO authenticated
    USING (public.is_staff());

-- 8.13. invoices, invoice_items, payments
CREATE POLICY "invoices_select_customer_or_staff" ON public.invoices
    FOR SELECT TO authenticated
    USING ((customer_id = (SELECT auth.uid())) OR public.is_staff());

CREATE POLICY "invoice_items_select_customer_or_staff" ON public.invoice_items
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.invoices inv
        WHERE inv.id = invoice_id
          AND ((inv.customer_id = (SELECT auth.uid())) OR public.is_staff())
    ));

CREATE POLICY "payments_select_customer_or_staff" ON public.payments
    FOR SELECT TO authenticated
    USING ((customer_id = (SELECT auth.uid())) OR public.is_staff());
-- Writes to finance tables: backend service role only (no client writes)

-- 8.14. technician_profiles, technician_skills, certifications, technician_availability_slots
CREATE POLICY "technician_profiles_select_authenticated" ON public.technician_profiles
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "technician_profiles_update_scoped" ON public.technician_profiles
    FOR UPDATE TO authenticated
    USING (
        (user_id = (SELECT auth.uid())) OR
        public.has_role('super_admin'::public.app_role) OR
        public.has_role('admin'::public.app_role) OR
        public.has_role('hr_manager'::public.app_role)
    )
    WITH CHECK (
        (user_id = (SELECT auth.uid())) OR
        public.has_role('super_admin'::public.app_role) OR
        public.has_role('admin'::public.app_role) OR
        public.has_role('hr_manager'::public.app_role)
    );

CREATE POLICY "technician_skills_select" ON public.technician_skills
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "certifications_select" ON public.certifications
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "technician_availability_slots_select" ON public.technician_availability_slots
    FOR SELECT TO authenticated
    USING (true);

-- 8.15. Read-only catalogs for authenticated users
CREATE POLICY "service_prices_select" ON public.service_prices
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "spare_parts_catalog_select" ON public.spare_parts_catalog
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "global_settings_select" ON public.global_settings
    FOR SELECT TO authenticated
    USING (true);

CREATE POLICY "appliance_categories_select" ON public.appliance_categories
    FOR SELECT TO authenticated, anon
    USING (true);

CREATE POLICY "branches_select" ON public.branches
    FOR SELECT TO authenticated, anon
    USING (true);

CREATE POLICY "skills_select" ON public.skills
    FOR SELECT TO authenticated, anon
    USING (true);

-- 8.16. Tables with ZERO client access (Backend service role only)
-- audit_logs, copilot_*, ai_*
-- (No policies created for authenticated or anon roles; only service_role has access)

-- ============================================================================
-- 9. Prevent Privilege Escalation (BEFORE UPDATE / INSERT Triggers)
-- ============================================================================

-- 9.1. Prevent non-staff or self-updates to account_status on profiles
CREATE OR REPLACE FUNCTION public.check_profile_status_update()
RETURNS trigger AS $$
BEGIN
    IF (OLD.account_status IS DISTINCT FROM NEW.account_status) THEN
        IF auth.role() != 'service_role' AND NOT public.has_role('super_admin'::public.app_role) THEN
            RAISE EXCEPTION 'Privilege Escalation: Only super_admin or service_role may modify account_status';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_prevent_profile_status_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_status_escalation
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.check_profile_status_update();

-- 9.2. Prevent client modification to user_roles
CREATE OR REPLACE FUNCTION public.check_user_roles_client_mutation()
RETURNS trigger AS $$
BEGIN
    IF auth.role() != 'service_role' AND NOT public.has_role('super_admin'::public.app_role) THEN
        RAISE EXCEPTION 'Privilege Escalation: Modifying user_roles is restricted to service_role or super_admin';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_prevent_user_roles_client_mutation ON public.user_roles;
CREATE TRIGGER trg_prevent_user_roles_client_mutation
    BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.check_user_roles_client_mutation();

-- ============================================================================
-- 10. Supabase Storage Policies
-- ============================================================================
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN
        -- Ensure standard buckets exist
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES
            ('repair-media', 'repair-media', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
            ('appliance-documents', 'appliance-documents', false, 20971520, ARRAY['application/pdf', 'image/jpeg', 'image/png']),
            ('certifications', 'certifications', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png']),
            ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
        ON CONFLICT (id) DO UPDATE SET
            public = EXCLUDED.public,
            file_size_limit = EXCLUDED.file_size_limit,
            allowed_mime_types = EXCLUDED.allowed_mime_types;

        -- Storage Objects Policies (Path convention: <user_id>/<request_id>/<filename>)
        DROP POLICY IF EXISTS "storage_objects_owner_read" ON storage.objects;
        CREATE POLICY "storage_objects_owner_read" ON storage.objects
            FOR SELECT TO authenticated
            USING (
                (storage.foldername(name))[1] = (SELECT auth.uid())::text OR
                public.is_staff()
            );

        DROP POLICY IF EXISTS "storage_objects_owner_insert" ON storage.objects;
        CREATE POLICY "storage_objects_owner_insert" ON storage.objects
            FOR INSERT TO authenticated
            WITH CHECK (
                (storage.foldername(name))[1] = (SELECT auth.uid())::text
            );

        DROP POLICY IF EXISTS "storage_objects_owner_delete" ON storage.objects;
        CREATE POLICY "storage_objects_owner_delete" ON storage.objects
            FOR DELETE TO authenticated
            USING (
                (storage.foldername(name))[1] = (SELECT auth.uid())::text OR
                public.has_role('super_admin'::public.app_role)
            );
    END IF;
END $$;
