-- Relax strict NOT NULL constraints on repair_requests for service_address_id and appliance_id
-- so that orders created via dashboard, copilot, or smart dispatch can be inserted gracefully.

ALTER TABLE public.repair_requests ALTER COLUMN service_address_id DROP NOT NULL;
ALTER TABLE public.repair_requests ALTER COLUMN appliance_id DROP NOT NULL;
