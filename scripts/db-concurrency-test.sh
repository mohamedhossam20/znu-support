#!/usr/bin/env bash
# Concurrency tests that pgTAP cannot do (one transaction only): TESTING_PLAN T2 and T6.
#   T2: 50 tickets created at the same moment get 50 different numbers.
#   T6: 10 requests at the same moment for the same issue at the same place: exactly one ticket.
#   D8: 20 Round Robin assignments at the same moment share the turns evenly (no technician twice in a row).
#   E2: 10 engineers accept the same escalation at the same moment: exactly one wins.
# Each request is its own psql connection. Test data is removed at the end.
#
# Local:  npm run db:test:concurrency   (uses the Supabase Docker container)
# CI:     PSQL="psql postgresql://postgres:postgres@127.0.0.1:54322/postgres" bash scripts/db-concurrency-test.sh
set -euo pipefail

if [[ -z "${PSQL:-}" ]]; then
  container=$(docker ps --format '{{.Names}}' | grep '^supabase_db' | head -1)
  PSQL="docker exec -i $container psql -U postgres"
fi
run() { $PSQL -X -q -At -v ON_ERROR_STOP=1 "$@"; }

tag=$(date +%s%N | tail -c 7)
# One fixed test reporter, reused by every run: the audit log points at it, so it is never deleted,
# only switched off at the end.
rep="00000000-0000-0000-00cc-000000000001"
bld="CC$tag"
org="اختبار التزامن"
techs=(00000000-0000-0000-00cc-000000000011 00000000-0000-0000-00cc-000000000012 00000000-0000-0000-00cc-000000000013 00000000-0000-0000-00cc-000000000014)
techs_sql=$(printf "'%s'," "${techs[@]}"); techs_sql=${techs_sql%,}
engs=($(for i in $(seq 21 30); do printf '00000000-0000-0000-00cc-0000000000%s ' "$i"; done))
engs_sql=$(printf "'%s'," "${engs[@]}"); engs_sql=${engs_sql%,}

cleanup() {
  run <<SQL >/dev/null
delete from public.ticket_issue_items where location_id in (select l.id from public.locations l join public.floors f on f.id = l.floor_id join public.buildings b on b.id = f.building_id where b.code = '$bld');
delete from public.status_history where ticket_id in (select id from public.tickets where reporter_id = '$rep');
delete from public.escalations where ticket_id in (select id from public.tickets where reporter_id = '$rep');
delete from public.assignments where ticket_id in (select id from public.tickets where reporter_id = '$rep');
delete from public.tickets where reporter_id = '$rep';
-- Give back the numbers this test used, so the next real ticket continues normally.
update public.ticket_counters c set last_seq = coalesce((select max(seq) from public.tickets t where t.year = c.year), 0);
delete from public.locations where floor_id in (select f.id from public.floors f join public.buildings b on b.id = f.building_id where b.code = '$bld');
delete from public.floors where building_id in (select id from public.buildings where code = '$bld');
delete from public.buildings where code = '$bld';
update public.profiles set is_active = false where id = '$rep';
update public.profiles set is_active = false where id in ($techs_sql) or id in ($engs_sql);
delete from auth.sessions where user_id in ($techs_sql);
delete from public.closures where name = '$org $tag';
update public.org_units set is_active = false where name = '$org';
SQL
}
trap cleanup EXIT

run <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('$rep', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'concurrency@test.local', '', now(), '{}', '{}', now(), now())
on conflict (id) do nothing;
insert into public.org_units (name, type) values ('$org', 'college') on conflict (name) do update set is_active = true;
insert into public.profiles (id, full_name, username, email, role, org_unit_id)
values ('$rep', 'اختبار التزامن', 'test.concurrency', 'concurrency@test.local', 'reporter', (select id from public.org_units where name = '$org'))
on conflict (id) do update set is_active = true;
insert into public.buildings (code, name, type) values ('$bld', 'اختبار تزامن $tag', 'educational');
insert into public.floors (building_id, name) select id, 'اختبار' from public.buildings where code = '$bld';
insert into public.locations (floor_id, name, type)
select f.id, 'اختبار موقع ' || n, 'room' from public.floors f join public.buildings b on b.id = f.building_id, generate_series(1, 71) n
where b.code = '$bld';
SQL
for i in "${!engs[@]}"; do
  e=${engs[$i]}
  run <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('$e', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'concurrency-e$i@test.local', '', now(), '{}', '{}', now(), now())
on conflict (id) do nothing;
insert into public.profiles (id, full_name, username, email, role)
values ('$e', 'اختبار مهندس تزامن $i', 'test.concurrency.e$i', 'concurrency-e$i@test.local', 'engineer')
on conflict (id) do update set is_active = true;
SQL
done
for i in "${!techs[@]}"; do
  t=${techs[$i]}
  run <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('$t', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'concurrency-t$i@test.local', '', now(), '{}', '{}', now(), now())
on conflict (id) do nothing;
insert into public.profiles (id, full_name, username, email, role)
values ('$t', 'اختبار فني تزامن $i', 'test.concurrency.t$i', 'concurrency-t$i@test.local', 'technician')
on conflict (id) do update set is_active = true;
insert into auth.sessions (id, user_id) values (gen_random_uuid(), '$t');
SQL
done

loc() { run -c "select l.id from public.locations l join public.floors f on f.id = l.floor_id join public.buildings b on b.id = f.building_id where b.code = '$bld' and l.name = 'اختبار موقع $1'"; }
cat=$(run -c "select id from public.issue_categories where name = 'جهاز الكمبيوتر'")

