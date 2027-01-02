# Oberflächentests

Seit dem 2026-12-15 bedient Playwright Styr im echten Browser, so wie
man es im Alltag tut. Die Logik prüft weiterhin Vitest in `app/tests/`
(`npm test`). Hier geht es um das, was man sieht und antippt.

## Ausführen

Im Ordner `app/`:

```sh
npm run test:e2e              # alle drei Geräte, unter Linux und macOS etwa 8 Minuten
npx playwright test liste     # nur eine Datei
npx playwright test --project=iphone
npm run test:e2e:bericht      # HTML-Bericht mit Bildern und Spuren
```

Einmalig nach `npm install`: `npx playwright install --only-shell chromium webkit`
(ohne `--only-shell` kommt zusätzlich das volle Chromium, das die Tests nicht
brauchen). Die Browser liegen in `~/Library/Caches/ms-playwright`; wer den
Ordner beim Aufräumen löscht, muss sie neu laden – sonst scheitert jeder
Test nach 0 ms mit „Executable doesn’t exist“.

Playwright startet den Server selbst (`werkzeuge/e2e-server.sh`): PGlite
im Speicher auf Port 54339, Migrationen, die Testdaten aus
`werkzeuge/testdaten.ts` **ohne Fotos** (`TESTDATEN_FOTOS=aus`, kein Netz
nötig) und einen eigenen Dev-Server auf **Port 5177**, angemeldet als
`ben`. `npm run dev` auf 5176 und dessen Daten in `.lokal/` bleiben
unberührt, beides kann gleichzeitig laufen. Läuft auf 5177 schon etwas,
bricht der Lauf ab, statt fremde Daten zu benutzen. Andere Ports setzen
`E2E_PORT`, `E2E_DB_PORT` und `E2E_KI_PORT` (der nachgebaute Anbieter fürs
Lesen, `werkzeuge/ki-spielen.mjs`), so laufen auch zwei Geräte zugleich (dann
mit eigenem `--output`).

**In der CI** laufen sie im Abbild `mcr.microsoft.com/playwright`, das
Browser und Systempakete mitbringt. Wer `@playwright/test` hebt, hebt in
`.github/workflows/pruefen.yml` das Abbild und `PLAYWRIGHT` mit, sonst
bricht der Lauf gleich am Anfang ab.

## Geräte

| Projekt | Engine | Breite | Warum |
|---|---|---|---|
| `iphone` | WebKit | 393 px | Tab-Kapsel unten, Blätter, Tippflächen |
| `ipad` | WebKit | 834 px | schmale feste Seitenleiste (768–1099 px) |
| `mac` | Chromium | 1280 px | offene Seitenleiste, Rezeptspalte, Tastatur, zweite Engine |

## Dateien in `app/tests-e2e/`

