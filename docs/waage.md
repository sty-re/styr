# Küchenwaage

Stand 2026-12-18. Eine Küchenwaage mit ESP32, die über WLAN mit Styr
spricht: Beim Kochen zeigt sie den Schritt und was abzuwiegen ist, im
Vorrat wiegt sie eine Zeile in g oder kg. Die Firmware liegt im Repo
`styr-waage`, die gemeinsame Vorlage dort in `docs/schnittstelle.md`.
Wer die Schnittstelle ändert, ändert zuerst die Vorlage.

Die Waage ist ein optionaler Teil von Styr: **`WAAGEN=an`** schaltet
sie ein, Standard ist aus (`app/src/env.ts`, `waagen_an()` in
`waage_geraet.ts`). Ohne gibt es weder Einstellungen › Waagen noch „Mit
der Waage wiegen“ noch das Gewicht im Kochmodus. `/waage` und alles unter
`/waage/v1/` antworten 404, auch Koppeln und CA. Gekoppelte Waagen und
ihre Firmware bleiben in der Datenbank und gelten nach dem Einschalten
wieder.

## Gebaut

| Teil | Wo |
|---|---|
| Tabellen `waage`, `waage_firmware` | Migration 0032, `app/src/lib/server/db/schema.ts` |
| Koppeln, Schlüssel, Bremse, Firmware je Platine | `app/src/lib/server/waage_geraet.ts` |
| CA des Tors, Fingerabdruck | `app/src/lib/server/waage_ca.ts` |
| Stand, Meldungen, Auftrag, Angebot, Übernehmen | `app/src/lib/server/waage.ts` |
| Seiten und Zutaten je Seite, Ziel in Gramm (mit dem Kochmodus geteilt) | `app/src/lib/kochseiten.ts` |
| Handlungen der Waage in der Kochsitzung | `geraet_handlung()` in `app/src/lib/server/kochen.ts` |
| Schrittfotos verkleinern | `app/src/lib/server/jpeg.ts` |
| Fotos für die Waage ausliefern (Schritt und Rezept) | `app/src/lib/server/waage_bild.ts` |
| Aufnehmen: Feld `aufnahme`, Meldungen, Namenssuche ([aufnehmen.md](aufnehmen.md)) | `app/src/lib/server/waage_aufnahme.ts` |
| „Entdecken“: Rezeptliste und Rezept | `app/src/lib/server/waage_rezepte.ts` |
| Kochen an der Waage beginnen und beenden | `geraet_beginnen()`, `geraet_beenden()` in `app/src/lib/server/kochen.ts` |
| Einlass unter `/waage/v1/` | `waage_einlass()` in `app/src/hooks.server.ts` |
| Einstellungen › Waagen | `app/src/routes/einstellungen/waagen/` |
| Vorratsblatt „Mit der Waage wiegen“, Angebot oben | `app/src/routes/vorrat/+page.svelte` |
| Gewicht im Kochmodus | `app/src/lib/components/Kochmodus.svelte` |
| Am Telefon: Gewicht holen | `app/src/lib/waage.svelte.ts`, `GET /waage` |
| Eine Waage spielen (ohne Gerät) | `app/werkzeuge/waage-spielen.mjs` |
| Tests | `app/tests/waage.test.ts`, `app/tests/waage_firmware.test.ts` |

## Wege

