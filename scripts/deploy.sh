#!/usr/bin/env bash
# Builds, installs and starts the app on the box.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ADB="$ROOT/.tools/platform-tools/adb"
BOX="${BOX:?Ustaw BOX=<ip>:5555 (adres boxa z Android TV)}"
"$ROOT/scripts/build.sh" >/dev/null
"$ADB" connect "$BOX" >/dev/null
"$ADB" -s "$BOX" install -r "$ROOT/build/ayot-player.apk"
"$ADB" -s "$BOX" shell am start -n io.github.xdziuba.tvplayer/.MainActivity
