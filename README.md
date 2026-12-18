<p align="center"><img src="docs/images/banner.png" width="640" alt="Ayot Player"></p>

# Ayot Player

Nieoficjalny odtwarzacz TOYA GO dla Android TV, niezwiązany z dostawcą usługi.

Telewizja na żywo z programem, obsługiwana zwykłym pilotem. Do oglądania potrzebne jest własne konto u dostawcy z wykupionym pakietem telewizji: aplikacja pokazuje tylko kanały z Twojego pakietu.

## Jak wygląda

<p align="center"><img src="docs/images/kanaly.jpg" width="860" alt="Lista kanałów z paskiem menu"></p>

<table>
<tr><td width="50%"><img src="docs/images/przewodnik.jpg" alt="Przewodnik po wszystkich kanałach"><br><sub>Przewodnik po wszystkich kanałach</sub></td><td width="50%"><img src="docs/images/program-dnia.jpg" alt="Program kanału na cały dzień"><br><sub>Program kanału na cały dzień</sub></td></tr>
<tr><td width="50%"><img src="docs/images/menu.jpg" alt="Menu: przewodnik, radio, ulubione i kategorie"><br><sub>Menu: przewodnik, radio, ulubione i kategorie</sub></td><td width="50%"><img src="docs/images/opcje.jpg" alt="Opcje (przycisk MENU)"><br><sub>Opcje (przycisk MENU)</sub></td></tr>
<tr><td width="50%"><img src="docs/images/archiwum.jpg" alt="Audycja z archiwum"><br><sub>Audycja z archiwum</sub></td><td width="50%"><img src="docs/images/radio.jpg" alt="Radio z listą ulubionych stacji"><br><sub>Radio z listą ulubionych stacji</sub></td></tr>
</table>

<sub>Zrzuty ekranu z przykładowymi kanałami i audycjami.</sub>

## Co potrafi

- Kanały na żywo z Twojego pakietu, z kategoriami i listą ulubionych.
- Program telewizyjny: co leci teraz i co dalej, z opisem, program kanału na cały dzień i przewodnik po wszystkich kanałach naraz.
- Archiwum: audycje do 7 dni wstecz z Przewodnika i oglądanie trwającej audycji od początku, z pauzą i przewijaniem (na kanałach, które dostawca udostępnia w archiwum).
- Radio: kilkaset stacji, pogrupowanych tak jak u dostawcy, z własną listą ulubionych.
- Ekran główny Android TV: rząd ulubionych kanałów i niedokończona audycja z archiwum w „Oglądaj dalej” (jeśli launcher telewizora je pokazuje).
- Przełączanie kanałów strzałkami, numerem z pilota i przyciskiem „poprzedni kanał”.
- Wybór ścieżki dźwiękowej i napisów, jeśli kanał je ma.
- Jakość obrazu: automatyczna, najwyższa albo oszczędna.
- Wyłącznik czasowy (30–120 min) i zegar na ekranie.
- Logowanie telefonem przez kod QR (bez wpisywania hasła pilotem) i wybór profilu.
- Aktualizacje prosto z aplikacji.

## Wymagania

- Telewizor lub przystawka z Android TV / Google TV, Android 7.0 lub nowszy.
- Aktualny Android System WebView (wersja 89 lub nowsza). Jeśli jest starszy, aplikacja powie, co zaktualizować.
- Niektóre kanały dostawca udostępnia tylko w swojej sieci domowej. Poza nią aplikacja pokaże przy nich komunikat (można je też ukryć w Ustawieniach).
- Fire TV powinno działać, ale nie było sprawdzane.

## Instalacja

1. Na telewizorze zainstaluj ze Sklepu Google Play aplikację do pobierania plików, np. **Downloader**.
2. Otwórz w niej stronę wydań: `https://github.com/xdziuba/ayot-player/releases/latest` i pobierz plik `ayot-player-….apk`.
3. Gdy Android zapyta, zezwól tej aplikacji na instalowanie aplikacji z nieznanych źródeł, a potem potwierdź instalację.

Ayot Player pojawi się na ekranie głównym telewizora.

## Pierwsze uruchomienie

Na ekranie logowania jest kod QR. Zeskanuj go telefonem podłączonym do tej samej sieci Wi-Fi co telewizor i zaloguj się na telefonie. Możesz też wpisać e-mail i hasło pilotem. Jeśli konto ma kilka profili, wybierz swój.

## Sterowanie pilotem

| Przycisk | Co robi |
|---|---|
| ▲ / ▼ | poprzedni / następny kanał |
| OK | lista kanałów; na liście: przełącz na kanał |
| przytrzymanie OK na liście | dodaj do ulubionych / usuń z ulubionych |
| ► na liście | program wybranego kanału |
| ◄ na liście | menu: Przewodnik, Radio, kategorie, ulubione i Ustawienia |
| ◄ / ► albo INFO | co leci teraz i co dalej |
| cyfry | numer kanału (OK przełącza od razu) |
| MENU albo przytrzymanie OK | opcje: poprzedni kanał, dźwięk, napisy, ulubione, wyłącznik czasowy, oglądanie od początku |
| GUIDE | przewodnik: program wszystkich kanałów (OK na audycji, która leci, przełącza kanał; na minionej oznaczonej ↺ — odtwarza ją z archiwum; cyfry 1–7: tyle dni wstecz, 0: teraz) |
| w archiwum: OK / ◄ ► / Wstecz | pauza / przewijanie o 30 s / powrót na żywo |
| w radiu: ▲ ▼ / OK / Wstecz | zmiana stacji / lista stacji / powrót do telewizji |
| przytrzymanie OK na liście stacji | dodaj stację do ulubionych / usuń |
| Wstecz dwa razy | wyjście z aplikacji |

## Aktualizacje

Aplikacja sama sprawdza, czy jest nowa wersja, i pokazuje listę zmian z przyciskiem „Zainstaluj”. Możesz też sprawdzić ręcznie: Ustawienia → Sprawdź aktualizacje. Za pierwszym razem Android zapyta o zgodę na instalowanie aplikacji z Ayot Player.

## Prywatność

- E-mail i hasło trafiają tylko do dostawcy usługi. Przy logowaniu telefonem idą z telefonu do telewizora zaszyfrowane, w Twojej sieci domowej.
- Aplikacja łączy się wyłącznie z serwerami dostawcy i z GitHubem (sprawdzanie aktualizacji).
- Bez reklam i bez zbierania danych o oglądaniu.
- Aplikacja nie nagrywa i nie pobiera programów oraz nie omija ograniczeń dostawcy.

## Problemy i pomysły

Zgłaszaj je w zakładce [Issues](https://github.com/xdziuba/ayot-player/issues). Dołącz to, co pokazuje Ustawienia → Informacje (wersja aplikacji, urządzenie, ostatni błąd). Nie podawaj e-maila ani hasła.

## Licencja

[MIT](LICENSE). Aplikacja korzysta z bibliotek: Shaka Player (Apache-2.0), tweetnacl (Unlicense), qrcode-generator (MIT).

Chcesz pomóc w kodzie? Zobacz [docs/development.md](docs/development.md).
