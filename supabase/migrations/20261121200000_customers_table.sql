-- Migration: Create customers table if not exists with RLS policies and indexes

CREATE TABLE IF NOT EXISTS public.customers (
    id TEXT PRIMARY KEY,
    user_id UUID,
    raw_id TEXT,
    name TEXT NOT NULL,
    full_name TEXT,
    email TEXT,
    phone TEXT,
    city TEXT DEFAULT 'Klang Valley, Malaysia',
    address TEXT DEFAULT 'Klang Valley, Malaysia',
    total_orders INTEGER DEFAULT 0,
    total_spend NUMERIC(10, 2) DEFAULT 0.00,
    segment TEXT DEFAULT 'STANDARD',
    value_segment TEXT DEFAULT 'STANDARD',
    risk_evaluation TEXT DEFAULT 'LOW_RISK_LEGITIMATE',
    status TEXT DEFAULT 'active',
    account_status TEXT DEFAULT 'active',
    password TEXT DEFAULT 'CyberHub2026!',
    last_active TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'customers' AND policyname = 'Service role full access on customers') THEN
        CREATE POLICY "Service role full access on customers" ON public.customers FOR ALL TO service_role USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'customers' AND policyname = 'Authenticated full access on customers') THEN
        CREATE POLICY "Authenticated full access on customers" ON public.customers FOR ALL TO authenticated USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'customers' AND policyname = 'Anon select on customers') THEN
        CREATE POLICY "Anon select on customers" ON public.customers FOR SELECT TO anon USING (true);
    END IF;
END $$;

GRANT ALL ON public.customers TO service_role, postgres, authenticated;
GRANT SELECT ON public.customers TO anon;
