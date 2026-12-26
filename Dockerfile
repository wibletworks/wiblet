# The three images compose.yaml uses. Building needs a network once; running them doesn't. See docs/setup.md.

FROM postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325 AS database
COPY LICENSE NOTICE.md /usr/share/wiblet/
COPY --chmod=755 apps/server/docker/database.sh /usr/local/bin/wiblet-database
COPY --chmod=755 apps/server/docker/ready.sh /docker-entrypoint-initdb.d/ready.sh
ENV PGDATA=/var/lib/postgresql/data/pgdata POSTGRES_PASSWORD_FILE=/var/lib/postgresql/data/password
ENTRYPOINT ["wiblet-database"]
CMD ["postgres"]

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS packages
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/admin/package.json apps/admin/
COPY apps/server/package.json apps/server/
COPY apps/bridge/package.json apps/bridge/
COPY internal/bridge/package.json internal/bridge/
COPY internal/persistence/package.json internal/persistence/
# The locked versions, and none of their install scripts. The `ca` secret is only for a network that re-signs HTTPS.
RUN --mount=type=secret,id=ca \
  if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
  npm install --global --ignore-scripts --no-fund --no-audit pnpm@12.30.1 && pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS wiblet
ENV NODE_ENV=production
WORKDIR /app
COPY --from=packages /app ./
COPY LICENSE NOTICE.md /usr/share/wiblet/
# Test runtime and role-specific migration inputs. No approval tools or fixture data.
COPY tools/plugin-sdk/intent-writer.mts \
     tools/plugin-sdk/management.mts \
     tools/plugin-sdk/postgres-off.mts \
     tools/plugin-sdk/management.sql \
     tools/plugin-sdk/intent-management.sql \
     tools/plugin-sdk/owner-delivery.sql \
     tools/plugin-sdk/postgres-off.sql \
     tools/plugin-sdk/intent-stage.sql \
     tools/plugin-sdk/paired-stage.sql \
     tools/plugin-sdk/stage-exchange.sql \
     tools/plugin-sdk/receiver-claim.sql \
     tools/plugin-sdk/dispatch-owner.sql tools/plugin-sdk/
COPY tools/plugin-sdk/acquisition.mts \
     tools/plugin-sdk/dispatch-owner.mts \
     tools/plugin-sdk/off-dispatch.mts \
     tools/plugin-sdk/off-transaction.mts \
     tools/plugin-sdk/owner-channel.mts \
     tools/plugin-sdk/owner-mount.mts \
     tools/plugin-sdk/owner-session.mts \
     tools/plugin-sdk/paired-off.mts \
     tools/plugin-sdk/reserved-receiver.mts \
     tools/plugin-sdk/signed-sender.mts \
     tools/plugin-sdk/stage-exchange.mts \
     tools/plugin-sdk/stage-receipt.mts tools/plugin-sdk/
COPY internal/persistence internal/persistence
COPY internal/publishing internal/publishing
COPY internal/bridge internal/bridge
COPY internal/files internal/files
COPY internal/operations/catalogue.mts internal/operations/registration.mts internal/operations/
COPY internal/plugin/project-lock.mts internal/plugin/operations.mts internal/plugin/provider-stage.mts internal/plugin/form-notice-worker.mts internal/plugin/provider-journal.mts internal/plugin/form-notifications.mts internal/plugin/
COPY internal/plugin/first-intake.mts internal/plugin/stage-host.mts internal/plugin/stage-transition.mts internal/plugin/provider-preview.mts internal/plugin/providers.mts internal/plugin/store.mts internal/plugin/declarations.mts internal/plugin/validate.mts internal/plugin/installation-manual.mts internal/plugin/
COPY docs/README.md docs/user-guide.md docs/agents.md docs/import.md docs/authenticator.md docs/
COPY docs/plugins/author-tool.md docs/plugins/
COPY docs/reference/build-plugin.md docs/reference/limits.md docs/reference/installed-manual.md docs/reference/test-tools.md docs/reference/
COPY apps/admin/src apps/admin/src
COPY apps/admin/connected apps/admin/connected
COPY apps/server/src apps/server/src
COPY apps/server/docker apps/server/docker
COPY apps/bridge/src apps/bridge/src
COPY apps/site/package.json apps/site/
COPY apps/site/src apps/site/src
COPY --chmod=755 apps/server/docker/wiblet.sh /usr/local/bin/wiblet
# New volumes take their owner from these.
RUN cd /var/lib && install -d -o node -g node -m 700 wiblet wiblet-media wiblet-bridge/seed/dev wiblet-bridge/seed/test wiblet-bridge/seed/production wiblet-bridge/keeper wiblet-bridge/live/dev wiblet-bridge/live/test wiblet-bridge/live/production wiblet-links/dev wiblet-links/test wiblet-links/production wiblet-draw wiblet-visits/dev wiblet-visits/test wiblet-visits/production wiblet-ask/fetch wiblet-ask/keys wiblet-keys wiblet-agents \
  && install -d -o root -g node -m 750 wiblet-ask/make \
  && install -d -o node -g node -m 755 /database /var/lib/wiblet-bridge/database /var/lib/wiblet-published /var/lib/wiblet-stages /var/lib/wiblet-stages/dev /var/lib/wiblet-stages/production
USER node
CMD ["wiblet", "start"]

# For what brings in a site: Git, SSH, and the empty site project. Debian signs its packages.
FROM wiblet AS outside
USER root
RUN apt-get update && apt-get install --yes --no-install-recommends git openssh-client ca-certificates && rm -rf /var/lib/apt/lists/*
COPY starter/blank starter/blank
COPY tools/site-package/copy-out.mts tools/site-package/
USER node
