create or replace function public.delete_dashboard_technician(p_id bigint)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  target public.technician_profiles;
begin
  select * into strict target from public.technician_profiles where id=p_id for update;
  if exists (select 1 from public.job_assignments j join public.repair_requests r on r.id=j.repair_request_id
             where j.technician_id=target.user_id and j.assignment_status in ('offered','accepted')
               and r.status not in ('completed','closed','cancelled')) then
    raise exception 'Reassign active work before removing this technician' using errcode='23503';
  end if;
  delete from public.technician_profiles where id=p_id;
  delete from public.user_roles where user_id=target.user_id and role='technician';
  return to_jsonb(target);
end
$$;
revoke all on function public.delete_dashboard_technician(bigint) from public, anon, authenticated;
grant execute on function public.delete_dashboard_technician(bigint) to service_role;

-- Lock the recipient until delivery commits, including when mobile writes directly via RLS.
create function cyberhub_private.lock_chat_recipient() returns trigger
language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  if new.thread_id like 'tech:%' then
    select user_id into strict recipient from public.technician_profiles
      where 'tech:' || upper(trim(employee_code)) = new.thread_id for share;
    if recipient is null or (new.sender_role='technician' and new.sender_id <> recipient::text) then
      raise exception 'No matching technician account' using errcode='23503';
    end if;
  end if;
  return new;
end
$$;
revoke all on function cyberhub_private.lock_chat_recipient() from public, anon, authenticated;
create trigger lock_chat_recipient before insert on public.chat_messages
for each row execute function cyberhub_private.lock_chat_recipient();

create function cyberhub_private.move_technician_conversation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare old_key text; new_key text; archive_key text;
begin
  if tg_op <> 'INSERT' then
    old_key := 'tech:' || upper(trim(old.employee_code));
  end if;
  if tg_op <> 'DELETE' then
    new_key := 'tech:' || upper(trim(new.employee_code));
    if tg_op='UPDATE' and new.user_id is not distinct from old.user_id and old_key=new_key then
      return null;
    end if;
    if old_key is distinct from new_key then
      -- A previously vacant code may have messages from before roster lifecycle tracking.
      archive_key := 'archived-tech:' || gen_random_uuid()::text || ':' || substr(new_key,6);
      update public.chat_messages set thread_id=archive_key where thread_id=new_key;
    end if;
  end if;
  if tg_op <> 'INSERT' then
    if tg_op='UPDATE' and new.user_id is not distinct from old.user_id and new_key is not null then
      update public.chat_messages set thread_id=new_key where thread_id=old_key;
    else
      update public.chat_messages set thread_id='archived-tech:' || coalesce(old.user_id::text,old.id::text) || ':' || substr(old_key,6)
        where thread_id=old_key;
    end if;
  end if;
  return null;
end
$$;
revoke all on function cyberhub_private.move_technician_conversation() from public, anon, authenticated;
create trigger move_technician_conversation after insert or delete or update of employee_code,user_id on public.technician_profiles
for each row execute function cyberhub_private.move_technician_conversation();
