# Supabase self-hosting files

Except `roles.sql`, copied **unchanged** from the official self-hosting setup in
[github.com/supabase/supabase](https://github.com/supabase/supabase/tree/master/docker) (`docker/`),
licensed under Apache-2.0. They hold no secrets: values come from `deploy/.env` at run time.

| File | Official path | Used by |
|---|---|---|
| `kong.yml` | `volumes/api/kong.yml` | Kong gateway routes (only `/realtime/v1/` is reachable from outside, through nginx) |
| `kong-entrypoint.sh` | `volumes/api/kong-entrypoint.sh` | fills the keys into `kong.yml` when Kong starts |
| `realtime-entrypoint.sh` | `volumes/realtime/docker-entrypoint.sh` | Realtime start-up |
| `jwt.sql`, `realtime.sql` | `volumes/db/` | first start of an empty database only |

`roles.sql` is **ours**, not a copy: the official one also sets a password on
`supabase_functions_admin`, which this database image does not create, and that error stops the
database's own first-start setup. Ours sets it only on the roles that exist.

Routes in `kong.yml` for services we do not run (storage, functions, analytics) answer 502 and are
not reachable from outside. To update, copy the newer files from the same paths and test with
`deploy/scripts/local-trial.sh` first.
