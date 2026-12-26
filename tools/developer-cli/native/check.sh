#!/bin/sh
set -eu
cli=$(cd "$(dirname "$0")/.." && pwd -P)
root=$(cd "$1" && pwd -P)
test "$(git -C "$root" rev-parse HEAD)" = c3301ee77c87323e588dc500d80df8b728784f01
test -z "$(git -C "$root" status --porcelain)"
git -C "$root" verify-commit HEAD
temp=$(mktemp -d "$root/apps/server/cli-native.XXXXXXXX")
trap 'rm -rf "$temp"' EXIT
export HOME="$temp" npm_config_offline=true npm_config_ignore_scripts=true npm_config_update_notifier=false npm_config_audit=false npm_config_fund=false
cd "$temp"
echo '{"private":true}' > package.json
npm pack "$cli" --silent > archive
npm install --silent "./$(cat archive)"
npm ci --silent
cp "$cli/native/exercise.mjs" .
/usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$(command -v node)" exercise.mjs
