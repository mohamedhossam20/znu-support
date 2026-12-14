# ZNU Technical Support: application images (ARCHITECTURE §10, DEP-03).
# Built by GitHub Actions and pushed to GHCR, public: no secret or server address goes in.
# Everything server-specific (Supabase address and keys, SMTP, VAPID, backup key) is read at run time.
#
#   web    : the Next.js app (standalone output)            -> ghcr.io/<owner>/znu-support-web
#   worker : sends Web Push from push_outbox (ARCHITECTURE §8); also holds seed-admin.mts
#            for the first super admin              -> ghcr.io/<owner>/znu-support-worker

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-alpine AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 BACKUP_DIR=/app/backups
RUN mkdir -p /app/backups && chown node:node /app/backups
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1
CMD ["node", "server.js"]

FROM node:24-alpine AS worker
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY scripts/push-worker.mjs scripts/seed-admin.mts ./scripts/
USER node
CMD ["node", "scripts/push-worker.mjs"]
