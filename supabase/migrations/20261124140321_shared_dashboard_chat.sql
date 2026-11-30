-- Both apps read the same messages. Mobile clients can only access their own conversation.
create table if not exists public.chat_messages (
    id uuid primary key default gen_random_uuid(),
    thread_id text not null,
    repair_request_id uuid references public.repair_requests(id) on delete set null,
    sender_id text not null,
    sender_role text not null check (sender_role in ('super_admin','admin','technician','customer','system','agent')),
    sender_name text not null,
    text text not null,
    message_type text not null default 'text' check (message_type in ('text','call_event','system','photo','estimate','quotation')),
    attachment_url text,
    ciphertext text,
    is_read boolean not null default false,
    created_at timestamptz not null default now()
);
create index if not exists idx_chat_messages_thread_id on public.chat_messages(thread_id, created_at);
create index if not exists idx_chat_messages_repair_id on public.chat_messages(repair_request_id);
alter table public.chat_messages enable row level security;

-- The shared dashboard inbox goes through the authenticated FastAPI service.
revoke all on public.chat_messages from public, anon, authenticated;
grant select, insert (thread_id, sender_id, sender_name, sender_role, text, message_type)
    on public.chat_messages to authenticated;
grant select, insert on public.chat_messages to service_role;

drop policy if exists chat_messages_read_policy on public.chat_messages;
drop policy if exists chat_messages_insert_policy on public.chat_messages;

create policy chat_messages_read_policy on public.chat_messages for select to authenticated
using (
    thread_id = 'client:' || (select auth.uid())::text
    or thread_id in (
        select 'tech:' || upper(trim(employee_code)) from public.technician_profiles
        where user_id = (select auth.uid())
    )
);
create policy chat_messages_insert_policy on public.chat_messages for insert to authenticated
with check (
    sender_id = (select auth.uid())::text and message_type = 'text'
    and length(trim(text)) between 1 and 8000
    and length(trim(sender_name)) between 1 and 200
    and (
        (sender_role = 'customer' and thread_id = 'client:' || (select auth.uid())::text)
        or (sender_role = 'technician' and thread_id in (
            select 'tech:' || upper(trim(employee_code)) from public.technician_profiles
            where user_id = (select auth.uid())
        ))
    )
);

create or replace view public.dashboard_chat_threads with (security_invoker = true) as
select latest.thread_id, latest.text as last_message, latest.created_at as last_message_time,
       latest.sender_name, latest.message_count,
       coalesce(p.full_name, t.full_name) as participant_name
from (
    select distinct on (thread_id) thread_id, text, created_at, sender_name,
           count(*) over (partition by thread_id) as message_count
    from public.chat_messages
    order by thread_id, created_at desc, id desc
) latest
left join public.profiles p on latest.thread_id = 'client:' || p.id::text
left join public.technician_profiles t on latest.thread_id = 'tech:' || upper(trim(t.employee_code));
revoke all on public.dashboard_chat_threads from public, anon, authenticated;
grant select on public.dashboard_chat_threads to service_role;
