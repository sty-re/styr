---
titel: Rezepte lesen lassen
nav: Rezepte lesen lassen
beschreibung: Rezepte aus dem Kochbuch abfotografieren, einsprechen oder als Text einfügen. Was dabei das Haus verlässt, was es kostet und wie es ganz im eigenen Netz geht.
reihe: 7.7
---

# Rezepte lesen lassen

Styr kann ein Rezept aus dem Kochbuch oder von einem Zettel abschreiben, wenn man es fotografiert. Es kann aufschreiben, was man erzählt, und klarere Sätze vorschlagen. Dafür braucht es ein Sprachmodell: bei Anthropic oder OpenAI mit eigenem Schlüssel, oder auf einem eigenen Rechner.

Ohne Einrichtung ist das aus und nirgends zu sehen. Rezepte tippen, von einer Webseite übernehmen und als Text einfügen geht immer, auch ohne Modell.

## Benutzen

![Rezept abfotografieren: eine Kochbuchseite, darunter Noch eine Seite, Aus der Mediathek und Lesen](bild:abfotografieren)
![Das gelesene Rezept im Editor: Die Milch ist orange markiert, daneben steht Stimmt](bild:gelesen)

- **Abfotografieren:** Neues Rezept, Kamera, **Rezept abfotografieren**. Bis zu fünf Seiten, auch aus der Mediathek. Man kann schon weiterschreiben, während gelesen wird.
- **Einfügen:** Ein ganzes Rezept als Text in das Namensfeld oder in einen Schritt einfügen.
- **Sprechen:** Das Mikrofon neben der Kamera antippen, oder gedrückt halten und loslassen. Ein Satz wird der Schritt, an dem man gerade ist, mehrere werden ein Rezept. Es geht auch [beim Kochen](/rezepte-aufnehmen/).
- **Sätze glätten:** im Menü „…“. Jeder Vorschlag steht neben dem alten Satz und lässt sich einzeln übernehmen. Der Stand davor bleibt unter **Fassungen**.

Was schlecht zu lesen war, ist orange markiert, auch oben am Schritt, bis man es ändert oder auf **Stimmt** tippt. Rückgängig nimmt das ganze gelesene Rezept wieder weg.

**Bitte nachlesen, bevor man danach kocht.** Ein Modell verliest sich, vor allem bei Handschrift, Brüchen und Flecken, und es merkt das nicht immer selbst. Eine falsche Menge kann auch ohne Markierung dastehen.

## Was hinausgeht

| | Was | Wohin |
|---|---|---|
| Abfotografieren | die Fotos der Seiten | Anbieter aus `KI_ANBIETER` |
| Text einfügen | der Text | Anbieter aus `KI_ANBIETER` |
| Sätze glätten | die Sätze und die Namen der Zutaten | Anbieter aus `KI_ANBIETER` |
| Sprechen | die Aufnahme | Server aus `KI_SPRACHE_ADRESSE` |
| Beim Kochen sprechen, wenn Styr den Satz nicht selbst versteht | der Text davon | Anbieter aus `KI_ANBIETER` |

Dazu kommt die Adresse deines Servers. Name, Konto, Vorrat und Einkaufsliste gehen nicht mit. Styr schickt nur etwas, wenn jemand fotografiert, einfügt, spricht oder glättet, nie von selbst. Jede Person sieht beim ersten Mal, wohin es geht, und noch einmal, wenn du den Anbieter wechselst. Das Mikrofon hört nur zu, solange du sprichst: Lässt du los oder sperrst das Telefon, ist es aus.

