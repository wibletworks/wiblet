# The admin, for a server. docs/on-a-server.md says what it needs.
FROM node:24-slim AS build
WORKDIR /wiblet
COPY . .
RUN npm ci --no-audit --no-fund && npm run build:ui && npm prune --omit=dev --no-audit --no-fund

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 WIBLET_ADMIN_PORT=4700 WIBLET_DATA=/data
RUN mkdir /data && chown node:node /data
COPY --from=build /wiblet /wiblet
WORKDIR /wiblet
USER node
VOLUME /data
EXPOSE 4700
HEALTHCHECK --interval=30s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:4700/health').then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "apps/admin/src/main.ts"]
