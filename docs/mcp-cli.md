# Befehle, MCP und CLI

Alles, was die Oberfläche von Styr kann, geht auch als **Befehl**: für
Assistenten über MCP, für Menschen und Skripte im Terminal mit `styr`,
für alles andere über HTTP. Es gibt nur ein Verzeichnis der Befehle, die
drei Wege lesen es.

| Weg | Adresse | Code |
|---|---|---|
| HTTP | `GET /api/v1/befehle`, `POST /api/v1/befehle/{name}` | `app/src/routes/api/v1/befehle/` |
| MCP | `POST /api/mcp` | `app/src/lib/server/mcp.ts` |
| CLI | `styr <bereich> <befehl>` | `cli/` |

## Das Verzeichnis

`app/src/lib/server/befehle/` hat je Bereich eine Datei, `index.ts`
sammelt sie ein. Ein Befehl nennt Namen (`liste.eintragen`),
Beschreibung, Eingabefelder, Geltungsbereich, ob er liest, schreibt oder
zerstört, und die Funktion dahinter:

```ts
befehl({
	name: 'liste.abhaken',
	beschreibung: 'Hakt einen Posten ab (gekauft) oder nimmt den Haken mit erledigt=false zurück.',
	geltungsbereich: 'haushalt',
	art: 'schreibend',
	idempotent: true,
	felder: { posten: kennung('Posten'), erledigt: frei(ja_nein('Standard true')) },
	deckt: ['/liste?/umschalten', 'POST /api/v1/liste/[id]/umschalten'],
	tun: async (e, z) => { … }
})
```

- **Keine Logik im Befehl.** Er ruft dieselben Module in `lib/server` wie
  Seite und `/api/v1/`. Was nur in einer Formularaktion steht, gehört
  vorher in ein Modul.
- **Aus `felder` entsteht das JSON Schema**, danach prüft der Server jede
  Eingabe, und TypeScript kennt ihren Typ (`befehle/felder.ts`).
- **Fehler, an denen man etwas ändern kann**, sind `Fachfehler`
  (`lib/server/fehler.ts`) mit einem Satz und einem HTTP-Status.
- **„ID oder Name“** (`befehle/kennung.ts`): Ein genauer Name reicht,
  solange er eindeutig ist. Sonst nennt der Fehler (409) die IDs.
- **`an`** blendet Befehle aus, deren Dienst ausgeschaltet ist
  (Scanstationen, Küchenwaagen).
- **`schmal`** ist die Fassung für den Bereich `liste`, wenn der weniger
  Felder und eine knappere Antwort bekommt. `nur_person` nimmt einen
  Befehl Systemschlüsseln weg.
- **`deckt`** nennt die Formularaktionen und schreibenden Endpunkte, die
  der Befehl abdeckt. `tests/befehle.test.ts` sammelt alle aus
  `src/routes` und schlägt fehl, wenn einer weder dort noch mit
  Begründung in der Ausnahmeliste des Tests steht. Er liest auch die
  Formularfelder jeder Aktion aus dem Quelltext und verlangt sie im
  Schema. Wer der Oberfläche etwas Neues gibt, gibt ihm also auch einen
  Befehl. Was `liste` und `haushalt` dürfen, steht dort noch einmal von
  Hand, damit ein falscher `geltungsbereich` auffällt.

## Rechte

Es gilt der Bereich des Schlüssels, jeder schließt den vorigen ein:

| Bereich | Befehle |
|---|---|
| `liste` | Einkaufsliste zeigen und eintragen, genau so weit wie `/api/liste`: Name, Menge und Laden der offenen Posten, sonst nichts |
| `haushalt` | dazu, was die Endpunkte unter `/api/v1/` können |
| `alles` | alles, was die Person hinter dem Schlüssel in der Oberfläche darf |

- `alles` handelt als diese Person. Styr kennt keine Verwaltung, jede
  Person im Haushalt darf dasselbe. Damit darf ein solcher Schlüssel auch
  einladen, andere entfernen und Links zum neuen Passwort erzeugen.
- Systemschlüssel haben keine Person und bekommen `alles` nie, auch nicht,
  wenn es in der Datenbank steht.
