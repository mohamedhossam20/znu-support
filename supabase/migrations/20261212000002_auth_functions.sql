-- Phase 1: login protection, email tokens, account management RPCs.

-- ---------------------------------------------------------------------------
-- Login protection (service_role only; called by the login server action)
-- Rule (Planning §5.12): 5 failures within 10 minutes => locked for 15 minutes.
-- The same rule applies to usernames that do not exist, so "locked" never
-- reveals whether an account exists.
-- ---------------------------------------------------------------------------
create function public.login_lock_until(p_username extensions.citext)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  with since as (
    select p.lock_cleared_at as cleared from public.profiles p where p.username = p_username
  ),
  fails as (
    select a.created_at,
           count(*) over (order by a.created_at range between interval '10 minutes' preceding and current row) as n
    from public.login_attempts a
    where a.username_attempted = p_username
      and not a.succeeded
      and a.created_at > now() - interval '25 minutes'
      and a.created_at > coalesce((select cleared from since), '-infinity'::timestamptz)
  )
  select max(created_at) + interval '15 minutes' from fails where n >= 5
$$;

-- Returns the email to sign in with, or a status the app turns into a generic message.
create function public.login_precheck(p_username text, p_ip inet)
returns table (status text, email text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_profile public.profiles%rowtype;
  v_lock timestamptz;
begin
  -- Per-IP limit: 30 failures in 10 minutes from one address.
  if p_ip is not null and (
    select count(*) from public.login_attempts
    where ip = p_ip and not succeeded and created_at > now() - interval '10 minutes'
  ) >= 30 then
    return query select 'ip_blocked'::text, null::text;
    return;
  end if;

  v_lock := public.login_lock_until(p_username::extensions.citext);
  if v_lock is not null and v_lock > now() then
    return query select 'locked'::text, null::text;
    return;
  end if;

  select * into v_profile from public.profiles where username = p_username::extensions.citext;
  if not found then
    return query select 'unknown'::text, null::text;
  elsif not v_profile.is_active then
    return query select 'inactive'::text, null::text;
  else
    return query select 'ok'::text, v_profile.email::text;
  end if;
end $$;

create function public.record_login_attempt(p_username text, p_ip inet, p_succeeded boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
  v_lock timestamptz;
begin
  select id into v_user from public.profiles where username = p_username::extensions.citext;

  insert into public.login_attempts (username_attempted, user_id, ip, succeeded)
  values (p_username::extensions.citext, v_user, p_ip, p_succeeded);

  if p_succeeded then
    update public.profiles set last_seen_at = now() where id = v_user;
    perform public.write_audit(v_user, 'login', 'profile', v_user::text, null, null, p_ip);
    return;
  end if;

  perform public.write_audit(v_user, 'login_failed', 'profile', coalesce(v_user::text, p_username),
    null, jsonb_build_object('username', p_username), p_ip);

  v_lock := public.login_lock_until(p_username::extensions.citext);
  if v_user is not null and v_lock is not null and v_lock > now() then
    update public.profiles
      set locked_until = v_lock
      where id = v_user and (locked_until is null or locked_until < now());
    if found then
      perform public.write_audit(v_user, 'account_locked', 'profile', v_user::text,
        null, jsonb_build_object('locked_until', v_lock), p_ip);
      -- Super Admin alert: delivered through notifications in Phase 6.
    end if;
  end if;
end $$;

revoke execute on function public.login_lock_until, public.login_precheck, public.record_login_attempt
  from public, anon, authenticated;
grant execute on function public.login_precheck, public.record_login_attempt to service_role;

create function public.record_logout(p_ip inet) returns void
language sql security definer set search_path = ''
as $$ select public.write_audit(auth.uid(), 'logout', 'profile', auth.uid()::text, null, null, p_ip) $$;
grant execute on function public.record_logout to authenticated;

-- ---------------------------------------------------------------------------
-- Email tokens (service_role only)
-- ---------------------------------------------------------------------------
-- Issues a token and voids older unused ones of the same purpose (a new link voids the old one).
-- Returns false when a token was issued less than 60 seconds ago (silent throttle).
create function public.issue_auth_token(
  p_user uuid, p_purpose public.token_purpose, p_hash text, p_ttl interval, p_new_email text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.auth_tokens
    where user_id = p_user and purpose = p_purpose and created_at > now() - interval '60 seconds'
  ) then
    return false;
  end if;

  update public.auth_tokens set used_at = now()
    where user_id = p_user and purpose = p_purpose and used_at is null;

  insert into public.auth_tokens (user_id, purpose, token_hash, new_email, expires_at)
  values (p_user, p_purpose, p_hash, p_new_email::extensions.citext, now() + p_ttl);
  return true;
end $$;

-- Looks at a token without using it (to show the reset form or an "expired" page).
create function public.peek_auth_token(p_hash text, p_purpose public.token_purpose)
returns table (user_id uuid, new_email text)
language sql stable security definer set search_path = ''
as $$
  select t.user_id, t.new_email::text from public.auth_tokens t
  where t.token_hash = p_hash and t.purpose = p_purpose and t.used_at is null and t.expires_at > now()
$$;

-- Uses a token once. Returns no row if it is unknown, used or expired.
create function public.consume_auth_token(p_hash text, p_purpose public.token_purpose)
returns table (user_id uuid, new_email text)
language sql security definer set search_path = ''
as $$
  update public.auth_tokens t set used_at = now()
  where t.token_hash = p_hash and t.purpose = p_purpose and t.used_at is null and t.expires_at > now()
  returning t.user_id, t.new_email::text
$$;

create function public.find_profile_by_email(p_email text)
returns table (id uuid, email text, is_active boolean, email_verified_at timestamptz)
language sql stable security definer set search_path = ''
as $$ select p.id, p.email::text, p.is_active, p.email_verified_at from public.profiles p where p.email = p_email::extensions.citext $$;

-- After Supabase Auth confirms the change, keep our copy in step and audit it.
create function public.apply_email_change(p_user uuid, p_new_email text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform set_config('app.actor_id', p_user::text, true);
  update public.profiles set email = p_new_email::extensions.citext where id = p_user;
end $$;

-- Our verification link was used: Auth is confirmed by the server, and we keep the date.
create function public.mark_email_verified(p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set email_verified_at = coalesce(email_verified_at, now()) where id = p_user;
  perform public.write_audit(p_user, 'email_verified', 'profile', p_user::text);
end $$;

create function public.audit_event(p_actor uuid, p_action text, p_target uuid, p_ip inet default null)
returns void
language sql security definer set search_path = ''
as $$ select public.write_audit(p_actor, p_action, 'profile', p_target::text, null, null, p_ip) $$;

revoke execute on function public.issue_auth_token, public.peek_auth_token, public.consume_auth_token,
  public.find_profile_by_email, public.apply_email_change, public.audit_event, public.mark_email_verified
  from public, anon, authenticated;
grant execute on function public.issue_auth_token, public.peek_auth_token, public.consume_auth_token,
  public.find_profile_by_email, public.apply_email_change, public.audit_event, public.mark_email_verified to service_role;

-- ---------------------------------------------------------------------------
-- Account management RPCs (called with the caller's own session)
-- The Auth user itself is created by the server with the Admin API first.
-- ---------------------------------------------------------------------------
create function public.next_username(p_base text) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_base text := lower(regexp_replace(coalesce(p_base, ''), '[^a-z0-9.]', '', 'g'));
  v_try text;
  v_n int := 1;
begin
  if v_base !~ '^[a-z]' or length(v_base) < 2 then
    v_base := 'user.znu';
  end if;
  v_base := left(v_base, 36);
  v_try := v_base;
  while exists (select 1 from public.profiles where username = v_try::extensions.citext) loop
    v_n := v_n + 1;
    v_try := v_base || v_n;
  end loop;
  return v_try;
end $$;

create function public.admin_create_profile(
  p_id uuid, p_username_base text, p_full_name text, p_email text, p_phone text,
  p_role public.app_role, p_org_unit_id uuid, p_department text
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.app_role := public.current_app_role();
  v_username text;
begin
  perform public.assert_writable();
  if not public.can_manage_role(v_actor, p_role) then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_org_unit_id is not null and not exists (
    select 1 from public.org_units where id = p_org_unit_id and is_active
  ) then
    perform public.raise_app_error('invalid_org_unit');
  end if;

  v_username := public.next_username(p_username_base);
  insert into public.profiles (id, full_name, username, email, phone, role, org_unit_id, department, created_by)
  values (p_id, btrim(p_full_name), v_username, lower(btrim(p_email)), nullif(btrim(p_phone), ''),
          p_role, p_org_unit_id, nullif(btrim(p_department), ''), auth.uid());

  perform public.write_audit(auth.uid(), 'profile_created', 'profile', p_id::text, null,
    jsonb_build_object('username', v_username, 'role', p_role, 'email', lower(btrim(p_email))));
  return v_username;
end $$;

-- Keeps at least one active Super Admin.
create function public.assert_not_last_admin(p_target uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select role from public.profiles where id = p_target) = 'super_admin'
     and (select count(*) from public.profiles where role = 'super_admin' and is_active and id <> p_target) = 0 then
    perform public.raise_app_error('last_admin');
  end if;
end $$;

create function public.admin_update_profile(
  p_target uuid, p_full_name text, p_phone text, p_role public.app_role,
  p_org_unit_id uuid, p_department text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor public.app_role := public.current_app_role();
  v_current public.profiles%rowtype;
begin
  perform public.assert_writable();
  select * into v_current from public.profiles where id = p_target;
  if not found or not public.can_manage_role(v_actor, v_current.role)
     or not public.can_manage_role(v_actor, p_role) then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_role <> v_current.role and v_actor <> 'super_admin' then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_role <> v_current.role then
    perform public.assert_not_last_admin(p_target);
  end if;
  if p_org_unit_id is not null and p_org_unit_id is distinct from v_current.org_unit_id and not exists (
    select 1 from public.org_units where id = p_org_unit_id and is_active
  ) then
    perform public.raise_app_error('invalid_org_unit');
  end if;

  perform set_config('app.actor_id', auth.uid()::text, true);
  update public.profiles set
    full_name = btrim(p_full_name),
    phone = nullif(btrim(p_phone), ''),
    role = p_role,
    org_unit_id = p_org_unit_id,
    department = nullif(btrim(p_department), '')
  where id = p_target;
end $$;

create function public.admin_set_active(p_target uuid, p_active boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_target_role public.app_role;
begin
  perform public.assert_writable();
  select role into v_target_role from public.profiles where id = p_target;
  if v_target_role is null or not public.can_manage_role(public.current_app_role(), v_target_role) then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_target = auth.uid() then
    perform public.raise_app_error('cannot_change_self');
  end if;
  if not p_active then
    perform public.assert_not_last_admin(p_target);
  end if;
  perform set_config('app.actor_id', auth.uid()::text, true);
  update public.profiles set is_active = p_active where id = p_target;
end $$;

create function public.admin_unlock(p_target uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  update public.profiles set locked_until = null, lock_cleared_at = now() where id = p_target;
  if not found then
    perform public.raise_app_error('not_found');
  end if;
  perform public.write_audit(auth.uid(), 'account_unlocked', 'profile', p_target::text);
end $$;

-- Can the caller send a reset / verification link to this user? (Admin API call follows on the server.)
create function public.assert_can_manage_user(p_target uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_role public.app_role;
begin
  perform public.assert_writable();
  select role into v_role from public.profiles where id = p_target;
  if v_role is null or not public.can_manage_role(public.current_app_role(), v_role) then
    perform public.raise_app_error('not_authorized');
  end if;
end $$;

-- Self-service (OPN-07: users edit their own name; audited by the trigger).
create function public.update_my_name(p_full_name text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_writable();
  if length(btrim(coalesce(p_full_name, ''))) not between 3 and 120 then
    perform public.raise_app_error('invalid_name');
  end if;
  update public.profiles set full_name = btrim(p_full_name) where id = auth.uid();
end $$;

create function public.set_my_theme(p_theme text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.current_app_role() is null or p_theme not in ('light', 'dark') then
    perform public.raise_app_error('not_authorized');
  end if;
  update public.user_preferences set theme = p_theme, updated_at = now() where user_id = auth.uid();
end $$;

-- Org units (colleges / administrations). Super Admin only.
create function public.admin_save_org_unit(
  p_id uuid, p_name text, p_type public.org_unit_type, p_is_active boolean
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_id is null then
    insert into public.org_units (name, type, is_active) values (btrim(p_name), p_type, p_is_active)
      returning id into v_id;
    perform public.write_audit(auth.uid(), 'org_unit_created', 'org_unit', v_id::text, null,
      jsonb_build_object('name', btrim(p_name), 'type', p_type));
  else
    update public.org_units set name = btrim(p_name), type = p_type, is_active = p_is_active
      where id = p_id returning id into v_id;
    if v_id is null then
      perform public.raise_app_error('not_found');
    end if;
    perform public.write_audit(auth.uid(), 'org_unit_updated', 'org_unit', v_id::text, null,
      jsonb_build_object('name', btrim(p_name), 'type', p_type, 'is_active', p_is_active));
  end if;
  return v_id;
end $$;

revoke execute on function public.next_username, public.assert_not_last_admin from public, anon, authenticated;
grant execute on function public.admin_create_profile, public.admin_update_profile, public.admin_set_active,
  public.admin_unlock, public.assert_can_manage_user, public.update_my_name, public.set_my_theme,
  public.admin_save_org_unit to authenticated;
