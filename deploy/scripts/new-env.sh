#!/usr/bin/env bash
# Makes deploy/.env with fresh random keys (from .env.example). Prints no key.
# Refuses to overwrite an existing .env: new keys would lock out the database and every
# backup made with the old BACKUP_ENCRYPTION_KEY.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -e .env ] && { echo "deploy/.env already exists; not touching it." >&2; exit 1; }
umask 077

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
rand_hex() { openssl rand -hex "$1"; }
jwt() { # HS256 token for a Supabase role, valid 10 years
  local now exp header payload sig
  now=$(date +%s); exp=$((now + 315360000))
  header=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  payload=$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$1" "$now" "$exp" | b64url)
  sig=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64url)
  printf '%s.%s.%s' "$header" "$payload" "$sig"
}
vapid() { # P-256 key pair in the form Web Push expects
  local pem; pem=$(openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null)
  VAPID_PRIVATE_KEY=$(printf '%s' "$pem" | openssl ec -outform DER 2>/dev/null | tail -c +8 | head -c 32 | b64url)
  VAPID_PUBLIC_KEY=$(printf '%s' "$pem" | openssl ec -pubout -outform DER 2>/dev/null | tail -c 65 | b64url)
}

JWT_SECRET=$(rand_hex 32)
vapid
declare -A v=(
  [POSTGRES_PASSWORD]=$(rand_hex 24)
  [JWT_SECRET]=$JWT_SECRET
  [ANON_KEY]=$(jwt anon)
  [SERVICE_ROLE_KEY]=$(jwt service_role)
  [SECRET_KEY_BASE]=$(rand_hex 32)
  [REALTIME_DB_ENC_KEY]=$(rand_hex 8)
  [PG_META_CRYPTO_KEY]=$(rand_hex 32)
  [DASHBOARD_PASSWORD]=$(rand_hex 16)
  [BACKUP_ENCRYPTION_KEY]=$(openssl rand -base64 32)
  [VAPID_PUBLIC_KEY]=$VAPID_PUBLIC_KEY
  [VAPID_PRIVATE_KEY]=$VAPID_PRIVATE_KEY
)
while IFS= read -r line; do
  name=${line%%=*}
  if [[ $line =~ ^[A-Z_]+= ]] && [ -n "${v[$name]:-}" ]; then
    printf '%s=%s\n' "$name" "${v[$name]}"
  else
    printf '%s\n' "$line"
  fi
done < .env.example > .env
chmod 600 .env
echo "deploy/.env made (mode 600). Fill the lines marked FILL IN."
echo "Copy BACKUP_ENCRYPTION_KEY to a safe place off the server now: restoring a backup needs it."
