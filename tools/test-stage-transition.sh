#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
exec node tools/upgrade-rehearsal/transition.mjs "$@"
