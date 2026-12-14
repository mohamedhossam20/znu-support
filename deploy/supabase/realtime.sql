-- Copied unchanged from github.com/supabase/supabase (docker/volumes/db/realtime.sql), Apache-2.0.
-- Part of the official self-hosting setup; see deploy/supabase/README.md.
\set pguser `echo "$POSTGRES_USER"`

create schema if not exists _realtime;
alter schema _realtime owner to :pguser;
