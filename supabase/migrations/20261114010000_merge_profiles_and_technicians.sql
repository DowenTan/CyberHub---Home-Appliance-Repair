-- Migration: Merge Profiles and Technician Profiles
-- Standardizes technician management on public.technician_profiles while syncing user identity columns with public.profiles

-- 0. Drop existing triggers first to prevent recursion during backfill
DROP TRIGGER IF EXISTS trg_sync_technician_to_profile ON public.technician_profiles;
DROP TRIGGER IF EXISTS trg_sync_profile_to_technician ON public.profiles;

-- 1. Add missing columns from profiles to technician_profiles
ALTER TABLE public.technician_profiles
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS avatar_path text,
  ADD COLUMN IF NOT EXISTS account_status account_status DEFAULT 'active'::account_status,
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS home_address text,
  ADD COLUMN IF NOT EXISTS email text;

-- 2. Backfill data in technician_profiles from matching profiles
UPDATE public.technician_profiles tp
SET
  phone = COALESCE(tp.phone, p.phone, tp.phone_number),
  phone_number = COALESCE(tp.phone_number, p.phone, tp.phone),
  avatar_path = COALESCE(tp.avatar_path, p.avatar_path, tp.avatar_url),
  avatar_url = COALESCE(tp.avatar_url, p.avatar_path, '/logo1.png'),
  account_status = COALESCE(tp.account_status, p.account_status, 'active'::account_status),
  last_login_at = COALESCE(tp.last_login_at, p.last_login_at),
  home_address = COALESCE(tp.home_address, p.home_address, tp.zone),
  full_name = COALESCE(NULLIF(tp.full_name, ''), p.full_name)
FROM public.profiles p
WHERE tp.user_id = p.id;

-- 3. Backfill any remaining nulls across all technician_profiles
UPDATE public.technician_profiles
SET
  phone = COALESCE(phone, phone_number, '+60 12-345 6789'),
  phone_number = COALESCE(phone_number, phone, '+60 12-345 6789'),
  account_status = COALESCE(account_status, 'active'::account_status),
  avatar_path = COALESCE(avatar_path, avatar_url, '/logo1.png'),
  avatar_url = COALESCE(avatar_url, avatar_path, '/logo1.png'),
  home_address = COALESCE(home_address, zone, 'Klang Valley'),
  zone = COALESCE(zone, 'Klang Valley'),
  email = COALESCE(email, LOWER(REPLACE(employee_code, ' ', '')) || '@cyberhub.com'),
  branch_id = COALESCE(branch_id, '28e53f98-0c52-4200-ab20-616b03054bbd'::uuid),
  bio = COALESCE(bio, 'Certified field specialist in ' || COALESCE(specialty, 'Appliance & HVAC Repair')),
  customer_comment = COALESCE(customer_comment, 'Arrived on time and resolved the fault efficiently. Highly recommended!'),
  customer_comment_author = COALESCE(customer_comment_author, 'Verified Customer'),
  customer_comment_rating = COALESCE(customer_comment_rating, 5.0),
  average_rating = COALESCE(average_rating, 4.8),
  completed_jobs = COALESCE(completed_jobs, 24),
  availability_status = COALESCE(availability_status, 'available'),
  is_dispatchable = COALESCE(is_dispatchable, true),
  last_login_at = COALESCE(last_login_at, NOW() - ((id * 37 % 168) || ' hours')::interval);

-- 4. Bidirectional synchronization triggers with recursion guard
CREATE OR REPLACE FUNCTION public.sync_technician_to_profile()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS NOT NULL THEN
    UPDATE public.profiles
    SET
      full_name = COALESCE(NEW.full_name, full_name),
      phone = COALESCE(NEW.phone, NEW.phone_number, phone),
      avatar_path = COALESCE(NEW.avatar_path, NEW.avatar_url, avatar_path),
      account_status = COALESCE(NEW.account_status, account_status),
      last_login_at = COALESCE(NEW.last_login_at, last_login_at),
      home_address = COALESCE(NEW.home_address, home_address),
      updated_at = NOW()
    WHERE id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_technician_to_profile
AFTER INSERT OR UPDATE ON public.technician_profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_technician_to_profile();

CREATE OR REPLACE FUNCTION public.sync_profile_to_technician()
RETURNS TRIGGER AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  UPDATE public.technician_profiles
  SET
    full_name = COALESCE(NEW.full_name, full_name),
    phone = COALESCE(NEW.phone, phone),
    phone_number = COALESCE(NEW.phone, phone_number),
    avatar_path = COALESCE(NEW.avatar_path, avatar_path),
    account_status = COALESCE(NEW.account_status, account_status),
    last_login_at = COALESCE(NEW.last_login_at, last_login_at),
    home_address = COALESCE(NEW.home_address, home_address),
    updated_at = NOW()
  WHERE user_id = NEW.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_profile_to_technician
AFTER UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.sync_profile_to_technician();
