# Styr – Projektgedächtnis (Kern)

**Styr** (dänisch: „Griff“, „Überblick“ – von *styr på tingene*, die Dinge
im Griff haben) ist eine Web-App für den Haushalt: Einkaufsliste,
Vorrat, Rezepte und Essensplan, als App auf dem Home-Bildschirm von
iPhone und iPad. Jeder Haushalt betreibt sie selbst.

Diese Datei ist der schlanke Einstieg und wird in jede Sitzung geladen.
Sie enthält deshalb nur, was immer gilt. Fachliches gehört in `docs/` und
wird **bei Bedarf gelesen**.

## Stand

| | |
|---|---|
| Stack | SvelteKit 3, PostgreSQL 18, Drizzle ORM, Node-Adapter |
| Betrieb | Docker-Abbild `ghcr.io/sty-re/styr` (amd64, arm64) mit Postgres, [docker/docker-compose.yml](docker/docker-compose.yml) |
| Anmeldung | Lokale Konten und/oder OIDC mit jedem Anbieter, direkt in der App, kein Proxy-Outpost |
| Oberfläche | PWA für den Home-Screen, eigene Komponenten nach Apple HIG |
| Lizenz | AGPL-3.0-or-later, [docs/lizenzen.md](docs/lizenzen.md) |

Die Begründung jeder dieser Entscheidungen steht in
[docs/architektur.md](docs/architektur.md). **Vor Architekturfragen dort
nachsehen, nicht aus dem Gedächtnis arbeiten.**

Gebaut ist alles, was in der Navigation steht: **fünf** Bereiche,
**Heute** (Kacheln, mit denen Styr öffnet), Einkaufsliste, Vorrat,
Essen und Rezepte, dazu Anmeldung, Einstellungen und Mitteilungen. Die
Aufgaben sind seit dem 2026-12-06 ganz entfernt (Migration 0016). Das
Datenmodell steht in `app/src/lib/server/db/schema.ts`, Mitte ist
`lebensmittel`.

**Fünf Bereiche sind die Grenze** (`tab-bars.md`); ein sechster ginge
nur mit einem „Mehr“-Tab. Was dazukommt, gehört in einen der fünf.

**Freiwillige Dienste sind ohne Konfiguration aus**, und die
Oberfläche zeigt nur, was eingerichtet ist: Web Push (VAPID-Schlüssel),
Home Assistant (`HA_BASIS` + `HA_TOKEN`), Metriken (`METRIK_URL`),
Open Food Facts (`OPEN_FOOD_FACTS=an`), Scanstationen
(`STATIONEN=an`; die Kamera im Vorrat geht auch ohne), Küchenwaagen
(`WAAGEN=an`) und Rezepte lesen lassen (`KI_ANBIETER`, zum Sprechen
`KI_SPRACHE_ADRESSE`, [docs/ki.md](docs/ki.md)). Alle Variablen mit Erklärung
stehen in `app/src/env.ts`.

