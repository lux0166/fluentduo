FROM node:24.22.1-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
RUN npm ci && npm cache clean --force

FROM dependencies AS build
COPY tsconfig*.json ./
COPY apps/api/tsconfig.build.json ./apps/api/tsconfig.build.json
COPY apps/api/src ./apps/api/src
RUN npm run build

FROM node:24.22.1-bookworm-slim AS runtime-dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
RUN npm ci --omit=dev --workspace @fluentduo/api --include-workspace-root=false && npm cache clean --force

FROM node:24.22.1-bookworm-slim AS runtime
ENV NODE_ENV=production APP_HOST=0.0.0.0
WORKDIR /app
COPY --from=runtime-dependencies /app/node_modules ./node_modules
COPY --from=runtime-dependencies /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY infra/production/load-secrets.mjs ./infra/production/load-secrets.mjs
RUN node -e "require('reflect-metadata'); require('./apps/api/dist/modules/identity/application/password-hasher.js')"
USER node
EXPOSE 3000
CMD ["node", "infra/production/load-secrets.mjs", "api"]
