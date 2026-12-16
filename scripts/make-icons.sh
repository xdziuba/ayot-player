#!/usr/bin/env bash
# Renders the launcher icons and the Android TV banner from android/icon/*.svg (needs rsvg-convert).
# The PNGs are committed; run this only after changing the SVGs.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/android/icon"
RES="$ROOT/android/res"
for d in mdpi:1 hdpi:1.5 xhdpi:2 xxhdpi:3 xxxhdpi:4; do
  name="${d%%:*}"
  scale="${d##*:}"
  mkdir -p "$RES/mipmap-$name"
  px() { python3 -c "print(round($1 * $scale))"; }
  rsvg-convert -w "$(px 48)" -h "$(px 48)" "$SRC/legacy.svg" -o "$RES/mipmap-$name/ic_launcher.png"
  rsvg-convert -w "$(px 108)" -h "$(px 108)" "$SRC/foreground.svg" -o "$RES/mipmap-$name/ic_launcher_foreground.png"
done
mkdir -p "$RES/drawable-xhdpi" "$RES/drawable-xxhdpi"
rsvg-convert -w 320 -h 180 "$SRC/banner.svg" -o "$RES/drawable-xhdpi/banner.png"
rsvg-convert -w 480 -h 270 "$SRC/banner.svg" -o "$RES/drawable-xxhdpi/banner.png"
echo "icons written to $RES"