| Weg | Wer | Was |
|---|---|---|
| `POST /waage/v1/koppeln` | offen, fünf Versuche je Minute und Absender | Code gegen Schlüssel `styrw_…` |
| `GET /waage/v1/ca` | offen | Wurzelzertifikat der CA des Tors als PEM, 404 ohne `WAAGE_CA_DATEI` |
| `GET /waage/v1/live` | Waage | Server-Sent Events: `stand` beim Verbinden und nach jeder Änderung, `: da` alle 20 s |
| `POST /waage/v1/melden` | Waage | `gewicht`, `weiter`, `zurueck`, `gewogen`, `kochen`, `beenden`, `angebot`, `zustand`, `aufnahme_…`; Antwort `{ nr }` |
| `GET /waage/v1/namen?q=mil` | Waage | Namen für die Bildschirmtastatur beim Aufnehmen, höchstens acht |
| `GET /waage/v1/firmware/<platine>` | Waage | Fassung, Größe, SHA-256 der Firmware für diese Platine |
| `GET /waage/v1/firmware/<platine>/<fassung>.bin` | Waage | das Abbild, mit `Range` |
| `GET /waage/v1/bild/schritt/<id>?b=800&h=480` | Waage | Schrittfoto als Baseline-JPEG, höchstens 150 kB |
| `GET /waage/v1/rezepte?ab=0&anzahl=20` | Waage | „Entdecken“: Rezepte seitenweise, höchstens 50 je Seite |
| `GET /waage/v1/rezept/<id>` | Waage | „Entdecken“: ein Rezept mit Zutaten und Schritten |
| `GET /waage/v1/bild/rezept/<id>?b=800&h=480` | Waage | Rezeptfoto, dieselben Regeln wie das Schrittfoto |
| `GET /waage` | angemeldete Person | Gewicht, Auftrag, Angebot für Kochmodus und Vorrat |

Fehler kommen wie unter `/api/` als `{ "fehler": "…" }`.

## Der vierte Weg hinein

Neben Sitzung (Passwort, OIDC oder Home Assistant), Kurzbefehl-Schlüssel (`/api/`) und
Stations-Cookie gibt es den **Geräteschlüssel der Waage**:

- Er gilt nur unter `/waage/v1/`. Außerhalb liest Styr ihn gar nicht:
  Seiten leiten zur Anmeldung, `/api/` sagt 401.
- Unter `/waage/v1/` gilt nur er. Sitzung, Stations-Cookie und
  Kurzbefehl-Schlüssel öffnen dort nichts, und es gibt nie eine
  Umleitung, nur 401 als JSON.
- Offen sind nur `/waage/v1/koppeln` und `/waage/v1/ca`. Die Bremse
  zählt im Speicher je Absender (`getClientAddress()`) und gilt nur fürs
  Koppeln; die CA ist öffentlich und verrät nichts.
- In der Tabelle liegt nur der SHA-256 des Schlüssels, wie bei der
  Station. Koppelcode, Alphabet und Hash kommen aus
  `station_geraet.ts` (`koppelcode_neu()`, `koppel_hash()`).
- Neu koppeln ersetzt den Schlüssel, sobald der neue Code benutzt ist.
  Entfernen und neu Koppeln beenden den offenen Kanal sofort, der alte
  Schlüssel bekommt danach 401.

Die Waage darf damit: den Stand lesen, blättern und Zutaten abhaken,
Gewichte melden, ein Gewicht für einen Auftrag vom Telefon übernehmen
lassen, die Firmware und Fotos holen, Rezepte lesen, das Kochen
eines Rezepts beginnen und beenden und ein Rezept aufnehmen: Dabei
schreibt sie in den Entwurf der laufenden Aufnahme und kann ihn
fertigstellen oder verwerfen. Ein vorhandenes Rezept ändern oder löschen
kann sie nicht, auch beim Nachkochen nicht. Sie bucht nie auf eigene
Faust: Ohne Auftrag bleibt ein Gewicht ein Angebot.

## Entscheidungen

- **Ein Stand für alle Waagen.** Gekocht wird in einer Küche; der Stand
  zeigt die zuletzt geänderte Kochsitzung, den einen Auftrag und die
  Fassungen je Platine. `nr` beginnt bei den Sekunden seit 2026-01-01 und zählt je
  Änderung hoch. So ist sie nach einem Neustart größer als vorher, und
  die Waage verwirft keinen frischen Stand. Hinaus geht ein Stand nur,
  wenn sich mehr als die Restzeiten geändert hat; die zählt die Waage
  selbst herunter.
- **`seite` zählt ab 0, wie die Kochsitzung.** Seite 0 ist die
  Zutatenseite, wenn das Rezept Zutaten hat. `weiter` mit einer anderen
  Seite als der, die Styr zeigt, ändert nichts; der nächste Stand sagt
  der Waage, wo es steht.