Styr selbst speichert weder die Fotos der Seiten noch die Aufnahmen. Was der Anbieter damit macht und wie lange er es aufhebt, steht bei ihm: [Anthropic](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), [OpenAI](https://developers.openai.com/api/docs/guides/your-data).

In der App für Home Assistant heißen die Einstellungen anders, sie stehen unter [Optionen der App](/home-assistant/#optionen-der-app).

## Mit Anthropic oder OpenAI

```
KI_ANBIETER=claude
KI_SCHLUESSEL=sk-ant-…
```

```
KI_ANBIETER=openai
KI_SCHLUESSEL=sk-…
```

Das Mikrofon ist eine eigene Einstellung, denn Anthropic schreibt keine Aufnahmen auf. Mit OpenAI:

```
KI_SPRACHE_ADRESSE=https://api.openai.com/v1
KI_SPRACHE_SCHLUESSEL=sk-…
```

Ist OpenAI schon oben eingetragen, gilt derselbe Schlüssel. Das Mikrofon gibt der Browser nur über https frei.

### Was es kostet

Abgerechnet wird beim Anbieter, Styr verdient nichts daran. Gemessen am 2026-12-23 mit `claude-opus-5-6`, der Vorgabe bei Anthropic:

| | Dauer | Kosten (US) |
|---|---|---|
| eine Kochbuchseite | 8 Sekunden | 5 Cent |
| ein Zettel oder ein kurzes Rezept als Foto | 5 Sekunden | 4 Cent |
| ein Rezept als Text | 4 Sekunden | 2 Cent |
| drei Sätze glätten | 2 Sekunden | unter 1 Cent |

Gemessen haben wir mit eigenen Beispielbildern, nicht mit echter Handschrift. Eine lange Seite kostet mehr.

Für andere Modelle haben wir die Kochbuchseite mit denselben Tokens und den Preisen vom Dezember 2026 umgerechnet, nicht gemessen: `claude-sonnet-5-6` etwa 2,5 Cent, `gpt-6.1-terra` (Vorgabe bei OpenAI) etwa 1 Cent, `claude-haiku-5-5` weit unter 1 Cent. Sprechen kostet mit `gpt-transcribe` laut Preisliste unter 1 Cent je Minute.

Ein anderes Modell steht in `KI_MODELL`. Es muss Bilder verstehen. Je Person sind 30 Aufträge in der Stunde möglich. Ein Ausgabenlimit setzt man beim Anbieter.

## Ganz im eigenen Netz

`KI_ANBIETER=kompatibel` spricht mit jedem Server, der die Schnittstelle von OpenAI nachbaut, etwa [Ollama](https://ollama.com). Dann verlässt nichts das Haus. Neben Styr in der Compose-Datei:

```yaml
services:
  ollama:
    image: ollama/ollama
    restart: unless-stopped
    volumes:
      - ollama:/root/.ollama

volumes:
  ollama:
```

Ollama gibt Modellen von sich aus wenig Platz für lange Eingaben, ein Foto passt dann nicht hinein. Deshalb einmal ein Modell mit mehr Platz anlegen:

```sh
docker compose exec ollama sh -c 'printf "FROM qwen3-vl:8b\nPARAMETER num_ctx 24576\n" > /tmp/m && ollama create styr-lesen -f /tmp/m'
```

Und in Styr:

```
KI_ANBIETER=kompatibel
KI_ADRESSE=http://ollama:11434/v1
KI_MODELL=styr-lesen
```

Erwarten darf man davon weniger als von den großen Modellen: Kleine verlesen sich häufiger, und ohne Grafikkarte dauert eine Seite Minuten. Nach knapp fünf Minuten gibt Styr auf. Geprüft haben wir noch kein bestimmtes Modell.

Zum Sprechen genügt ein eigener Whisper-Server mit dem Weg `/v1/audio/transcriptions`:

```
KI_SPRACHE_ADRESSE=http://whisper:8000/v1
KI_SPRACHE_MODELL=whisper-1
```

Der Name des Modells hängt vom Server ab.

## Im Terminal und für Assistenten

```sh
styr rezepte aus-fotos seite1.jpg seite2.jpg
styr rezepte aus-text --text-datei rezept.txt
styr rezepte glaetten "Linsensuppe" --uebernehmen
styr sprache verstehen aufnahme.m4a
```

Beim ersten Mal fragt `styr`, ob das zu dem Anbieter gehen darf, den du eingerichtet hast, und wieder, wenn du ihn wechselst. In Skripten steht dafür `--empfaenger` mit der Kennung, die der Befehl nennt.

Neue Rezepte werden ein Entwurf, bis man sie mit `styr rezepte fertig` freigibt oder gleich `--fertig` angibt. Mehr unter [Terminal und Assistenten](/terminal-und-assistenten/).

## Wenn es nicht geht

- **Styr startet nicht:** Die letzte Zeile im Log sagt, welche Angabe fehlt. In der App für Home Assistant startet Styr trotzdem, nur ohne das Lesen, und das Protokoll der App nennt die Angabe.
- **„nimmt den Schlüssel nicht an“:** `KI_SCHLUESSEL` prüfen, bei neuen Konten auch, ob Guthaben da ist.
- **„gibt es das Modell nicht“:** Name in `KI_MODELL` prüfen, bei Ollama mit `ollama list`.
- **„hat zu lange gebraucht“:** weniger Seiten auf einmal, oder ein kleineres Modell.
- **Kein Mikrofon zu sehen:** `KI_SPRACHE_ADRESSE` fehlt.
