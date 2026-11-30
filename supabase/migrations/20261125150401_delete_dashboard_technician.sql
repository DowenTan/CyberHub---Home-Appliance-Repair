-- Serialize new active assignments with roster removal while retaining historical assignments.
create or replace function cyberhub_private.require_active_assignment_technician()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assignment_status in ('offered', 'accepted') then
    perform 1 from public.technician_profiles where user_id = new.technician_id for key share;
    if not found then
      raise exception 'No matching technician on the roster' using errcode = '23503';
    end if;
  end if;
  return new;
end
$$;
revoke all on function cyberhub_private.require_active_assignment_technician() from public, anon, authenticated;
create trigger check_assignment_roster before insert or update of technician_id, assignment_status
on public.job_assignments for each row execute function cyberhub_private.require_active_assignment_technician();

create function public.delete_dashboard_technician(p_id bigint)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  target public.technician_profiles;
begin
  select * into strict target from public.technician_profiles where id=p_id for update;
  if exists (select 1 from public.job_assignments where technician_id=target.user_id
             and assignment_status in ('offered','accepted')) then
    raise exception 'Reassign active work before removing this technician' using errcode='23503';
  end if;
  delete from public.technician_profiles where id=p_id;
  delete from public.user_roles where user_id=target.user_id and role='technician';
  return to_jsonb(target);
end
$$;
revoke all on function public.delete_dashboard_technician(bigint) from public, anon, authenticated;
grant execute on function public.delete_dashboard_technician(bigint) to service_role;
