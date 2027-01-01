# Schnittstelle (API) von Styr

Styr bietet zwei HTTP-Schnittstellen unter `/api/`:

1. **`/api/liste`** – schlanke Sprach- und Kurzbefehl-Schnittstelle für Siri und einfache Automationen (bleibt unverändert).
2. **`/api/v1/`** – versionierte JSON- und SSE-Schnittstelle für die Home-Assistant-Integration und eigene Clients.

Die maschinenlesbare OpenAPI-3.1-Beschreibung steht in [api-v1.openapi.yaml](api-v1.openapi.yaml).

## Anmeldung und Schlüsselbereiche

API-Schlüssel werden unter **Einstellungen › Kurzbefehle** angelegt (`Authorization: Bearer styr_…`). Styr speichert nur den SHA-256-Hash und zeigt den Schlüssel einmal beim Anlegen.

Jeder Schlüssel hat einen **Geltungsbereich (`bereich`)**:

| Bereich | Erlaubte Wege | Zweck |
|---|---|---|
| `liste` (Standard, alle bisherigen Schlüssel) | `/api/liste`, `/metrics` | Kurzbefehle, Siri, einfache Listen-Automationen, Prometheus |
| `haushalt` | `/api/liste`, `/metrics` und vollständig `/api/v1/` | Eigene Haushalts-Automationen, sofern keine Freigaben gelten |
| `alles` | dazu alle Befehle unter `/api/v1/befehle` und `/api/mcp` | Kommandozeile `styr`, Assistenten (MCP). Handelt als die Person, der der Schlüssel gehört |

