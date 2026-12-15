-- A manager corrects a mistyped email (USR-01), only while the account is still unverified. Every
-- open link is deleted first: they went to an address that may belong to a stranger, and a reset
-- link would also verify the account. Deleting (not "used") lets the new link go out at once, as
-- the 60-second limit counts links per account. The profiles trigger audits old and new email.
create function public.admin_correct_email(p_target uuid, p_email text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_current public.profiles%rowtype;
  v_email extensions.citext := lower(btrim(coalesce(p_email, '')));
begin
  perform public.assert_can_manage_user(p_target);
  select * into v_current from public.profiles where id = p_target for update;
  if v_current.email_verified_at is not null then
    perform public.raise_app_error('email_verified');
  end if;
  if v_email::text !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email::text) > 254 then
    perform public.raise_app_error('invalid_input');
  end if;
  if exists (select 1 from public.profiles where id <> p_target and email operator(extensions.=) v_email) then
    perform public.raise_app_error('email_taken');
  end if;

  delete from public.auth_tokens where user_id = p_target and used_at is null;
  perform set_config('app.actor_id', auth.uid()::text, true);
  update public.profiles set email = v_email where id = p_target;
end $$;

revoke execute on function public.admin_correct_email from public, anon;
grant execute on function public.admin_correct_email to authenticated;
