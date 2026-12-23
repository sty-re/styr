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
zerstört, die Funktion dahinter und was ein Mensch davon sieht:

```ts
befehl({
	name: 'liste.abhaken',
	beschreibung: 'Hakt einen Posten ab (gekauft) oder nimmt den Haken mit erledigt=false zurück.',
	geltungsbereich: 'haushalt',
	art: 'schreibend',
	idempotent: true,
	felder: { posten: kennung('Posten'), erledigt: frei(ja_nein('Standard true')) },
	deckt: ['/liste?/umschalten', 'POST /api/v1/liste/[id]/umschalten'],
	tun: async (e, z) => { … },
	anzeige: (r) => `${r.posten.name} ist abgehakt.`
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
- **`anzeige`** sagt, was im Terminal steht: ein Satz oder eine schlichte
  Tabelle, nie Feldnamen oder IDs (`befehle/anzeige.ts`). Pflicht für jeden
  Befehl. Sie steht im Server, weil nur er Mengen, Tage und Mehrzahl
  kennt; die CLI setzt sie in die Breite des Fensters. Eine ID gibt man
  als `id` mit, sie erscheint nur mit `--ids`. Der Test prüft jede
  Anzeige, die er zu sehen bekommt.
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

## Rezepte

Ein Rezept ist ein Dokument aus Schritten ([architektur.md](architektur.md)
› Rezepte als Dokument aus Schritten). Dafür gibt es drei Wege:

- **`rezepte.anlegen`** macht aus einer Erzählung ein ganzes Rezept, in
  einem Aufruf. Jeder Schritt ist ein Satz, „800 g Tomaten dazugeben,
  45 Minuten köcheln“; Zutat, Menge, Zeit, Hitze und Platz liest
  `satz_lesen()` heraus. Stehen die Mengen in `zutaten` und die Sätze
  nennen nur Namen, ordnet Styr zu. Steht dieselbe Menge in Liste und
  Satz, zählt sie einmal.
- **Handgriffe** (`schritt_…`, `zutat_…`, `rezept_einfuegen`,
  `lib/server/rezept_handgriffe.ts`) ändern eine Stelle. Sie lesen das
  Dokument, ändern es und sichern mit seiner Version. War jemand anderes
  schneller, lesen sie neu, höchstens dreimal, danach 409.
- **`rezepte.dokument_lesen` und `rezepte.dokument_sichern`** für große
  Umbauten. Das Schema beschreibt jedes Feld und trägt ein Beispiel
  (`befehle/rezept_felder.ts`), ein Test hält es mit dem Dokument gleich.
  IDs dürfen bei Neuem fehlen, `nach` darf Schritte mit ihrer Nummer
  nennen. Ist die Version überholt, ändert sich nichts, und der Fehler
  (409) nennt die neue, über HTTP mit dem jetzigen Dokument.

Schritte heißen in den Handgriffen nach ihrer **Nummer** aus
`rezepte.zeigen`, derselben wie auf der Rezeptseite und im Kochmodus.
Schritte eines eingesetzten Rezepts zählen mit, ändern lassen sie sich nur
in ihrem eigenen Rezept.

`rezepte.zeigen` rechnet mit `portionen` oder `nach_zutat` („730 g Mehl“)
um, ohne etwas zu speichern. Ein Entwurf steht in `rezepte.liste` mit
`entwurf: true`; planen, einkaufen und kochen lässt er sich erst nach
`rezepte.fertig`.

**Lesen lassen** ([ki.md](ki.md)) gibt es nur, wo es eingerichtet ist:
`rezepte.aus_fotos` und `rezepte.aus_text` legen einen Entwurf an und nennen
unter `fraglich`, was jemand nachsehen soll; im Dokument steht dasselbe Feld
mit Ids. `rezepte.glaetten` zeigt klarere Sätze und sichert sie erst mit
`uebernehmen`. `sprache.verstehen` schreibt eine Aufnahme auf. Ein Assistent,
der das Rezept selbst schon verstanden hat, nimmt besser `rezepte.anlegen`:
Das kostet nichts. Sie schicken etwas an den Anbieter der Instanz und
verlangen deshalb `empfaenger`: die Kennung derer, die jemand gesehen hat. Das
Verzeichnis nennt sie zusammen mit dem Anbieter, bei einer falschen kommt 409
mit den heutigen, und nichts geht hinaus. `styr` fragt im Terminal einmal nach
und merkt es sich je Server in `empfaenger.json`, neben dem Schlüssel; ohne
Terminal geht `--empfaenger <kennung>`. Diese Befehle dauern bis zu fünf Minuten, so lange wartet
die CLI. Ein Proxy davor braucht dann dieselbe Frist.

`aufnahme.…` nimmt ein Rezept beim Kochen auf, wie Waage und Telefon
([aufnehmen.md](aufnehmen.md)). Ohne `aufnahme` ist die gemeint, die gerade
läuft. Beim Nachkochen nennt `aufnahme.zeigen` nach dem Beenden die
Abweichungen mit ihren Ids und einen `stand`. `aufnahme.uebernehmen`
braucht ihn und nimmt alle oder die in `mit`. Hat sich Rezept oder
Aufnahme seither geändert, kommt 409: noch einmal ansehen.
`aufnahme.sagen` nimmt einen Satz, wie ihn jemand beim Kochen sagen würde
(„zwei Esslöffel Olivenöl, jetzt anbraten“), und geht auch ohne Modell.
Löschen und Beenden kann es nicht.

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
`{ "fehler": "…" }`. Mit `?anzeige=1` steht daneben unter `anzeige`, was die
CLI zeigt, als Blöcke `{ text, id? }` und `{ spalten, zeilen }`. Bilder gehen in beide Richtungen als base64:
`{ "bild": { "typ": "image/jpeg", "groesse": 240758, "base64": "…" } }`.
Angenommen werden JPEG, PNG, WebP und GIF bis 3 MB, erkannt an den ersten
Bytes. `BODY_SIZE_LIMIT` muss dafür groß genug sein (in der Compose-Datei
10M).

## MCP

Streamable HTTP unter `/api/mcp`, zustandslos, mit dem Schlüssel im Kopf
`Authorization`. Jeder Befehl ist ein Werkzeug mit `_` statt `.`
(`liste_eintragen`), weil etliche Clients keinen Punkt zulassen.

- **Eingrenzen:** `/api/mcp?bereiche=liste,rezepte` zeigt nur diese
  Bereiche. Alle Werkzeuge zusammen sind gut 90 kB Beschreibung, die ein
  Modell mitliest, `rezepte` allein 30 kB.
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
styr rezepte zeigen Dal --portionen 6
styr rezepte anlegen Dal --zutaten '250 g Linsen' --anleitung-datei dal.txt
styr rezepte schritt-hinzufuegen Dal 400 ml Kokosmilch dazugeben, 20 Minuten köcheln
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
- Im Terminal stehen Sätze und Tabellen. `--ids` zeigt die IDs dazu, wenn
  ein Name nicht eindeutig ist, `--json` gibt alles als JSON aus. Vor dem Löschen fragt `styr`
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
  gegen jeden Befehl, Herkunft, jede Anzeige ohne IDs und Feldnamen),
  `befehle_rezepte.test.ts`, `cli_anmeldung.test.ts`, `mcp.test.ts`.
- `npm test` in `cli/`: Argumente, Ausgabe, Adressen, und das ganze
  Programm gegen einen nachgestellten Server: wohin der Schlüssel geht und
  welche Dateien `styr mcp` hergibt.
- Ein echter Durchlauf braucht den Dev-Server und `styr anmelden`. Für MCP
  sind die offiziellen Clients `@modelcontextprotocol/client` (neue
  Fassung) und `@modelcontextprotocol/sdk` (Handschlag) der Maßstab, je
  über HTTP und über `styr mcp`.
