#!/usr/bin/env bash
# Compiles and runs the plain-Java tests (no Android) with the JDK from scripts/setup-tools.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JDK="$ROOT/.tools/jdk"
OUT="$ROOT/build/java-test"
rm -rf "$OUT"
mkdir -p "$OUT"
"$JDK/bin/javac" --release 11 -nowarn -d "$OUT" \
  "$ROOT/android/src/io/github/xdziuba/tvplayer/LoginServer.java" \
  "$ROOT/android/src/io/github/xdziuba/tvplayer/Updater.java" \
  $(find "$ROOT/test/java" -name '*.java')
"$JDK/bin/java" -ea -cp "$OUT" io.github.xdziuba.tvplayer.LoginServerTest
"$JDK/bin/java" -ea -cp "$OUT" io.github.xdziuba.tvplayer.UpdaterTest
