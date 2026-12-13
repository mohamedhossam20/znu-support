#!/usr/bin/env bash
# Concurrency tests that pgTAP cannot do (one transaction only): TESTING_PLAN T2 and T6.
#   T2: 50 tickets created at the same moment get 50 different numbers.
#   T6: 10 requests at the same moment for the same issue at the same place: exactly one ticket.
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

cleanup() {
  run <<SQL >/dev/null
delete from public.ticket_issue_items where location_id in (select l.id from public.locations l join public.floors f on f.id = l.floor_id join public.buildings b on b.id = f.building_id where b.code = '$bld');
delete from public.status_history where ticket_id in (select id from public.tickets where reporter_id = '$rep');
delete from public.tickets where reporter_id = '$rep';
-- Give back the numbers this test used, so the next real ticket continues normally.
update public.ticket_counters c set last_seq = coalesce((select max(seq) from public.tickets t where t.year = c.year), 0);
delete from public.locations where floor_id in (select f.id from public.floors f join public.buildings b on b.id = f.building_id where b.code = '$bld');
delete from public.floors where building_id in (select id from public.buildings where code = '$bld');
delete from public.buildings where code = '$bld';
update public.profiles set is_active = false where id = '$rep';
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
select f.id, 'اختبار موقع ' || n, 'room' from public.floors f join public.buildings b on b.id = f.building_id, generate_series(1, 51) n
where b.code = '$bld';
SQL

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

errors=$(cat "$out"/* | grep -i -E 'error|fatal' || true)
rm -rf "$out"

fail=0
[[ "$total" == 50 && "$unique" == 50 ]] || { echo "FAIL T2"; fail=1; }
[[ "$created" == 1 && "$dups" == 9 ]] || { echo "FAIL T6"; fail=1; }
[[ -z "$errors" ]] || { echo "FAIL: errors"; echo "$errors"; fail=1; }
[[ $fail == 0 ]] && echo "Result: PASS"
exit $fail