Mitteilungen gehen über Web Push und nur bei **zwei** Anlässen, für wen
das einschaltet: morgens, was es heute zu essen gibt und was dafür
fehlt, dazu seit dem 2026-12-18 was heute oder morgen abläuft, auch ohne
Essen, aber in derselben einen Mitteilung (`lib/server/morgen.ts`, styr-intern #86), und seit dem 2026-12-14, wenn beim
Kochen ein Timer um ist (`lib/server/kochen.ts`). Dazu kommt eine, wenn
Pleje anklopft (`lib/server/klopfen.ts`): Dann steht gerade jemand davor
und wartet auf die Antwort. Eine Zahl am
App-Symbol gibt es nicht mehr. Eingeschaltet wird je Gerät unter
Einstellungen → Mitteilungen, auf dem iPhone nur in der Fassung vom
Home-Bildschirm. Der Service Worker (`src/service-worker.ts`)
macht Mitteilungen und einen **engen Offline-Weg**: Er hält die Hülle
der laufenden Fassung und die zuletzt frisch geladene Einkaufsliste
vor und zeigt sie ohne Netz (oder nach vier Sekunden Warten) mit „Ohne
Verbindung · Stand HH:MM“. Daten, Formulare und `/live` gehen nie über
den Zwischenspeicher, Abmelden löscht ihn. Einzelheiten im Kopf der
Datei und in `docs/oberflaeche.md` › Offline-Mittelweg. SvelteKit
meldet ihn selbst an, der Weg `/service-worker.js` ist in
`hooks.server.ts` offen.

Tage rechnet `app/src/lib/termine.ts`, dort sitzt auch der
gemeinsame Tageszähler `tage_bis()`.

Einkaufsliste, Vorrat **und Rezepte** hängen über die gemeinsame
Tabelle `lebensmittel` zusammen: Was zur Neige geht, wandert mit einem
Griff auf die Liste, eine Rezeptzutat ist dasselbe Ding wie der Posten
im Vorrat, und der Essensplan rechnet beides gegeneinander: Was die
geplante Woche braucht und der Vorrat nicht hergibt, wandert auf
Knopfdruck auf die Liste (`app/src/lib/server/essensplan.ts`).
**Styr bucht dabei nichts von selbst vom Vorrat ab** und **rechnet keine
Einheiten um** (auf andere Portionen schon, `lib/portionen.ts`) – beides bewusst, siehe
[docs/architektur.md](docs/architektur.md). Einzige Ausnahme seit
2026-12-18 (styr-intern #83): Das Gewicht aus einem GS1-Code (immer kg) wird beim
Scan mit `in_einheit()` in g umgerechnet, seit 2026-12-26 auch das vom Kassenbon; `gleiche_einheit('g', 'kg')`
bleibt falsch. Abgebucht wird nur von
Hand, nach dem Kochen über das Blatt „Verbraucht“ (seit 2026-12-14,
`lib/server/verbrauch.ts`), an der **Scanstation** (`/vorrat/station`), mit der **iPhone-Kamera** auf der Vorratsseite, die
dieselben Aktionen der Station nutzt ([docs/scanstation.md](docs/scanstation.md)),
und seit 2026-12-18 mit der **Küchenwaage**, wenn jemand ihr Gewicht
übernimmt ([docs/waage.md](docs/waage.md)).

**Jede Mengenänderung im Vorrat geht über `buchen()`** in
`app/src/lib/server/vorrat.ts`: Das schreibt das Journal
`vorrat_buchung`, macht Rückgängig möglich und verhindert
Doppelbuchungen. Danach `vorrat_geaendert()` aufrufen, das meldet es
an offene Vorratsseiten und die Station. Kein `update vorrat set menge`
in einer Seite. **`buchen()` bucht auf Chargen**
(`lib/server/chargen.ts`, styr-intern #80, #81): `vorrat.menge` und
`vorrat.haltbar_bis` sind Summe und frühestes Datum der Chargen und
werden nur dort geschrieben. Eine Packung im Blatt „Vorrat ändern“
ändert seit styr-intern #84 `merkmale_setzen()` (Datum, Art) und `buchen({ chargeId })`
(Menge, Löschen); wie ein Datum klingt („in 2 Tagen verbrauchen“,
„MHD seit 3 Tagen über“), steht einmal in `lib/haltbarkeit.ts`. Der Zugriff auf Lebensmittel steht einmal in
`app/src/lib/server/lebensmittel.ts` – **nicht noch einmal in einer
Seite nachbauen**. Dasselbe gilt für das Eingabefeld mit Vorschlägen:
`app/src/lib/components/Vorschlagsfeld.svelte`, benutzt von
Einkaufsliste und Rezeptzutaten.

**Rezepte schreibt nur `dokument_sichern()`** (neu: `rezept_anlegen()`)
in `app/src/lib/server/rezept_dokument.ts`, das ganze Rezept auf einmal,
mit Version, Fassungen und geprüften Ids. **Zum Kochen liest man nur über
`rezept_entfalten()`** (`lib/server/rezept_entfalten.ts`): Rezepte im
Rezept an ihrer Stelle, Mengen auf die Portionen umgerechnet. Keine
eigene Abfrage auf `rezept_schritt` oder `rezept_zutat` in einer Seite,
und Entwürfe (`rezept.entwurf`) nur in der Übersicht zeigen.
`dokument_sichern()` nie in einer Transaktion aufrufen, es macht selbst
eine auf (PGlite hat nur eine Verbindung). Alte Rezepte mit `anleitung` ziehen beim Start um
(`lib/server/rezept_umzug.ts`).

**Der Rezepteditor** (`/rezepte/<id>/bearbeiten`) hält seinen Zustand in
`lib/rezept_editor.svelte.ts`: Jede Änderung geht über `editor.aendern()`
mit einem neuen Dokument, die Handgriffe dafür stehen in
`lib/rezept_bearbeiten.ts`. Daran vorbei gibt es kein Rückgängig und kein
Sichern ([docs/oberflaeche-rezepteditor.md](docs/oberflaeche-rezepteditor.md)).
Was der Editor den Server fragt, geht durch `lib/rezept_leitung.ts`, nie
mit einem eigenen `fetch`: Dort hängen Person, Kennzeichen und 401 daran.
Ids im Browser macht `neue_id()` aus `lib/uuid.ts`, `crypto.randomUUID`
gibt es über http nicht.
**Ein Modell fragt nur `fragen()`** in `lib/server/ki.ts`, nie ohne
Freigabe von `freigeben()` (`lib/server/ki_freigabe.ts`), nie mit
Werkzeugen, und was es schreibt, sind Daten: Rezepte gehen durch
`lib/gelesen.ts` und `dokument_pruefen()`, geglättete Sätze durch
`lib/saetze_glaetten.ts`. Unsicheres steht in `Rezeptdokument.fraglich`
(`lib/fraglich.ts`). Alles muss auch ohne eingerichteten Anbieter gehen,
und auf keinem Knopf steht „KI“.
Wo ein Schritt läuft und ob von allein, sagt überall `ablauf_ableiten()`
in `lib/verben.ts`.

**Umbenennen und Zusammenführen von Lebensmitteln** steht einmal in
`app/src/lib/server/zusammenfuehren.ts`, das Bearbeiten bekannter Codes
in `app/src/lib/server/codes.ts`, dort auch das Anlegen von
**Hauscodes** (`STRH0001`, eigene Codes für Ware ohne Strichcode,
[docs/scanstation.md](docs/scanstation.md)). Nicht in einer Seite
nachbauen: Zusammenführen muss Vorrat, Liste, Käufe, Journal, Codes,
gemerkte Bon-Namen und Rezeptzutaten mitnehmen, sonst bleibt etwas am
gelöschten Lebensmittel hängen.

**Kassenbons** liest eine andere App (Kvit) oder ein Assistent, Styr ordnet
zu und bucht: `lib/server/kassenbon.ts`, Regeln in `lib/kassenbon.ts`,
alles dazu in [docs/kassenbon.md](docs/kassenbon.md). Preise nimmt Styr nicht
an, und eine Menge, die der Bon nicht sagt, rät es nicht. Wer auf anderem Weg
einräumt, ruft in derselben Transaktion zuerst `bon_sperren()` und danach
`verrechnen()` auf (`lib/server/bon_zeilen.ts`), sonst zählt die Ware doppelt.
Eine Buchung wird größer oder kleiner, indem man den Unterschied bewegt, nie
zurücknehmen und neu machen: Dabei verschwände, was inzwischen verbraucht ist.

Die **Akzentfarbe wählt jeder selbst** (Einstellungen, acht Farben,
Standard Petrol mit dem Schlüssel `petrol`). Die Palette steht einmal in
`app/src/lib/akzente.ts` – Hex-Werte nicht in Komponenten schreiben,
immer `var(--akzent)` und `var(--akzent-leise)`.

Rezeptbilder liegen **in der Datenbank** (`rezept_schritt_bild`, `bytea`,
Titelbild und Schritte; welches wo hingehört, steht im Dokument als
`bildId`),
nicht im Dateisystem – damit sie im täglichen Dump stecken. Der
Browser verkleinert sie vorher auf 1600 px. Begründung in
[docs/architektur.md](docs/architektur.md).

## Aufbau des Repos

| Pfad | Inhalt |
|---|---|
| `app/` | Die Anwendung. `npm run dev`, `npm run build`, `npm run check`, `npm test` (Vitest), `npm run test:e2e` (Playwright) |
| `app/tests-e2e/` | Oberflächentests auf iPhone, iPad und Mac, eigener Server auf Port 5177 ([docs/oberflaechentests.md](docs/oberflaechentests.md)) |
| `app/src/lib/server/db/schema.ts` | Datenmodell. Mitte ist `lebensmittel` |
| `app/src/env.ts` | Alle Umgebungsvariablen mit Prüfung beim Start |
| `cli/` | Das Programm `styr`, Node ohne Abhängigkeiten. `npm test` |
| `app/src/app.css` | Gestaltungsgrundlage, erklärt in `docs/oberflaeche.md` |
| `docker/` | Compose-Datei zum Starten, Beispiel mit Tailscale-Sidecar in `docker/beispiele/tailscale/` |

**SvelteKit 3 weicht an fünf Stellen von 2 ab**, alle im Repo gelöst –
nicht zurückbauen: keine `svelte.config.js` (Konfiguration steht in
`vite.config.ts`), `#lib` statt `$lib` über das `imports`-Feld in
`package.json`, `src/env.ts` mit `defineEnvVars` statt
`$env/dynamic/private`, `Handle` aus `@sveltejs/kit/hooks`, und
`redirect()` auf eine fremde Adresse braucht eine Allowlist als dritten
Parameter – sonst 500 statt Weiterleitung.

**Lokal entwickeln** geht ohne Postgres und ohne OIDC-Anbieter:
`cp .env.lokal.example .env`, dann `npm run dev:db` (PGlite als Server
auf `127.0.0.1:54329`, Daten in `.lokal/`), `npm run db:migrate`,
`npm run db:testdaten` und `npm run dev` (Port 5176). Angemeldet ist man
als `SCHEIN_BENUTZER` (`anna` oder `ben` aus den Testdaten), das greift
nur in `npm run dev`. PGlite nimmt nur **eine** Verbindung an, deshalb
`DB_VERBINDUNGEN=1`. Migrate und Testdaten laufen nur, solange der
Dev-Server die Verbindung nicht hält.

**Muster, nicht nachbauen, sondern benutzen:** `lib/netz.ts`
(`netz_sicher`, `absenden`) für jedes Formular, das im Laden scheitern
kann, `lib/rueckgaengig.ts` + `lib/server/rueckgaengig.ts` für Löschen
mit Rückgängig, `Kontextmenue.svelte` und `Eingabedialog.svelte` für
Menüs und Eingaben, `Formblatt.svelte` und `Aktionsblatt.svelte` für Blätter
und Rückfragen, `Schalter.svelte` für An/Aus, `ZurueckLeiste.svelte` für
Unterseiten, `Symbol.svelte` für jedes Symbol (kein eigenes `<svg>` in
einer Seite, neue über `werkzeuge/symbole.ts`), `lib/server/abgleich.ts`
für alles, was vom OIDC-Anbieter kommt.
Zeitpunkte in rohem `` sql`…` `` als ISO-Text mit `::timestamptz`
übergeben, ein `Date` geht mit postgres.js nicht (in den Tests mit
PGlite schon).

**Jede Änderung an `einkaufsposten` ruft `liste_geaendert()`** aus
`lib/server/live.ts`: Das spiegelt nach Home Assistant (wenn
eingerichtet) und meldet es allen offenen Einkaufslisten über den
Ereigniskanal `/live`. Nicht `liste_spiegeln()` direkt aufrufen.
Eingetragen wird über `posten_eintragen()` in `lib/server/liste.ts`,
aus dem Formular wie aus der Schnittstelle.
**Abhaken schreibt eine Zeile in `kauf`** (Grundlage für „Bald wieder
dran“), den Haken zurücknehmen löscht sie. Bisher geschieht das nur in
der Aktion `umschalten` der Liste; ein weiterer Weg zum Abhaken muss das
mitmachen. **Wer einen Kauf in den Vorrat bucht, setzt
`kauf.eingeraeumt_am` und `eingeraeumt_durch`** (`liste` oder
`station`) – daran erkennt die Station einen frischen Einkauf und bucht
nicht doppelt.

**`/api/` ist der zweite Weg hinein**: Kurzbefehle und
Sprachassistenten melden sich mit `Authorization: Bearer styr_…` an,
Schlüssel aus Einstellungen › Kurzbefehle. Der Schlüssel gilt nur dort
und für `/metrics` (`hooks.server.ts`). Was unter `/api/` neu dazukommt, ist damit ohne
Sitzung erreichbar – nur Einkaufsliste-artige Dinge dorthin legen.

**Alles, was die Oberfläche kann, gibt es auch als Befehl** in
`app/src/lib/server/befehle/`, für MCP (`/api/mcp`), die CLI (`cli/`) und
`/api/v1/befehle` ([docs/mcp-cli.md](docs/mcp-cli.md)). Eine neue
Formularaktion oder ein schreibender Endpunkt braucht dort einen Befehl
mit `deckt`, sonst wird `tests/befehle.test.ts` rot. Die Logik steht in
einem Modul in `lib/server`, Aktion und Befehl rufen sie nur auf. Was
Menschen im Terminal sehen, sagt `anzeige` am Befehl: Sätze und
Tabellen, keine IDs und Feldnamen. Einzelne Handgriffe am Rezept stehen
in `lib/server/rezept_handgriffe.ts`, auch sie sichern über
`dokument_sichern()`.
Schlüssel mit Bereich `alles` handeln als ihre Person.

**Das Cookie `styr_station` ist der dritte Weg** (styr-intern #74, nur mit
`STATIONEN=an`): Ein gekoppeltes
Gerät ohne Person darf, was `station_darf()` in
`lib/server/station_geraet.ts` erlaubt – die Stationsseite mit
Unterseiten und `/live`. Was dort neu dazukommt, ist für jeden am
Stationsgerät offen. Die Station meldet sich alle 30 s über
`/vorrat/station/lebenszeichen` und lädt im Ruhezustand von selbst
neu, wenn eine neue Fassung eingespielt ist (styr-intern #75, `lib/lebenszeichen.ts`).

**Der Schlüssel der Küchenwaage ist der vierte Weg** (nur mit
`WAAGEN=an`, sonst 404, [docs/waage.md](docs/waage.md)): `Authorization: Bearer styrw_…` gilt
nur unter `/waage/v1/`, und dort gilt nur er (`waage_einlass()` in
`hooks.server.ts`, 401 als JSON, nie eine Umleitung). Offen sind nur
`/waage/v1/koppeln`, gebremst auf fünf Versuche je Minute, und
`/waage/v1/ca`. Was dort neu dazukommt, ist für jede gekoppelte Waage
offen. Die Waage blättert und hakt in der Kochsitzung über
`geraet_handlung()` ohne Person; Seiten und Zutaten je Seite zählt
`lib/kochseiten.ts` für Kochmodus und Waage gemeinsam, **nicht in einer
Komponente nachbauen**. Gewogenes geht nur über `gewicht_uebernehmen()`
in `lib/server/waage.ts` in den Vorrat, beim Aufnehmen über
`aufnahme_handeln()` in den Entwurf. Die Ereignisse `waage` und `aufnahme` auf dem
Bus gehen an `/live`, nicht an `/api/v1/ereignisse`.

**Beim Kochen aufnehmen** (`/rezepte/[id]/aufnehmen`,
[docs/aufnehmen.md](docs/aufnehmen.md)): Was eine Handlung ändert, steht
einmal in `anwenden()` in `lib/aufnahme.ts`, für Server und Telefon.
Geschrieben wird nur über `lib/server/aufnahme.ts`: Es sichert Entwurf und
Aufnahme zusammen, zählt jede Id einmal und macht Rückgängig möglich. Eine
neue Handlung braucht dort nichts, nur einen Fall in `anwenden()`, in
`handlung_lesen()` und einen Befehl. Was Gesagtes bedeutet, steht nur in
`lib/gesprochen_deuten.ts`; Löschen und Beenden gibt es dort mit Absicht
nicht.

**Die Umgebungsprüfung in `src/env.ts` läuft schon beim Bauen.** Im
Dockerfile stehen deshalb Platzhalter für den Bau-Schritt; die echten
Werte liest der Server beim Start. Lokal bauen mit
`DATABASE_URL=postgres://bau@bau/bau npm run build`.

## Dauerregeln

- Antworten auf Deutsch. Bezeichner im Code ebenfalls auf Deutsch.
- **Vor einem Commit `npm run check` und `npm run build`** im Ordner
  `app/`. Beide müssen ohne Fehler durchlaufen.
- Oberfläche gegen die Apple HIG bauen, nicht nach Gefühl. Der Skill
  `apple-design` hat die Seiten; Begründungen gehören in
  [docs/oberflaeche.md](docs/oberflaeche.md).
- Nach jeder Änderung einen Eintrag **oben** in
  [docs/aenderungsverlauf.md](docs/aenderungsverlauf.md) anfügen.
- Keine Datei über etwa 60 kB wachsen lassen; neue Themen bekommen eine
  eigene Datei in `docs/` und eine Zeile im Wegweiser.
- Issue-Verweise: `#12` meint ein Issue in `sty-re/styr`. Issues aus der Zeit
  vor dem 2026-12-18 liegen im privaten `sty-re/styr-intern` und heißen
  `styr-intern #12`, nie nackt `#12`.
- Nichts, was nur eine Instanz betrifft (Hosts, Adressen, Personen), in
  Code oder Doku dieses Repos. Das gehört zu der jeweiligen Instanz,
  nicht hierher.

## Wegweiser

| Datei | Inhalt |
|---|---|
| [docs/architektur.md](docs/architektur.md) | Technikentscheidungen und ihre Begründung |
| [docs/stoerungen.md](docs/stoerungen.md) | Netz weg, Neustart, zwei zugleich: was dann geschieht, welcher Baustein dafür da ist |
| [docs/api.md](docs/api.md) | Schnittstelle `/api/liste` und `/api/v1/` samt [api-v1.openapi.yaml](docs/api-v1.openapi.yaml) |
| [docs/mcp-cli.md](docs/mcp-cli.md) | Befehlsverzeichnis, MCP-Server, CLI `styr`: Aufbau, Rechte, Anmelden, Prüfen |
| [docs/oberflaeche.md](docs/oberflaeche.md) | Gestaltungsgrundlage, HIG-Belege, Kontrastwerte |
| [docs/oberflaeche-masse.md](docs/oberflaeche-masse.md) | Maße ab 2026-12-28: Rundungen, Zeilenhöhen, Trennlinien, Umschalter, Schriftgrößen. Vor jeder neuen Ansicht lesen |
| [docs/symbole.md](docs/symbole.md) | Symbole aus Framework7 Icons: Werkzeug, Zuordnung, Herkunft |
| [docs/oberflaeche-glas.md](docs/oberflaeche-glas.md) | Glas und Tab-Kapsel am iPhone (ab 2026-12-10), iPad und Mac ohne Glas mit fester Seitenleiste (ab 2026-12-13), Rezeptspalte, Blätter und Menüs |
| [docs/oberflaeche-heute.md](docs/oberflaeche-heute.md) | Startseite: Kacheln, Namen unter den Zahlen und Rezeptfoto ab 2026-12-13 |
| [docs/oberflaeche-essen.md](docs/oberflaeche-essen.md) | Essensplan ab 2026-12-13: heute oben, „Noch besorgen“, Bedarf ab heute, Gedächtnis |
| [docs/oberflaeche-vorrat.md](docs/oberflaeche-vorrat.md) | Vorratsseite: „Braucht Nachschub“ ab 2026-12-13, Orte zuklappen, Suche und Scannen |
| [docs/oberflaeche-rezepte.md](docs/oberflaeche-rezepte.md) | Rezeptübersicht ab 2026-12-13 („Alles da“, „Fast alles da“), Rezeptseite und Kochmodus ab 2026-12-06: Zutaten/Zeit/Hitze im Schritt, Schrittfotos, Timer, Abhaken |
| [docs/oberflaeche-rezepteditor.md](docs/oberflaeche-rezepteditor.md) | Rezepteditor ab 2026-12-23: Seiten, Sichern, Zusammenführen, Zeitplan, Fassungen |
| [docs/ki.md](docs/ki.md) | Rezepte lesen lassen, Sprechen, Sätze glätten: Einrichten, Aufbau, Entscheidungen, Prüfen mit echtem Modell |
| [docs/oberflaechentests.md](docs/oberflaechentests.md) | Playwright-Tests: Ausführen, Geräte, Regeln für neue Tests, bekannte Befunde, Grenzen |
| [docs/pruefliste-iphone.md](docs/pruefliste-iphone.md) | Was nur am Gerät zu prüfen ist, zum Abhaken |
| [docs/scanstation.md](docs/scanstation.md) | Scanstation: Entscheidungen (styr-intern #57–#87), Open Food Facts, Scanner einstellen, Offenes |
| [docs/kassenbon.md](docs/kassenbon.md) | Kassenbons in den Vorrat: Befehle, Zuordnen, Mengen, nichts doppelt, Verbindung mit Kvit |
| [docs/waage.md](docs/waage.md) | Küchenwaage: Wege unter `/waage/v1/`, was der Geräteschlüssel öffnet, Entscheidungen, Tor ins Hausnetz |
| [docs/aufnehmen.md](docs/aufnehmen.md) | Rezepte beim Kochen aufnehmen, mit und ohne Waage: Wege, Entscheidungen, Glätten, Nachkochen, ohne Netz |
| [docs/station-pi.md](docs/station-pi.md) | Scanstation auf einem Raspberry Pi als Kiosk |
| [docs/testdaten.md](docs/testdaten.md) | Testdaten für die Entwicklung, Quellen und Lizenzen der Fotos |
| [docs/ios-app.md](docs/ios-app.md) | Native iOS-App statt PWA: Abwägung, Verteilwege, Entscheidung |
| [docs/vorschlaege-20261213.md](docs/vorschlaege-20261213.md) | Durchgang durch die Hauptseiten vom 2026-12-13, alle gebaut |
| [docs/lizenzen.md](docs/lizenzen.md) | Lizenz von Styr, Lizenzen der Abhängigkeiten, Symbole und Fotos |
| [docker/beispiele/tailscale/LIESMICH.md](docker/beispiele/tailscale/LIESMICH.md) | Betrieb mit Tailscale-Sidecar, Sicherung und Wächter |
| [docs/aenderungsverlauf.md](docs/aenderungsverlauf.md) | Änderungsverlauf, neue Einträge oben |
| [docs/offene-punkte.md](docs/offene-punkte.md) | Am Gerät zu prüfen, noch zu bauen, neu zu bewerten |
