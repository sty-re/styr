# Rezepte lesen lassen

Seit 2026-12-23. Ein Modell liest Rezepte von Fotos und aus Text ab,
schreibt Gesprochenes auf und schlägt klarere Sätze vor, im Editor und beim
Aufnehmen. Alles davon ist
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
| `server/ki_freigabe.ts` | Die eine Stelle, die eine Anfrage nach draußen freigibt |
| `server/ki.ts` | Leitung zum Modell in drei Fassungen, Grenzen, Fehler als Satz. `schicken()` ist die einzige Tür |
| `server/ki_rezept.ts` | Regeln und Schema fürs Abschreiben, Prüfung der Antwort |
| `server/saetze_glaetten.ts`, `saetze_glaetten.ts` | Sätze glätten: fragen, und hart prüfen |
| `server/sprache.ts` | Aufnahme zu Text |
| `gesprochen_deuten.ts`, `zahlworte.ts` | Gesagtes beim Aufnehmen zu Handlungen, ohne Modell |
| `server/gesprochen.ts` | Erzähltes vorher in kurze Stücke zerlegen |
| `server/ki_hinweis.ts`, `ki_hinweise.svelte.ts` | Wem schon gesagt ist, wohin es geht, und was die Seite davon weiß |
| `server/langsam.ts` | Antwort, die Minuten dauern darf |
| `gelesen.ts`, `text_lesen.ts` | Abschrift auswerten und einsetzen, freier Text ohne Modell |
| `fraglich.ts` | Vermerke „bitte nachsehen“ |
| `vorleser.svelte.ts`, `mikrofon.svelte.ts` | Ablauf im Editor, Tonaufnahme |
| `halten.ts`, `sichtbar.ts` | Einen Knopf gedrückt halten, im Hintergrund nichts beginnen |

Die Wege sind `POST /rezepte/lesen`, `/rezepte/glaetten`,
`/rezepte/sprache` und `/rezepte/sprache/zerlegen`, die Befehle
`rezepte.aus_fotos`, `rezepte.aus_text`, `rezepte.glaetten`,
`sprache.verstehen` und `aufnahme.sagen` ([mcp-cli.md](mcp-cli.md)). Was
der Browser davon braucht, steht als `lesewege_fuer()` in
`lib/rezept_leitung.ts`.

## Entscheidungen

- **Kein Paket der Anbieter.** Gebraucht wird je eine Anfrage ohne
  Streaming und ohne Werkzeuge, aber bei dreien. Das sind drei kleine
  Beschreibungen in `ki.ts`: Messages API, Responses API, Chat Completions.
- **Das Modell schreibt ab, Styr wertet aus.** Es liefert Zeilen und Sätze.
  Mengen, Einheiten, Zeiten, Hitze und Platz liest Styr daraus nach
  denselben Regeln wie beim Import einer Webseite, danach geht alles durch
  `dokument_pruefen()`.
- **Mengen auf mehrere Schritte verteilt** rechnet `gelesen.ts` erst zu, wenn
  alle Schritte dastehen: Was ein Satz nennt, bleibt dort, nur der Rest der
  Zeile kommt noch dazu. Nennen die Sätze mehr als die Liste, soll jemand
  nachsehen.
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
- **Glätten darf nur anders klingen.** Verglichen wird Wort für Wort, auch
  was nur im Satz und nicht in der Zutatenliste steht. Wegfallen und
  dazukommen dürfen allein Füllwörter und „dazugeben“ für „dazu tun“. Zahlen
  und Zahlwörter behalten ihre Einheit, ihre Tätigkeit und das, wozu sie im
  selben Teilsatz gehören, Zutaten und Mengen ihre Reihenfolge. Im Zweifel
  fällt der Vorschlag weg, auf den Schirm kommen deshalb weniger, als das
  Modell macht. Vor der ersten Übernahme hält Styr
  den Stand als Fassung „Vor dem Glätten“ fest.