| Datei | Prüft |
|---|---|
| `hilfen.ts` | Gemeinsames: Fehlerwache (jeder Konsolenfehler lässt den Test scheitern), `oeffnen()`/`bereit()`, Tab-Suche |
| `navigation.spec.ts` | fünf Bereiche, Reihenfolge, Markierung, Zahlen, Profil als Blatt (iPhone) oder Seite, Zurück, 404, Lage von Kapsel und Seitenleiste, Einklappen am Mac |
| `liste.spec.ts` | Eintragen, Vorschläge mit Pfeiltasten, Abhaken mit Halten, Doppeltipp, Löschen mit Rückgängig, „Bald wieder dran“, Ladenwahl |
| `vorrat.spec.ts` | „Braucht Nachschub“, Orte zuklappen, Suche, Mehr/Weniger mit Neuladen, Untergrenze 0, Ändern-Blatt, auf die Liste, Abbrechen während des Sicherns (auch nach der Kamera), Ansagen an der Scanstation |
| `essen.spec.ts` | sieben Tage ab heute, Wochenwechsel, Planen mit Gedächtnis, Eintragen und Herausnehmen, „Noch besorgen“ |
| `rezepte.spec.ts` | „Alles da“/„Fast alles da“, Rezeptspalte am Mac, Zutatenstatus, Marken im Schritt, Kochmodus, Timer |
| `kochen.spec.ts` | Kochmodus: Doppeltipp auf „Weiter“, Timer nach „Fertig“, andere Portionen, Zurück-Geste, Pfeiltasten im Feld, Wechsel in ein anderes Rezept, ein zweites Gerät |
| `editor.spec.ts` | Rezepteditor: neues Rezept mit drei Schritten, Foto, Zeit und Umsortieren bis „Fertig“ und Neuladen, leerer Entwurf, Zeitplan, Fassung zurückholen |
| `verbund.spec.ts` | Pleje mit simuliertem Gegenüber verbinden, Rückweg und Schlüssel reparieren, trennen, Haushaltsschlüssel für Home Assistant anlegen und widerrufen, Kopieren ohne Zwischenablage, Ingress-Link vor dem Absenden abweisen |
| `einstellungen.spec.ts` | Akzentfarbe über Seiten und Neuladen, Schalter, Unterseiten, Zugriff eines Schlüssels einschränken |
| `hig.spec.ts` | axe (WCAG 2.2 AA und Best Practices) hell und dunkel, Tippflächen ≥ 28 pt, keine Überbreite, Grundschrift 17 px und Dynamic Type, große Schrift (28 px), Titel und Überschriften, Viewport, Tastaturfokus am Mac |
| `aufraeumen.ts` | Kein Test: beendet unter Windows den Testserver nach dem Lauf |

## Regeln für neue Tests

- **Rollen und Namen statt CSS-Klassen**: `getByRole('button', { name: 'Milch abhaken' })`.
  Was ein Test so nicht findet, findet VoiceOver meist auch nicht.
- **Ein Worker, eine Datenbank.** Wer etwas anlegt oder ändert, stellt
  den Ausgangszustand am Ende wieder her. Neue Namen mit `testname()`.
  Scheitert ein Test mittendrin, können Folgetests mit falschen Zahlen
  scheitern – dann den ersten Fehler ansehen.
- **Nach `goto` immer `bereit()`**, das macht `oeffnen()`. Beim ersten
  Aufruf einer Seite setzt SvelteKit sein Startzeichen, bevor alles
  hydriert ist; ein Fokus geht dann an Svelte vorbei.
- **Leertaste statt Enter** für fokussierte Knöpfe: WebKit in Playwright
  löst einen Knopf mit Enter nicht aus.
- **Neu laden mit `neu_laden()`**, nicht mit `page.reload()`: Es wartet,
  bis keine Anfrage mehr offen ist. Wird erst verzögert gespeichert
  (Abhaken nach dem Halten), vorher mit `waitForResponse` auf die Aktion
  warten.
- **Zwei Knöpfe an derselben Stelle** nacheinander: dazwischen `absetzen()`.
  Binnen einer halben Sekunde zählt es als Doppeltipp auf den ersten
  (`lib/doppelklick.ts`), so schnell ist keine Hand.
- **Blätter fahren hinaus**, so lange nimmt die Seite dahinter nichts an.
  Nach „Fertig“ erst `toBeHidden()` abwarten, dann tippen.
- Nach einer Formularaktion nicht sofort mit `page.goto` weg: Das bricht
  das Nachladen ab, SvelteKit meldet im Dev-Server `preload_data_failed`
  oder `hmr_reload_after_error`, und WebKit bricht das `goto` ab
  („interrupted by another navigation“). `oeffnen()` wartet deshalb
  vorher, bis die offene Seite nichts mehr lädt.
- **Bekannte Befunde** stehen in `hig.spec.ts` unter `BEKANNT` mit Grund
  und Issue-Nummer (seit dem 2026-12-15 leer, alle aus
  dem ersten Lauf sind behoben). Sie erscheinen im Bericht als
  Hinweis. Wer einen behebt, nimmt ihn heraus, sonst scheitert
  „bekannte Befunde sind noch aktuell“.
