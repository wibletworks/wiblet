#!/bin/sh
set -eu
cli=$(cd "$(dirname "$0")/.." && pwd -P)
root=$(cd "$1" && pwd -P)
issuer=false
case "$(git -C "$root" rev-parse HEAD)" in
  73c2f5a6cbd27ab434fb07a92958a442071988d7|71deb77e087776d31366f3004ad2ae091acad302) issuer=true ;;
  e50ce0086b7ab42ef63316da8cbd97ce4b7482a3|fe6949b9f7a7dee9e512bc2ab83d1125ad2939d7|615c534f9fe8879c99316d63b9d7ae5f26a09976) ;;
  *) echo "Unexpected server revision" >&2; exit 1 ;;
esac
git -C "$root" verify-commit HEAD
health=false
if [ "$#" = 2 ] && [ "$2" = --health ]; then
  test "$(git -C "$root" rev-parse HEAD)" = 615c534f9fe8879c99316d63b9d7ae5f26a09976
  test "$(git -C "$root" write-tree)" = fd14afb5ddefd796b6e8775a7bdbf73e844069d6
  git -C "$root" diff --exit-code
  test -z "$(git -C "$root" ls-files --others --exclude-standard)"
  git -C "$root" verify-commit 90aa71b0db5d6ca61127ca29debb89e07a42f394
  git -C "$root" verify-commit 78b30123da5467043baf126d25e556a362b3d44f
  health=true
elif "$issuer"; then
  test "$#" = 2 && test "$2" = --issuer-check || exit 1
  test -z "$(git -C "$root" status --porcelain)"
else
  test "$#" = 1
  test -z "$(git -C "$root" status --porcelain)"
fi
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
if "$health"; then
  cp "$cli/proof/health.mjs" .
  cp "$cli/proof/supervised.mjs" "$cli/proof/supervisor-check.mjs" .
  node supervisor-check.mjs
  /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$(command -v node)" installed.mjs proof-health
fi
if "$issuer"; then
  cp "$cli/proof/issuer.mjs" "$cli/proof/issuer-check.mjs" .
  /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network*)' "$(command -v node)" issuer-check.mjs
fi
