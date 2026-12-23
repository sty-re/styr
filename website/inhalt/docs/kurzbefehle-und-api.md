---
titel: Kurzbefehle und API
beschreibung: Mit Siri, Kurzbefehlen oder eigenen Skripten auf die Einkaufsliste schreiben und sie vorlesen lassen. Schlüssel, Endpunkte und Beispiele.
reihe: 10
---

# Kurzbefehle und API

Unter `/api/liste` liest und schreibt Styr die Einkaufsliste für Kurzbefehle, Sprachassistenten und Skripte. Ein Kurzbefehl hat keine Anmeldung, er meldet sich mit einem eigenen Schlüssel.

## Schlüssel anlegen

Unter Einstellungen › **Kurzbefehle** › **Neuer Schlüssel …** einen Namen vergeben, etwa „Kurzbefehl iPhone“. Styr zeigt den Schlüssel genau einmal. Er beginnt mit `styr_` und gehört gleich in den Kurzbefehl, denn Styr speichert nur einen Hash davon.

- Jeder Schlüssel gehört einer Person. Was darüber eingetragen wird, steht unter ihrem Namen.
- Ein Schlüssel öffnet nur `/api/` und `/metrics`, keine andere Seite von Styr.
- Mit **Bereich** legst du fest, was er darf. Für einen Kurzbefehl reicht **Nur Einkaufsliste**. Für das Terminal und Assistenten gibt es [eine eigene Seite](/terminal-und-assistenten/).
- Bis zu zehn Schlüssel je Person. **Widerrufen** sperrt einen sofort.

Der Schlüssel geht in den Kopf jeder Anfrage:

```text
Authorization: Bearer styr_…
```

## Eintragen

`POST /api/liste` mit JSON. Das Feld heißt `eingabe` (oder `text`). Aufzählungen trennt Styr an Komma, Semikolon, Zeilenumbruch, „und“, „sowie“ und „plus“. Ein Dezimalkomma bleibt stehen. Was schon offen auf der Liste steht, kommt nicht doppelt dazu.

```sh
curl -X POST https://styr.example.org/api/liste \
  -H 'Authorization: Bearer styr_…' \
  -H 'Content-Type: application/json' \
  -d '{"eingabe": "Milch, Butter und 1,5 kg Mehl"}'
```

```json
{
  "eingetragen": ["Butter", "Mehl"],
  "schon_drauf": ["Milch"],
  "text": "Butter und Mehl stehen jetzt auf der Einkaufsliste. Milch stand schon drauf."
}
```

Formulardaten statt JSON weist Styr ab. Eine Eingabe darf höchstens 500 Zeichen haben.

## Vorlesen

`GET /api/liste` gibt die offenen Posten in der Reihenfolge des Ladens zurück:

```sh
curl https://styr.example.org/api/liste -H 'Authorization: Bearer styr_…'
```

```json
{
  "laden": null,
  "offen": [
    { "name": "Milch", "menge": "2 l", "laden": null },
    { "name": "Eier", "menge": null, "laden": null }
  ],
  "anderswo": 0,
  "text": "Auf der Einkaufsliste stehen: Milch und Eier."
}
```

Mit `?laden=<schlüssel>` kommt nur, was es in diesem Laden gibt. `anderswo` zählt dann, was nur in einem anderen Laden zu haben ist.

Jede Antwort hat ein Feld `text`, das ein Kurzbefehl oder Assistent direkt vorlesen kann. Fehler kommen als JSON mit dem Feld `fehler`: 400 bei einer leeren oder zu langen Eingabe, 401 ohne oder mit ungültigem Schlüssel.

## Siri-Kurzbefehl „Auf die Liste“

In der App **Kurzbefehle** einen neuen Kurzbefehl anlegen. Sein Name ist zugleich der Satz für Siri.

1. Aktion **Nach Eingabe fragen**, Frage „Was fehlt?“.
2. Aktion **Inhalte von URL abrufen** mit `https://<styr>/api/liste`. Aufklappen: Methode **POST**, Header `Authorization` mit dem Wert `Bearer styr_…`, Anfragetext **JSON** mit dem Feld `eingabe` und dem Wert **Eingabe** aus Schritt 1.
3. Aktion **Wörterbuchwert abrufen**, Schlüssel `text`.
4. Aktion **Text sprechen** mit dem Wörterbuchwert.

Danach: „Hey Siri, auf die Liste“, dann „Milch, Butter und zwei Liter Sahne“. Für „Was steht auf der Liste?“ dieselbe Adresse mit Methode **GET** und ohne Anfragetext, dann wieder **Wörterbuchwert abrufen** und **Text sprechen**.

Die Adresse zum Kopieren steht in Styr unter Einstellungen › **Kurzbefehle**. Ist Styr nur in einem privaten Netz erreichbar, etwa über Tailscale, muss das iPhone dort angemeldet sein.

## Zahlen für Prometheus

Unter `/metrics` holt sich Prometheus Zahlen über Styr ab, etwa wie lang die Liste ist und was im Vorrat bald abläuft. Namen von Lebensmitteln oder Personen stehen nicht darin. Es genügt ein Schlüssel **Nur Einkaufsliste**:

```yaml
scrape_configs:
  - job_name: styr
    scheme: https
    authorization:
      credentials: styr_…
    static_configs:
      - targets: ['styr.example.org']
```

Wer VictoriaMetrics benutzt, kann Styr die Zahlen auch selbst schicken lassen, mit `METRIK_URL` ([Umgebungsvariablen](/umgebungsvariablen/)). Einer der beiden Wege genügt, mit beiden steht alles doppelt da.
