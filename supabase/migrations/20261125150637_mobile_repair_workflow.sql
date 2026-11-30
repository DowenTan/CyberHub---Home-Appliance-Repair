create table public.repair_quotations (
  id uuid primary key,
  repair_request_id uuid not null references public.repair_requests(id) on delete cascade,
  assignment_id uuid not null references public.job_assignments(id) on delete cascade,
  customer_id uuid not null references public.profiles(id),
  version integer not null check (version > 0),
  description text not null check (length(trim(description)) between 10 and 2000),
  total_myr numeric(9,2) not null check (total_myr > 0 and total_myr <= 1000000),
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  decision_reason text not null default '',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  started_at timestamptz,
  unique (repair_request_id, version)
);
alter table public.repair_quotations enable row level security;
revoke all on public.repair_quotations from public, anon, authenticated;
grant select, insert, update, delete on public.repair_quotations to service_role;

-- FastAPI supplies the verified caller UUID. Serialize against dashboard edits to the same repair.
create function public.mobile_repair_action(p_actor uuid, p_repair uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r public.repair_requests;
  a public.job_assignments;
  q public.repair_quotations;
  next_status public.repair_status;
  reason text := trim(coalesce(p_data->>'reason',''));
  response jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and account_status='active') then
    raise exception 'Active account required' using errcode='42501';
  end if;
  select * into r from public.repair_requests where id=p_repair for update;
  if not found then raise no_data_found; end if;
  select * into a from public.job_assignments where repair_request_id=r.id
    and assignment_status in ('accepted','offered') order by created_at desc limit 1 for update;

  if p_action in ('cancel','accept_quote','reject_quote') then
    if r.customer_id is distinct from p_actor then raise no_data_found; end if;
  else
    if a.technician_id is distinct from p_actor or a.id is distinct from (p_data->>'assignment_id')::uuid then raise no_data_found; end if;
    perform 1 from public.technician_profiles where user_id=p_actor and account_status='active' for update;
    if not found then raise no_data_found; end if;
  end if;

  if r.status in ('cancelled','closed','completed') then raise exception 'Repair is closed' using errcode='P0001'; end if;

  if p_action='cancel' then
    if r.status not in ('pending','awaiting_assignment','offered','scheduled') or
        (r.scheduled_start_at is not null and r.scheduled_start_at <= now()+interval '2 hours') then
      raise exception 'Cancellation window closed' using errcode='P0001';
    end if;
    if length(reason) not between 1 and 500 then raise exception 'Cancellation reason required' using errcode='22023'; end if;
    update public.repair_requests set cancellation_reason=reason,cancelled_at=now() where id=r.id;
    update public.job_assignments set assignment_status='cancelled',cancelled_reason=reason
      where repair_request_id=r.id and assignment_status in ('offered','accepted');
    next_status := 'cancelled';
    response := jsonb_build_object('id',r.id,'status',next_status);

  elsif p_action in ('accept_job','reject_job') then
    if a.assignment_status <> 'offered' or (a.response_deadline_at is not null and a.response_deadline_at<=now())
        or r.status not in ('pending','awaiting_assignment','offered','scheduled') then
      raise exception 'Offer changed or expired' using errcode='P0001';
    end if;
    if p_action='reject_job' and length(reason) not between 1 and 500 then raise exception 'Reason required' using errcode='22023'; end if;
    update public.job_assignments set assignment_status=case when p_action='accept_job' then 'accepted'::public.assignment_status else 'rejected' end,
      responded_at=now(),rejection_reason=nullif(reason,'') where id=a.id returning * into a;
    next_status := case when p_action='accept_job' then 'scheduled' else 'awaiting_assignment' end;
    if p_action='accept_job' then update public.technician_profiles set availability_status='busy' where user_id=p_actor; end if;
    response := jsonb_build_object('id',a.id,'status',a.assignment_status);

  elsif p_action in ('on_the_way','arrived','diagnosing','completed') then
    if a.assignment_status <> 'accepted' or not (
       (p_action='on_the_way' and r.status in ('pending','awaiting_assignment','offered','scheduled')) or
       (p_action='arrived' and r.status='on_the_way') or (p_action='diagnosing' and r.status='arrived') or
       (p_action='completed' and r.status='in_progress')) then
       raise exception 'Invalid progress transition' using errcode='P0001';
    end if;
    next_status := p_action::public.repair_status;
    if p_action='completed' then update public.repair_requests set completed_at=now() where id=r.id; end if;
    response := jsonb_build_object('id',a.id,'status',next_status);

  elsif p_action='submit_quote' then
    if r.customer_id is null or a.assignment_status <> 'accepted' then raise exception 'Customer and accepted assignment required' using errcode='P0001'; end if;
    select * into q from public.repair_quotations where id=(p_data->>'quote_id')::uuid;
    if found then
      if q.assignment_id=a.id and q.customer_id=r.customer_id and q.description=trim(p_data->>'description') and q.total_myr=(p_data->>'total_myr')::numeric then
        return jsonb_build_object('id',q.id,'status',q.status);
      end if;
      raise exception 'Request identifier reused' using errcode='P0001';
    end if;
    if r.status <> 'diagnosing' then raise exception 'Checking required' using errcode='P0001'; end if;
    insert into public.repair_quotations(id,repair_request_id,assignment_id,customer_id,version,description,total_myr)
    select (p_data->>'quote_id')::uuid,r.id,a.id,r.customer_id,coalesce(max(version),0)+1,trim(p_data->>'description'),(p_data->>'total_myr')::numeric
      from public.repair_quotations where repair_request_id=r.id returning * into q;
    next_status := 'quoted';
    response := jsonb_build_object('id',q.id,'status',q.status);

  elsif p_action in ('accept_quote','reject_quote','start_quote') then
    select * into q from public.repair_quotations where repair_request_id=r.id and assignment_id=a.id and customer_id=r.customer_id
      order by version desc limit 1 for update;
    if not found or q.id is distinct from (p_data->>'quote_id')::uuid then raise no_data_found; end if;
    if a.assignment_status <> 'accepted' then raise exception 'Assignment changed' using errcode='P0001'; end if;
    if p_action='start_quote' then
      if q.status <> 'accepted' or q.started_at is not null or r.status not in ('quoted','scheduled') then
        raise exception 'Approved quotation required' using errcode='P0001';
      end if;
      update public.repair_quotations set started_at=now() where id=q.id returning * into q;
      next_status := 'in_progress';
    else
      if r.status <> 'quoted' or q.status <> 'pending' then raise exception 'Quotation changed' using errcode='P0001'; end if;
      if p_action='reject_quote' and length(reason) not between 1 and 500 then raise exception 'Reason required' using errcode='22023'; end if;
      update public.repair_quotations set status=case when p_action='accept_quote' then 'accepted' else 'rejected' end,
        decision_reason=reason,decided_at=now() where id=q.id returning * into q;
      next_status := case when p_action='reject_quote' then 'diagnosing' else 'quoted' end;
    end if;
    response := jsonb_build_object('id',q.id,'status',q.status,'started_at',q.started_at);
  else
    raise exception 'Unknown action' using errcode='22023';
  end if;

  if p_action in ('on_the_way','start_quote') and exists (
    select 1 from public.job_assignments other join public.repair_requests job on job.id=other.repair_request_id
    where other.technician_id=p_actor and other.assignment_status='accepted' and job.id<>r.id
      and job.status in ('on_the_way','arrived','diagnosing','in_progress')
  ) then raise exception 'You already have an active on-site job. Finish it before starting another.' using errcode='P0001'; end if;

  update public.repair_requests set status=next_status where id=r.id;
  if p_action in ('cancel','reject_job','completed') and a.technician_id is not null then
    update public.technician_profiles set availability_status='available' where user_id=a.technician_id and availability_status='busy'
      and not exists (select 1 from public.job_assignments j join public.repair_requests repair on repair.id=j.repair_request_id
        where j.technician_id=a.technician_id and j.assignment_status in ('offered','accepted') and repair.status not in ('completed','closed','cancelled'));
  end if;
  return response;
end;
$$;
revoke all on function public.mobile_repair_action(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.mobile_repair_action(uuid,uuid,text,jsonb) to service_role;
