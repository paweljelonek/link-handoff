#!/bin/sh
# Removes the Link Handoff native host of the current user. Logs are kept.
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
binary="$here/link-handoff-host-linux-x64"

if [ ! -f "$binary" ]; then
  echo "Link Handoff: $binary not found. Run this script from the extracted release folder." >&2
  exit 1
fi

chmod +x "$binary"
exec "$binary" uninstall "$@"