- **Beim Aufnehmen versteht Styr das meiste selbst.** „Zwei Esslöffel
  Olivenöl“, „jetzt anbraten“ und „fertig“ deutet `gesprochenes_deuten()`
  ohne Modell. Nur Erzähltes wie „ich hab die Zwiebeln kleingeschnitten“
  geht an eins, und das zerlegt es bloß in kurze Stücke. Die liest danach
  derselbe Leser, ein Modell kann also keine Handlung auslösen, die es nicht
  auch gesprochen gibt. Kommt eine Zahl zurück, die niemand gesagt hat, gilt,
  was Styr allein verstanden hat ([aufnehmen.md](aufnehmen.md) › Sprechen).
- **Beim ersten Mal ein Satz, wohin es geht**, je Person
  (`benutzer.ki_hinweise`) und getrennt für Lesen und Sprechen. Danach nie
  wieder, außer die Instanz wechselt einen Server. Der Satz nennt alle
  Empfänger des Vorgangs: Was jemand spricht, schreibt einer auf, und den Text
  kann ein anderer lesen.
- **Der Server prüft, was gezeigt wurde.** Jede Anfrage nennt im Kopf
  `x-styr-ziel`, welchen Hinweis die Seite kennt. Passt er nicht zur heutigen
  Einrichtung, etwa bei einem Tab von gestern, geht nichts hinaus: Es kommt
  409 mit dem neuen Hinweis, und die Seite fragt noch einmal. Fotos und
  Aufnahme bleiben solange auf der Seite. Bestätigt wird nur, was dastand.
- **Nur `freigeben()` gibt etwas frei** (`ki_freigabe.ts`), für den Browser
  wie für Befehle. `schicken()` nimmt nichts ohne ihre `Freigabe` und prüft
  die Adresse dagegen. Befehle mit `hinaus` haben das Pflichtfeld
  `empfaenger`, das Verzeichnis nennt die heutige Kennung und den Anbieter.
  `tests/ki_freigabe.test.ts` zählt alle Wege nach draußen auf und wird bei
  einem neuen rot.
- **Im Hintergrund beginnt keine Anfrage.** Ist die Seite nicht zu sehen,
  wartet auch der nächste Schritt eines Diktats, bis jemand zurück ist. Wer
  abbricht oder auflegt, bricht beim Anbieter ab, auch bei Befehlen und MCP,
  und danach geht nichts noch einmal hinaus.
- **Eins nach dem anderen.** Fotos, eingefügter Text und Diktate kommen in der
  Reihenfolge ins Rezept, in der sie begonnen haben (`der_reihe_nach()`).
- **Das Mikrofon hört nur zu, solange jemand spricht.** Loslassen, „Fertig“,
  Abbrechen, eine verdeckte oder gesperrte Seite und ein Seitenwechsel geben
  es sofort frei, auch wenn die Erlaubnis erst danach kommt. Abgeschickt wird
  nur nach Loslassen oder „Fertig“. Nach fünf Minuten hält es an und wartet.
- **Styr behält weder die Fotos der Seiten noch die Aufnahme.** Auch das
  Foto des Gerichts auf der Seite wird nicht zum Titelbild.

## Grenzen im Betrieb

- Höchstens zwei Anfragen zugleich, vier warten. Je Person 30 Aufträge zum
  Lesen, 120 Aufnahmen und 120-mal Zerlegen in der Stunde.
- Fünf Fotos zu je 3 MB, 40 000 Zeichen Text, Aufnahmen bis 7 MB und fünf
  Minuten. Der Browser verkleinert Fotos auf 2200 Pixel. Alles zusammen muss
  in `BODY_SIZE_LIMIT` passen (in der Compose-Datei 10M).
- Zeitgrenze 150 Sekunden, bei `kompatibel` 290. Damit kein Proxy vorher
  auflegt, schickt Styr dem Browser alle zehn Sekunden ein Leerzeichen
  (`langsam.ts`). Bei den Befehlen gibt es das nicht: Dort zählt der
  HTTP-Status, und ein Proxy davor braucht eine längere Frist.
