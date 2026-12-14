-- Self sign-up for reporters (REG-01..03): a public page where anyone creates a reporter account
-- (any email; the account works only after the email is verified, CON-01). The college or
-- department is required, as for every reporter (CON-11). Technicians,
-- engineers and admins are still created by the admin. The Super Admin can close the page.
-- The server creates the Auth user with the Admin API first, then calls these functions with the
-- service role; the browser never reaches them.

insert into public.system_settings (key, value) values ('self_signup_open', 'true')
on conflict (key) do nothing;

-- At most 20 sign-ups an hour from one address (REG-03). A university network may put many
-- people behind one address, so it is a flood guard, not a per-person limit.
create function public.self_signup_limit() returns integer language sql immutable as $$ select 20 $$;

create function public.self_signup_is_open() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (value #>> '{}')::boolean from public.system_settings where key = 'self_signup_open'), false)
$$;

-- What the page needs before creating anything: ok, closed, maintenance, rate_limited,
-- username_taken or email_taken.
create function public.self_signup_precheck(p_username text, p_email text, p_ip inet) returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.self_signup_is_open() then return 'closed'; end if;
  if public.is_maintenance() then return 'maintenance'; end if;
  if p_ip is not null and (
    select count(*) from public.audit_logs
    where action = 'profile_self_registered' and ip = p_ip and created_at > now() - interval '1 hour'
  ) >= public.self_signup_limit() then
    return 'rate_limited';
  end if;
  if exists (select 1 from public.profiles where username operator(extensions.=) p_username::extensions.citext) then
    return 'username_taken';
  end if;
  if exists (select 1 from public.profiles where email operator(extensions.=) p_email::extensions.citext) then
    return 'email_taken';
  end if;
  return 'ok';
end $$;

-- Writes the reporter profile for an Auth user the server has just created. Checks everything
-- again (the page could be closed in between), so a failure leaves no profile and the server
-- removes the Auth user.
create function public.self_signup_create_profile(
  p_id uuid, p_username text, p_full_name text, p_email text, p_phone text, p_org_unit_id uuid, p_ip inet
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text := public.self_signup_precheck(p_username, p_email, p_ip);
begin
  if v_status <> 'ok' then
    perform public.raise_app_error(v_status);
  end if;
  if p_username !~ '^[a-z][a-z0-9.]{2,29}$' or length(btrim(coalesce(p_full_name, ''))) not between 3 and 120
     or coalesce(p_phone, '') !~ '^01[0125][0-9]{8}$' then
    perform public.raise_app_error('invalid_input');
  end if;
  if p_org_unit_id is null or not exists (
    select 1 from public.org_units where id = p_org_unit_id and is_active
  ) then
    perform public.raise_app_error('invalid_org_unit');
  end if;

  insert into public.profiles (id, full_name, username, email, phone, role, org_unit_id)
  values (p_id, btrim(p_full_name), p_username, lower(btrim(p_email)), p_phone, 'reporter', p_org_unit_id);

  perform public.write_audit(p_id, 'profile_self_registered', 'profile', p_id::text, null,
    jsonb_build_object('username', p_username, 'role', 'reporter', 'email', lower(btrim(p_email))), p_ip);
end $$;

-- The active colleges and departments, for the sign-up form (names only).
create function public.self_signup_org_units() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$ select o.id, o.name from public.org_units o where o.is_active order by o.name $$;

-- The Super Admin opens or closes the page (REG-03), audited.
create function public.admin_set_self_signup(p_open boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old boolean := public.self_signup_is_open();
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  update public.system_settings set value = to_jsonb(coalesce(p_open, false)), updated_by = auth.uid(), updated_at = now()
  where key = 'self_signup_open';
  perform public.write_audit(auth.uid(), case when p_open then 'self_signup_opened' else 'self_signup_closed' end,
    'system_settings', 'self_signup_open', to_jsonb(v_old), to_jsonb(coalesce(p_open, false)));
end $$;

revoke execute on function public.self_signup_limit, public.self_signup_is_open, public.self_signup_precheck,
  public.self_signup_create_profile, public.self_signup_org_units, public.admin_set_self_signup
  from public, anon, authenticated;
grant execute on function public.self_signup_is_open, public.self_signup_precheck,
  public.self_signup_create_profile, public.self_signup_org_units to service_role;
grant execute on function public.self_signup_is_open, public.admin_set_self_signup to authenticated;
