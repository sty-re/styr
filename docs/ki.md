# Rezepte lesen lassen

Seit 2026-12-23. Ein Modell liest Rezepte von Fotos und aus Text ab,
schreibt Gesprochenes auf und schlägt klarere Sätze vor. Alles davon ist
freiwillig, läuft mit einem eigenen Schlüssel oder ganz im eigenen Netz und
ist ohne Konfiguration aus. Dann ist nirgends etwas davon zu sehen, und
Styr kann trotzdem alles: tippen, Links übernehmen, Text einfügen.

Auf keinem Knopf steht „KI“. Die Knöpfe sagen, was sie tun.

## Einrichten

| Variable | |
|---|---|
| `KI_ANBIETER` | `aus` (Vorgabe), `claude`, `openai`, `kompatibel` |
| `KI_SCHLUESSEL` | Pflicht bei `claude` und `openai` |
| `KI_MODELL` | Vorgabe `claude-opus-5-6`, `gpt-6.1-terra`, `qwen3-vl:8b` |
| `KI_ADRESSE` | nur bei `kompatibel`, etwa `http://ollama:11434/v1` |
| `KI_SPRACHE_ADRESSE` | leer = kein Mikrofon |
| `KI_SPRACHE_MODELL` | Vorgabe `gpt-transcribe` bei OpenAI, sonst `whisper-1` |
| `KI_SPRACHE_SCHLUESSEL` | bei OpenAI gilt sonst `KI_SCHLUESSEL`, wenn `KI_ANBIETER=openai` |

Halb Eingerichtetes bricht den Start mit einem Satz ab, der sagt, was fehlt
(`lib/server/ki_konfig.ts`). Beim Start steht im Log, welches Modell wo
liest. Für Betreiber erklärt es `website/inhalt/docs/rezepte-lesen-lassen.md`.

## Aufbau

| Datei in `app/src/lib/` | Inhalt |
|---|---|
| `server/ki_konfig.ts` | Konfiguration, Name des Anbieters, „in deinem Netz“ |
| `server/ki.ts` | Leitung zum Modell in drei Fassungen, Grenzen, Fehler als Satz |
| `server/ki_rezept.ts` | Regeln und Schema fürs Abschreiben, Prüfung der Antwort |
| `server/saetze_glaetten.ts`, `saetze_glaetten.ts` | Sätze glätten: fragen, und hart prüfen |
| `server/sprache.ts` | Aufnahme zu Text |
| `server/ki_hinweis.ts` | Wem schon gesagt ist, wohin es geht |
| `server/langsam.ts` | Antwort, die Minuten dauern darf |
| `gelesen.ts`, `text_lesen.ts` | Abschrift auswerten und einsetzen, freier Text ohne Modell |
| `fraglich.ts` | Vermerke „bitte nachsehen“ |
| `vorleser.svelte.ts`, `mikrofon.svelte.ts` | Ablauf und Aufnahme im Editor |

Die Wege sind `POST /rezepte/lesen`, `/rezepte/glaetten` und
`/rezepte/sprache`, die Befehle `rezepte.aus_fotos`, `rezepte.aus_text`,
`rezepte.glaetten` und `sprache.verstehen` ([mcp-cli.md](mcp-cli.md)).

## Entscheidungen

- **Kein Paket der Anbieter.** Gebraucht wird je eine Anfrage ohne
  Streaming und ohne Werkzeuge, aber bei dreien. Das sind drei kleine
  Beschreibungen in `ki.ts`: Messages API, Responses API, Chat Completions.
- **Das Modell schreibt ab, Styr wertet aus.** Es liefert Zeilen und Sätze.
  Mengen, Einheiten, Zeiten, Hitze und Platz liest Styr daraus nach
  denselben Regeln wie beim Import einer Webseite, danach geht alles durch
  `dokument_pruefen()`.
- **Es bekommt kein Werkzeug, und nichts, was es schreibt, wird
  ausgeführt.** Steht auf einem Foto oder in einem Text eine Anweisung, wird
  daraus schlimmstenfalls ein seltsamer Satz im Entwurf. Ganz verhindern
  lässt sich das nicht, deshalb sieht es vorher ein Mensch.
