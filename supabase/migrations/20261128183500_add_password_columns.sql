ALTER TABLE public.technician_profiles ADD COLUMN IF NOT EXISTS password text;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS password text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password text;
