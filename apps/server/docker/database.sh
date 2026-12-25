#!/bin/sh
# Runs before PostgreSQL's own entrypoint, in the database container. `prepare` has already put two files on this volume.
set -eu
volume=/var/lib/postgresql/data
[ -s "$volume/password" ] || { echo 'This volume was not prepared. Start everything with docker compose up -d.' >&2; exit 1; }
if [ -e "$volume/required" ] && { [ ! -s "$PGDATA/PG_VERSION" ] || [ ! -e "$PGDATA/wiblet-ready" ]; }; then
  echo 'Established Bridge data is missing. Restore the matching backup.' >&2
  exit 1
fi
# A database whose first setup was cut short would never start. Nobody has used it yet, so begin again beside it.
if [ -d "$PGDATA" ] && [ ! -e "$PGDATA/wiblet-ready" ]; then
  mv "$PGDATA" "$volume/unfinished-$(date +%s)"
  echo 'The first setup was interrupted. Starting it again. The unfinished files were set aside.'
fi
exec docker-entrypoint.sh "$@"
