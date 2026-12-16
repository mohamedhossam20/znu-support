-- USR-03: the Super Admin deletes an account for good. The row in profiles stays, so old tickets,
-- notes and the audit log keep the person's name; everything else about them goes: email, phone,
-- username, password, sessions, devices and notifications. Nothing brings the account back, and the
-- same person may register again with the same email.

alter table public.profiles
  add column deleted_at timestamptz,
  add constraint deleted_is_inactive check (deleted_at is null or not is_active);

-- One guard for every function that edits, enables, unlocks or resets an account.
create function public.profiles_deleted_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  perform public.raise_app_error('account_deleted');
  return null;
end $$;
create trigger profiles_deleted_guard before update on public.profiles
  for each row when (old.deleted_at is not null and old is distinct from new) execute function public.profiles_deleted_guard();

-- As before, except that a deletion does not copy the email and phone it erases into the log:
-- admin_delete_account() writes its own line.
create or replace function public.profiles_audit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := '{}';
  v_new jsonb := '{}';
  v_col text;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  foreach v_col in array array['full_name', 'email', 'phone', 'role', 'org_unit_id', 'department', 'is_active'] loop
    if (to_jsonb(old) -> v_col) is distinct from (to_jsonb(new) -> v_col) then
      v_old := v_old || jsonb_build_object(v_col, to_jsonb(old) -> v_col);
      v_new := v_new || jsonb_build_object(v_col, to_jsonb(new) -> v_col);
    end if;
  end loop;
  if v_new <> '{}' then
    perform public.write_audit(
      coalesce(nullif(current_setting('app.actor_id', true), '')::uuid, auth.uid()),
      'profile_updated', 'profile', new.id::text, v_old, v_new);
  end if;
  return new;
end $$;

create function public.admin_delete_account(p_target uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  p public.profiles;
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_target = auth.uid() then
    perform public.raise_app_error('own_account');
  end if;
  perform public.assert_can_manage_user(p_target);
  select * into p from public.profiles where id = p_target for update;
  if p.deleted_at is not null then
    perform public.raise_app_error('account_deleted');
  end if;
  perform public.assert_not_last_admin(p_target);
  -- Work in hand is given to somebody else first. A reporter's open tickets simply carry on.
  if exists (
    select 1 from public.tickets t
    where (t.assigned_technician_id = p_target and t.status in ('assigned', 'accepted', 'on_the_way', 'started'))
       or (t.primary_engineer_id = p_target and t.status in ('eng_assigned', 'eng_on_the_way', 'eng_started'))
  ) then
    perform public.raise_app_error('has_open_work');
  end if;

  update public.engineer_support_requests
  set status = 'cancelled', cancel_reason = 'تم حذف حساب المهندس', cancelled_at = now()
  where helper_engineer_id = p_target and status in ('pending', 'accepted')
    and ticket_id in (select id from public.tickets where status not in ('closed', 'cancelled'));
  update public.locations set workstation_user_id = null where workstation_user_id = p_target;
  delete from public.push_subscriptions where user_id = p_target;
  delete from public.notifications where user_id = p_target;
  delete from public.notification_preferences where user_id = p_target;
  delete from public.auth_tokens where user_id = p_target;

  update public.profiles set
    is_active = false, deleted_at = now(), phone = null, locked_until = null,
    username = 'deleted.x' || left(replace(p_target::text, '-', ''), 32),
    email = 'deleted.' || p_target || '@deleted.invalid'
  where id = p_target;

  -- The sign-in itself: every device is out at once (current_app_role() needs a live session).
  delete from auth.sessions where user_id = p_target;
  delete from auth.identities where user_id = p_target;
  update auth.users set
    email = 'deleted.' || p_target || '@deleted.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}', banned_until = now() + interval '100 years'
  where id = p_target;

  perform public.write_audit(auth.uid(), 'account_deleted', 'profile', p_target::text,
    jsonb_build_object('full_name', p.full_name, 'username', p.username, 'role', p.role));
end $$;

revoke execute on function public.admin_delete_account, public.profiles_deleted_guard from public, anon, authenticated;
grant execute on function public.admin_delete_account to authenticated;
