# Ayot Player — dla programistów

Aplikacja to cienka powłoka w Javie (`android/`) z WebView, w którym działa interfejs z `web/` (moduły JS, odtwarzanie przez Shaka Player z Widevine). Adresy usługi są tylko w `web/provider.json`. Budowanie nie używa Gradle, tylko narzędzi z Android SDK pobieranych przez `scripts/setup-tools.sh`.

## Zasady projektu

- Bez nagrywania i pobierania materiałów.
- Bez obchodzenia ograniczeń operatora (pakiety, kanały dostępne tylko w sieci operatora).
- Bez telemetrii.
- Dane logowania zostają na urządzeniu (przy logowaniu telefonem idą zaszyfrowane z telefonu do telewizora w sieci lokalnej).
- Nazwa operatora pada tylko w `web/provider.json`, `web/vendor/` i raz na początku README (pilnuje tego `test/brand.test.mjs`).

## Polecenia

Wymagany Node ≥ 22. `scripts/build.sh` wymaga też `python3`. Test dymny wymaga włączonego urządzenia (TV włączony) i zalogowanej aplikacji.

```
scripts/setup-tools.sh                      # narzędzia do budowania (jednorazowo)
npm test                                    # testy
scripts/test-java.sh                        # testy Javy (serwer logowania telefonem, pobieranie aktualizacji)
scripts/make-icons.sh                       # ikony i baner z android/icon/*.svg (wymaga rsvg-convert)
scripts/build.sh                            # buduje build/ayot-player.apk (wersja deweloperska 0.0.0-dev)
scripts/release.sh X.Y.Z [--dry-run]        # wydanie na GitHubie (patrz niżej)
BOX=<ip>:5555 scripts/deploy.sh             # instalacja na urządzeniu
BOX=<ip>:5555 node scripts/smoke.mjs        # test dymny na urządzeniu
BOX=<ip>:5555 node scripts/phone-smoke.mjs  # serwer logowania telefonem (aplikacja na ekranie logowania)
```

## Zgodność urządzeń

- Android TV i Google TV z Androidem 7.0 lub nowszym; sprawdzone na Canal+ Box 4K (Android 10).
- Wymagany Android System WebView w wersji 89 lub nowszej (na starszej aplikacja pokazuje, co zaktualizować) oraz Widevine (bez niego kanały się nie włączą, z komunikatem).
- Układ ma stałą szerokość 960 px i jest skalowany do ekranu, więc wygląda tak samo przy każdej rozdzielczości i gęstości.
- Fire TV: powinno działać (aplikacja nie wymaga ekranu dotykowego, ma baner dla launchera TV), ale nie było testowane.

## Wydania i aktualizacje

- `scripts/release.sh X.Y.Z` wydaje wersję z czystego `main`: testy, podpisany APK bez debugowania (`RELEASE=1`), tag `vX.Y.Z` i wydanie na GitHubie z plikiem APK. Opis wydania to `docs/changelog/X.Y.Z.md` (krótka lista zmian po polsku); ten tekst aplikacja pokazuje w oknie aktualizacji. `--dry-run` robi wszystko poza tagiem i publikacją.
- Aplikacja sprawdza najnowsze wydanie na GitHubie pół minuty po włączeniu obrazu i potem raz na dobę (oraz w Ustawieniach → Sprawdź aktualizacje). Przy nowszej wersji pokazuje okno z listą zmian: „Zainstaluj” pobiera APK i otwiera instalator systemu, „Później” ukrywa okno do następnego uruchomienia. Za pierwszym razem Android pyta o zgodę na instalowanie aplikacji z Ayot Player.
- Pobierane są tylko pliki z wydań tego repozytorium (sprawdza i strona, i Java), dokładnie o podanym rozmiarze; Android zainstaluje je tylko z tym samym kluczem podpisu.
- Build deweloperski (`0.0.0-dev`, versionCode 1) sam nie sprawdza aktualizacji i pozwala na debugowanie WebView przez adb (potrzebne do `smoke.mjs`). Na urządzenie z wydaniem zainstalujesz go dopiero po odinstalowaniu aplikacji (niższy versionCode).
- Okno działa tylko przy publicznym repozytorium: dla prywatnego API GitHuba bez logowania odpowiada 404 i aplikacja milczy.

## Logowanie telefonem

Ekran logowania pokazuje kod QR. Telefon w tej samej sieci otwiera stronę serwowaną przez aplikację (tylko gdy widać ekran logowania), a e-mail i hasło wpisuje się na telefonie. Telefon szyfruje je jednorazowym kluczem z kodu QR (część adresu po `#`, której przeglądarka nie wysyła); odszyfrowuje dopiero strona aplikacji na telewizorze. Kod zmienia się co 10 minut i po 5 nieudanych próbach.

Znane ograniczenie: strona dla telefonu idzie po HTTP, więc ktoś, kto aktywnie atakuje sieć lokalną, mógłby ją podmienić. Podsłuch sieci nie ujawnia hasła.

## Klucz podpisu

Katalog `.keystore/` (`release.jks` + `password`) jest poza gitem. Trzymaj jego kopię: bez niego aktualizacja wymaga odinstalowania aplikacji i ponownego logowania.
