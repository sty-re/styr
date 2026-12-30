# Webseiten sty.re und docs.sty.re

Zwei statische Seiten, gebaut von einem Skript ohne Abhängigkeiten (Node 22 oder neuer):

- `sty.re`: die Startseite aus `inhalt/start.md`, dazu je weitere Datei in `inhalt/` eine Seite (`inhalt/waage.md` → `https://sty.re/waage/`)
- `docs.sty.re`: die Doku, je Seite eine Datei in `inhalt/docs/`

## Bauen

```sh
node website/bauen.mjs
```

Das Ergebnis liegt in `website/dist/sty.re/` und `website/dist/docs.sty.re/`, je mit `sitemap.xml`, `robots.txt`, `llms.txt`, `llms-full.txt` und `404.html`.

- Jede Doku-Seite hat oben einen Kopf mit `titel`, `beschreibung` (für `<meta name="description">` und Open Graph), `reihe` (Reihenfolge in der Seitenleiste) und freiwillig `nav` (kürzerer Name für die Seitenleiste). Der Dateiname wird zum Pfad: `installation.md` → `https://docs.sty.re/installation/`.
- Die Seite „Umgebungsvariablen“ entsteht aus `app/src/env.ts`. Neue Variablen erscheinen beim nächsten Bau von selbst. Lässt sich die Datei nicht lesen, bricht der Bau ab.
- Interne Links schreibt man wurzelrelativ (`/sicherung/#eine-sicherung-zurueckspielen`). Ein Link auf eine Seite oder einen Anker, den es nicht gibt, bricht den Bau ab. Ein fehlendes Bild gibt eine Warnung.
- Bildschirmfotos bindet man als `![Beschreibung](bild:liste "**Titel** Satz darunter")` ein. Das wird zu `bilder/liste-hell.png` und `bilder/liste-dunkel.png`, je nach Farbschema. Ein Foto im Querformat (vom Rechner) steht breit. Mehrere solcher Zeilen hintereinander werden eine Bildreihe.
- Das Styr-Symbol kommt unverändert aus `app/static/`.
- Eigene Bilder bindet man als `![Beschreibung](/bilder/waage/wiegen.png "**Titel** Satz darunter")` ein. Breite und Höhe liest der Bau aus der Datei (PNG oder JPEG). Ein Bild allein steht breit, mehrere Zeilen hintereinander werden eine Reihe.
- `og: waage/og.jpg` und `og_alt:` im Kopf einer Seite setzen ein eigenes Vorschaubild (1200 × 630) statt `bilder/og.png`.

## Vorführen

```sh
node website/vorfuehren.mjs
```

Baut und startet einen kleinen Server: sty.re unter http://127.0.0.1:4321, die Doku unter http://127.0.0.1:4322. Links zwischen den beiden Seiten zeigen dabei auf die lokalen Adressen. `--ohne-bau` startet nur den Server.

Mit laufendem Server fotografiert `node website/werkzeuge/seiten-pruefen.mjs <ordner>` alle Seiten bei 393 und 1280 px, hell und dunkel, und meldet waagrechten Überlauf.

## Bilder erneuern

Die Bildschirmfotos kommen aus einer laufenden Styr-Instanz mit neutralen Testdaten:

```sh
cd app
cp .env.lokal.example .env      # SCHEIN_BENUTZER bleibt gesetzt
npm run dev:db                  # in einem eigenen Terminal
npm run db:migrate && npm run db:testdaten
npm run dev                     # in einem eigenen Terminal
cd ..
node website/werkzeuge/bildschirmfotos.mjs http://127.0.0.1:5176
```

Das schreibt `website/bilder/<name>-hell.png` und `-dunkel.png` für `heute`, `liste`, `vorrat`, `essen`, `rezept`, `kochen`, `editor`, `nach-zutat`, `aufnehmen`, `durchsehen` und `personen`, jedes in einem iPhone-Rahmen mit Dynamic Island und Statusleiste (9:41, Empfang, WLAN, Akku). Aufgenommen wird in 393 × 793 bei doppelter Dichte, also ohne die 59 pt der Statusleiste, die `werkzeuge/iphone-rahmen.mjs` dazusetzt. Das fertige Bild ist 846 × 1764 px mit durchsichtigem Hintergrund. `--ohne-rahmen` nimmt nur den Bildschirm in 393 × 852 auf. `zeitplan` ist ein Rechner, 1200 × 750 ohne Rahmen. Was das Skript für ein Foto anlegt, löscht es wieder. `--nur heute,essen` nimmt nur diese auf. Nicht zwei Aufnahmen `kochen` oder die Oberflächentests nebenher laufen lassen: Sie stören sich.

- Die Statusleiste bekommt die Farbe der obersten Zeile des Fotos. Ein Foto aus einer anderen Quelle (786 × 1586 px) rahmt `node website/werkzeuge/iphone-rahmen.mjs <foto.png> <ziel.png> [--dunkel]`.
- Dieselben Bilder nutzen das README dieses Repos und das Profil der Organisation (`sty-re/.github`, Ordner `profile/grafik/`). Dorthin nach dem Erneuern kopieren.

