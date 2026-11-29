#!/usr/bin/env bash
set -euo pipefail

UUID="airpods-popup@satria.local"
SOURCE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

if ! command -v glib-compile-schemas >/dev/null 2>&1; then
    echo "Error: glib-compile-schemas was not found. Install glib2 first." >&2
    exit 1
fi

if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
fi

mkdir -p "$DEST_DIR"
cp -a "$SOURCE_DIR/." "$DEST_DIR/"
# Remove obsolete helpers and any stale monitor-overlay files from earlier builds.
rm -f "$DEST_DIR/src/blurHelper.js" "$DEST_DIR/glass/monitorOverlay.js"
glib-compile-schemas "$DEST_DIR/schemas"

printf 'Installed AirPods Popup to: %s\n' "$DEST_DIR"
if command -v gnome-extensions >/dev/null 2>&1; then
    gnome-extensions enable "$UUID"
    echo "AirPods Popup 0.1.9 has been enabled. The compact standalone AirPods panel icon and Sound menu are ready. No panel capsule is used; other extensions are not modified."
else
    echo "Run: gnome-extensions enable $UUID"
fi