- **Zeilen der Einkaufsliste** über `listenzeile('Butter')` aus
  `hilfen.ts` suchen, nicht über „Butter abhaken“: Der Name beginnt mit
  dem sichtbaren Text, Menge und Laden stehen dazwischen.

## Was die Tests nicht können

- **Dynamic Type am iPhone**: Playwright kann die Textgröße von iOS nicht
  einstellen, und sein WebKit ist die Desktop-Fassung, die den
  iOS-Block in `app.css` (`@supports (-webkit-touch-callout: none)`)
  nicht anwendet. `hig.spec.ts` prüft deshalb dreierlei: ohne iOS-Block
  17 px, mit erzwungenem iOS-Block gewinnt `-apple-system-body` gegen die
  17 px und alles wächst mit, und das Layout hält 28 px Grundschrift.
  Der Block wird dafür im Quelltext des `<style>` freigeschaltet, nicht
  über CSSOM: WebKit gibt `font: -apple-system-body` als Einzelangaben
  aus, die es selbst nicht wieder einliest.
  Nur WebKit am Mac kennt `-apple-system-body`. Unter Linux (CI) und
  Windows steht im freigeschalteten Block stattdessen `13px sans-serif`;
  geprüft wird dann, dass die Angabe aus dem iOS-Block gegen die 17 px
  gewinnt.
- **Wischen**: WebKit in Playwright kennt keine Touch-Gesten. Getestet
  wird der Weg ohne Geste (Fokus schiebt die Zeile auf), den
  `Wischzeile.svelte` ohnehin bieten muss.
- Kamera, Scanstation, Web Push, Offline-Weg und Mitkochen auf zwei
  Geräten sind nicht abgedeckt.
- Es läuft der Dev-Server, nicht der gebaute. Unterschiede im Build
  (Service Worker, Kompression) sieht nur eine laufende Instanz.

## Eigenheiten der Testumgebung

Stand 2026-12-18, Playwright 1.66. Alles hier betrifft Playwrights
Browser, nicht Safari, und ist im Testaufbau abgefangen statt
übersprungen.

- **WebKit unter Linux meldet `navigator.onLine === false`**, auch mit
  `setOffline(false)`. Styr hielte dann jeden Seitenwechsel an und
  zeigte „Keine Verbindung“ (`beforeNavigate` im Layout). `hilfen.ts`
  setzt den Wert dort für jede Seite auf `true`.
- **WebKit unter Windows stürzt bei View Transitions ab** („Target
  crashed“) oder bleibt darin hängen. `playwright.config.ts` stellt
  iPhone und iPad unter Windows deshalb auf „Bewegung reduzieren“; Styr
  lässt den Übergang dann weg (`lib/uebergang.ts`). Unter Linux und
  macOS läuft er mit.
- **Server beenden unter Windows**: Das `exec` in `e2e-server.sh`
  reißt in Git-Bash die Elternkette ab, Playwrights `taskkill /T`
  erreicht Vite und PGlite nicht, und der Lauf hing nach dem letzten
  Test. `tests-e2e/aufraeumen.ts` beendet unter Windows, was auf 5177
  und 54339 lauscht. Unter Linux und macOS beendet Playwright die ganze
  Prozessgruppe.
- **Vite beobachtet `tests-e2e/` nicht** (`vite.config.ts`): Playwright
  schreibt dort während des Laufs Spuren mit HTML-Dateien, und Vite lud
  daraufhin die offene Seite neu. Ein Test brach dann mitten im
  Seitenwechsel ab („interrupted by another navigation“, „Frame load
  interrupted“).
- **„Bewegung reduzieren“ lässt in `app.css` jede Eigenschaft über
  0,01 ms laufen.** Wer danach eine berechnete Größe misst, wartet mit
  `expect.poll`, statt sofort zu lesen.
- Unter Windows dauert ein ganzer Lauf rund 10 Minuten.
