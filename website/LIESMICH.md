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
- Interne Links schreibt man wurzelrelativ (`/sicherung/#wiederherstellen`). Ein Link auf eine Seite oder einen Anker, den es nicht gibt, bricht den Bau ab. Ein fehlendes Bild gibt eine Warnung.
- Bildschirmfotos bindet man als `![Beschreibung](bild:liste "**Titel** Satz darunter")` ein. Das wird zu `bilder/liste-hell.png` und `bilder/liste-dunkel.png`, je nach Farbschema. Mehrere solcher Zeilen hintereinander werden eine Bildreihe.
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

Das schreibt `website/bilder/<name>-hell.png` und `-dunkel.png` für `heute`, `liste`, `vorrat`, `essen`, `rezept`, `kochen` und `personen`, in 393 × 852 bei doppelter Dichte.

- `einrichten` gibt es nur bei leerer Datenbank, `anmelden` nur ohne `SCHEIN_BENUTZER`. Für diese beiden eine zweite Instanz ohne Testdaten und ohne `SCHEIN_BENUTZER` starten und `--nur einrichten,anmelden` angeben. Mit einem lokalen Konto statt Schein-Anmeldung meldet sich das Skript über `STYR_BENUTZER` und `STYR_PASSWORT` an.
- `--rezept <id>` wählt das Rezept für `rezept` und `kochen`, sonst nimmt es das erste.
- Playwright sucht das Skript in `app/node_modules` (nach `npm ci` in `app/`). Liegt es woanders, `STYR_PLAYWRIGHT` auf diesen Ordner setzen.

Das Vorschaubild für Open Graph (`bilder/og.png`, 1200 × 630) erzeugt:

```sh
node website/werkzeuge/og-bild.mjs
```

## Styr-Waage

Die Seiten `sty.re/waage/` und `docs.sty.re/waage/` zeigen die Küchenwaage aus dem Repo `rathlinus/styr-waage`. Die Bilder in `bilder/waage/` tragen dieselben Namen wie dort, eine neue Fassung ersetzt man durch Kopieren:

- Anzeigen der Firmware aus `firmware/bilder/` (800 × 480, PNG) unverändert kopieren.
- Renderings aus `renderings/bilder/` (2400 px breit) als JPEG:

  ```sh
  magick <quelle>.png -strip -sampling-factor 4:2:0 -interlace JPEG -quality 80 website/bilder/waage/<name>.jpg
  ```

- `bilder/waage/og.jpg` ist `studio-dreiviertel-graphit` verkleinert auf 1200 × 630:

  ```sh
  magick studio-dreiviertel-graphit.png -resize 1040x693 -virtual-pixel Edge -define distort:viewport=1200x630-80+40 -distort SRT 0 +repage -strip -sampling-factor 4:2:0 -interlace JPEG -quality 82 website/bilder/waage/og.jpg
  ```

Der Link auf die Bauunterlagen der Waage (sty-re/styr-waage) steht nur in `WAAGE_BAUDATEN_URL` oben in `bauen.mjs`. `{{waage-baudaten}}` macht daraus auf beiden Seiten einen Absatz mit dem Link. Ist die Konstante leer, erscheint nichts.

## Veröffentlichen

Beide Seiten sind reine Dateien. Hochgeladen wird der Inhalt von `website/dist/sty.re/` und `website/dist/docs.sty.re/`. Zwei Wege bieten sich an.

### Eigener Webserver mit nginx

DNS beim Registrar der Domain:

| Name | Typ | Wert |
|---|---|---|
| `sty.re` | A | IPv4 des Webservers |
| `sty.re` | AAAA | IPv6 des Webservers |
| `docs.sty.re` | A / AAAA | dieselben Adressen, oder CNAME auf den Namen des Webservers |

Zertifikate für beide Namen mit certbot (Let's Encrypt), dann je Seite ein Serverblock:

```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name docs.sty.re;
    root /var/www/docs.sty.re;
    ssl_certificate     /etc/letsencrypt/live/docs.sty.re/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/docs.sty.re/privkey.pem;
    location / { try_files $uri $uri/ =404; }
    error_page 404 /404.html;
}
```

Dazu eine Weiterleitung von Port 80 auf HTTPS. Hochladen zum Beispiel mit `rsync -a --delete website/dist/docs.sty.re/ server:/var/www/docs.sty.re/`.

### GitHub Pages

Pages hat je Repo eine eigene Domain. Für zwei Seiten braucht es also zwei Pages-Seiten, etwa dieses Repo für eine und ein zweites Repo für die andere. Gebaut wird in einem Workflow mit `node website/bauen.mjs`, hochgeladen mit `actions/upload-pages-artifact` und `actions/deploy-pages`.

DNS:

| Name | Typ | Wert |
|---|---|---|
| `sty.re` | A | `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` |
| `sty.re` | AAAA | `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153` |
| `docs.sty.re` | CNAME | `subnet-zero.github.io` |

In den Pages-Einstellungen jedes Repos die eigene Domain eintragen und nach der Prüfung **Enforce HTTPS** einschalten. Das Zertifikat holt GitHub selbst. Die Domain vorher in den Einstellungen der Organisation unter Pages bestätigen, damit niemand anderes sie für seine Pages-Seite beanspruchen kann.
