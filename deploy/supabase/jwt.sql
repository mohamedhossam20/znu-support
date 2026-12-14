-- Copied unchanged from github.com/supabase/supabase (docker/volumes/db/jwt.sql), Apache-2.0.
-- Part of the official self-hosting setup; see deploy/supabase/README.md.
\set jwt_exp `echo "$JWT_EXP"`

ALTER DATABASE postgres SET "app.settings.jwt_exp" TO :'jwt_exp';