- **Dieselben Zutaten wie im Kochmodus.** `lib/kochseiten.ts` ist aus
  dem Kochmodus gezogen und wird von beiden benutzt: auf der
  Zutatenseite alle Zutaten, auf einer Schrittseite die des Schritts,
  umgerechnet auf die Portionen der Sitzung. Steht eine Zutat in mehreren
  Schritten, ist sie auf der Zutatenseite eine Zeile; ist die abgehakt,
  gilt das auch in den Schritten.
- **Ziel nur für g und kg.** kg wird mal 1000 als g übertragen, sonst
  gibt es kein Ziel. Styr rechnet keine Einheiten um.
- **Die Waage ist keine Person.** `geraet_handlung()` blättert und hakt
  ab, ohne in `geraete` („auf 2 Geräten“) oder `leute` (Mitteilungen,
  „Ich mach das“) zu landen.
- **Entdecken: Kochen beginnen ohne Person.** Die Meldung `kochen`
  beginnt die Sitzung wie „Kochen“ im Kochmodus (erste Seite, keine
  Haken, keine Timer, für so viele, wie heute geplant ist), über `geraet_beginnen()` und wie
  `geraet_handlung()` ohne Eintrag in `geraete` oder `leute`. Läuft
  schon eine Sitzung für das Rezept, wird sie fortgesetzt und zur
  zuletzt geänderten, also der, die die Waage zeigt. Eine an der Waage
  begonnene oder fortgesetzte Sitzung zählt, als stünde ein Gerät
  dabei: Sie bleibt zwei Stunden nach der letzten Handlung statt
  fünfzehn Minuten, und „gehen“ des letzten Telefons beendet sie nicht.
  Sonst verschwände sie mitten in einem langen Schritt, den nur die
  Waage zeigt.
- **Beenden an der Waage.** Die Meldung `beenden` mit `rezept` beendet
  die Sitzung dieses Rezepts für alle, über `geraet_beenden()` und
  denselben Weg wie „Beenden“ am Telefon: Die Sitzung landet in
  `beendete`, offene Kochmodi erfahren es beim nächsten Abgleich und
  zeigen „Die Waage „Küche“ hat das Kochen beendet.“ (oder das
  Schlussbild). Anders als am Telefon merkt Styr dabei nicht, dass
  gekocht wurde (`gekocht_merken()`): Heute fragt nicht nach
  „Verbraucht“, und gebucht wird nichts. Wer das will, tippt am
  Schlussbild „Vorrat anpassen“. Läuft für das Rezept keine Sitzung,
  passiert nichts, Antwort 200.
- **Entdecken: Liste und Schritte.** Die Liste steht wie die
  Rezeptübersicht nach dem Titel, bei gleichem Titel nach der Id.
  `anzahl` über 50 gilt als 50. Entwürfe fehlen. Ein Rezept hat dieselben
  Schritte wie im Kochmodus. `minuten` eines Schritts ist die Summe der Zeiten, die
  der Kochmodus darin erkennt; `menge` ist `menge_zeigen()` wie auf der
  Rezeptseite. Ein Foto steht nur als JPEG darin, seine Adresse trägt
  die Id des Fotos, nicht die des Rezepts.
- **`gewogen_g` im Stand.** Hakt die Waage eine Zutat mit `gewogen` ab,
  steht das Gewicht am Eintrag in `wiegen`, damit die Waage es neben
  dem Haken zeigen kann. Gebucht wird es nicht.
- **Eine Meldung zählt einmal.** Jede Waage merkt sich ihre `id`s zehn
  Minuten. Eine gescheiterte Meldung zählt nicht und darf wiederholt
  werden.
- **Ein Auftrag für das Haus.** „Mit der Waage wiegen“ ersetzt einen
  älteren Auftrag und gilt für jede Waage. Er verfällt zwei Minuten nach
  dem letzten Gewicht. Das Leergewicht tippt man am Telefon; es steht
  im Auftrag und gilt auch, wenn der Knopf an der Waage übernimmt.
