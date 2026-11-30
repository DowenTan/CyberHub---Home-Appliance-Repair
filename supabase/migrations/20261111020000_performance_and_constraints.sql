-- Migration: Performance Indexes & Data Quality Constraints (C15)
-- UTC Timestamp: 20261111020000
-- Idempotent: Safe to execute repeatedly without side effects.

-- ----------------------------------------------------------------------------
-- 1. Performance Indexes for High-Traffic Query Hotspots
-- ----------------------------------------------------------------------------

-- A. Dispatch & Queue Queries: filtering by branch and status, ordered by recency
CREATE INDEX IF NOT EXISTS idx_repair_requests_branch_status_created 
    ON public.repair_requests (branch_id, status, created_at DESC);

-- B. Technician Roster & Active Assignments Lookup
CREATE INDEX IF NOT EXISTS idx_job_assignments_tech_status 
    ON public.job_assignments (technician_id, assignment_status);

-- C. Billing & Invoicing: status filtering with issued date sorting
CREATE INDEX IF NOT EXISTS idx_invoices_status_issued 
    ON public.invoices (status, issued_at DESC);

-- D. Certification Expiry Monitoring: for compliance alerts
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'certifications'
    ) THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_indexes 
            WHERE schemaname = 'public' AND tablename = 'certifications' AND indexname = 'idx_certifications_expires_on'
        ) THEN
            CREATE INDEX idx_certifications_expires_on ON public.certifications (expires_on);
        END IF;
    END IF;
END $$;

-- E. Audit Log Querying: ordered by timestamp DESC
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_name = 'audit_logs'
    ) THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_indexes 
            WHERE schemaname = 'public' AND tablename = 'audit_logs' AND indexname = 'idx_audit_logs_timestamp'
        ) THEN
            CREATE INDEX idx_audit_logs_timestamp ON public.audit_logs (timestamp DESC);
        END IF;
    END IF;
END $$;

-- F. Payments Index: lookup by invoice and status
CREATE INDEX IF NOT EXISTS idx_payments_invoice_status 
    ON public.payments (invoice_id, status);

-- ----------------------------------------------------------------------------
-- 2. Data Quality Constraints (Money & Non-Negative Ranges)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
    -- Invoices non-negative checks
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_invoice_positive_subtotal') THEN
        ALTER TABLE public.invoices ADD CONSTRAINT check_invoice_positive_subtotal CHECK (subtotal >= 0);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_invoice_positive_tax') THEN
        ALTER TABLE public.invoices ADD CONSTRAINT check_invoice_positive_tax CHECK (tax >= 0);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_invoice_positive_discount') THEN
        ALTER TABLE public.invoices ADD CONSTRAINT check_invoice_positive_discount CHECK (discount >= 0);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_invoice_positive_total') THEN
        ALTER TABLE public.invoices ADD CONSTRAINT check_invoice_positive_total CHECK (total >= 0);
    END IF;

    -- Payments positive amount check
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'check_payment_positive_amount') THEN
        ALTER TABLE public.payments ADD CONSTRAINT check_payment_positive_amount CHECK (amount > 0);
    END IF;
END $$;
