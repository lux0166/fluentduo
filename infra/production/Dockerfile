FROM node:24.22.1-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
RUN npm ci && npm cache clean --force
COPY tsconfig*.json ./
COPY apps/api/src ./apps/api/src
COPY database ./database
COPY infra/backup ./infra/backup
COPY infra/production ./infra/production
RUN npm run build:ops

FROM node:24.22.1-bookworm-slim AS runtime-dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
RUN npm ci --omit=dev --workspace @fluentduo/api --include-workspace-root=false && npm cache clean --force

# The PostgreSQL client and server share major version 17; no host pg_dump is required.
FROM postgres:17.11-bookworm AS runtime
WORKDIR /app
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=runtime-dependencies /app/node_modules ./node_modules
COPY --from=runtime-dependencies /app/apps/api/node_modules ./tools/apps/api/node_modules
COPY --from=dependencies /app/infra/production/dist ./tools
COPY database/migrations ./database/migrations
COPY infra/production/load-secrets.mjs ./infra/production/load-secrets.mjs
RUN mkdir -p /app/.data && chmod 0700 /app/.data && node -e "require('reflect-metadata'); require('./tools/apps/api/src/modules/identity/application/password-hasher.js')"
ENV NODE_ENV=production PG_BIN=/usr/lib/postgresql/17/bin
ENTRYPOINT ["node", "infra/production/load-secrets.mjs", "ops"]
CMD ["verify-schema"]
