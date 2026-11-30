-- A named walk-in has no app identity. Existing app bookings retain their owner FK.
alter table public.repair_requests
  add column dashboard_guest_name text,
  alter column customer_id drop not null,
  add constraint repair_customer_or_guest check (
    customer_id is not null or nullif(btrim(dashboard_guest_name), '') is not null
  );

-- Limit new guest rows even on installations with legacy permissive read policies.
create policy dashboard_guest_anon_visibility on public.repair_requests
  as restrictive for select to anon using (customer_id is not null);
create policy dashboard_guest_user_visibility on public.repair_requests
  as restrictive for select to authenticated
  using (customer_id is not null or cyberhub_private.repair_access(id));

create table public.dashboard_order_details (
  repair_request_id uuid primary key references public.repair_requests(id) on delete cascade,
  details jsonb not null check (jsonb_typeof(details) = 'object')
);
alter table public.dashboard_order_details enable row level security;
revoke all on public.dashboard_order_details from public, anon, authenticated;
grant select, insert, update, delete on public.dashboard_order_details to service_role;

create function public.save_dashboard_order(p_id uuid, p_core jsonb, p_details jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r public.repair_requests;
  tech_uid uuid;
  old_tech uuid;
  binding_changed boolean;
begin
  if p_id is not null then
    select * into strict r from public.repair_requests where id = p_id for update;
  end if;
  binding_changed := p_core ? 'customer_id' and r.customer_id is distinct from (p_core->>'customer_id')::uuid;
  if binding_changed then
    r.appliance_id := null;
    r.service_address_id := null;
  end if;
  r := jsonb_populate_record(r, p_core);
  if (binding_changed or p_id is null) and r.customer_id is not null and not exists (
    select 1 from public.user_roles where user_id = r.customer_id and role = 'customer'
  ) then
    raise exception 'Select an existing customer' using errcode = '22023';
  end if;
  if (p_core ? 'appliance_id' and r.appliance_id is not null and not exists (
      select 1 from public.appliances where id = r.appliance_id and owner_id = r.customer_id))
    or (p_core ? 'service_address_id' and r.service_address_id is not null and not exists (
      select 1 from public.addresses where id = r.service_address_id and user_id = r.customer_id)) then
    raise exception 'Select an appliance and address belonging to this customer' using errcode = '22023';
  end if;
  if r.customer_id is not null then
    r.dashboard_guest_name := null;
  elsif p_details ? 'customer' then
    r.dashboard_guest_name := nullif(btrim(p_details->>'customer'), '');
  end if;

  if p_id is null then
    insert into public.repair_requests(booking_number, customer_id, appliance_id, service_address_id,
      issue_title, issue_description, urgency, status, dashboard_guest_name)
    values(r.booking_number, r.customer_id, r.appliance_id, r.service_address_id,
      r.issue_title, r.issue_description, r.urgency, r.status, r.dashboard_guest_name) returning * into r;
  else
    update public.repair_requests set customer_id = r.customer_id, appliance_id = r.appliance_id,
      service_address_id = r.service_address_id, issue_title = r.issue_title, issue_description = r.issue_description,
      urgency = r.urgency, status = r.status, dashboard_guest_name = r.dashboard_guest_name
    where id = p_id returning * into r;
  end if;

  if p_details ? 'assignedTech' then
    if nullif(btrim(p_details->>'assignedTech'), '') is not null then
      select user_id into strict tech_uid from public.technician_profiles
        where employee_code = p_details->>'assignedTech' and user_id is not null;
    end if;
    select technician_id into old_tech from public.job_assignments where repair_request_id = r.id
      and assignment_status in ('offered','accepted') for update;
    if old_tech is distinct from tech_uid then
      update public.job_assignments set assignment_status = 'reassigned' where repair_request_id = r.id
        and assignment_status in ('offered','accepted');
      if tech_uid is not null then
        insert into public.job_assignments(repair_request_id, technician_id, assignment_status)
          values (r.id, tech_uid, 'accepted');
        update public.technician_profiles set availability_status='busy' where user_id=tech_uid;
      end if;
      if old_tech is not null and not exists (select 1 from public.job_assignments where technician_id=old_tech
          and assignment_status in ('offered','accepted')) then
        update public.technician_profiles set availability_status='available'
          where user_id=old_tech and availability_status='busy';
      end if;
    end if;
  end if;
  insert into public.dashboard_order_details as existing(repair_request_id, details)
    values (r.id, p_details)
    on conflict (repair_request_id) do update set details = existing.details || excluded.details;
  return to_jsonb(r);
end
$$;
revoke all on function public.save_dashboard_order(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_dashboard_order(uuid,jsonb,jsonb) to service_role;

-- Dashboard customer changes and their linked profile commit together.
create function cyberhub_private.sync_dashboard_customer_profile()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user = 'service_role' and new.user_id is not null then
    if not exists (select 1 from public.user_roles where user_id=new.user_id and role='customer')
       or exists (select 1 from public.user_roles where user_id=new.user_id and role<>'customer') then
      raise exception 'Invalid customer profile' using errcode = '22023';
    end if;
    update public.profiles set full_name=new.full_name, phone=new.phone, home_address=new.address,
      account_status=coalesce(new.account_status,'active')::public.account_status where id=new.user_id;
    if not found then raise exception 'Customer profile not found' using errcode='P0002'; end if;
  end if;
  return new;
end
$$;
create trigger dashboard_sync_customer after insert or update of full_name,phone,address,account_status
  on public.customers for each row execute function cyberhub_private.sync_dashboard_customer_profile();

-- Make the original customer role created by Auth a staff role in the same transaction as profile edits.
create function public.save_dashboard_staff(p_id uuid, p_original_role public.app_role, p_changes jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.user_roles set
    role=coalesce((p_changes->>'role')::public.app_role,role),
    branch_id=case when p_changes ? 'branch_id' then (p_changes->>'branch_id')::uuid else branch_id end
    where user_id=p_id and role=p_original_role;
  if not found then raise exception 'Staff role has changed' using errcode='P0002'; end if;
  update public.profiles set full_name=coalesce(p_changes->>'full_name',full_name),
    account_status=coalesce((p_changes->>'account_status')::public.account_status,account_status)
    where id=p_id;
  if not found then raise exception 'Staff profile not found' using errcode='P0002'; end if;
end
$$;
revoke all on function public.save_dashboard_staff(uuid,public.app_role,jsonb) from public, anon, authenticated;
grant execute on function public.save_dashboard_staff(uuid,public.app_role,jsonb) to service_role;