- `abfotografieren` und `gelesen` brauchen den nachgebauten Anbieter, es geht nichts hinaus. `node werkzeuge/ki-spielen.mjs` in `app/` starten, die drei Zeilen aus seinem Kopf in die `.env` eintragen, den Dev-Server neu starten und `--nur gelesen,abfotografieren` angeben. Die übrigen Fotos ohne ihn aufnehmen, sonst zeigen sie Knöpfe, die es ohne Einrichtung nicht gibt. Die Kochbuchseite zeichnet `werkzeuge/kochbuchseite.mjs` zum Rezept des Anbieters.
- San Francisco gibt es nur am Mac. Auf anderen Rechnern lädt `werkzeuge/schrift.mjs` dafür Inter (SIL OFL 1.1) aus dem Netz.
- Welche Fotos aus Wikimedia Commons auf den Bildern sind, steht mit Urheber und Lizenz in `docs/testdaten.md`.
- `einrichten` gibt es nur bei leerer Datenbank, `anmelden` nur ohne `SCHEIN_BENUTZER`. Für diese beiden eine zweite Instanz ohne Testdaten und ohne `SCHEIN_BENUTZER` starten und `--nur einrichten,anmelden` angeben. Damit beide das Formular für lokale Konten zeigen und nicht den SSO-Knopf, dabei `OIDC_ISSUER=` und `OIDC_CLIENT_ID=` leer und `LOKALE_KONTEN=an` setzen. Mit einem lokalen Konto statt Schein-Anmeldung meldet sich das Skript über `STYR_BENUTZER` und `STYR_PASSWORT` an.
- `--rezept <id>` wählt das Rezept für `rezept`, `kochen`, `editor` und `zeitplan`, sonst nimmt es die Lasagne.
- Playwright sucht das Skript in `app/node_modules` (nach `npm ci` in `app/`). Liegt es woanders, `STYR_PLAYWRIGHT` auf diesen Ordner setzen.

Das Vorschaubild für Open Graph (`bilder/og.png`, 1200 × 630) erzeugt:

```sh
node website/werkzeuge/og-bild.mjs
```

## Styr-Waage

Die Seiten `sty.re/waage/` und `docs.sty.re/waage/` zeigen die Küchenwaage aus dem Repo `sty-re/styr-waage`. Die Bilder in `bilder/waage/` tragen dieselben Namen wie dort, eine neue Fassung ersetzt man durch Kopieren:

- Anzeigen der Firmware aus `firmware/bilder/` (800 × 480, PNG) unverändert kopieren.
- Renderings aus `renderings/bilder/` (2400 px breit) als JPEG:

  ```sh
  magick <quelle>.png -strip -sampling-factor 4:2:0 -interlace JPEG -quality 80 website/bilder/waage/<name>.jpg
  ```

- `bilder/waage/og.jpg` ist `studio-dreiviertel-graphit` verkleinert auf 1200 × 630:

  ```sh
  magick studio-dreiviertel-graphit.png -resize 1040x693 -virtual-pixel Edge -define distort:viewport=1200x630-80+40 -distort SRT 0 +repage -strip -sampling-factor 4:2:0 -interlace JPEG -quality 82 website/bilder/waage/og.jpg
  ```

Die Web-Demo unter `sty.re/waage/demo/` ist die Firmware der Waage als WebAssembly. Gebaut wird sie in styr-waage mit `sh firmware/werkzeuge/web-bauen.sh` (braucht nur Docker). Von dort `index.html`, `waage.css`, `waage.js`, `styr-waage.js` und `styr-waage.wasm` aus `firmware/web-demo/` unverändert nach `website/waage-demo/` kopieren, die Einzeldatei `styr-waage-demo.html` nicht. Der Bau legt den Ordner nach `dist/sty.re/waage/demo/` und lässt ihn beim Linkprüfen aus, weil die Demo relativ verweist. Die Waage-Seite bettet sie als iframe ein. Das Skript der Seite blendet darin den Titel aus und passt die Höhe an. Der Webserver sollte `.wasm` als `application/wasm` ausliefern, sonst lädt die Demo langsamer über einen Umweg. Bekommt sty.re eine CSP, braucht `script-src` dafür `'wasm-unsafe-eval'`.

Der Link auf die Bauunterlagen der Waage (sty-re/styr-waage) steht nur in `WAAGE_BAUDATEN_URL` oben in `bauen.mjs`. `{{waage-baudaten}}` macht daraus auf beiden Seiten einen Absatz mit dem Link. Ist die Konstante leer, erscheint nichts.

## Veröffentlichen

Das macht der Workflow [`.github/workflows/webseiten.yml`](../.github/workflows/webseiten.yml):

| Auslöser | Bau | Ziel |
|---|---|---|
| Push auf `main` | `node website/bauen.mjs --beta` | `beta.sty.re`, `beta-docs.sty.re` |
| Tag `v*` | `node website/bauen.mjs` | `sty.re`, `docs.sty.re` |
| Von Hand (Actions › Webseiten › Run workflow) | je nach Wahl | `beta` oder `live` |

`--beta` baut dieselben Seiten, ersetzt danach aber die beiden Adressen durch die beta-Namen und sperrt alles in `robots.txt`. Die Doku hat in beta einen eigenen Namen statt `/docs/`, weil alle Verweise wurzelrelativ sind.

Der Workflow lädt `website/dist/` per rsync auf den Webserver, mit `--delete`. Auf dem Server gehört jedem Ziel ein eigener SSH-Schlüssel, der dort mit `rrsync` auf sein Verzeichnis festgelegt ist. Der beta-Schlüssel kann also nichts an `sty.re` ändern. Dazu gehören die Secrets `WEB_DEPLOY_KEY_BETA` und `WEB_DEPLOY_KEY_LIVE` und die Variablen `WEB_HOST` und `WEB_KNOWN_HOSTS`. Ein neuer Schlüssel ändert nur das Secret und die Zeile in `authorized_keys` auf dem Server.
