-- Phase 1: accounts, roles, security logs.
-- Reads go through RLS. Writes go through SECURITY DEFINER functions only.
-- See docs/DATABASE_ERD.md and docs/PERMISSIONS_RLS.md.

create extension if not exists citext with schema extensions;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('reporter', 'technician', 'engineer', 'super_admin');
create type public.org_unit_type as enum ('college', 'administration');
create type public.token_purpose as enum ('verify_email', 'reset_password', 'change_email');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.org_units (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 2 and 200),
  type public.org_unit_type not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 3 and 120),
  username extensions.citext not null unique check (username ~ '^[a-z][a-z0-9.]{1,40}$'),
  email extensions.citext not null unique,
  phone text check (phone is null or phone ~ '^\+?[0-9]{7,15}$'),
  role public.app_role not null,
  org_unit_id uuid references public.org_units (id),
  department text check (department is null or length(department) <= 200),
  is_active boolean not null default true,
  email_verified_at timestamptz,
  locked_until timestamptz,
  lock_cleared_at timestamptz,
  last_seen_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reporter_requires_org_unit check (role <> 'reporter' or org_unit_id is not null)
);
create index profiles_role_idx on public.profiles (role) where is_active;

create table public.user_preferences (
  user_id uuid primary key references public.profiles (id),
  theme text not null default 'dark' check (theme in ('light', 'dark')),
  sound_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Protection table (not the audit log): every login attempt, never the password.
create table public.login_attempts (
  id bigint generated always as identity primary key,
  username_attempted extensions.citext not null,
  user_id uuid references public.profiles (id),
  ip inet,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
create index login_attempts_username_idx on public.login_attempts (username_attempted, created_at desc);
create index login_attempts_ip_idx on public.login_attempts (ip, created_at desc);

-- Append-only audit log.
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  entity_type text,
  entity_id text,
  old_values jsonb,
  new_values jsonb,
  ip inet,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);
create index audit_logs_actor_idx on public.audit_logs (actor_id);

-- Our own single-use email tokens (verification 24h, reset 15 min, email change 24h).
-- Only the SHA-256 hash is stored.
create table public.auth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  purpose public.token_purpose not null,
  token_hash text not null unique,
  new_email extensions.citext,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index auth_tokens_user_idx on public.auth_tokens (user_id, purpose, created_at desc);

create table public.system_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.system_settings (key, value) values
  ('maintenance_mode', 'false'),
  ('maintenance_message', '""');

-- ---------------------------------------------------------------------------
-- Privileges: no direct writes from the browser, ever.
-- ---------------------------------------------------------------------------
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
grant select on public.org_units, public.profiles, public.user_preferences,
  public.audit_logs, public.system_settings to authenticated;

alter table public.org_units enable row level security;
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.login_attempts enable row level security;
alter table public.audit_logs enable row level security;
alter table public.auth_tokens enable row level security;
alter table public.system_settings enable row level security;

-- ---------------------------------------------------------------------------
-- Helper functions used by policies and RPCs
-- ---------------------------------------------------------------------------
-- Role of the caller, only if the account is active. Inactive => null => every policy fails.
create function public.current_app_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(public.current_app_role() = 'super_admin', false) $$;

create function public.is_engineer() returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(public.current_app_role() = 'engineer', false) $$;

create function public.is_maintenance() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (value #>> '{}')::boolean from public.system_settings where key = 'maintenance_mode'), false)
$$;

grant execute on function public.current_app_role(), public.is_admin(), public.is_engineer(),
  public.is_maintenance() to authenticated;

-- Who may manage which role (Planning §5.3).
create function public.can_manage_role(p_actor public.app_role, p_target public.app_role)
returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when p_actor = 'super_admin' then true
    when p_actor = 'engineer' then p_target in ('reporter', 'technician')
    else false
  end
$$;

-- Internal: write one audit row. Never called from the browser.
create function public.write_audit(
  p_actor uuid, p_action text, p_entity_type text, p_entity_id text,
  p_old jsonb default null, p_new jsonb default null, p_ip inet default null
) returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, old_values, new_values, ip)
  values (p_actor, p_action, p_entity_type, p_entity_id, p_old, p_new, p_ip)
$$;
revoke execute on function public.write_audit from public, anon, authenticated;

-- Raises a standard error code the app maps to an Arabic message.
create function public.raise_app_error(p_code text) returns void
language plpgsql set search_path = ''
as $$ begin raise exception using errcode = 'P0001', message = p_code; end $$;

create function public.assert_writable() returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.current_app_role() is null then
    perform public.raise_app_error('not_authorized');
  end if;
  if public.is_maintenance() and not public.is_admin() then
    perform public.raise_app_error('maintenance');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = ''
as $$ begin raise exception 'audit_logs is append-only'; end $$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_immutable();

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

create function public.profiles_after_insert() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.user_preferences (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger profiles_create_preferences after insert on public.profiles
  for each row execute function public.profiles_after_insert();

-- Profile Audit (Planning §5.14): old/new of every meaningful change, with the actor.
create function public.profiles_audit() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := '{}';
  v_new jsonb := '{}';
  v_col text;
begin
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

create trigger profiles_audit_update after update on public.profiles
  for each row execute function public.profiles_audit();

-- ---------------------------------------------------------------------------
-- RLS policies (SELECT only; there are no write policies on purpose)
-- ---------------------------------------------------------------------------
create policy org_units_read on public.org_units for select to authenticated
  using (public.current_app_role() is not null);

create policy profiles_read on public.profiles for select to authenticated
  using (public.current_app_role() is not null
         and (id = auth.uid() or public.current_app_role() in ('super_admin', 'engineer')));

create policy user_preferences_read on public.user_preferences for select to authenticated
  using (user_id = auth.uid() and public.current_app_role() is not null);

create policy audit_logs_read on public.audit_logs for select to authenticated
  using (public.is_admin());

create policy system_settings_read on public.system_settings for select to authenticated
  using (key in ('maintenance_mode', 'maintenance_message') or public.is_admin());
