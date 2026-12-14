#!/usr/bin/env bash
# First certificate from Let's Encrypt, before nginx runs (port 80 must be free and the domain
# must already point at this server). Renewals then run in the certbot service (--profile tls).
#   init-tls.sh you@example.edu.eg
set -euo pipefail
source "$(dirname "$0")/lib.sh"
email=${1:?"usage: init-tls.sh <email for Let's Encrypt notices>"}
domain=$(env_get DOMAIN); [ -n "$domain" ] || die "DOMAIN is empty in deploy/.env"
certs=$(env_get CERTS_DIR); certs=${certs:-./certs}; [[ $certs = /* ]] || certs="$DEPLOY_DIR/${certs#./}"
docker run --rm -p 80:80 -v "$certs:/etc/letsencrypt" certbot/certbot:v5.1.0 certonly --standalone \
  -d "$domain" --email "$email" --agree-tos --no-eff-email --non-interactive
# Renewals run in the certbot service with --webroot (through nginx), which overrides the
# standalone method used here once.
log "certificate ready for $domain"
