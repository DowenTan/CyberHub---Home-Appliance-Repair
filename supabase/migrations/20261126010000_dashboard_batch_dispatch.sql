create table public.dashboard_dispatch_plans (
  id uuid primary key, actor_id uuid not null, requested jsonb not null,
  offers jsonb not null default '[]', status text not null default 'applied'
    check (status in ('applied','undone')), created_at timestamptz not null default now()
);
alter table public.dashboard_dispatch_plans enable row level security;
revoke all on public.dashboard_dispatch_plans from public, anon, authenticated;
grant select,insert,update on public.dashboard_dispatch_plans to service_role;

create function public.dashboard_batch_dispatch(p_id uuid,p_actor uuid,p_assignments jsonb,p_undo boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  plan public.dashboard_dispatch_plans;
  item jsonb;
  repair public.repair_requests;
  technician uuid;
  receipt jsonb;
begin
  if not p_undo then
    if jsonb_typeof(p_assignments) is distinct from 'array' or jsonb_array_length(p_assignments) not between 1 and 100 then
      raise exception 'Review between 1 and 100 assignments' using errcode='22023';
    end if;
    insert into public.dashboard_dispatch_plans(id,actor_id,requested)
      values(p_id,p_actor,p_assignments) on conflict(id) do nothing;
  end if;
  select * into strict plan from public.dashboard_dispatch_plans where id=p_id and actor_id=p_actor for update;
  if p_undo then
    if plan.status='applied' then
      for item in select value from jsonb_array_elements(plan.offers) order by value->>'repair' loop
        select * into strict repair from public.repair_requests where id=(item->>'repair')::uuid for update;
        if repair.status <> 'offered' then raise exception 'A repair has progressed since dispatch' using errcode='22023'; end if;
        update public.job_assignments set assignment_status='cancelled',cancelled_reason='Batch dispatch undone'
          where id=(item->>'assignment_id')::uuid and repair_request_id=repair.id and assignment_status='offered';
        if not found then raise exception 'An offer has changed since dispatch' using errcode='22023'; end if;
        update public.repair_requests set status=(item->>'previous_status')::public.repair_status where id=repair.id;
      end loop;
      update public.dashboard_dispatch_plans set status='undone' where id=p_id returning * into plan;
    end if;
  elsif plan.requested is distinct from p_assignments or plan.status='undone' then
    raise exception 'Plan has changed; review the assignments again' using errcode='22023';
  elsif plan.offers='[]'::jsonb then
    for item in select value from jsonb_array_elements(p_assignments) order by value->>'order_id' loop
      select * into strict repair from public.repair_requests where id=(item->>'order_id')::uuid for update;
      if repair.status not in ('pending','awaiting_assignment') then
        raise exception 'An order is no longer waiting for dispatch' using errcode='22023';
      end if;
      select user_id into strict technician from public.technician_profiles
        where employee_code=item->>'tech_code' and user_id is not null;
      receipt := public.dashboard_dispatch_offer(repair.id,technician,false);
      if receipt is null then raise exception 'An order already has an assignment' using errcode='22023'; end if;
      plan.offers := plan.offers || jsonb_build_array(receipt || jsonb_build_object('repair',repair.id,'previous_status',repair.status));
    end loop;
    update public.dashboard_dispatch_plans set offers=plan.offers where id=p_id;
  end if;
  return jsonb_build_object('plan_id',p_id,'status',plan.status,'applied_assignments',jsonb_array_length(plan.offers));
end
$$;
revoke all on function public.dashboard_batch_dispatch(uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.dashboard_batch_dispatch(uuid,uuid,jsonb,boolean) to service_role;