- **Unsicheres ist markiert** (`Rezeptdokument.fraglich`), bis es jemand
  bestätigt oder ändert. Das steht am Rezept in der Datenbank und gilt auf
  allen Geräten. Was das Modell nicht lesen konnte, ist es selbst schuldig zu
  sagen; dazu prüft Styr: `[…]` und fehlende Portionen sind immer fraglich,
  und bei Text jede Zahl, die in der Vorlage nicht vorkommt.
- **„Fertig“ weist einmal darauf hin**, was noch offen ist. Der zweite Tipp
  gilt.
- **Eingesetzt wird in einem Zug.** Man kann weiterschreiben, solange
  gelesen wird. Das Ergebnis kommt dazu und überschreibt nichts
  (`gelesenes_einsetzen()`), ein Rückgängig nimmt es ganz zurück.
- **Text geht nie verloren.** Bricht jemand ab oder antwortet der Anbieter
  nicht, teilt Styr ihn selbst auf. Fotos bleiben im Blatt, bis das Rezept
  da ist.
- **Glätten darf nur anders klingen.** Zahlen, Zeiten, Hitze, Zutaten und
  Worte wie „nicht“, „zugedeckt“ oder „bis“ müssen dieselben sein, und kein
  neues Hauptwort darf dazukommen. Sonst fällt der Vorschlag weg. Auf den
  Schirm kommen deshalb weniger Vorschläge, als das Modell macht.
- **Beim ersten Mal ein Satz, wohin es geht**, je Person
  (`benutzer.ki_hinweise`) und getrennt für Lesen und Sprechen. Danach nie
  wieder, außer die Instanz wechselt den Server.
- **Styr behält weder die Fotos der Seiten noch die Aufnahme.** Auch das
  Foto des Gerichts auf der Seite wird nicht zum Titelbild.

## Grenzen im Betrieb

- Höchstens zwei Anfragen zugleich, vier warten. Je Person 30 Aufträge zum
  Lesen und 120 Aufnahmen in der Stunde.
- Fünf Fotos zu je 3 MB, 40 000 Zeichen Text, Aufnahmen bis 7 MB und fünf
  Minuten. Der Browser verkleinert Fotos auf 2200 Pixel. Alles zusammen muss
  in `BODY_SIZE_LIMIT` passen (in der Compose-Datei 10M).
- Zeitgrenze 150 Sekunden, bei `kompatibel` 290. Damit kein Proxy vorher
  auflegt, schickt Styr dem Browser alle zehn Sekunden ein Leerzeichen
  (`langsam.ts`). Bei den Befehlen gibt es das nicht: Dort zählt der
  HTTP-Status, und ein Proxy davor braucht eine längere Frist.
- Ins Log kommen Modell, Dauer und Tokens, nie Fotos, Text oder Schlüssel.
- Das Mikrofon gibt der Browser nur über https her.
- Bei einer Ablehnung durch die Sicherheitsprüfung von Claude fragt Styr
  kein zweites Modell (`fallbacks`), sondern sagt es.

## Prüfen

`tests/ki.test.ts` spielt alle drei Fassungen gegen einen nachgebauten
Anbieter durch (`tests/ki_anbieter.ts`): kaputte, leere, langsame, riesige
und bösartige Antworten, Abbrechen, Fehler. `tests/vorleser.test.ts` prüft
das Weiterschreiben, `tests/saetze_glaetten.test.ts` die Prüfung der Sätze,
`tests-e2e/lesen.spec.ts` den Weg im Browser.

**Zum Entwickeln** ohne Schlüssel: `node werkzeuge/ki-spielen.mjs`, die
Zeilen für die `.env` stehen in der Datei.

**Mit einem echten Modell**, das kostet ein paar Cent:

```sh
cd app
KI_ANBIETER=claude KI_SCHLUESSEL=… node werkzeuge/ki-pruefen.mjs
```

Es liest drei eigene Beispielbilder (`werkzeuge/ki-beispiele/`), einen Text
und glättet drei Sätze, zeigt Ergebnis, Dauer und Tokens und sagt, was vom
Erwarteten abweicht. `--foto`, `--text` und `--ton` nehmen eigene Dateien.

## Stand

Bis 2026-12-23 ist nur gegen den nachgebauten Anbieter geprüft. Wie gut
welches Modell liest, vor allem Handschrift, und was eine Seite wirklich
kostet, zeigt erst der Lauf mit einem echten
([offene-punkte.md](offene-punkte.md)).