create_ticket() {
  run <<SQL
begin;
select set_config('role', 'authenticated', true), set_config('request.jwt.claims', '{"sub":"$rep","role":"authenticated"}', true);
select coalesce(public.create_ticket('$1', array['$cat'::uuid]) ->> 'ticket_number', 'DUPLICATE');
commit;
SQL
}

out=$(mktemp -d)

# T2: 50 places, 50 requests at once.
for n in $(seq 1 50); do
  l=$(loc "$n")
  create_ticket "$l" > "$out/t2_$n" 2>&1 &
done
wait
numbers=$(cat "$out"/t2_* | grep -E '^ZNU-' | sort)
total=$(echo "$numbers" | grep -c . || true)
unique=$(echo "$numbers" | sort -u | grep -c . || true)
echo "T2: $total tickets created, $unique different numbers"

# T6: one place, 10 requests at once for the same issue.
l=$(loc 51)
for n in $(seq 1 10); do
  create_ticket "$l" > "$out/t6_$n" 2>&1 &
done
wait
created=$(cat "$out"/t6_* | grep -c -E '^ZNU-' || true)
dups=$(cat "$out"/t6_* | grep -c '^DUPLICATE' || true)
echo "T6: $created ticket created, $dups requests told it is already reported"

# D8: 20 queued tickets (a closure today keeps them queued), then 20 Round Robin runs at once,
# at an injected working time.
run -c "insert into public.closures (name, start_date, end_date) values ('$org $tag', (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date)" >/dev/null
d8_locs=""
for n in $(seq 52 71); do
  l=$(loc "$n")
  create_ticket "$l" > /dev/null
  d8_locs="$d8_locs'$l',"
done
# Only D8's own tickets: outside working hours the T2/T6 tickets are queued too.
ids=$(run -c "select id from public.tickets where reporter_id = '$rep' and location_id in (${d8_locs%,}) and assigned_technician_id is null and status = 'new'")
for id in $ids; do
  run -c "select public.auto_assign_ticket('$id', '2031-01-06 10:00 Africa/Cairo')" > "$out/d8_$id" 2>&1 &
done
wait
read -r d8_assigned d8_min d8_max d8_techs d8_available <<<"$(run -F ' ' -c "
  with c as (select assigned_technician_id t, count(*) n from public.tickets
             where reporter_id = '$rep' and id::text in ($(printf "'%s'," $ids | sed 's/,$//')) and assigned_technician_id is not null group by 1)
  select (select coalesce(sum(n), 0) from c), (select coalesce(min(n), 0) from c), (select coalesce(max(n), 0) from c), (select count(*) from c),
         (select count(*) from public.available_technicians('2031-01-06 10:00 Africa/Cairo'))")"
echo "D8: $d8_assigned of 20 assigned to $d8_techs technicians ($d8_available available), $d8_min to $d8_max each"

errors=$(cat "$out"/* | grep -i -E 'error|fatal' || true)

# E2: one of the D8 tickets is escalated, then 10 engineers accept it at once.
esc=$(echo $ids | cut -d' ' -f1)
run <<SQL >/dev/null
select set_config('app.status_override', 'on', false);
update public.tickets set status = 'escalated', started_at = now(), escalated_at = now() where id = '$esc';
insert into public.escalations (ticket_id, escalated_by, reason, steps_attempted, results)
select id, assigned_technician_id, 'اختبار التزامن', 'اختبار', 'اختبار' from public.tickets where id = '$esc';
SQL
e2=$(mktemp -d)
for e in "${engs[@]}"; do
  run <<SQL > "$e2/$e" 2>&1 &
begin;
select set_config('role', 'authenticated', true), set_config('request.jwt.claims', '{"sub":"$e","role":"authenticated"}', true);
select public.claim_escalation('$esc');
commit;
SQL
done
wait
e2_taken=$(grep -l 'escalation_taken' "$e2"/* | wc -l)
# Requests that failed for any other reason than "taken".
e2_other=$( (grep -L 'escalation_taken' "$e2"/* || true) | xargs -r grep -l -i -E 'error|fatal' | wc -l || true)
rm -rf "$e2"
read -r e2_claimed e2_rows <<<"$(run -F ' ' -c "
  select (select count(*) from public.escalations where ticket_id = '$esc' and status = 'claimed'),
         (select count(*) from public.assignments where ticket_id = '$esc' and assignee_role = 'engineer')")"
e2_won=$(run -c "select count(*) from public.tickets where id = '$esc' and status = 'eng_assigned' and primary_engineer_id in ($engs_sql)")
echo "E2: $((10 - e2_taken)) of 10 engineers accepted, $e2_taken told it is taken; claimed escalations: $e2_claimed, engineer assignments: $e2_rows" 
rm -rf "$out"

fail=0
[[ "$total" == 50 && "$unique" == 50 ]] || { echo "FAIL T2"; fail=1; }
[[ "$created" == 1 && "$dups" == 9 ]] || { echo "FAIL T6"; fail=1; }
expected_techs=$(( d8_available < 20 ? d8_available : 20 ))
[[ "$d8_assigned" == 20 && $((d8_max - d8_min)) -le 1 && "$d8_techs" == "$expected_techs" ]] || { echo "FAIL D8"; fail=1; }
[[ "$e2_taken" == 9 && "$e2_other" == 0 && "$e2_claimed" == 1 && "$e2_rows" == 1 && "$e2_won" == 1 ]] || { echo "FAIL E2"; fail=1; }
[[ -z "$errors" ]] || { echo "FAIL: errors"; echo "$errors"; fail=1; }
[[ $fail == 0 ]] && echo "Result: PASS"
exit $fail
