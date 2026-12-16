#!/usr/bin/env bash
# Downloads the Android build toolchain into .tools/ (idempotent).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$ROOT/.tools"
mkdir -p "$T"
cd "$T"
fetch() { curl -fsSL -o "$2" "$1"; }

if [ ! -x jdk/bin/javac ]; then
  fetch "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse" jdk.tar.gz
  mkdir -p jdk && tar xzf jdk.tar.gz -C jdk --strip-components=1 && rm jdk.tar.gz
fi
if [ ! -x build-tools/aapt2 ]; then
  fetch https://dl.google.com/android/repository/build-tools_r34-linux.zip bt.zip
  rm -rf build-tools android-14 && unzip -q bt.zip && mv android-14 build-tools && rm bt.zip
fi
if [ ! -f platform/android.jar ]; then
  fetch https://dl.google.com/android/repository/platform-34-ext7_r03.zip pf.zip
  rm -rf platform android-34 && unzip -q pf.zip && mv android-34 platform && rm pf.zip
fi
if [ ! -x platform-tools/adb ]; then
  fetch https://dl.google.com/android/repository/platform-tools-latest-linux.zip pt.zip
  unzip -q pt.zip && rm pt.zip
fi
echo "tools ready in $T"