- Ein Schlüssel legt nur Schlüssel mit höchstens seinem Bereich an. Was
  über einen Schlüssel entsteht, endet mit ihm (`ueber_id`), auch über
  mehrere Stufen: weitere Schlüssel, offene Einladungen, Links zum neuen
  Passwort und der Schlüssel, den Pleje über `verbindungen.verbinden`
  bekommt. Wird die Person entfernt, enden alle.
- Kein Befehl gibt Passwörter, Hashes oder Sitzungen aus. Ein neuer
  Schlüssel, eine Einladung oder ein Koppelcode steht genau einmal in der
  Antwort, wie in der Oberfläche.
- Eine Browser-Sitzung genügt für Befehle nicht, es braucht einen
  Schlüssel. Damit kann keine fremde Webseite welche auslösen.
- Höchstens 300 Befehle je Minute und Schlüssel, danach 429.

## HTTP

Der Schlüssel steht hier in einer Datei `kopf.txt` mit der Zeile
`Authorization: Bearer …`, die nur das eigene Konto lesen darf. Als
Argument sähe ihn jeder andere Prozess auf dem Rechner.

```sh
curl https://styr.example.org/api/v1/befehle -H @kopf.txt

curl -X POST https://styr.example.org/api/v1/befehle/liste.eintragen \
  -H @kopf.txt -H 'Content-Type: application/json' \
  -d '{"eingabe": "2 l Milch"}'
```

Die Antwort ist `{ "befehl": "…", "ergebnis": { … } }`, ein Fehler
`{ "fehler": "…" }`. Bilder gehen in beide Richtungen als base64:
`{ "bild": { "typ": "image/jpeg", "groesse": 240758, "base64": "…" } }`.
Angenommen werden JPEG, PNG, WebP und GIF bis 3 MB, erkannt an den ersten
Bytes. `BODY_SIZE_LIMIT` muss dafür groß genug sein (in der Compose-Datei
10M).

## MCP

Streamable HTTP unter `/api/mcp`, zustandslos, mit dem Schlüssel im Kopf
`Authorization`. Jeder Befehl ist ein Werkzeug mit `_` statt `.`
(`liste_eintragen`), weil etliche Clients keinen Punkt zulassen.

- **Eingrenzen:** `/api/mcp?bereiche=liste,rezepte` zeigt nur diese
  Bereiche. Alle Werkzeuge zusammen sind gut 60 kB Beschreibung, die ein
  Modell mitliest.
- **Fassungen:** 2026-07-28 ohne Handschlag, dazu 2025-11-25 und
  2025-06-18 mit `initialize` für ältere Clients. Sitzungen, Ereignisse
  vom Server und Ressourcen gibt es nicht.
- **Kein SDK.** Gebraucht werden vier Methoden, die Pakete brächten zod
  und OpenTelemetry mit.
- **Herkunft:** Schickt ein Browser `Origin` mit, muss es die eigene
  Adresse sein, sonst 403, noch bevor es um den Schlüssel geht.

Am einfachsten über die CLI, nach `styr anmelden`. So steht der Schlüssel
in keiner Konfiguration eines Assistenten:

```sh
claude mcp add styr -- styr mcp
```

Für Programme mit einer Konfigurationsdatei:

```json
{ "mcpServers": { "styr": { "command": "styr", "args": ["mcp", "--bereiche", "liste,vorrat"] } } }
```

`styr mcp` reicht jede Nachricht an `/api/mcp` weiter. An Dateien auf dem
eigenen Rechner kommt ein Assistent damit nicht. Wer ihm Fotos geben will,
gibt einen Ordner frei:

```sh
claude mcp add styr -- styr mcp --dateien ~/Bilder/Rezepte
```

Bilder und Firmware dürfen dann eine Adresse `file:///…` in diesem Ordner
sein (`cli/lib/dateien.mjs`). Verweise, die hinausführen, zählen nicht.
Bevor die CLI etwas liest, prüft sie Werkzeug, Feld und Größe, danach, ob
es wirklich ein Bild oder eine Firmware ist.

## CLI

Node ab 22, keine Abhängigkeiten. Auf npm gibt es sie noch nicht:

```sh
git clone https://github.com/sty-re/styr
npm install -g ./styr/cli
styr anmelden https://styr.example.org
```

