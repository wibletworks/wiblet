#!/usr/bin/env bash
# Every check here, with the store named by WIBLET_CONNECT_STORE. The argument is the folder it is installed in.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${WIBLET_CONNECT_STORE:?Set keychain or secret-service}"
node --test --test-force-exit --test-timeout=60000 tools/cli-connect/*.test.mjs
node tools/cli-connect/renewal.check.mjs "$1"
node tools/cli-connect/installed.check.mjs "$1/wiblet-connect"
