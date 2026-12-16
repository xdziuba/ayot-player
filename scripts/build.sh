#!/usr/bin/env bash
# Builds build/ayot-player.apk with the Android build-tools only (no Gradle).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
T="$ROOT/.tools"
BT="$T/build-tools"
AJ="$T/platform/android.jar"
export JAVA_HOME="$T/jdk"
export PATH="$T/jdk/bin:$PATH"
OUT="$ROOT/build"

# VERSION=X.Y.Z names a release (versionCode X*10000+Y*100+Z); without it a development build 0.0.0-dev (code 1).
# RELEASE=1 leaves out android:debuggable, which also turns off WebView debugging over adb.
VERSION="${VERSION:-0.0.0-dev}"
if [[ "$VERSION" =~ ^([0-9]|[1-9][0-9]{0,3})\.([0-9]|[1-9][0-9])\.([0-9]|[1-9][0-9])$ ]]; then
  CODE=$(( BASH_REMATCH[1] * 10000 + BASH_REMATCH[2] * 100 + BASH_REMATCH[3] ))
elif [ "$VERSION" = "0.0.0-dev" ] && [ "${RELEASE:-}" != 1 ]; then
  CODE=1
else
  echo "VERSION musi mieć postać X.Y.Z (Y i Z do 99), jest: $VERSION" >&2
  exit 1
fi
DEBUG_FLAG=(--debug-mode)
APK_NAME=ayot-player.apk
if [ "${RELEASE:-}" = 1 ]; then
  DEBUG_FLAG=()
  APK_NAME="ayot-player-$VERSION.apk"
fi

rm -rf "$OUT/classes" "$OUT/dex" "$OUT/assets" "$OUT/res.zip" "$OUT/$APK_NAME"
mkdir -p "$OUT/classes" "$OUT/dex" "$OUT/assets"

javac --release 11 -nowarn -cp "$AJ" -d "$OUT/classes" $(find "$ROOT/android/src" -name '*.java')
"$BT/d8" --min-api 24 --lib "$AJ" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')

"$BT/aapt2" compile --dir "$ROOT/android/res" -o "$OUT/res.zip"
cp -r "$ROOT/web" "$OUT/assets/web"
"$BT/aapt2" link -o "$OUT/unsigned.apk" -I "$AJ" --manifest "$ROOT/android/AndroidManifest.xml" \
  --version-name "$VERSION" --version-code "$CODE" ${DEBUG_FLAG[@]+"${DEBUG_FLAG[@]}"} \
  -A "$OUT/assets" "$OUT/res.zip"

python3 -I - "$OUT/unsigned.apk" "$OUT/dex/classes.dex" <<'PYEOF'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'a', zipfile.ZIP_DEFLATED) as apk:
    apk.write(sys.argv[2], 'classes.dex')
PYEOF

"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

KS="$ROOT/.keystore/release.jks"
PASS_FILE="$ROOT/.keystore/password"
if [ ! -f "$KS" ] && [ -f "$PASS_FILE" ]; then
  echo "Brak $KS, ale $PASS_FILE istnieje: nie nadpisuję hasła. Przywróć release.jks z kopii albo usuń password świadomie." >&2
  exit 1
fi
if [ ! -f "$KS" ]; then
  mkdir -p "$ROOT/.keystore"
  (umask 077; head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$PASS_FILE")
  keytool -genkeypair -keystore "$KS" -storepass:file "$PASS_FILE" -keypass:file "$PASS_FILE" -alias tvplayer \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Ayot Player" >/dev/null
  cat >&2 <<'WARN'
##########################################################################
# WARNING: created a NEW signing key in .keystore/ (release.jks + password).
# An app signed with another key cannot be updated with this APK
# (INSTALL_FAILED_UPDATE_INCOMPATIBLE). Uninstall the app on the box first
# (adb uninstall io.github.xdziuba.tvplayer) and log in again.
# Keep a copy of .keystore/ somewhere safe.
##########################################################################
WARN
fi
[ -f "$PASS_FILE" ] || { echo "Brak $PASS_FILE: klucz istnieje bez pliku z hasłem. Przywróć .keystore/password z kopii." >&2; exit 1; }
java -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass "file:$PASS_FILE" \
  --out "$OUT/$APK_NAME" "$OUT/aligned.apk"
rm -f "$OUT/unsigned.apk" "$OUT/aligned.apk"
echo "$OUT/$APK_NAME"