```sh
styr liste                                    # zeigt die Liste
styr liste eintragen 2 l Milch von ALDI
styr liste abhaken Milch
styr vorrat buchen -1 --vorrat Milch
styr rezepte bearbeiten Dal --anleitung-datei dal.txt
styr rezepte bild-setzen Dal foto.jpg
styr rezepte bild-zeigen Dal --ausgabe dal.jpg
styr liste entfernen Milch --json > weg.json && styr liste wiederherstellen --zeilen-datei weg.json
styr hilfe vorrat buchen
```

- Bereiche, Befehle und Hilfe kommen vom Server. Ein neuer Befehl braucht
  keine neue CLI.
- Pflichtangaben gehen ohne Namen in ihrer Reihenfolge, alles andere als
  `--feld wert`. `--feld-datei <pfad>` liest aus einer Datei, `-` aus der
  Standardeingabe, `--eingabe-json <pfad>` die ganze Eingabe. `--feld=`
  leert einen Wert, `--kein-feld` schaltet aus.
- `--json` gibt die Antwort als JSON aus. Vor dem Löschen fragt `styr`
  nach, wenn jemand davorsitzt; `--ja` lässt die Frage weg.
- Passwörter und Schlüssel nimmt sie nie als Argument. Im Terminal fragt
  sie verdeckt danach, Skripte geben sie über die Standardeingabe:

  ```sh
  styr profil passwort-aendern
  styr verbindungen verbinden https://pleje.example.org --schluessel-datei - < schluessel.txt
  ```
- Was vom Server kommt, steht ohne Steuerzeichen im Terminal, mit `--json`
  als `\u…`.

| Exit-Code | Bedeutung |
|---|---|
| 0 | geklappt |
| 1 | Styr hat es abgelehnt |
| 2 | falsch aufgerufen |
| 3 | nicht angemeldet oder nicht erlaubt |
| 4 | gibt es nicht |
| 5 | keine Verbindung oder Fehler im Server |

### Anmelden

`styr anmelden <adresse>` zeigt einen Code und öffnet `/verbinden` im
Browser. Wer dort angemeldet ist, vergleicht den Code, wählt den Zugriff
und bestätigt, dann holt sich die CLI einen eigenen Schlüssel ab
(`lib/server/cli_anmeldung.ts`, Ablauf wie RFC 8628).

- Der Code gilt zehn Minuten und einmal, die offene Anfrage liegt nur im
  Speicher. Der Schlüssel entsteht erst beim Abholen.
- Zehn Anfragen je Adresse und zehn falsche Codes je Person in zehn
  Minuten, danach ist Pause, auch für einen richtigen Code.
- Ohne Angabe heißt die Adresse https. `http://` gilt nur ausgeschrieben,
  und `styr` warnt, wenn der Schlüssel dabei offen durchs Netz geht.
- `--bereich liste|haushalt|alles` schlägt einen Zugriff vor, `--name`
  einen Namen, `--ohne-browser` öffnet nichts.
- `styr anmelden <adresse> --schluessel-stdin` nimmt einen vorhandenen
  Schlüssel von der Standardeingabe.
- Der Schlüssel liegt in `~/.config/styr/zugang.json` (Rechte 0600), unter
  Windows in `%APPDATA%\styr\zugang.json` mit Zugriff nur für das eigene
  Konto. Für Skripte gehen `STYR_ADRESSE` und `STYR_SCHLUESSEL` vor.
- `styr abmelden` widerruft ihn und löscht die Datei. Erneutes Anmelden
  ersetzt den alten.

## Prüfen

- `npm test` in `app/`: `befehle.test.ts` (Vollständigkeit, jeder Bereich
  gegen jeden Befehl, Herkunft), `cli_anmeldung.test.ts`, `mcp.test.ts`.
- `npm test` in `cli/`: Argumente, Ausgabe, Adressen, und das ganze
  Programm gegen einen nachgestellten Server: wohin der Schlüssel geht und
  welche Dateien `styr mcp` hergibt.
- Ein echter Durchlauf braucht den Dev-Server und `styr anmelden`. Für MCP
  sind die offiziellen Clients `@modelcontextprotocol/client` (neue
  Fassung) und `@modelcontextprotocol/sdk` (Handschlag) der Maßstab, je
  über HTTP und über `styr mcp`.