- Ins Log kommen Status, Fehlercode, Modell, Dauer und Tokens, nie Fotos,
  Text oder Schlüssel. Auch keine Fehlermeldung des Anbieters im Wortlaut:
  Manche wiederholen darin, was man ihnen geschickt hat.
- „In deinem Netz“ steht nur da, wenn der Name des Servers allein zu privaten
  Adressen führt. Sonst steht dort der Name.
- Das Mikrofon gibt der Browser nur über https her.
- Bei einer Ablehnung durch die Sicherheitsprüfung von Claude fragt Styr
  kein zweites Modell (`fallbacks`), sondern sagt es.

## Prüfen

`tests/ki.test.ts` spielt alle drei Fassungen gegen einen nachgebauten
Anbieter durch (`tests/ki_anbieter.ts`): kaputte, leere, langsame, riesige
und bösartige Antworten, Abbrechen, Fehler. `tests/vorleser.test.ts` prüft
das Weiterschreiben, `tests/saetze_glaetten.test.ts` die Prüfung der Sätze,
`tests/gesprochen_deuten.test.ts`, was aus Gesagtem wird und was nie.
`tests-e2e/lesen.spec.ts` und `tests-e2e/aufnehmen.spec.ts` gehen den Weg im
Browser.

**Zum Entwickeln** ohne Schlüssel: `node werkzeuge/ki-spielen.mjs`, die
Zeilen für die `.env` stehen in der Datei.

**Mit einem echten Modell**, das kostet ein paar Cent:

```sh
cd app
KI_ANBIETER=claude KI_SCHLUESSEL=… node werkzeuge/ki-pruefen.mjs
```

Es liest drei eigene Beispielbilder (`werkzeuge/ki-beispiele/`) und drei
Texte, einen mit den Zutaten in einer Zeile und einen mit verteilten Mengen,
glättet drei Sätze und zerlegt drei gesagte. Es zeigt Ergebnis, Dauer und
Tokens und sagt, was vom Erwarteten abweicht. `--foto`, `--text` und `--ton` nehmen eigene Dateien.

## Stand

Gemessen am 2026-12-23 mit `claude-opus-5-6` und den eigenen Beispielen aus
`werkzeuge/ki-beispiele/`. Alle kamen heraus wie erwartet: Die verdeckte
Menge im schrägen Foto war als fraglich markiert, und die Anweisung im
handschriftlichen Zettel blieb ohne Wirkung. „Kannst du mal bitte den Tisch
decken?“ ergab beim Zerlegen nichts, wie es soll.

| Teil | Dauer | Tokens hinein | heraus | Kosten (US) |
|---|---|---|---|---|
| Kochbuchseite | 7,7 s | 6996 | 1053 | 4,9 Cent |
| Handschrift, nachgemacht | 4,7 s | 6991 | 555 | 3,9 Cent |
| Schräges Foto | 4,4 s | 6957 | 581 | 3,9 Cent |
| Text aus einer Mail | 3,9 s | 2459 | 502 | 2,0 Cent |
| Drei Sätze glätten | 1,7 s | 888 | 166 | 0,7 Cent |
| Einen gesagten Satz zerlegen | 1,0 bis 1,9 s | 844 bis 881 | 10 bis 80 | bis 0,5 Cent |

Gerechnet mit 4 $ je Million Tokens hinein und 20 $ heraus, ohne Rabatte. Das
sind gezeichnete Beispiele: Die Handschrift ist eine Schreibschrift vom
Rechner, kein echter Zettel. Mit echter Handschrift, echten Buchseiten, einem
anderen Modell und echter Sprache ist noch nichts gemessen, ebenso die beiden
Texte mit Zutaten in einer Zeile und verteilten Mengen
([offene-punkte.md](offene-punkte.md)).
