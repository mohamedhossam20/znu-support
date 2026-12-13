-- Phase 6: the Super Admin dashboard (Planning §15.1, §15.5). One call returns every figure, so
-- the page makes a single round trip. Response and resolution times are clock minutes.
-- No technician rating, ranking or score (§15.5).

create function public.admin_dashboard(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 366);
  v_from timestamptz;
  v_result jsonb;
begin
  if not public.is_admin() then
    perform public.raise_app_error('not_authorized');
  end if;
  v_from := ((now() at time zone 'Africa/Cairo')::date - (v_days - 1)) at time zone 'Africa/Cairo';

  select jsonb_build_object(
    'days', v_days,
    'counts', (select jsonb_build_object(
        'total', count(*),
        'new', count(*) filter (where status = 'new'),
        'assigned', count(*) filter (where status = 'assigned'),
        'in_progress', count(*) filter (where status in ('accepted', 'on_the_way', 'started')),
        'escalated', count(*) filter (where status in ('escalated', 'eng_assigned', 'eng_on_the_way', 'eng_started')),
        'closed', count(*) filter (where status = 'closed'),
        'cancelled', count(*) filter (where status = 'cancelled'),
        'unassigned', count(*) filter (where status = 'new'),
        'overdue', count(*) filter (where status in ('assigned', 'accepted') and response_alert_sent_at is not null)
                 + (select count(*) from public.escalations e where e.status = 'pending' and e.alert_sent_at is not null))
      from public.tickets),
    'period', (select jsonb_build_object(
        'created', count(*),
        'closed', count(*) filter (where status = 'closed'),
        'avg_response_minutes', round(extract(epoch from avg(on_the_way_at - assigned_at)) / 60),
        'avg_resolution_minutes', round(extract(epoch from avg(closed_at - created_at) filter (where status = 'closed')) / 60),
        'transfers', (select count(*) from public.transfer_requests r where r.created_at >= v_from),
        'urgent', count(*) filter (where priority = 'urgent'),
        'normal', count(*) filter (where priority = 'normal'))
      from public.tickets where created_at >= v_from),
    'technicians', jsonb_build_object(
        'active', (select count(*) from public.profiles where role = 'technician' and is_active),
        'available', (select count(*) from public.available_technicians(now())),
        'busy', (select count(distinct assigned_technician_id) from public.tickets
                 where status in ('assigned', 'accepted', 'on_the_way', 'started'))),
    'engineers', jsonb_build_object(
        'active', (select count(*) from public.profiles where role = 'engineer' and is_active),
        'busy', (select count(distinct primary_engineer_id) from public.tickets
                 where status in ('eng_assigned', 'eng_on_the_way', 'eng_started'))),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'count', coalesce(c.n, 0)) order by d), '[]')
      from generate_series((now() at time zone 'Africa/Cairo')::date - (v_days - 1), (now() at time zone 'Africa/Cairo')::date, interval '1 day') d
      left join (select (created_at at time zone 'Africa/Cairo')::date as day, count(*) n from public.tickets
                 where created_at >= v_from group by 1) c on c.day = d::date),
    'by_category', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', n) order by n desc, label), '[]')
      from (select i.category_name_snap label, count(*) n from public.ticket_issue_items i
            join public.tickets t on t.id = i.ticket_id where t.created_at >= v_from
            group by 1 order by 2 desc, 1 limit 8) x),
    'by_building', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'count', n) order by n desc, label), '[]')
      from (select building_name_snap label, count(*) n from public.tickets where created_at >= v_from
            group by 1 order by 2 desc, 1 limit 8) x),
    -- The same fault in the same place more than once in the period.
    'recurring', (select coalesce(jsonb_agg(jsonb_build_object('place', place, 'category', category, 'count', n) order by n desc, place), '[]')
      from (select t.building_name_snap || ' · ' || t.floor_name_snap || ' · ' || t.location_name_snap place,
                   i.category_name_snap category, count(*) n
            from public.tickets t join public.ticket_issue_items i on i.ticket_id = t.id
            where t.created_at >= v_from and t.status <> 'cancelled'
            group by t.location_id, 1, 2 having count(*) >= 2 order by 3 desc, 1 limit 10) x),
    'latest', (select coalesce(jsonb_agg(row_to_json(x) order by x.created_at desc), '[]')
      from (select h.created_at, h.to_status, t.ticket_number, coalesce(p.full_name, 'النظام') actor
            from public.status_history h join public.tickets t on t.id = h.ticket_id
            left join public.profiles p on p.id = h.actor_id
            order by h.created_at desc limit 10) x)
  ) into v_result;
  return v_result;
end $$;

revoke execute on function public.admin_dashboard from public, anon;
grant execute on function public.admin_dashboard to authenticated;
