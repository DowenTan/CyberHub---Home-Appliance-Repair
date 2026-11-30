-- Migration: Unified Chat System and App-Dashboard Linking
-- Enables real-time communication between Technicians, Clients, Normal Admins on Mobile App and Superadmins on Dashboard

CREATE TABLE IF NOT EXISTS public.chat_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id text NOT NULL, -- e.g. 'tech:T-001', 'order:ORD-501', 'client:<user_id>'
    repair_request_id uuid REFERENCES public.repair_requests(id) ON DELETE SET NULL,
    sender_id text NOT NULL,
    sender_role text NOT NULL CHECK (sender_role IN ('super_admin', 'admin', 'technician', 'customer', 'system', 'agent')),
    sender_name text NOT NULL,
    text text NOT NULL,
    message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'call_event', 'system', 'photo', 'estimate', 'quotation')),
    attachment_url text,
    ciphertext text,
    is_read boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Indexes for lightning-fast thread lookups
CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_id ON public.chat_messages(thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_repair_id ON public.chat_messages(repair_request_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_sender ON public.chat_messages(sender_id);

-- Enable RLS
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- Service role bypass
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'chat_messages' AND policyname = 'service_role_full_chat'
    ) THEN
        CREATE POLICY service_role_full_chat ON public.chat_messages
            FOR ALL TO service_role USING (true) WITH CHECK (true);
    END IF;
END $$;

-- Authenticated users policy (read & insert own threads)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'chat_messages' AND policyname = 'chat_messages_read_policy'
    ) THEN
        CREATE POLICY chat_messages_read_policy ON public.chat_messages
            FOR SELECT TO authenticated
            USING (
                -- Superadmin & Admin can view all messages
                EXISTS (
                    SELECT 1 FROM public.user_roles ur 
                    WHERE ur.user_id = auth.uid() AND ur.role IN ('super_admin', 'admin', 'executive')
                )
                -- Or thread participant
                OR sender_id = auth.uid()::text
                OR thread_id LIKE '%' || auth.uid()::text || '%'
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'chat_messages' AND policyname = 'chat_messages_insert_policy'
    ) THEN
        CREATE POLICY chat_messages_insert_policy ON public.chat_messages
            FOR INSERT TO authenticated
            WITH CHECK (
                sender_id = auth.uid()::text
                OR EXISTS (
                    SELECT 1 FROM public.user_roles ur 
                    WHERE ur.user_id = auth.uid() AND ur.role IN ('super_admin', 'admin')
                )
            );
    END IF;
END $$;

-- Quotations table for formal technician quotations if not present
CREATE TABLE IF NOT EXISTS public.quotations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    repair_request_id uuid NOT NULL REFERENCES public.repair_requests(id) ON DELETE CASCADE,
    technician_id text,
    version integer NOT NULL DEFAULT 1,
    description text NOT NULL,
    total_myr numeric(10, 2) NOT NULL CHECK (total_myr >= 0),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
    decision_reason text,
    scheduled_start_at timestamptz,
    scheduled_end_at timestamptz,
    started_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE tablename = 'quotations' AND policyname = 'quotations_all_access'
    ) THEN
        CREATE POLICY quotations_all_access ON public.quotations
            FOR ALL TO authenticated USING (true) WITH CHECK (true);
    END IF;
END $$;
