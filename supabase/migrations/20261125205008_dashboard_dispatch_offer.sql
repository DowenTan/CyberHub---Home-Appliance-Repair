-- The dashboard and automatic dispatcher must commit the same offer and repair state.
create function public.dashboard_dispatch_offer(
  p_repair uuid, p_technician uuid, p_replace boolean,
  p_deadline_minutes integer default null, p_score numeric default null, p_distance numeric default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  repair public.repair_requests;
  target public.technician_profiles;
  previous public.job_assignments;
  saved public.job_assignments;
begin
  select * into strict repair from public.repair_requests where id=p_repair for update;
  if repair.status not in ('pending','awaiting_assignment','offered','scheduled') then
    raise exception 'Repair cannot be dispatched at its current stage' using errcode='22023';
  end if;
  select * into strict target from public.technician_profiles where user_id=p_technician for update;
  select * into previous from public.job_assignments where repair_request_id=p_repair
    and assignment_status in ('offered','accepted') for update;
  if previous.id is not null and not p_replace then
    return null;
  elsif previous.technician_id = p_technician then
    saved := previous;
  else
    if target.is_dispatchable is not true or target.account_status <> 'active'
      or target.availability_status in ('offline','on_leave') then
      raise exception 'Technician is unavailable for dispatch' using errcode='22023';
    end if;
    if previous.id is not null then
      update public.job_assignments set assignment_status='reassigned' where id=previous.id;
      update public.technician_profiles set availability_status='available'
        where user_id=previous.technician_id and availability_status='busy' and not exists (
          select 1 from public.job_assignments j join public.repair_requests r on r.id=j.repair_request_id
          where j.technician_id=previous.technician_id and j.assignment_status='accepted'
          and r.status not in ('completed','cancelled','closed'));
    end if;
    insert into public.job_assignments(repair_request_id,technician_id,assignment_status,response_deadline_at,
        assignment_score,distance_km) values (p_repair,p_technician,'offered',
      case when p_deadline_minutes is not null then now()+make_interval(mins=>p_deadline_minutes) end,
      p_score,p_distance) returning * into saved;
    update public.repair_requests set status='offered' where id=p_repair;
  end if;
  return jsonb_build_object('assignment_id',saved.id,'technician_id',saved.technician_id,
    'employee_code',target.employee_code,'response_deadline_at',saved.response_deadline_at,'status',saved.assignment_status);
end
$$;
revoke all on function public.dashboard_dispatch_offer(uuid,uuid,boolean,integer,numeric,numeric) from public, anon, authenticated;
grant execute on function public.dashboard_dispatch_offer(uuid,uuid,boolean,integer,numeric,numeric) to service_role;
