-- Membership & Subscription Tiers + Technician Attributes Migration
CREATE TABLE IF NOT EXISTS public.membership_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  monthly_rm NUMERIC(10, 2) NOT NULL DEFAULT 0,
  annual_rm NUMERIC(10, 2) NOT NULL DEFAULT 0,
  appliances_covered INTEGER NOT NULL DEFAULT 0,
  included_visits_per_year INTEGER NOT NULL DEFAULT 0,
  rollover_max_visits INTEGER NOT NULL DEFAULT 0,
  waiting_period_days INTEGER NOT NULL DEFAULT 14,
  labour_discount_pct INTEGER NOT NULL DEFAULT 0,
  parts_discount_pct INTEGER NOT NULL DEFAULT 0,
  parts_claim_cap_rm NUMERIC(10, 2),
  sla_policy TEXT NOT NULL DEFAULT 'STANDARD',
  preventive_service_per_year INTEGER NOT NULL DEFAULT 0,
  repair_warranty_days INTEGER NOT NULL DEFAULT 30,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.customer_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id TEXT NOT NULL,
  plan_id TEXT NOT NULL REFERENCES public.membership_plans(id),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
  waiting_period_days INTEGER NOT NULL DEFAULT 14,
  claims_eligible_at TIMESTAMPTZ,
  intake_notes TEXT DEFAULT '',
  intake_photos JSONB NOT NULL DEFAULT '[]'::jsonb,
  visits_remaining INTEGER NOT NULL DEFAULT 0,
  rollover_visits INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscription_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID REFERENCES public.customer_subscriptions(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL,
  subtotal_rm NUMERIC(10, 2) NOT NULL,
  tax_rm NUMERIC(10, 2) NOT NULL,
  discount_rm NUMERIC(10, 2) NOT NULL DEFAULT 0,
  total_rm NUMERIC(10, 2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.technician_profiles
  ADD COLUMN IF NOT EXISTS plan_tiers_served JSONB DEFAULT '["member","essential"]'::jsonb,
  ADD COLUMN IF NOT EXISTS skill_grade TEXT DEFAULT 'technician',
  ADD COLUMN IF NOT EXISTS appliance_categories_certified JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS gas_electrical_clearance BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS preventive_maintenance_qualified BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS after_hours_on_call BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS on_call_roster_slot TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS max_concurrent_jobs INTEGER DEFAULT 3,
  ADD COLUMN IF NOT EXISTS service_radius_km INTEGER DEFAULT 25,
  ADD COLUMN IF NOT EXISTS vehicle_van_stock JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS id_background_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS languages_spoken JSONB DEFAULT '["English","Bahasa Malaysia"]'::jsonb,
  ADD COLUMN IF NOT EXISTS employment_type TEXT DEFAULT 'full_time';
