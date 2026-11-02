FROM node:24.22.1-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig*.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
RUN npm ci
COPY apps/web ./apps/web
COPY packages/contracts/src/generated ./packages/contracts/src/generated
RUN npm run build:web

FROM caddy:2.11.7-alpine AS runtime
COPY infra/caddy/Caddyfile.production /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
EXPOSE 80 443 443/udp
