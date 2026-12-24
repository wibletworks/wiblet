#!/bin/sh
# Connects an MCP client to a Wiblet that runs in Docker. It runs on your computer, not in the container, and needs
# only Docker. The token goes in ahead of the client's messages, so it is never in an argument, a setting, a log, a
# volume or the image, and it goes to this Wiblet's own container, whatever has its port. See ../src/mcp/README.md.
stop() { echo "Not connected: $1" >&2; exit 1; }

file=${WIBLET_AGENT_TOKEN_FILE:-$HOME/wiblet-agent-token}
[ -f "$file" ] && [ ! -L "$file" ] && [ -O "$file" ] && [ -r "$file" ] || stop 'the token file must be a plain file of this account. apps/server/src/mcp/README.md says how to make it.'
# -rw-------, and on a Mac perhaps one more character for its extra attributes.
case $(ls -ld "$file") in -??-------*) ;; *) stop 'the token file must be private to this account (chmod 600).' ;; esac
root=$(cd "$(dirname "$0")/../../.." && pwd -P) || stop 'this has to stay in its place in a copy of Wiblet.'
PATH=$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.orbstack/bin:$HOME/.docker/bin # A client started from an icon may not have these.
command -v docker >/dev/null || stop 'there is no docker command here.'

# `printf` and `read` are part of the shell, so no other program is given the token. A variable that came
# with the environment would go back into it, so this one starts anew, and neither `sh -a` nor `sh -x` holds here.
set +ax; unset token
IFS= read -r token <"$file" || [ -n "$token" ] || stop 'the token file is empty.'
{ printf '%s\n' "$token"; exec cat; } | {
  docker compose -f "$root/compose.yaml" exec -T wiblet node apps/server/src/mcp/stdio.ts - && exit
  # The container stopped or was never there. `cat` still waits for the client, so end this and let the client know.
  echo 'Not connected: Wiblet’s container isn’t running, or has stopped. Start it with docker compose up -d, then connect again.' >&2
  kill $$
}
