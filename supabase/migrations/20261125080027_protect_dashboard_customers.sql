-- The FastAPI customer directory provisions Auth accounts and checks staff permissions.
-- Mobile account holders manage their own contact details through public.profiles.
alter table public.customers alter column password drop default;
drop policy if exists "Authenticated full access on customers" on public.customers;
drop policy if exists "Anon select on customers" on public.customers;
revoke all privileges on table public.customers from public, anon, authenticated;
grant select, insert, update, delete on table public.customers to service_role;
