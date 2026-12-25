#!/bin/sh
# Only a synthetic, locally built installation at the last shared topology. Never accepts a project, volume or site from the caller.
set -eu
cd "$(dirname "$0")/.."
base=8aad1619aa5182eb310aa409b444f69fb1d23bf5
mkdir -p .wiblet-local
fixture=$(mktemp -d "$PWD/.wiblet-local/shared-XXXXXXXX")
project="wb-transition-$(basename "$fixture" | tr '[:upper:]' '[:lower:]')"
old() { docker compose -p "$project" -f "$fixture/compose.yaml" --profile stages "$@"; }
current() { docker compose -p "$project" -f compose.yaml --profile stages "$@"; }
cleanup() {
  current down --volumes >/dev/null 2>&1 || true
  old down --volumes >/dev/null 2>&1 || true
  docker image rm "$project-app" "$project-database" >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
git archive "$base" | tar -x -C "$fixture"
sed "s/wiblet-local-/$project-/g" "$fixture/compose.yaml" > "$fixture/old.yaml"
mv "$fixture/old.yaml" "$fixture/compose.yaml"
# Free local loopback ports. No public binding, external service or project directory.
set -- $(node --input-type=module -e "import {freePort} from './apps/server/src/checkout.ts'; for (let i=0;i<4;i++) console.log(await freePort())")
export PORT=$1 DEV_PORT=$2 SITE_PORT=$3 PRODUCTION_PORT=$4
trap cleanup EXIT
old build wiblet db
old up --no-build --pull never -d
i=0
until [ "$(old exec -T wiblet wiblet bridge 2>/dev/null | grep -c 'runs,')" = 3 ]; do
  i=$((i+1)); [ "$i" -lt 60 ] || exit 1
  sleep 1
done
# Stop writers and keep the old cluster running only for the comparison.
old stop wiblet keeper live live-dev live-production site site-dev site-production
query() { old exec -T bridge-db psql -v ON_ERROR_STOP=1 -At -U postgres -d "wiblet_$1" -c "$2"; }
for stage in dev test production; do
  query "$stage" "INSERT INTO live.attempts VALUES ('fixture','abcdefghijklmnop',gen_random_uuid(),now(),decode(repeat('00',32),'hex'),'fixture','test',false)"
done
snapshot() {
  old run --rm --no-deps --entrypoint sh prepare -ec '
    for s in dev test production; do
      sha256sum /var/lib/wiblet/bridge/$s/bridge.json /var/lib/wiblet-bridge/live/$s/bridge.json /var/lib/wiblet-bridge/live/$s/database.json
    done
    find /var/lib/wiblet-published /var/lib/wiblet-stages -type f -exec sha256sum {} \; | sort
  '
  for stage in dev test production; do
    query "$stage" "SELECT name,stage,receipt,(SELECT max(number) FROM live.policy) FROM live.bridge CROSS JOIN live.attempts"
  done
}
# Preserve synthetic delivery files even on stages with no published release.
old run --rm --no-deps --entrypoint sh prepare -ec '
  for dir in /var/lib/wiblet-published /var/lib/wiblet-stages/dev /var/lib/wiblet-stages/production; do
    printf "%s\\n" "$dir" > "$dir/synthetic-release"
  done
'
snapshot > "$fixture/before"
[ "$(grep -c synthetic-release "$fixture/before")" = 3 ]
old stop bridge-db
current run --rm --no-deps prepare
for stage in dev test production; do
  if current run --rm --no-deps "prepare-$stage" > "$fixture/attempt" 2>&1; then
    echo "A shared installation was accepted for $stage" >&2
    exit 1
  fi
  grep -q 'mismatched Bridge' "$fixture/attempt"
done
old start bridge-db
old exec -T bridge-db sh -c 'until pg_isready -U postgres; do sleep 1; done'
snapshot > "$fixture/after"
cmp "$fixture/before" "$fixture/after"
echo 'Shared layout refused. Original pairings, login files, synthetic delivery files, identities, policy numbers and receipts match.'
