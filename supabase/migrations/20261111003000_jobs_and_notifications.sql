-- Migration: Reliable Background Jobs, Outbox Notifications & Realtime Enqueue (C12)
-- UTC Timestamp: 20261111003000

-- ============================================================================
-- 1. Table: public.background_jobs (Queue, Idempotency & Dead-Letter Queue)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.background_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    queue text NOT NULL DEFAULT 'default',
    task_name text NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'dead_letter')),
    idempotency_key text UNIQUE,
    attempts int NOT NULL DEFAULT 0,
    max_attempts int NOT NULL DEFAULT 5,
    run_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    locked_at timestamptz,
    locked_by text,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
    completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_background_jobs_polling
    ON public.background_jobs(status, run_at)
    WHERE status IN ('pending', 'failed');

CREATE INDEX IF NOT EXISTS idx_background_jobs_queue ON public.background_jobs(queue);

ALTER TABLE public.background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.background_jobs FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.background_jobs TO service_role;
    END IF;
END $$;

-- ============================================================================
-- 2. Table: public.notification_outbox (Safe Transactional Outbox Pattern)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.notification_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
    channel text NOT NULL CHECK (channel IN ('push', 'email', 'in_app')),
    template text NOT NULL,
    lang text NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'bm')),
    title text NOT NULL,
    body text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    attempts int NOT NULL DEFAULT 0,
    sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_pending
    ON public.notification_outbox(status, created_at)
    WHERE status = 'pending';

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT ALL ON TABLE public.notification_outbox TO service_role;
    END IF;
END $$;

-- ============================================================================
-- 3. Safe Trigger: enqueue_notification_push (Transactional Outbox)
-- ============================================================================
-- Inserts notification into outbox inside transaction (zero unsafe external network calls in SQL)
CREATE OR REPLACE FUNCTION public.enqueue_notification_push()
RETURNS trigger AS $$
BEGIN
    INSERT INTO public.notification_outbox (
        user_id,
        channel,
        template,
        lang,
        title,
        body,
        data
    )
    VALUES (
        NEW.user_id,
        'push',
        COALESCE(NEW.type, 'generic_alert'),
        'en',
        COALESCE(NEW.title, 'CyberHub Update'),
        COALESCE(NEW.message, 'You have a new update.'),
        jsonb_build_object('notification_id', NEW.id)
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Attach trigger to notifications table if present
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'notifications') THEN
        DROP TRIGGER IF EXISTS trg_enqueue_notification_push ON public.notifications;
        CREATE TRIGGER trg_enqueue_notification_push
            AFTER INSERT ON public.notifications
            FOR EACH ROW
            EXECUTE FUNCTION public.enqueue_notification_push();
    END IF;
END $$;
