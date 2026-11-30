-- Migration: Part B AI Features Tables (B2 to B11)
-- UTC Timestamp: 20261111023000
-- Idempotent: Safe to execute repeatedly without side effects.

-- ----------------------------------------------------------------------------
-- 1. B2: Copilot Alert Rules
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.copilot_alert_rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    metric_name text NOT NULL,
    threshold jsonb NOT NULL DEFAULT '{}'::jsonb,
    enabled boolean NOT NULL DEFAULT true,
    cooldown_minutes integer NOT NULL DEFAULT 60,
    last_triggered_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 2. B3 & B4: Appliance Documents & Error Codes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appliance_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    appliance_id uuid,
    document_type text NOT NULL CHECK (document_type IN ('receipt', 'warranty_card', 'manual', 'service_bulletin', 'other')),
    file_path text NOT NULL,
    sha256 text,
    extracted_text text,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.appliance_error_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    brand text NOT NULL,
    model_family text NOT NULL,
    code text NOT NULL,
    meaning text NOT NULL,
    checks jsonb NOT NULL DEFAULT '[]'::jsonb,
    source_document_id uuid,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_brand_model_error_code UNIQUE (brand, model_family, code)
);

-- ----------------------------------------------------------------------------
-- 3. B6: AI Message Insights (Customer Care Triage)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_message_insights (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_table text NOT NULL DEFAULT 'customer_interactions',
    source_id text NOT NULL,
    sentiment text NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
    emotion text,
    topics text[] NOT NULL DEFAULT '{}',
    urgency text NOT NULL CHECK (urgency IN ('low', 'normal', 'high')),
    language text NOT NULL DEFAULT 'en',
    is_spam boolean NOT NULL DEFAULT false,
    suggested_action text,
    escalated_to_human boolean NOT NULL DEFAULT false,
    model_version text NOT NULL DEFAULT 'v1',
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 4. B7: Demand Forecasting & Parts Inventory
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spare_parts_inventory (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sku text NOT NULL,
    branch_id uuid,
    on_hand integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
    reorder_point integer NOT NULL DEFAULT 5 CHECK (reorder_point >= 0),
    lead_time_days integer NOT NULL DEFAULT 7 CHECK (lead_time_days >= 0),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_sku_branch UNIQUE (sku, branch_id)
);

CREATE TABLE IF NOT EXISTS public.forecast_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid,
    category text NOT NULL,
    horizon_weeks integer NOT NULL DEFAULT 8,
    model_name text NOT NULL DEFAULT 'ets_calendar_baseline',
    mape numeric(5,2),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.forecast_points (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    forecast_run_id uuid REFERENCES public.forecast_runs(id) ON DELETE CASCADE,
    week_start date NOT NULL,
    predicted_demand numeric(8,2) NOT NULL,
    lower_bound numeric(8,2),
    upper_bound numeric(8,2),
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 5. B8: Fraud & Anomaly Cases
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.fraud_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_table text NOT NULL,
    entity_id text NOT NULL,
    rule text NOT NULL,
    severity text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    score numeric(5,2) NOT NULL DEFAULT 1.00,
    explanation jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'dismissed', 'confirmed')),
    reviewer_id uuid,
    notes text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 6. B9: Job Completion Reports
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid NOT NULL,
    technician_id uuid,
    work_done jsonb NOT NULL DEFAULT '[]'::jsonb,
    parts_used jsonb NOT NULL DEFAULT '[]'::jsonb,
    tests_performed jsonb NOT NULL DEFAULT '[]'::jsonb,
    result text NOT NULL CHECK (result IN ('fixed', 'partially_fixed', 'not_fixed')),
    follow_up_needed boolean NOT NULL DEFAULT false,
    customer_summary text NOT NULL,
    qa_checks jsonb NOT NULL DEFAULT '{}'::jsonb,
    labor_hours numeric(4,2) NOT NULL DEFAULT 1.0,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 7. B10: Warranty Claims
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.warranty_claims (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    warranty_type text NOT NULL CHECK (warranty_type IN ('manufacturer', 'repair_service', 'extended')),
    status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'more_information_required', 'approved', 'rejected', 'resolved', 'cancelled')),
    original_repair_request_id uuid,
    followup_repair_request_id uuid,
    appliance_id uuid,
    eligibility_verdict text,
    policy_clause_cited text,
    decision_reason text,
    customer_message_draft text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 8. B11: Customer Predictive Maintenance Nudges
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_nudges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id uuid NOT NULL,
    appliance_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('filter_replacement', 'aircon_service', 'warranty_expiry', 'preventive_check')),
    scheduled_for timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'cancelled', 'converted', 'opted_out')),
    channel text NOT NULL DEFAULT 'push' CHECK (channel IN ('push', 'email', 'in_app')),
    message_draft text NOT NULL,
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 9. Enable RLS and Set Service Role Grants
-- ----------------------------------------------------------------------------
ALTER TABLE public.copilot_alert_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appliance_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appliance_error_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_message_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spare_parts_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecast_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecast_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fraud_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warranty_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_nudges ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.copilot_alert_rules TO service_role;
        GRANT ALL ON TABLE public.appliance_documents TO service_role;
        GRANT ALL ON TABLE public.appliance_error_codes TO service_role;
        GRANT ALL ON TABLE public.ai_message_insights TO service_role;
        GRANT ALL ON TABLE public.spare_parts_inventory TO service_role;
        GRANT ALL ON TABLE public.forecast_runs TO service_role;
        GRANT ALL ON TABLE public.forecast_points TO service_role;
        GRANT ALL ON TABLE public.fraud_cases TO service_role;
        GRANT ALL ON TABLE public.job_reports TO service_role;
        GRANT ALL ON TABLE public.warranty_claims TO service_role;
        GRANT ALL ON TABLE public.customer_nudges TO service_role;
    END IF;
END $$;