- **Übernehmen bucht den Unterschied.** Das Gewicht ohne Leergewicht
  wird der neue Bestand, `buchen()` bekommt den Unterschied mit Quelle
  `waage` und der Person: am Telefon, wer tippt, am Knopf, wer den
  Auftrag angelegt hat. Danach `vorrat_geaendert()`. Ein Auftrag bucht
  über den Schlüssel `waage:<auftrag>` genau einmal, auch wenn Telefon
  und Knopf gleichzeitig übernehmen.
- **Chargen.** Die Waage kennt kein Datum. Mehr als vorher wird eine
  Charge ohne Datum, wie Einräumen ohne Code; weniger kommt wie jede
  Entnahme von der Charge mit dem frühesten Datum zuerst
  (`chargen.ts`). Wer das Datum braucht, trägt es danach im Blatt bei
  der Packung nach.
- **Angebot ohne Auftrag.** Drückt jemand den Knopf ohne Auftrag, steht
  das Gewicht fünf Minuten oben auf der Vorratsseite („Auf der Waage:
  412 g“). Antippen zeigt die Zeilen in g und kg; nach der Wahl geht es
  weiter wie mit Auftrag. Verwerfen geht im selben Blatt.
- **Aufnehmen geht dem Kochen vor** (2026-12-23). Läuft eine Aufnahme,
  steht sie unter `aufnahme` im Stand. `kochen` bleibt daneben, damit
  eine ältere Firmware nichts merkt; neben einer Aufnahme kürzt Styr es
  nur, wenn der Stand sonst nicht in ihren Puffer passte (8192 Byte).
  Laufzeiten gehen als `gelaufen_ms`, nie als Uhrzeit. Nach jeder
  gewogenen Zutat zählt `tara.nr` hoch, und die Waage geht auf null; das
  letzte Gewicht gilt bis dahin nicht mehr, sonst wöge man dasselbe
  zweimal. `gewicht` darf `tara_nr` tragen: Passt sie nicht zur heutigen
  Nummer, kam die Meldung zu spät, und Styr übergeht sie (200). Fehlt sie,
  gilt das Gewicht. Beim Zurücknehmen einer gewogenen Zutat zählt sie auch hoch,
  `tara.g` ist dann deren Gewicht, negativ. Beim Durchsehen ist `nr` die
  Zahl der Schritte und `zutaten` leer: Die Waage zeigt dort nur den
  Namen. Beenden ohne Eintrag meldet `aufnahme_verwerfen` mit `nur_leer`:
  Hat inzwischen jemand am Telefon etwas eingetragen, bleibt die Aufnahme,
  und es kommt 409. `aufnahme_wiegen` trägt mit `tara_nr` die Nummer aus
  dem Stand, auf den es sich bezieht; passt sie nicht mehr, hat das Gewicht
  schon jemand am Telefon bestätigt: 409, nichts wird eingetragen. Heißt
  die Zutat dort noch „Zutat 1“, bekommt sie den Namen aus der Meldung,
  und der nächste Stand zeigt ihn; ein vorhandener Name bleibt. Fehlt
  `tara_nr`, gilt es wie bisher. `aufnahme_beginnen` mit `rezept` nimmt nur
  fertige Rezepte oder steigt in eine laufende Aufnahme ein, einen Entwurf
  aus dem Editor löscht `aufnahme_verwerfen` nicht (beides 409). Ein Name
  in einer Meldung muss nicht mehr unter den
  Vorschlägen stehen, es gilt der vom Zeitpunkt des Drucks. Alles Weitere in [aufnehmen.md](aufnehmen.md).
- **Ein Feld darf fehlen, aber nicht falsch sein** (2026-12-23). `meldung()`
  prüft jedes bekannte Feld aller Meldungen auf seinen Typ und antwortet
  sonst mit 400. Ein `nur_leer: "true"` las Styr vorher als „fehlt“.
