-- Phase 8 (A3, CON-04, SECURITY_PLAN T18): an ended session stops at once.
--
-- Signing out everywhere (password change or reset, "end sessions", disabling, a restore) deletes
-- the rows in auth.sessions, but the access token (JWT) of each session stays valid until it
-- expires, up to an hour. Every policy and RPC goes through current_app_role(), so it now also
-- requires that the token's session still exists. A token without session_id is not issued by
-- Auth for a signed-in user; only the database tests build those, so they keep working.

create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid()
    and p.is_active
    and (
      (auth.jwt() ->> 'session_id') is null
      or exists (
        select 1 from auth.sessions s
        where s.id = (auth.jwt() ->> 'session_id')::uuid
          and s.user_id = p.id
          and (s.not_after is null or s.not_after > now())
      )
    )
$$;
