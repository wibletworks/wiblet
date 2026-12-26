#!/usr/bin/env bash
# Tools for .github/workflows/checks.yml on a GitHub runner. Nothing here is part of Wiblet.
set -euo pipefail
node=$(ls -d "$RUNNER_TOOL_CACHE"/node/24.*/*/bin | sort -V | tail -1) # Already on the runner.
echo "$node" >> "$GITHUB_PATH"; export PATH="$node:$PATH"
npm install --global --ignore-scripts pnpm@12.30.1
pnpm install --frozen-lockfile --ignore-scripts --store-dir "$HOME/.local/share/pnpm/store"
for want in "$@"; do case $want in
  database) docker pull --quiet "$(sed -n 's/^ *image: *//p' apps/server/compose.yaml)" ;;
  browser)
    npm install --prefix "$RUNNER_TEMP/browser" --ignore-scripts playwright@1.63.0
    "$RUNNER_TEMP/browser/node_modules/.bin/playwright" install --with-deps --only-shell chromium
    echo "WIBLET_PLAYWRIGHT=$RUNNER_TEMP/browser" >> "$GITHUB_ENV" ;;
esac; done