- **Schrittfotos ohne neue Abhängigkeit.** sharp brächte libvips als
  native Bibliothek ins Abbild. `lib/server/jpeg.ts` liest Baseline-JPEG
  (das schreibt der Browser beim Hochladen, `lib/bild.ts`), verkleinert
  per Flächenmittel und schreibt Baseline 4:2:0 mit den Tabellen aus der
  Norm, in Stufen schlechter, bis es in 150 kB passt. Gegen Pillow
  geprüft: gleiche Größe und Güte wie libjpeg bei gleicher Stufe. Ein
  Foto in einem anderen Format bekommt im Stand kein `bild`, ein
  progressives JPEG antwortet 415. Die letzten zwölf Ergebnisse hält
  Styr im Speicher.
- **Firmware in der Datenbank**, wie die Rezeptbilder, damit sie im
  Dump steckt. Höchstens 4 MB, den SHA-256 rechnet Styr beim Hochladen.
- **Je Platine eine Fassung.** Testboard und eigene Platine brauchen
  verschiedene Abbilder. Das Kennzeichen (`testboard`, `platine-a`)
  steht als Projektname `styr-waage-<kennzeichen>` in der
  App-Beschreibung des Abbilds; die Fassung daneben als `version`.
  `app_beschreibung()` liest beides beim Hochladen (Magic Byte `0xE9`,
  Magic Word `0xABCD5432` bei Byte 32, `version` bei 48,
  `project_name` bei 80), gefragt wird nichts. Styr nimmt nur die
  Kennzeichen aus `PLATINEN` an, so landet auch das Messprogramm
  (`testboard-messen`) nicht bei den Waagen. Ein neues Abbild ersetzt
  nur die Fassung derselben Platine. Der Stand trägt `fassungen` je
  Kennzeichen, die Waage liest ihre; sie meldet ihr Kennzeichen beim
  Koppeln und im `zustand`, die Einstellungen zeigen es.
- **Zurückziehen** löscht die Fassung einer Platine (mit Rückfrage).
  Danach sagt die Auskunft 404 und `fassungen` nennt sie nicht mehr.
  Waagen, die sie schon haben, behalten sie; eine ältere laden sie nie.
- **Keine Kompression.** Styr komprimiert keine Antwort (adapter-node
  liefert nur die statischen Dateien vorkomprimiert aus). Das Tor darf
  `/waage/v1/firmware/` auch nicht komprimieren, sonst passen
  `Content-Length`, `Content-Range` und der Download nicht mehr: kein
  `encode` in Caddy.
- **Am Telefon nur das Signal.** Gewichte gehen als Bereich `waage` über
  `/live`; Kochmodus und Vorratsseite holen dann `GET /waage`. Der
  Kochmodus zeigt das Gewicht nur auf einer Seite mit Zutaten in g oder
  kg und nur, wenn die Waage dasselbe Rezept zeigt: eine große Zahl in
  der Akzentfarbe, blass, solange sie sich noch bewegt.

## Erreichbarkeit

Die Waage ist ein ESP32 im WLAN. Sie braucht eine Adresse im Hausnetz,
unter der sie Styr erreicht. Hängt Styr nur in einem VPN wie Tailscale,
dem ein ESP32 nicht beitreten kann, oder soll das Hausnetz nicht an
die ganze App, hilft ein **Tor**: ein kleiner Caddy, der im LAN einen
Port öffnet und **nur** `/waage/v1/*` an Styr weiterreicht, alles andere
mit 404 beantwortet, am besten mit TLS aus Caddys eigener CA.

### Zertifikat

Caddy schickt die Wurzel seiner CA nicht mit, die Waage holt sie unter
`/waage/v1/ca` und zeigt ihren Fingerabdruck, die Koppelseite in Styr
denselben (SHA-256 über die DER-Form, 16 Gruppen zu vier in vier
Zeilen). Styr liest dafür die Datei aus `WAAGE_CA_DATEI`, bei jedem
Aufruf neu. Das Tor reicht `/waage/v1/ca` durch wie jeden Weg unter
`/waage/v1/`.

- Das Tor hält seinen Datenordner in `./waage-tor/data`. Darin legt
  `tls internal` beim ersten Start
  `caddy/pki/authorities/local/root.crt` an.
