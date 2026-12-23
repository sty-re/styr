# Lizenzen

Styr steht unter der **GNU Affero General Public License 3.0 oder
später** (`AGPL-3.0-or-later`, Text in [LICENSE](../LICENSE), Feld
`license` in `app/package.json`). Wer Styr verändert und anderen über
das Netz anbietet, muss ihnen den Quelltext seiner Fassung geben.

Geprüft am 2026-12-18. Ergebnis: Alle Abhängigkeiten, die Symbole und
das App-Symbol vertragen sich mit der AGPL. Fotos aus Wikimedia
Commons liegen nicht im Repo, die Testdaten laden sie nach, siehe
unten.

## Abhängigkeiten

Ausgewertet aus `app/package-lock.json` (Feld `license` je Paket, wie es
die Registry liefert), getrennt nach dem, was im Abbild landet, und dem,
was nur zum Bauen und Testen dient.

| Lizenz | Laufzeit (28) | Bauen und Testen (203) |
|---|---|---|
| MIT | 20 | 168 |
| Apache-2.0 | 3: `drizzle-orm`, `@electric-sql/pglite`, `ecdsa-sig-formatter` | 17, darunter `typescript`, `playwright`, `@electric-sql/pglite-*` |
| MPL-2.0 | 1: `web-push` | 14: `axe-core`, `@axe-core/playwright`, `lightningcss` mit seinen Plattform-Paketen |
| ISC | 2: `inherits`, `minimalistic-assert` | 1: `picocolors` |
| BSD-3-Clause | 1: `buffer-equal-constant-time` | 2: `source-map`, `source-map-js` |
| Unlicense | 1: `postgres` | – |
| 0BSD | – | 1: `tslib` (optional) |

Kein Paket steht unter einer Lizenz, die die AGPL ausschließt (etwa
SSPL, BUSL, „Commons Clause“ oder GPL-2.0-only), und keines ohne
Lizenzangabe.

- MIT, ISC, BSD, 0BSD und Unlicense sind freizügig und mit der AGPL
  verträglich.
- Apache-2.0 ist mit der (A)GPL ab Version 3 verträglich, nicht mit
  GPL-2.0. Styr ist AGPL-3.0, also passt es.
- MPL-2.0 ist eine Copyleft-Lizenz je Datei. Sie erlaubt ausdrücklich die
  Verbindung mit GPL-Lizenzen (Abschnitt 3.3), solange das Paket nicht
  „Incompatible With Secondary Licenses“ trägt. Das tut keines der drei.
  Änderungen an Dateien von `web-push` selbst blieben MPL-2.0.

Im Browser landen über das Bundle nur MIT-Pakete: `svelte`,
`@sveltejs/kit` (mit `devalue`), `barcode-detector` und `zxing-wasm`
(beide MIT; der darin übersetzte zxing-cpp-Kern steht unter Apache-2.0)
sowie `bwip-js` (MIT).

Die Abbilder darunter: `node:26-alpine` (Node.js unter MIT, Alpine-Pakete
mit eigenen Lizenzen, BusyBox unter GPL-2.0) und `postgres:18-alpine`
(PostgreSQL-Lizenz). Sie werden nur gemeinsam ausgeliefert, nicht mit
Styr verbunden.

Neu prüfen, wenn eine Abhängigkeit dazukommt:

```bash
cd app
node -e "const l=require('./package-lock.json');const z={};for(const[k,p]of Object.entries(l.packages))if(k){const a=(p.dev?'dev ':'prod ')+(p.license||'UNBEKANNT');z[a]=(z[a]||0)+1}console.log(z)"
```

## Symbole

Alle Symbole kommen aus **Framework7 Icons v5.0.5** von Vladimir
Kharlampidi, **MIT** (geprüft an der LICENSE im Tag `v5.0.5`).
`app/werkzeuge/symbole.ts` übernimmt nur die Pfade der benutzten Symbole
nach `app/src/lib/symbole.ts`; der vollständige MIT-Hinweis steht im Kopf
dieser erzeugten Datei und muss dort bleiben. Hintergrund, auch zur
Ähnlichkeit mit Apples SF Symbols: [symbole.md](symbole.md).

## Schriften

Styr liefert **keine Schrift** aus. `app.css` nennt nur Systemschriften
(`-apple-system`, `SF Pro Text`, `ui-rounded`, `Segoe UI`, `system-ui`),
die das Gerät selbst mitbringt. Es gibt kein `@font-face` und keine
Schriftdatei in `app/static`. SF Pro darf eine Web-App nicht einbetten;
das bleibt so.

## Bilder in app/static

| Datei | Herkunft |
|---|---|
| `symbol.svg` und `symbol-*.png` | Eigenes App-Symbol (Vorratsglas mit Haken), für Styr gezeichnet; die PNGs erzeugt `werkzeuge/symbol-erzeugen.mjs` daraus |
| `start/*.png` | Startbilder, erzeugt von `werkzeuge/startbilder-erzeugen.py`, nur Flächen ohne fremde Inhalte |

Beides gehört zu Styr und steht mit unter der AGPL.

## Fotos und fremde Daten

**Testdaten-Fotos.** `app/werkzeuge/testdaten.ts` lädt beim Einspielen
vier Fotos von Commons nach (nicht im Repo), darunter
`Lasagna_bolognese.jpg` von Sambawamba unter **CC BY-SA 4.0**. Urheber
und Lizenzen aller Fotos, die Testdaten je benutzt haben, stehen in
[testdaten.md](testdaten.md).

**Beispielbilder zum Lesen.** `app/werkzeuge/ki-beispiele/` ist für Styr
gemacht, Rezepte und Gestaltung eingeschlossen, und steht mit unter der
AGPL. Gesetzt sind sie in Lora und Caveat (beide **SIL OFL 1.1**).

**Daten von Open Food Facts.** Mit `OPEN_FOOD_FACTS=an` fragt Styr
Open Food Facts nach unbekannten Codes und speichert Namen und Foto in der Datenbank.
Die Datenbank von Open Food Facts steht unter ODbL, die Fotos unter
CC BY-SA 3.0. Styr zeigt unter solchen Fotos „Foto: Open Food Facts“.
Das betrifft die Daten jeder Instanz, nicht den Quelltext.

## Webseiten: Styr-Waage

`website/bilder/waage/` und `website/waage-demo/` kommen aus
[sty-re/styr-waage](https://github.com/sty-re/styr-waage). Die
Renderings zeigen das Gehäuse unter **CERN-OHL-S-2.0**, gerendert mit
CC0-Texturen und HDRIs von Poly Haven. Die Anzeigen und die Web-Demo
sind die Firmware unter **AGPL-3.0-or-later**, mit LVGL (**MIT**), der
Schrift Nunito und Symbolen aus Font Awesome 5 (beide **SIL OFL 1.1**).
Die drei Rezeptfotos in der Demo und in den Entdecken-Anzeigen sind
mit einem Bildgenerator erzeugt und stehen unter **CC0**; die Angabe
steht in styr-waage unter
`firmware/oberflaeche/simulator/beispiele/LIESMICH.md`.

## Namensnennungen

- Framework7 Icons, © 2016 Vladimir Kharlampidi, MIT: Hinweis im Kopf von
  `app/src/lib/symbole.ts`.
- Pakete aus npm: Ihre LICENSE-Dateien liegen im Abbild unter
  `/app/node_modules/<paket>/`, damit sind MIT, BSD, Apache-2.0 und
  MPL-2.0 beim Weitergeben des Abbilds erfüllt.
- Fotos von Commons und Open Food Facts: wie oben.