- Zwei engere stellt Styr im [Verbund](#anklopfen) selbst aus, zur Auswahl stehen sie nicht: `klopfen` taugt nur zum Verbinden, `kassenbon` bekommt Kvit und öffnet nur `POST /api/v1/befehle/kassenbon.…`, `GET /api/v1/info` und den eigenen Verbund. Alles andere antwortet ihnen mit **HTTP 403**, auch `/metrics`.
- Ein Schlüssel mit Bereich `liste` erhält auf jedem Endpunkt unter `/api/v1/` außer `/api/v1/befehle` **HTTP 403** mit einer klaren Fehlermeldung (`{"fehler": "…"}`).
- Ohne gültigen Schlüssel (und ohne Browser-Sitzung) liefert jeder Endpunkt **HTTP 401**. Ausnahmen sind [Anklopfen](#anklopfen) und [Home Assistant verbinden](#home-assistant-verbinden).
- Ungültige UUIDs in Pfaden oder Nutzlasten liefern überall einheitlich **HTTP 400**.
- Systemschlüssel (`system = true`, `benutzer_id = null`, z. B. von der Home-Assistant-App angelegt) funktionieren ohne zugeordnete Person, bekommen den Bereich `alles` nie und blockieren keine Ersteinrichtung; sie erscheinen unter **Einstellungen › Kurzbefehle** und können dort widerrufen werden.
- **`GET /metrics`** liefert Zahlen für Prometheus ([architektur.md](architektur.md)). Dafür brauchst du einen der drei allgemeinen Schlüssel ohne zusätzliche Freigaben.
- Kein API-Schlüssel öffnet HTML-Seiten außerhalb von `/api/`. Rezeptbilder für Clients liegen deshalb unter `/api/v1/rezepte/{id}/bild`.

### Freigaben für Home Assistant

Neue Zugänge für Home Assistant haben den Bereich `haushalt` und zusätzlich `freigaben` in `GET /api/v1/info`. Bei einem vorhandenen Objekt gilt nur, was ausdrücklich auf `true` steht. Ohne das Objekt gelten die bisherigen Bereichsrechte. Unter **Einstellungen › Kurzbefehle** lässt sich ein bisheriger Haushaltsschlüssel auf Home Assistant einschränken.

- `info`, `heute` und `ereignisse` sind lesbar. Im Tagesüberblick stehen das Datum, die bisherigen Zähler und `zahlen` mit `abgelaufen`, `ablauf_heute`, `essen_heute`, `fehlt_heute`, `bald_dran`, `kochen` und `timer`. Ohne Lesefreigabe fehlen die zugehörigen Listen.
- `liste` gibt die Einkaufsliste und Einkaufsvorschläge frei. `vorrat` erlaubt die Bestände und Scandetails. `essen` umfasst den Plan, Rezepte, Bilder und den Zutatenstatus. `kochen` teilt die laufenden Schritte und Timer ohne Personennamen.
- `liste_aendern`, `vorrat_aendern` und `essen_aendern` setzen die jeweilige Lesefreigabe voraus. Fehlende Zutaten auf die Liste zu setzen braucht `essen` und Schreibzugriff auf die Liste. Wenn eine Rückbuchung die Liste mitändert, braucht sie beide Schreibrechte.
- Ohne `liste` ist der Listenstatus von Zutaten und Vorräten `null`. Fehlende Mengen zählen dann unabhängig von der Liste. Mit Listenfreigabe gibt `bedarf[].fehlt_noch` an, ob trotz der eingeplanten Einkaufsmenge noch etwas fehlt. Ohne `vorrat` bleibt die vorhandene Menge bei Zutaten `null`.
- Ohne passende Freigabe überträgt der Ereignisstrom bei Scans nur `aktion` und bei Mindestmenge oder Kochtimer ein leeres Objekt. Ändern sich die Rechte, schließt Styr den Strom. Beim Neuverbinden zuerst die Freigaben abrufen.

Andere Wege wie `/metrics`, `/api/liste`, Befehle, MCP und der Verbund sind für diese Zugänge gesperrt. Fehlende Freigaben ergeben HTTP 403.

## Fehlerformat

Alle Fehlerantworten liefern JSON mit dem Feld `fehler`:

```json
{ "fehler": "Beschreibung der Ursache." }
```

## Endpunkte unter `/api/v1/`

### Instanz & Heute

- **`GET /api/v1/info`** – Kennung der App (`app`, immer `styr`), Styr-Version (`version`), stabile Instanz-ID (`instanz_id`, einmalig als UUID in `haushalt` gespeichert), optionaler Haushaltsname (`haushalt_name` aus Datenbank oder `HAUSHALT_NAME`), Adresse für Browser (`link` aus `ORIGIN`), Seite in Home Assistant (`ha_pfad`, nur als Home-Assistant-App) sowie aktive Dienste (`funktionen`: `web_push`, `ha_spiegelung`, `metriken`, `open_food_facts`, `rezepte_lesen`, `sprache`, `kassenbons`, `oidc`) und was der benutzte Schlüssel darf (`bereich`, `null` mit einer Sitzung). Beim Schlüssel vom [Anklopfen](#anklopfen) steht dabei, bei welcher App es klopft (`klopft_bei`, `null`: bei keiner mehr).
- **`GET /api/v1/heute`** (optional `?tage=0..365`) – Tagesüberblick wie auf der Seite **Heute**: heutiges Essen (`essen_heute`), fehlende Zutaten dafür (`fehlt_fuer_heute`), Anzahl und Namen offener Listenposten, Nachschubbedarf im Vorrat, bald ablaufende Lebensmittel (`ablaufend`, Standard 7 Tage Vorschau und `ablaufend_anzahl` ≤ 2 Tage; mit `?tage=N` gelten `N` Tage für Liste und Anzahl), 3-Tage-Vorschau (`woche`), „Bald wieder dran“ und laufendes Kochen (`kochen[*].rezept_id`).

### Einkaufsliste

- **`GET /api/v1/liste`** (optional `?laden=edeka|aldi`) – liefert `offen` (in Ladenreihenfolge) und `erledigt` (zuletzt abgehakte zuerst) mit stabilen UUIDs.
- **`POST /api/v1/liste`** – trägt über `posten_eintragen()` ein (`{"eingabe": "2 l Milch von ALDI"}` oder `{"name": "Milch", "menge": 2, "einheit": "l", "notiz": "…", "doppelt": false}`) und ruft `liste_geaendert()` auf.
- **`PATCH /api/v1/liste/{id}`** – ändert `name`, `menge`, `einheit`, `menge_text`, `notiz` und/oder `erledigt`. Änderungen an `erledigt` laufen über `posten_umschalten()`.
- **`POST /api/v1/liste/{id}/umschalten`** – hakt einen Posten ab oder nimmt den Haken zurück (optional `{"erledigt": true|false}`). Schreibt beim Abhaken eine Zeile in `kauf` und löscht sie beim Zurücknehmen – derselbe Code wie auf der Seite.
- **`DELETE /api/v1/liste/{id}`** – löscht den Posten.
- **`POST /api/v1/liste/aufraeumen`** – entfernt alle abgehakten Posten (die Kaufgeschichte in `kauf` bleibt erhalten).

### Vorrat

- **`GET /api/v1/vorrat`** (optional `?nachschub=1`) – liefert `bestand` mit Menge, Einheit, Mindestmenge, Ort, frühestem Haltbarkeitsdatum (`haltbar_bis`), `tage_bis`, `zustand` und `braucht_nachschub`.
- **`POST /api/v1/vorrat/buchen`** – räumt ein oder entnimmt ausschließlich über `buchen()` (Chargen + Journal `vorrat_buchung`) und meldet `vorrat_geaendert()`. Nimmt `vorrat_id`, `lebensmittel_id` oder `name`, dazu `menge` (mit Vorzeichen oder positiv mit `aktion: "einraeumen" | "entnehmen"`), optional `einheit`, `ort`, `haltbar_bis` und Idempotenz-`schluessel`.
- **`POST /api/v1/vorrat/rueckgaengig`** – nimmt `buchung_id` über `zuruecknehmen()` zurück; ohne `buchung_id` die jüngste offene Buchung innerhalb von 10 Minuten.

### Essensplan

- **`GET /api/v1/essensplan`** (`?von=JJJJ-MM-TT&bis=JJJJ-MM-TT`, Standard heute bis +6 Tage, höchstens 90 Tage) – liefert geplante Einträge, berechneten Bedarf gegen den Vorrat und `fehlt_anzahl`.
- **`POST /api/v1/essensplan`** – plant ein Rezept (`rezept_id`) oder Freitext (`freitext`) für `datum`. Mit `portionen` (1 bis 99) für so viele, sonst wie im Rezept. Der Bedarf rechnet damit.
- **`PATCH /api/v1/essensplan/{id}`** – verschiebt ein geplantes Essen auf ein anderes `datum` und/oder wechselt zwischen `rezept_id` und `freitext`. `portionen` ändert, für wie viele gekocht wird, `null` heißt wie im Rezept. Ein anderes Rezept beginnt wieder mit seinen eigenen.
- **`DELETE /api/v1/essensplan/{id}`** – entfernt einen Eintrag.
- **`POST /api/v1/essensplan/auf-die-liste`** – übernimmt fehlende Zutaten für `von`..`bis` (oder ein einzelnes `rezept_id`) über `auf_die_liste()` auf die Einkaufsliste.

### Rezepte

- **`GET /api/v1/rezepte`** – Liste aller fertigen Rezepte (Entwürfe fehlen) mit `id`, `name`, `bild_url` (`/api/v1/rezepte/{id}/bild`), `dauer_minuten`, `portionen`, `kochbar` und Planungsdaten.
- **`GET /api/v1/rezepte/{id}`** – vollständiges Rezept mit Zutaten (inkl. Vorrats-/Listenstatus), `anleitung` als Text und `schritte`. Jeder Schritt hat `text`, `abschnitt`, `dauer_sekunden`, `laeuft_allein`, `platz`, `grad`, `hitze`, `wartet_auf` (Ids) und seine Zutaten. Steckt ein Rezept in einem anderen, stehen seine Schritte an ihrer Stelle und nennen es unter `unterrezept`. Unter `zutaten` ist dieselbe Zutat aus mehreren Schritten eine Zeile.
- **`GET /api/v1/rezepte/{id}/bild`** – Bildbytes mit `ETag` / `If-None-Match` (304), geschützt durch denselben Schlüsselbereich `haushalt`.

### Verbund mit anderen Apps

Damit sich Styr und Pleje (Pflege von Haus und Technik) gegenseitig kennen, genügt eine Eingabe auf einer Seite. Die eine App meldet sich mit einem gültigen Schlüssel bei der anderen und stellt ihr dabei einen eigenen aus. Pleje spricht dasselbe Protokoll. Code: `lib/server/verbund.ts`, Oberfläche: Einstellungen › Verbindungen.

**Docker und Home Assistant zusammen.** Die Adresse im Browser mit `/api/hassio_ingress/` gilt nur für die Sitzung. Läuft Styr als App und Pleje in Docker, in Home Assistant bei Styr unter „Netzwerk“ den Anschluss `3000/tcp` auf einen freien Port legen. Bei „Öffentliche Adresse (ORIGIN, optional)“ die von Pleje erreichbare Adresse eintragen, etwa `http://ha.lan:3000` im vertrauten Heimnetz. Die Felder erscheinen erst mit den Schaltern „Deaktivierte Ports einblenden“ und „Nicht verwendete optionale Konfigurationsoptionen einblenden“. Die App neu starten. Ein öffentlicher Port im Internet ist dafür unnötig. Läuft Styr in Docker, muss seine `ORIGIN` oder `EIGENE_ADRESSE` aus Pleje erreichbar sein. `STYR_PORT` darf dafür nicht nur an `127.0.0.1` gebunden sein. Nach der gemeinsamen Anleitung eingerichtet, [bekommt Styr zusätzlich einen Port im Heimnetz](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#docker-dienste-im-heimnetz-freigeben). Interne Containernamen gelten nur im jeweiligen Netz.

Wenn Styr Pleje erreicht, aber der Rückweg fehlt, erscheint unter **Einstellungen › Verbindungen** „einseitig“, bis 0.3.0 „Pleje kennt Styr noch nicht“. Nach Korrektur der Adresse **Erneut verbinden** wählen. Styr verwendet den gespeicherten Schlüssel nur für dieselbe Pleje-Adresse. Ist der Schlüssel widerrufen, bei „gestört“ oder „einseitig“ unter **Neuer Schlüssel** einen gültigen Pleje-Schlüssel eintragen und **Erneut verbinden** wählen. Bis 0.3.0 gibt es beides nicht. Dort trennst du die Verbindung und verbindest mit einem neuen Schlüssel aus Pleje. Danach sollen beide Apps die Verbindung anzeigen.

- **`GET /api/v1/verbund`** – `{ "pleje": { "stand": "verbunden" | "aus" | "fehler", "url", "gegenseitig", "instanz_id" }, "kvit": { "stand": "verbunden" | "aus", "url" } }`.
- **`POST /api/v1/verbund`** – Pleje meldet sich:
  ```json
  { "app": "pleje", "url": "https://pleje.example.net", "schluessel": "pleje_…",
    "link": "https://pleje.example.net", "brauche_schluessel": false, "ersetzen": false }
  ```
  Styr fragt unter `url` mit `GET /api/v1/info` nach und speichert nur, wenn dort Pleje antwortet, sonst **422**. Ist schon eine andere Instanz verbunden, **409**, mit `"ersetzen": true` geht es trotzdem. Antwort: `{ "app": "styr", "instanz_id", "version", "link", "ha_pfad", "gegenseitig": true }`.
  Mit `brauche_schluessel: true` enthält die Antwort zusätzlich `schluessel`, einen eigenen Systemschlüssel „Pleje“. Das braucht Pleje, wenn es sich mit einem geliehenen Schlüssel meldet, etwa weil Home Assistant vermittelt hat. Jeder Schlüssel, der im Verbund entsteht, endet mit der Person oder dem Schlüssel, über den verbunden wurde, denn sie haben bestimmt, wohin er geht. Ein abgelöster gilt weiter, bis Pleje den neuen benutzt (`/api/v1/info` zählt nicht dazu): Melden sich beide im selben Moment oder geht eine Antwort verloren, bleibt so niemand mit einem toten Schlüssel zurück. Ohne Schlüssel, nur mit einer Sitzung, gibt es keinen im Tausch (**403**).
- **`DELETE /api/v1/verbund/pleje`** – trennt und widerruft den Schlüssel, den Styr dafür ausgestellt hat. Mit der Kopfzeile `x-instanz` nennt Pleje seine Kennung: Ist Styr mit einem anderen Pleje verbunden, bleibt diese Verbindung stehen. Von Hand angelegte Schlüssel bleiben. Styr trennt erst bei sich und sagt dann Pleje Bescheid, außer der Aufruf kam mit genau diesem Schlüssel. Ist der inzwischen abgelöst, galt das Trennen der Verbindung davor und ändert nichts. Trennt jemand mitten in einer Anmeldung, kennen sich am Ende beide oder keiner: Verbindung und Schlüssel ändern sich nur zusammen (`verbund_sperren()` in `lib/server/api_schluessel.ts`).
- `instanz_id` in `GET /api/v1/verbund` und die Kopfzeile `x-instanz` kennt Styr ab 0.3.1.

**Kvit** (Belege neben Paperless) liest Kassenbons und räumt sie hier ein, alles Weitere in [kassenbon.md](kassenbon.md). Es geht nur in eine Richtung: Kvit kommt mit einem Schlüssel herein, den jemand in Styr angelegt oder den es beim [Anklopfen](#anklopfen) bekommen hat, und meldet sich damit einmal an, damit die Verbindung zu sehen und zu trennen ist. `POST` mit `{ "app": "kvit", "url": "https://kvit.example.net" }` antwortet wie `GET /api/v1/info`, ohne Schlüssel **403**. Mit `link` nennt es dazu die Adresse für den Browser, wenn Styr es unter einer anderen erreicht. `DELETE /api/v1/verbund/kvit` trennt, und der Schlüssel, mit dem sich Kvit angemeldet hat, gilt nicht mehr.

Verbunden liest Pleje den Vorrat an Batterien und setzt fehlende auf die Einkaufsliste. Styr zeigt auf „Heute“ die Zahl der fälligen Aufgaben (`GET {url}/api/v1/heute`, `lib/server/pflege.ts`), wartet dafür aber nie länger als gut eine Sekunde.

### Home Assistant verbinden

`POST /api/v1/home-assistant` nimmt JSON ohne Anmeldung an.
Mit `{"action":"start","app":"styr"}` erhält die Integration eine sechsstellige
Zahl (`user_code`), einen geheimen `device_code` und die Frist `expires_in` in
Sekunden. Nur die Zahl steht im Link `/home-assistant?code=123456`.
Die angemeldete Person wählt die Freigaben in Styr und bestätigt den Zugriff. Angaben zu Rechten beim Start oder Abruf haben keine Wirkung.

Mit `{"action":"redeem","app":"styr","device_code":"…"}` erhält die Integration
einmalig `api_key` für den Bereich `haushalt`. Bis zur Freigabe antwortet die
App mit 202. Bei fehlender Berechtigung oder vollem Schlüsselspeicher gilt 409,
bei Ablehnung, Ablauf oder erneutem Abruf 410 und bei zu vielen Starts 429.
Offene Anfragen verfallen nach fünf Minuten und bei einem Neustart.
Verwende HTTPS oder ein vertrautes privates Netz.

### Anklopfen

Verbinden, ohne einen Schlüssel zu kopieren. Auf einem Rechner genügt ein gemeinsamer Hostname
oder eine IP mit den Standardports (Styr 3000, Pleje 3100, Vink 3300, Kvit 3400).
Auch getrennte Namen wie `styr.example.net` und `kvit.example.net` gehen.
Beide Adressen müssen aus den Containern erreichbar sein. Dann finden sich die Apps selbst. Die eine App klopft an und gibt einen Schlüssel mit, der nur zum Verbinden taugt. In der anderen tippt jemand „Erlauben“, dann tauscht sie ihn über den Verbund gegen einen eigenen (`brauche_schluessel`). Pleje und Kvit sprechen dasselbe Protokoll. Code: `lib/server/klopfen.ts`, in Kvit, Pleje, Styr und Vink dieselbe Datei, ebenso `lib/nachbar.ts` und `lib/server/kurz.ts`; was in Styr anders ist, steht in `klopfen_hier.ts`.

- **`GET /api/v1/anklopfen?von=https://pleje.example.net`** – `{ "app": "styr", "nachbar": true }`. `nachbar` sagt, ob Styr aufmachte, wenn es von dort klopft. Mehr erfährt hier niemand.
- **`POST /api/v1/anklopfen`** – Pleje oder Kvit klopft an:
  ```json
  { "app": "pleje", "url": "https://pleje.example.net", "schluessel": "pleje_…", "zahl": "47", "wer": "anna" }
  ```
  Es geht ohne Anmeldung, deshalb zählt nur, wer wirklich nebenan wohnt und gerade klopft: `url` muss die Adresse sein, die Styr für Pleje selbst ausrechnet, sonst **403**. Dort fragt es mit `schluessel` nach, und `GET /api/v1/info` muss `"bereich": "klopfen"` und `"klopft_bei": "styr"` sagen, sonst **422**. Fehlt `klopft_bei`, ist es eine ältere Fassung, dann genügt der Bereich. Es heißt `null`, sobald sich über den Schlüssel jemand eingetragen hat: Mit ihm klingelt es danach nicht noch einmal und auch nicht bei einer anderen App. `zahl` ist zweistellig und steht auf beiden Bildschirmen, damit man sie vergleicht. `wer` ist freiwillig: Heißt hier jemand so, geht die Mitteilung nur an diese Person, sonst an alle. Antwort: `{ "app": "styr", "bis": "2026-12-27T10:04:30.000Z" }`, so lange steht die Frage da. Ist schon ein anderes Pleje verbunden, **409**, nach zehnmal Klopfen in zehn Minuten **429**; wer sich nicht ausweist, zählt nicht mit. **429** auch, wenn Styr gerade zwanzigmal zugleich beim Nachbarn nachfragt.
- **`DELETE /api/v1/anklopfen`** mit `{ "app", "schluessel" }` – daraus wird nichts, in beide Richtungen: wenn drüben niemand mehr klopft und wenn dort jemand ablehnt. Mit `"gescheitert": true` sollte es sein, ging aber nicht. Es zählt nur der Schlüssel, mit dem geklopft wurde.

Der Schlüssel vom Klopfen (`bereich` `klopfen`) öffnet nur `GET /api/v1/info` und den Verbund mit der App, für die er ist (`POST`, `DELETE`), sonst **403**. Eintragen kann sie sich damit einmal, danach **409**, und als seine Adresse gilt die, bei der geklopft wurde, gleich was in `url` steht. Trennt es damit, endet nur, was über ihn kam. Er endet nach fünf Minuten, beim Abbrechen und beim Neustart, auch wenn die Verbindung steht.

Wer auf „Verbinden“ tippt, vertraut der Adresse daneben, und nur dort klopft es. „Erlauben“ schützt die App, bei der es klopft: Was unter der Nachbaradresse steht, könnte sich auch selbst eintragen. Deshalb tauscht Styr nur einen ganzen Namen. Aus `styr-mueller.duckdns.org` wird kein `pleje-mueller.duckdns.org`, das könnte sich jeder holen. `pleje.duckdns.org` kann trotzdem jemand anderem gehören, deshalb steht die Adresse auf beiden Seiten dabei.

**Mit Kvit** hat nur eine Seite einen Schlüssel, und Styr stellt ihn aus (`bereich` `kassenbon`, `lib/server/kvit.ts`). Klopft Styr, bekommt Kvit ihn mit der Antwort auf `POST /api/v1/verbund`. Klopft Kvit, bringt Styr ihn nach dem „Erlauben“ dorthin (`POST {url}/api/v1/verbund` mit `{ "app": "styr", "url", "schluessel" }`), und Kvit meldet sich damit an. Sagt es danach nicht ausdrücklich ja, endet er wieder: Lieber noch einmal klopfen als eine Verbindung, die nur eine Seite kennt. Die Adresse steht damit fest, dieser Schlüssel ändert sie nicht mehr. Trennt hier jemand, schickt Styr einen Wink, `DELETE {url}/api/v1/verbund/styr`. Ausweisen kann es sich dabei nicht, also glaubt Kvit ihm nicht, sondern fragt mit seinem Schlüssel nach, ob er noch gilt.

Eine Absage geht bis zu viermal hinaus, wenn sie nicht ankommt. Sie trennt nur, was über dieses Klopfen kam: Bis dahin kann längst wieder jemand verbunden haben.

### Befehle und MCP

- **`GET /api/v1/befehle`**: Verzeichnis der Befehle, die dieser Schlüssel darf, im Bereich `liste` in einer knapperen Fassung, je mit JSON Schema der Eingabe, `lesend`, `zerstoerend` und `idempotent`.
- **`POST /api/v1/befehle/{name}`**: führt einen Befehl aus. Antwort `{ "befehl", "ergebnis" }`, mit `?anzeige=1` dazu `anzeige`: Sätze und Tabellen, wie `styr` sie im Terminal zeigt.
- **`POST /api/mcp`** (optional `?bereiche=liste,rezepte`): dieselben Befehle als MCP-Werkzeuge.

Diese drei verlangen einen Schlüssel, eine Browser-Sitzung genügt nicht. Alles Weitere, auch Rechte und die CLI, steht in [mcp-cli.md](mcp-cli.md).

### Ereignisstrom (SSE)

- **`GET /api/v1/ereignisse`** – Server-Sent Events (`text/event-stream`) auf demselben Bus wie `/live` (`lib/server/live.ts`). Alle 25 Sekunden geht `: herzschlag` als Kommentar über die Leitung.

| Ereignis (`event:`) | Nutzlast (`data:`) | Auslöser |
|---|---|---|
| `liste` | `{}` | Jede Änderung an der Einkaufsliste |
| `vorrat` | `{}` | Jede Änderung am Vorrat |
| `essensplan` | `{}` | Essen geplant, verschoben oder entfernt |
| `rezepte` | `{}` | Rezept, Zutat, Anleitung oder Foto geändert |
| `kochen` | `{}` | Änderung in einer laufenden Kochsitzung |
| `bestand_unter_minimum` | `{lebensmittel_id, name, menge, mindestmenge, einheit}` | Entnahme unterschreitet die Mindestmenge |
| `kochtimer_abgelaufen` | `{rezept_id, rezept_titel, timer_id, schritt, text}` | Laufender Timer im Kochmodus erreicht 0 |
| `station_scan` | `{station, lebensmittel_id, name, aktion, menge, einheit}` | Buchung über die Scanstation oder Kamera |
