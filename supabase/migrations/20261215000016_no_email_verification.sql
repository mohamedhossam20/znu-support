-- USR-02: no email verification and no email links (replaces CON-01's check, OPN-04, USR-01 and
-- the link of IMP-05). An account works as soon as it exists; a forgotten password is replaced by
-- the Super Admin, whose name and number the "forgot password" page shows.

drop function public.admin_correct_email(uuid, text);

-- Accounts still waiting for a link can sign in now, and links already sent stop working.
update auth.users u set email_confirmed_at = now()
where u.email_confirmed_at is null and exists (select 1 from public.profiles p where p.id = u.id);
delete from public.auth_tokens where used_at is null;

insert into public.system_settings (key, value) values ('support_contact', '{"name": "", "phone": ""}')
on conflict (key) do nothing;

create function public.admin_set_support_contact(p_name text, p_phone text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb := jsonb_build_object('name', btrim(coalesce(p_name, '')), 'phone', btrim(coalesce(p_phone, '')));
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if length(v_new ->> 'name') not between 3 and 120 or (v_new ->> 'phone') !~ '^\+?[0-9]{3,15}$' then
    perform public.raise_app_error('invalid_input');
  end if;
  select value into v_old from public.system_settings where key = 'support_contact';
  update public.system_settings set value = v_new, updated_by = auth.uid(), updated_at = now()
  where key = 'support_contact';
  perform public.write_audit(auth.uid(), 'support_contact_changed', 'system_settings', 'support_contact', v_old, v_new);
end $$;

-- A password the Super Admin replaces. The server makes it and sets it through the Auth Admin API
-- after this check. It also lifts a lock: a forgotten password usually locks the account first.
create function public.admin_begin_password_reset(p_target uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_target = auth.uid() then
    perform public.raise_app_error('own_password');
  end if;
  perform public.assert_can_manage_user(p_target);
  if not (select is_active from public.profiles where id = p_target) then
    perform public.raise_app_error('account_disabled');
  end if;
  update public.profiles set locked_until = null, lock_cleared_at = now() where id = p_target;
  perform public.write_audit(auth.uid(), 'password_reset_by_admin', 'profile', p_target::text);
end $$;

revoke execute on function public.admin_set_support_contact, public.admin_begin_password_reset from public, anon;
grant execute on function public.admin_set_support_contact, public.admin_begin_password_reset to authenticated;
