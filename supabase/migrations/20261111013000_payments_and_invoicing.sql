-- Migration: Payments & Webhooks Hardening (C14)
-- UTC Timestamp: 20261111013000
-- Idempotent: Safe to execute repeatedly without side effects.

-- ----------------------------------------------------------------------------
-- 1. Invoices Table & Total Check Constraint
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid,
    customer_id uuid,
    subtotal numeric(12,2) NOT NULL DEFAULT 0.00,
    tax numeric(12,2) NOT NULL DEFAULT 0.00,
    discount numeric(12,2) NOT NULL DEFAULT 0.00,
    total numeric(12,2) NOT NULL DEFAULT 0.00,
    status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('draft', 'unpaid', 'pending', 'paid', 'cancelled', 'refunded')),
    issued_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    paid_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Idempotently ensure CHECK constraint: total = subtotal + tax - discount
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'check_invoice_total_math'
    ) THEN
        ALTER TABLE public.invoices 
            ADD CONSTRAINT check_invoice_total_math 
            CHECK (total = (subtotal + tax - discount));
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Payments Table with Idempotency & State Machine
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id uuid NOT NULL,
    amount numeric(12,2) NOT NULL,
    currency text NOT NULL DEFAULT 'MYR',
    gateway_name text NOT NULL,
    gateway_event_id text,
    idempotency_key text UNIQUE NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'successful', 'failed', 'cancelled', 'refunded')),
    webhook_verified boolean NOT NULL DEFAULT false,
    refund_requested_by uuid,
    refund_approved_by uuid,
    refund_reason text,
    refunded_amount numeric(12,2) DEFAULT 0.00,
    refunded_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT unique_gateway_event UNIQUE (gateway_name, gateway_event_id)
);

-- ----------------------------------------------------------------------------
-- 3. Daily Gateway Reconciliation Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reconciliation_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_date date NOT NULL,
    total_gateway_amount numeric(12,2) NOT NULL DEFAULT 0.00,
    total_system_amount numeric(12,2) NOT NULL DEFAULT 0.00,
    matched_count integer NOT NULL DEFAULT 0,
    mismatch_count integer NOT NULL DEFAULT 0,
    discrepancies jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Enable RLS
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_reports ENABLE ROW LEVEL SECURITY;

-- Grants
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.invoices TO service_role;
        GRANT ALL ON TABLE public.payments TO service_role;
        GRANT ALL ON TABLE public.reconciliation_reports TO service_role;
    END IF;
END $$;