- Der Container `styr` bindet **nur diese eine Datei** schreibgeschützt
  ein (`/run/waage-ca/root.crt`), nicht den Ordner: Daneben liegt
  `root.key`.
- Am Container `styr` steht `WAAGE_CA_DATEI=/run/waage-ca/root.crt`. Fehlt die
  Variable, antwortet `/waage/v1/ca` mit 404 und die Koppelseite zeigt
  keinen Fingerabdruck; eine Waage mit `https://` kann dann nicht
  koppeln.

Erneuert Caddy die Wurzel, muss jede Waage neu gekoppelt werden.

### Beispiel für das Tor

Ergänzung zu [docker/docker-compose.yml](../docker/docker-compose.yml):

```yaml
  styr-waage-tor:
    image: caddy:2
    restart: unless-stopped
    ports: ['8443:8443']           # nur im LAN
    volumes:
      - ./waage-tor/Caddyfile:/etc/caddy/Caddyfile:ro
      - ./waage-tor/data:/data

  styr:
    volumes:
      # Nur die Datei, nicht den Ordner: daneben liegt root.key.
      - ./waage-tor/data/caddy/pki/authorities/local/root.crt:/run/waage-ca/root.crt:ro
```

```
# ./waage-tor/Caddyfile. Die Adresse ist die, die an der Waage
# eingegeben wird; das Zertifikat muss ihren Namen oder ihre IP tragen.
https://styr.lan:8443 {
	tls internal
	# Kein `encode`: Firmware mit Range verträgt keine Kompression.
	handle /waage/v1/* {
		reverse_proxy styr:3000 {
			header_up X-Forwarded-For {remote_host}
		}
	}
	handle {
		respond 404
	}
}
```

Am Container `styr` dazu `WAAGEN=an`, `WAAGE_CA_DATEI=/run/waage-ca/root.crt` und
`ADDRESS_HEADER=x-forwarded-For`. Erst das Tor starten: Fehlt
`root.crt` beim Start von `styr`, legt Docker an ihrer Stelle einen
leeren Ordner an. Hängt `styr` im Netz-Namensraum eines Sidecars,
erreicht das Tor es unter dem Namen des Sidecars.

### Absender

Hinter dem Tor sieht Styr als Absender nur das Tor. Die Bremse beim
Koppeln gilt dann für alle Waagen zusammen. Soll sie je Waage zählen,
braucht der Container `ADDRESS_HEADER=X-Forwarded-For` und das Tor
muss die Kopfzeile setzen.

## Ohne Gerät ausprobieren

`app/werkzeuge/waage-spielen.mjs` koppelt, liest den Kanal und meldet
Gewichte, Knopfdrücke und den Zustand. Der Schlüssel liegt danach in
`app/.lokal/waage-schluessel`.

```sh
export STYR_ADRESSE=http://127.0.0.1:5176
node werkzeuge/waage-spielen.mjs koppeln ABCDE-FGH23
node werkzeuge/waage-spielen.mjs live
node werkzeuge/waage-spielen.mjs fuellen 0 500 2
node werkzeuge/waage-spielen.mjs knopf 412
node werkzeuge/waage-spielen.mjs ca                 # Fingerabdruck wie an der Waage
node werkzeuge/waage-spielen.mjs abbild 1.0.2       # Probeabbild zum Hochladen
node werkzeuge/waage-spielen.mjs firmware           # Auskunft, Abbild in Teilen mit Range
```

Eine ganze Aufnahme spielt `aufnehmen` durch, siehe
[aufnehmen.md](aufnehmen.md) › Ausprobieren.

Die Platine wählt `STYR_PLATINE` (Standard `testboard`). Den
Download mit dem Kern der Firmware prüft `firmware/pc/ota_holen` im
Repo `styr-waage`, mit dem Schlüssel aus `.lokal/waage-schluessel` in
`STYR_SCHLUESSEL`:

```sh
STYR_SCHLUESSEL=$(cat .lokal/waage-schluessel) ota_holen http://127.0.0.1:5176 testboard 1.0.2 5242880 aus.bin
```
