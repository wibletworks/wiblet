#!/bin/sh
# ssh-add asks here for a passphrase. It asks again for as long as one is wrong, so the second time it gets nothing and stops.
case "$1" in Bad*) exit 0 ;; esac
printf '%s\n' "$WIBLET_PASSPHRASE"
