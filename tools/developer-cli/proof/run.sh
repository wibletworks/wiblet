#!/bin/sh
set -eu
cli=$(cd "$(dirname "$0")/.." && pwd -P)
root=$(cd "$1" && pwd -P)
case "$(git -C "$root" rev-parse HEAD)" in
  e50ce0086b7ab42ef63316da8cbd97ce4b7482a3|fe6949b9f7a7dee9e512bc2ab83d1125ad2939d7|615c534f9fe8879c99316d63b9d7ae5f26a09976) ;;
  *) echo "Unexpected server revision" >&2; exit 1 ;;
esac
git -C "$root" verify-commit HEAD
test -z "$(git -C "$root" status --porcelain)"
temp=$(mktemp -d "$root/apps/server/cli-proof.XXXXXXXX")
trap 'rm -rf "$temp"' EXIT
export HOME="$temp" npm_config_offline=true npm_config_ignore_scripts=true npm_config_update_notifier=false npm_config_audit=false npm_config_fund=false
cd "$temp"
printf '{"private":true}\n' > package.json
npm pack "$cli" --silent > archive
shasum -a 256 "$(cat archive)" > archive.sha256
npm pack "$cli" --silent > second
cmp archive second
shasum -a 256 -c archive.sha256
cmp "$cli/proof/archive.sha256" archive.sha256
cat archive.sha256
npm install --save-dev --save-exact "./$(cat archive)" --silent
npm ci --silent
cp "$cli/proof/installed.mjs" .
node installed.mjs mcp list --json > report
printf '%s\n' '{"format":1,"ok":true,"result":{"tools":["core_agents_list_v1"]}}' | cmp - report
node installed.mjs
