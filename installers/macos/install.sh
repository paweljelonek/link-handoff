#!/bin/sh
# Installs the Link Handoff native host for the current user (no administrator needed).
# Run from the extracted release folder: ./install.sh [--extension-id <id>]
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
case "$(uname -m)" in
  arm64) arch=arm64 ;;
  x86_64) arch=x64 ;;
  *)
    echo "Link Handoff: unsupported processor $(uname -m)." >&2
    exit 1
    ;;
esac
binary="$here/link-handoff-host-darwin-$arch"

if [ ! -f "$binary" ]; then
  echo "Link Handoff: $binary not found. Run this script from the extracted release folder." >&2
  exit 1
fi

# Beta builds are signed ad hoc, not notarized: Gatekeeper would block the
# downloaded file, so the download quarantine flag is removed from it.
if command -v xattr >/dev/null 2>&1 && xattr -p com.apple.quarantine "$binary" >/dev/null 2>&1; then
  echo "Removing the download quarantine flag from $binary"
  xattr -d com.apple.quarantine "$binary"
fi

chmod +x "$binary"
exec "$binary" install "$@"
