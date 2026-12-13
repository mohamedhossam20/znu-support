-- Phase 7a: issue categories, maintenance mode, version history, technician performance
-- report and export logging (Planning §15.5, §15.6, §17, §18, §19; CON-14, OPN-11).

-- ---------------------------------------------------------------------------
-- Maintenance mode (§19). Writes are already refused by assert_writable() for everyone but the
-- Super Admin, in every RPC, so the API enforces it, not only the screens.
-- ---------------------------------------------------------------------------
create function public.maintenance_status() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'on', public.is_maintenance(),
    'message', coalesce((select value #>> '{}' from public.system_settings where key = 'maintenance_message'), ''))
$$;

create function public.admin_set_maintenance(p_on boolean, p_message text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := public.maintenance_status();
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if length(v_message) > 500 then
    perform public.raise_app_error('invalid_input');
  end if;
  update public.system_settings set value = to_jsonb(coalesce(p_on, false)), updated_by = auth.uid(), updated_at = now()
  where key = 'maintenance_mode';
  update public.system_settings set value = to_jsonb(coalesce(v_message, '')), updated_by = auth.uid(), updated_at = now()
  where key = 'maintenance_message';
  perform public.write_audit(auth.uid(), case when p_on then 'maintenance_on' else 'maintenance_off' end,
    'system_settings', 'maintenance_mode', v_old, public.maintenance_status());
end $$;

-- ---------------------------------------------------------------------------
-- Issue categories (§18.1). Never deleted: tickets keep their name snapshot, and an unused
-- category is simply switched off so it leaves the reporter's list.
-- ---------------------------------------------------------------------------
create function public.admin_save_category(p_id uuid, p_name text, p_is_active boolean, p_sort_order integer) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_old public.issue_categories;
  v_id uuid;
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if length(v_name) not between 2 and 100 or coalesce(p_sort_order, 0) not between 0 and 999 then
    perform public.raise_app_error('invalid_input');
  end if;
  if exists (select 1 from public.issue_categories where lower(name) = lower(v_name) and id is distinct from p_id) then
    perform public.raise_app_error('category_exists');
  end if;
  if p_id is null then
    insert into public.issue_categories (name, is_active, sort_order)
    values (v_name, coalesce(p_is_active, true), coalesce(p_sort_order, 0)) returning id into v_id;
    perform public.write_audit(auth.uid(), 'category_created', 'issue_category', v_id::text, null,
      jsonb_build_object('name', v_name, 'is_active', coalesce(p_is_active, true), 'sort_order', coalesce(p_sort_order, 0)));
  else
    select * into v_old from public.issue_categories where id = p_id for update;
    if v_old.id is null then
      perform public.raise_app_error('not_found');
    end if;
    update public.issue_categories set name = v_name, is_active = coalesce(p_is_active, true), sort_order = coalesce(p_sort_order, 0)
    where id = p_id;
    v_id := p_id;
    perform public.write_audit(auth.uid(), 'category_updated', 'issue_category', v_id::text,
      jsonb_build_object('name', v_old.name, 'is_active', v_old.is_active, 'sort_order', v_old.sort_order),
      jsonb_build_object('name', v_name, 'is_active', coalesce(p_is_active, true), 'sort_order', coalesce(p_sort_order, 0)));
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Version history (§18.3), Super Admin only (OPN-11)
-- ---------------------------------------------------------------------------
create table public.release_versions (
  version text primary key check (version ~ '^\d+\.\d+\.\d+$'),
  released_at date not null,
  changes text not null check (length(btrim(changes)) between 3 and 4000),
  notes text check (length(notes) <= 4000),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.release_versions enable row level security;
revoke all on public.release_versions from anon, authenticated;
grant select on public.release_versions to authenticated;
create policy release_versions_read on public.release_versions for select to authenticated using (public.is_admin());

insert into public.release_versions (version, released_at, changes, notes) values
  ('0.1.0', '2026-12-12', 'تسجيل الدخول والأدوار وإدارة المستخدمين، التحقق بالبريد واستعادة كلمة المرور، قفل الحساب بعد المحاولات الفاشلة.', 'المرحلة الأولى.'),
  ('0.2.0', '2026-12-12', 'المباني والأدوار والمواقع، أكواد QR وملصقات الطباعة، فتح البلاغ من الـ QR.', 'المرحلة الثانية.'),
  ('0.3.0', '2026-12-13', 'إنشاء البلاغات ومنع التكرار، التتبع برقم البلاغ، التوضيح وتعديل الوصف والإلغاء.', 'المرحلة الثالثة.'),
  ('0.4.0', '2026-12-13', 'التوزيع التلقائي على الفنيين، مراحل الفني، طلبات النقل، مواعيد العمل والإجازات، تنبيه الـ 10 دقائق.', 'المرحلة الرابعة.'),
  ('0.5.0', '2026-12-13', 'التصعيد للمهندسين، القائمة المشتركة، المهندس المساعد، تنبيه التصعيد.', 'المرحلة الخامسة.'),
  ('0.6.0', '2026-12-13', 'الإشعارات داخل النظام وعلى المتصفح والصوت، لوحة تحكم المشرف، البحث العام وفلاتر البلاغات.', 'المرحلة السادسة.'),
  ('0.7.0', '2026-12-13', 'إدارة أنواع الأعطال، سجل التدقيق، وضع الصيانة، صفحة الإصدارات، التصدير Excel وPDF، تقرير أداء الفنيين.', 'المرحلة السابعة، الدفعة الأولى.');

create function public.admin_add_release(p_version text, p_released_at date, p_changes text, p_notes text default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.assert_writable();
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if coalesce(p_version, '') !~ '^\d+\.\d+\.\d+$' or p_released_at is null
     or length(btrim(coalesce(p_changes, ''))) not between 3 and 4000 or length(coalesce(p_notes, '')) > 4000 then
    perform public.raise_app_error('invalid_input');
  end if;
  if exists (select 1 from public.release_versions where version = p_version) then
    perform public.raise_app_error('version_exists');
  end if;
  insert into public.release_versions (version, released_at, changes, notes, created_by)
  values (p_version, p_released_at, btrim(p_changes), nullif(btrim(coalesce(p_notes, '')), ''), auth.uid());
  perform public.write_audit(auth.uid(), 'release_added', 'release_version', p_version, null,
    jsonb_build_object('released_at', p_released_at, 'changes', btrim(p_changes)));
end $$;

-- ---------------------------------------------------------------------------
-- Technician performance (§15.5, §18.2): Super Admin and engineers. Counts and times only:
-- no rating, ranking or score, and the list is ordered by name.
-- ---------------------------------------------------------------------------
create function public.technician_performance(p_from date, p_to date)
returns table (
  technician_id uuid, full_name text, is_active boolean,
  assigned bigint, completed bigint, pending bigint, escalated bigint,
  avg_response_minutes numeric, avg_resolution_minutes numeric, transfers bigint, overdue_alerts bigint
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if not (public.is_admin() or public.is_engineer()) then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    perform public.raise_app_error('invalid_input');
  end if;
  v_from := p_from::timestamp at time zone 'Africa/Cairo';
  v_to := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  return query
  select p.id, p.full_name, p.is_active,
    (select count(*) from public.assignments a
      where a.assignee_id = p.id and a.assignee_role = 'technician' and a.assigned_at >= v_from and a.assigned_at < v_to),
    (select count(*) from public.tickets t
      where t.assigned_technician_id = p.id and t.status = 'closed' and t.closed_at >= v_from and t.closed_at < v_to),
    (select count(*) from public.tickets t
      where t.assigned_technician_id = p.id and t.status in ('assigned', 'accepted', 'on_the_way', 'started')),
    (select count(*) from public.escalations e where e.escalated_by = p.id and e.created_at >= v_from and e.created_at < v_to),
    (select round(extract(epoch from avg(t.on_the_way_at - t.assigned_at)) / 60) from public.tickets t
      where t.assigned_technician_id = p.id and t.assigned_at >= v_from and t.assigned_at < v_to and t.on_the_way_at is not null),
    (select round(extract(epoch from avg(t.closed_at - t.assigned_at)) / 60) from public.tickets t
      where t.assigned_technician_id = p.id and t.status = 'closed' and t.closed_at >= v_from and t.closed_at < v_to),
    (select count(*) from public.transfer_requests r where r.requested_by = p.id and r.created_at >= v_from and r.created_at < v_to),
    (select count(*) from public.tickets t
      where t.assigned_technician_id = p.id and t.response_alert_sent_at >= v_from and t.response_alert_sent_at < v_to)
  from public.profiles p
  where p.role = 'technician'
    and (p.is_active or exists (select 1 from public.assignments a where a.assignee_id = p.id
                                and a.assigned_at >= v_from and a.assigned_at < v_to))
  order by p.full_name;
end $$;

-- ---------------------------------------------------------------------------
-- Export log (§15.6, CON-14). The rows come from the user's own queries, so RLS keeps each role
-- to its scope; this records who exported what. Audit-log export is the Super Admin's only.
-- ---------------------------------------------------------------------------
create function public.log_export(p_kind text, p_format text, p_filters jsonb, p_rows integer) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if public.current_app_role() is null then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_kind not in ('tickets', 'ticket', 'technician_performance', 'audit_logs') or p_format not in ('xlsx', 'pdf') then
    perform public.raise_app_error('invalid_input');
  end if;
  if p_kind = 'audit_logs' and not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  if p_kind = 'technician_performance' and not (public.is_admin() or public.is_engineer()) then
    perform public.raise_app_error('not_authorized');
  end if;
  perform public.write_audit(auth.uid(), 'export', p_kind, null, null,
    jsonb_build_object('format', p_format, 'rows', greatest(coalesce(p_rows, 0), 0), 'filters', coalesce(p_filters, '{}'::jsonb)));
end $$;

revoke execute on function public.maintenance_status, public.admin_set_maintenance, public.admin_save_category,
  public.admin_add_release, public.technician_performance, public.log_export from public, anon;
grant execute on function public.maintenance_status, public.admin_set_maintenance, public.admin_save_category,
  public.admin_add_release, public.technician_performance, public.log_export to authenticated;
