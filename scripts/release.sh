#!/usr/bin/env bash
# Publishes release X.Y.Z: checks, tests, a signed release APK, tag vX.Y.Z and a GitHub release with
# docs/changelog/X.Y.Z.md as its notes (the text the app shows in its update window).
# Usage: scripts/release.sh X.Y.Z [--dry-run]   (--dry-run stops before the tag and the upload)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="${1:?Użycie: scripts/release.sh X.Y.Z [--dry-run]}"
DRY="${2:-}"
[ -z "$DRY" ] || [ "$DRY" = --dry-run ] || { echo "Nieznana opcja: $DRY (tylko --dry-run)" >&2; exit 1; }
NOTES="docs/changelog/$VERSION.md"
fail() { echo "$1" >&2; exit 1; }

[[ "$VERSION" =~ ^([0-9]|[1-9][0-9]{0,3})\.([0-9]|[1-9][0-9])\.([0-9]|[1-9][0-9])$ ]] || fail "Wersja musi mieć postać X.Y.Z (bez zer wiodących, Y i Z do 99), jest: $VERSION"
# A missing key would make build.sh create a new one, and installed copies could never update to this release.
[ -f .keystore/release.jks ] && [ -f .keystore/password ] || fail "Brak klucza podpisu w .keystore/: przywróć go z kopii (nowy klucz zepsułby aktualizacje)."
[ "$(git branch --show-current)" = main ] || fail "Wydanie tylko z gałęzi main."
[ -z "$(git status --porcelain)" ] || fail "Drzewo nie jest czyste: zacommituj albo odłóż zmiany."
[ -s "$NOTES" ] || fail "Brak listy zmian: $NOTES"
git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null && fail "Tag v$VERSION już istnieje."
LAST="$(git tag -l 'v*' --sort=-v:refname | head -1)"
if [ -n "$LAST" ]; then
  NEWEST="$(printf '%s\n%s\n' "${LAST#v}" "$VERSION" | sort -V | tail -1)"
  [ "$NEWEST" = "$VERSION" ] && [ "${LAST#v}" != "$VERSION" ] || fail "$VERSION nie jest nowsza niż $LAST."
fi

npm test >/dev/null || fail "Testy JS nie przechodzą (npm test)."
scripts/test-java.sh >/dev/null || fail "Testy Javy nie przechodzą (scripts/test-java.sh)."
APK="$(RELEASE=1 VERSION="$VERSION" scripts/build.sh | tail -1)" || fail "Build wydania się nie udał."
[ -f "$APK" ] || fail "Build wydania się nie udał."
echo "Gotowe do wydania: $APK"

if [ "$DRY" = --dry-run ]; then
  echo "--dry-run: bez tagu i publikacji."
  exit 0
fi
gh auth status >/dev/null 2>&1 || fail "gh nie jest zalogowany (gh auth login): nic nie zostało otagowane."
git tag -a "v$VERSION" -m "Ayot Player $VERSION"
git push origin main "v$VERSION"
gh release create "v$VERSION" "$APK" --title "Ayot Player $VERSION" --notes-file "$NOTES"
