#!/bin/sh
# A single stage in an already initialised installation. Never follow dependencies into admin setup.
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  dev|production) suffix="-$1" ;;
  test) suffix='' ;;
  *) echo 'Choose dev, test or production.' >&2; exit 2 ;;
esac
stage=$1
action=${2:-}
compose_stage() { docker compose --profile stages "$@"; }
set -- "site$suffix" "live$suffix" "keeper$suffix" "bridge-db$suffix"
case "$action" in
  stop) compose_stage stop "$@" ;;
  build) compose_stage build "site$suffix" "bridge-db$suffix" ;;
  up)
    # Check the stage's own volumes before starting PostgreSQL, even after a loss.
    compose_stage run --rm --no-deps --pull never "prepare-$stage"
    compose_stage up --no-deps --no-build --pull never -d "$@"
    ;;
  *) echo 'Choose build, up or stop.' >&2; exit 2 ;;
esac
