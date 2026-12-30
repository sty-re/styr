# Architektur – Styr

Die Technikentscheidungen und ihre Begründung. Vor Änderungen am Aufbau
diese Datei lesen, nicht aus dem Gedächtnis arbeiten.

Die Grundsatzentscheidungen fielen am 2026-11-16, alles Spätere steht
mit Datum am jeweiligen Abschnitt.

## Überblick in einem Satz

Styr ist eine SvelteKit-Anwendung mit PostgreSQL, die als PWA auf dem
Home-Screen von iPhone und iPad lebt, selbst betrieben in einem
Container, mit eigenen Konten oder Anmeldung über einen beliebigen
OpenID-Connect-Anbieter.

## Die vier Grundsatzentscheidungen

### 1. Betrieb: selbst gehostet, ein Container und Postgres

Styr läuft beim Haushalt selbst, nicht in einer Cloud: ein Abbild
(`ghcr.io/sty-re/styr`, amd64 und arm64) und eine Postgres-Datenbank,
gestartet mit [docker/docker-compose.yml](../docker/docker-compose.yml).
Ohne weitere Angaben erzeugt der erste Start Datenbank-Passwort und
VAPID-Schlüssel selbst. Für die App auf dem Home-Bildschirm und für
Mitteilungen braucht es HTTPS: entweder hinter einem Reverse-Proxy
oder wie in [docker/beispiele/tailscale/](../docker/beispiele/tailscale/LIESMICH.md)
mit einem Container für Tailscale daneben, der das Zertifikat mitbringt.

Die Einkaufsliste im Supermarkt ist der Fall, in dem ein Ausfall
auffällt. Styr sollte deshalb dort laufen, wo auch die Anmeldung läuft:
Fallen beide gemeinsam aus oder bleiben gemeinsam erreichbar, gibt es
keinen Zustand mit App, aber ohne Anmeldung.

### 2. Stack: SvelteKit + PostgreSQL

| Baustein | Wahl | Warum |
|---|---|---|
| Oberfläche und Server | SvelteKit (Node-Adapter) | Ein Projekt für Web und API, kleine Bundles, schnelle Builds. Auf kleinen Hosts spürbar leichter als Next.js |
| Datenhaltung | PostgreSQL 18 | Eigener Container, verbreitet und mit `pg_dump` einfach zu sichern |
| Datenzugriff | Drizzle ORM | Typsicher, Migrationen als lesbares SQL im Repo, kein verstecktes Schema |
| Oberfläche | Eigene Komponenten nach Apple HIG | Kein CSS-Framework von der Stange – siehe [oberflaeche.md](oberflaeche.md) |
| Auslieferung | Docker-Abbild für amd64 und arm64 | Fertig aus der Registry (`ghcr.io/sty-re/styr`) oder selbst gebaut aus `app/Dockerfile` |

Fertige Produkte (Grocy, Mealie, Tandoor) decken Rezepte, Vorräte und
Einkaufsliste fachlich ab, wurden aber verworfen: keine Push-Mitteilungen,
keine ToDos zum gegenseitigen Zuschieben (die Styr selbst bis 2026-12-06
hatte und dann wieder abgab), und vor allem keine Oberfläche,
die auf den Home-Screen gehört. Genau das ist aber der Zweck.

### 3. Anmeldung: lokale Konten und/oder OIDC, direkt in der App

Styr meldet selbst an, nicht hinter einem Proxy-Outpost. Zwei Wege,
einzeln oder zusammen, eingestellt über die Umgebung
([env.ts](../app/src/env.ts), zusammengesetzt in
[anmeldung_konfig.ts](../app/src/lib/server/anmeldung_konfig.ts)):

- **Lokale Konten** (`LOKALE_KONTEN`, an, wenn kein OIDC eingerichtet
  ist): Benutzername und Passwort, Argon2id nach OWASP (19 MiB, t=2,
  p=1) im PHC-Format in `benutzer.passwort_hash`
  ([passwort.ts](../app/src/lib/server/passwort.ts)). Fehlversuche
  zählt der Server im Speicher je Name und Adresse (5), je Adresse (20)
  und je Name von überall (50), dann 15 Minuten Sperre, jede weitere
  doppelt so lang. Ein unbekannter Name
  kostet dieselbe Zeit wie ein falsches Passwort.
- **OIDC** (`OIDC_ISSUER` und `OIDC_CLIENT_ID`, Secret freiwillig, ohne
  ist es ein öffentlicher Client mit PKCE): Authorization Code mit PKCE
  über openid-client ([auth.ts](../app/src/lib/server/auth.ts)). Die
  Person hängt an `benutzer.oidc_sub`. Scopes `openid profile email`,
  dazu `offline_access` und bei `OIDC_GRUPPEN` auch `groups`, wenn die
  Discovery es anbietet, oder genau
  `OIDC_SCOPES`.

Wer ein Konto bekommt ([konten.ts](../app/src/lib/server/konten.ts)):

- **Erstes Konto**: Solange `benutzer` leer ist, führt `/anmelden` zu
  `/einrichten`. Lokal legt das Formular das Konto an, mit OIDC die
  erste Anmeldung. Eine Advisory-Sperre in der Transaktion sorgt
  dafür, dass zwei gleichzeitige Versuche genau ein Konto ergeben.
- **Einladung** (Einstellungen › Personen, Tabelle `einladung`): ein
  Link `/einladung/<token>`, sieben Tage gültig, einmal einlösbar,
  gespeichert nur als SHA-256. Mit OIDC reist das Token im Cookie
  `styr_einladung` durch den Ablauf und ordnet die Identität der
  Einladung zu.
- **Über OIDC ohne Einladung**: `OIDC_ANMELDUNG=alle` lässt jede Person
  herein, die der Anbieter durchlässt; `OIDC_GRUPPEN` (Anspruch
  `groups`) und `OIDC_EMAILS` (Adressen oder `@domain`, nur bei
  `email_verified` nicht `false`) schränken das ein bzw. öffnen es bei
  `eingeladen`. Wer schon ein Konto mit diesem `sub` hat, darf immer,
  außer die Person wurde aus dem Haushalt entfernt.

**Personen entfernen** (styr-intern #94, [personen.ts](../app/src/lib/server/personen.ts)):
Jede Person darf jede andere unter Einstellungen › Personen entfernen,
nur sich selbst nicht. Entfernt heißt `benutzer.entfernt_am` gesetzt,
nicht gelöscht: Einkäufe, Buchungen, Rezepte und Essensplan behalten
den Namen, ein Löschen hätte überall „von ?“ hinterlassen. Sitzungen
(Refresh-Token widerrufen), Kurzbefehl-Schlüssel, Mitteilungs-Abos und
ein offener Passwort-Link sind sofort weg; `sitzung_pruefen()`,
`schluessel_pruefen()`, die Anmeldung mit Passwort und `oidc_zulassen()`
lassen eine entfernte Person auch sonst nicht durch, über OIDC selbst
mit `OIDC_ANMELDUNG=alle` nicht (Fehlerseite „Nicht mehr im Haushalt“).
Zurück kommt sie mit „Zurückholen“ oder, bei OIDC, mit einer Einladung.
Scanstationen und das Kalender-Abo gehören dem Haushalt und bleiben.

**Passwort vergessen** (styr-intern #93): Für ein lokales Konto einer anderen
Person erzeugt Einstellungen › Personen einen Link `/passwort/<token>`
(Tabelle `passwort_link`, 24 Stunden, einmal, nur SHA-256 gespeichert,
je Person gilt nur der jüngste). Wer ihn öffnet, setzt ein neues
Passwort; alle Sitzungen der Person enden, auf diesem Gerät ist sie
danach angemeldet, und die Bremse gegen Raten gibt den Namen frei. Einen
Weg per E-Mail gibt es nicht: Styr verschickt keine Post, und im
Haushalt ist immer jemand, der den Link weitergeben kann.

`/anmelden` zeigt nur, was eingerichtet ist: mit OIDC allein leitet es
gleich zu `/anmelden/oidc` weiter, mit lokalen Konten steht das
Formular da und darunter, falls eingerichtet, „Mit {OIDC_NAME}
anmelden“. Was bei OIDC scheitert (Issuer nicht erreichbar,
Rücksprungadresse abgelehnt, `invalid_client`, Uhr falsch, kein Zugang),
landet auf `/anmelden/fehler?grund=…` mit dem, was zu tun ist
([anmeldefehler.ts](../app/src/lib/server/anmeldefehler.ts)), und
ausführlich im Log. Die Discovery wird nur gespeichert, wenn sie
gelang. In der Seitenleiste von Home Assistant ist OIDC kein Weg
hinein: Der Anbieter schickt an `ORIGIN` zurück, die Cookies dafür
liegen aber bei Home Assistant. Dort steht stattdessen, warum es nicht
weitergeht und welche Option der App hilft (`kein_zugang()` in
`lib/ha_app.ts`).

Warum Styr selbst anmeldet: Es nutzt die Identität inhaltlich (wer hat
die Milch eingetragen, wessen Rezept ist das), die PWA braucht lange,
selbst gesteuerte Sitzungen statt `302` auf einen Login-Flow für den
Service Worker, und Push-Mitteilungen landen auf dem Gerät, ohne dass
der Anbieter gefragt wird.

**Sitzungen**: Tabelle `sitzung`, Cookie `styr_sitzung`, **90 Tage**,
verlängert bei Benutzung. `secure` nur, wenn die Anfrage über HTTPS
kam, damit ein erster Start unter `http://<adresse>:3000` geht. In der
Tabelle steht nur der SHA-256 der Sitzungs-ID, wie bei den Schlüsseln.
Wer sein Passwort ändert, beendet alle anderen Sitzungen, und ein
offener Link zum Neusetzen gilt nicht mehr.

**Log:** Drizzle schreibt die Werte einer gescheiterten Abfrage in die
Fehlermeldung. `lib/server/log.ts` nimmt sie heraus, sonst stünden bei
einem Ausfall der Datenbank Refresh-Tokens und Schlüssel im Log. Fehler
deshalb mit `fuers_log()` ausgeben.

**Abmelden** (styr-intern #51) löscht die Sitzung, widerruft ihr
Refresh-Token, wenn die Discovery einen `revocation_endpoint` nennt,
und trägt die Mitteilungen dieses Geräts aus. Danach steht
`/abgemeldet` mit einem Knopf „Anmelden“ da, statt gleich wieder zum
Anbieter zu leiten: Dort lebt die Sitzung meist noch, und man wäre
ohne Rückfrage wieder drin. Abgelaufene Sitzungen löscht Styr stündlich
(styr-intern #53). In der Seitenleiste von Home Assistant steht der Knopf
nur, wenn es eine Sitzung in Styr gibt, also ein Konto von Styr. Wen Home
Assistant anmeldet, der wäre mit dem nächsten Aufruf wieder da.

Neben Personen kommen zwei Dinge ohne Anmeldung hinein: Kurzbefehle mit
`Authorization: Bearer styr_…` (nur `/api/` und `/metrics`) und gekoppelte
Scanstationen mit dem Cookie `styr_station`. Lokal in `npm run dev`
meldet `SCHEIN_BENUTZER` ohne Anmeldung an.

Getestet wird OIDC gegen Keycloak im Container:
`app/werkzeuge/keycloak-test.sh` startet ihn mit
`app/tests/keycloak/realm.json` und spielt Anmeldung, Abgleich und
Widerruf durch.

### 4. Einkaufsliste: Styr führt, Home Assistant spiegelt

**Styr ist die führende Datenquelle.** Änderungen in Styr werden in einer
Richtung nach `todo.einkaufsliste` (`HA_LISTE`) durchgeschrieben, damit
Home Assistant sie etwa per Sprache ansagen kann. Zurück fließt nichts.
Ohne `HA_BASIS` und `HA_TOKEN` ist die Spiegelung aus.

Die doppelte Pflege derselben Liste an zwei Orten ist das
wahrscheinlichste Scheitern einer solchen App. Die Einbahnstraße ist die Antwort darauf: Wer in HA
etwas einträgt, verliert es beim nächsten Abgleich. Das ist gewollt und
muss den Nutzern klar sein.

## Erreichbarkeit

Styr hört im Container auf Port 3000 und spricht selbst nur HTTP. HTTPS
kommt von davor: einem Reverse-Proxy oder `tailscale serve` im
Beispiel [docker/beispiele/tailscale/](../docker/beispiele/tailscale/LIESMICH.md).
`ORIGIN` muss die Adresse sein, unter der Styr im Browser aufgerufen
wird, sonst lehnt SvelteKit Formulare ab. Die Seite sagt dann, was wo
einzutragen ist (`AdressHinweis.svelte`), als Home-Assistant-App mit dem
Namen der Option statt der `.env`.

**In der Seitenleiste von Home Assistant** (Ingress) ist `url.origin`
ohne `ORIGIN` dessen Adresse. Was ein anderes Gerät öffnen soll (Einladung,
Kurzbefehle, Kalender-Abo, Scanstation), baut deshalb nur
`direkte_adresse()` in `lib/server/ingress.ts`: in der Seitenleiste
`ORIGIN`, sonst `url.origin`. Fehlt `ORIGIN` dort, gibt es keine, und
Seite oder Befehl sagen, was zu tun ist. Die Namen der Optionen stehen
einmal in `lib/ha_app.ts`.

Hinter einem Proxy gehört `ADDRESS_HEADER=x-forwarded-for` dazu (bei zwei
Proxys hintereinander `XFF_DEPTH=2`). Sonst sieht Styr nur dessen Adresse,
und zwanzig falsche Passwörter von einem Gerät sperren die Anmeldung für
alle. Ohne Proxy weglassen: Dann könnte jeder eine Adresse erfinden. Aus
demselben Grund den Port nur für den Proxy öffnen
(`STYR_PORT=127.0.0.1:3000`), wenn er auf demselben Rechner läuft.

**Fallstrick beim Sidecar-Muster:** Startet der Sidecar neu, entsteht ein
neuer Netzwerk-Namespace und die App hängt im alten. Beide Container
melden `Up`, die App ist trotzdem tot. Nach einem Neustart des Hosts die
`StartedAt`-Zeiten von App und Sidecar vergleichen und bei Bedarf die App
neu starten (`sidecar_waechter.sh` im Beispiel tut das).

## Push-Mitteilungen

Web Push nach dem VAPID-Verfahren. Auf dem iPhone funktioniert das **nur**,
wenn die Seite über „Zum Home-Bildschirm" installiert ist – im Safari-Tab
gibt es keine Erlaubnisabfrage. Das trifft sich mit dem Zweck, denn genau
so soll Styr auf dem Gerät landen.

Voraussetzung ist ein gültiges Zertifikat. Ohne VAPID-Schlüssel läuft
Styr ohne Mitteilungen, und die Einstellungen zeigen den Punkt nicht.
In der Seitenleiste von Home Assistant auch nicht: Der Service Worker
gehört dort Home Assistant, samt seiner Push-Anmeldung, und Styr rührt
beides nicht an (`push_moeglich()` in `lib/push.ts`). Ein unbrauchbarer
`VAPID_SUBJECT` hält nichts auf: Das steht im Log, und es gilt `https://sty.re`.

**Die Zustellung läuft über den Push-Dienst des Herstellers, nicht über
Styr.** Eine Mitteilung kommt also auch an, wenn Styr nur in einem
privaten Netz erreichbar ist und das Gerät gerade nicht darin. Beim
Antippen öffnet sich die App und braucht dann den Weg zu Styr, sonst
sieht man die Meldung, kommt aber nicht hinein.

**Der Tipp auf iPhone und iPad** (seit 2026-12-27): Der Service Worker
nennt iOS mit `navigate` die Adresse, und iOS öffnet sie selbst. Über
`notificationclick` geht der Tipp dort verloren, sobald Styr schon läuft
([WebKit 268797](https://bugs.webkit.org/show_bug.cgi?id=268797)); andere
Browser nehmen diesen Weg weiter. Lag Styr stundenlang im Hintergrund,
lässt iOS manchmal auch die Adresse fallen. Darum fragt die Seite, wenn
sie wieder nach vorn kommt, den Server (`/push/zuletzt`), was dieses
Gerät seitdem bekam, und bietet das Neueste an, das nicht mehr in der
Mitteilungszentrale liegt (`lib/angetippt.ts`). Der Server hält das nur
im Speicher. Ein Zwischenspeicher im Service Worker hilft nicht: Eine
über ihr Symbol geöffnete App sieht ihn auf iOS nicht.

**Gleiche Marke ersetzt auf iOS nichts.** Der Service Worker nimmt die
vorige deshalb selbst weg. In den ersten 30 Sekunden lässt iOS das nicht
zu.

## Service Worker: Push und ein enger Offline-Weg (2026-12-05)

Bis 2026-12-05 diente der Service Worker nur den Mitteilungen. Seitdem
hält er zusätzlich die Hülle einer Fassung und **nur die
Einkaufsliste** vor. Die gemerkte Liste erscheint nur, wenn der Server
nicht oder nicht binnen 4 s antwortet, und trägt dann immer ihren
Stand. Daten (`__data.json`, Formulare, `/live`) gehen nie über den
Speicher. Abmelden und Anmeldeseiten löschen die gemerkte Liste.
Begründung und Grenzen: [oberflaeche.md](oberflaeche.md) ›
Offline-Mittelweg. Was bei Neustart und Funkloch geschieht:
[stoerungen.md](stoerungen.md).

## Essensplan: vergleichen, nicht abbuchen

Entschieden am 2026-11-17, gelockert am 2026-12-14.

**Styr bucht beim Kochen nichts von selbst vom Vorrat ab.** Ein Plan ist eine
Absicht, kein Beleg: Es wird improvisiert, die Hälfte bleibt übrig,
jemand kocht etwas anderes. Ein Vorrat, der sich selbst leert, stimmt
nach zwei Wochen nicht mehr – und ein Vorrat, dem man nicht traut, wird
nicht gepflegt. Der Vorrat sagt, was da ist. Was verbraucht ist,
bestätigt seit dem 2026-12-14 ein Mensch nach dem Kochen, siehe „Nach
dem Kochen abbuchen“.

**Der Einkaufszettel entsteht auf Knopfdruck**, nicht laufend. Wer ein
Rezept in den Plan zieht, plant erst einmal nur – eine Liste, die sich
dabei ungefragt füllt und beim Umplanen den alten Kram behält, ist
schlimmer als gar keine. Der Knopf zeigt vorher, was er eintragen
würde.

**Mengen werden nicht umgerechnet.** Verglichen wird je Lebensmittel
**und Einheit**: „500 g Mehl“ gegen „1 Packung Mehl“ ergibt *andere
Einheit*, nicht eine geratene Zahl. Dasselbe gilt beim Zusammenzählen
mehrerer Rezepte – zwei Zeilen sind ehrlicher als eine falsche Summe.
Eine Umrechnungstabelle (Packung → Gramm) wäre denkbar, braucht aber
Angaben je Lebensmittel; erst wenn sich im Alltag zeigt, dass es stört.
Andere Portionen sind davon nicht betroffen: Da bleibt die Einheit
dieselbe, siehe „Rezepte als Dokument aus Schritten“.

**Eine Ausnahme: das Gewicht aus dem Code** (entschieden am
2026-12-18, styr-intern #83). Ein GS1-Code nennt das Gewicht immer in kg (310n) und
das Volumen in l (315n). Wird das Produkt in g oder ml geführt, rechnet
`in_einheit()` in [menge.ts](../app/src/lib/menge.ts) es beim Scan um –
es verschiebt sich nur das Komma. Nur dort; `gleiche_einheit('g', 'kg')`
bleibt falsch, Vorrat, Essensplan und Rezepte halten g und kg weiter für
zwei Einheiten. Verworfen: g und kg überall gleich (größerer Eingriff in
Vergleich und Summen) und Frischware nur in kg (Hack und Käse stehen in
Rezepten in g).

## Rezepte als Dokument aus Schritten (2026-12-23)

Bis dahin war die Zubereitung ein freier Text. Schritte, Zutaten je
Schritt, Zeiten und Fotos wurden bei jedem Anzeigen daraus gelesen. Für
einen Editor, der einen Schritt als Seite zeigt, für andere Portionen,
Rezepte im Rezept und einen Zeitplan reicht Raten nicht. Jetzt ist ein
**Schritt ein Datensatz und eine Seite**, im Editor, im Kochmodus und an
der Waage gleich (`rezept_schritt`), und seine Zutaten hängen an ihm.

- **Ein Weg hinein:** `dokument_sichern()` in
  [rezept_dokument.ts](../app/src/lib/server/rezept_dokument.ts) schreibt
  das ganze Rezept. Einzelne Änderungen je Feld wären mehr Wege, die sich
  widersprechen können, und Rückgängig ist mit ganzen Dokumenten leicht.
  Wer eine alte `version` schickt, bekommt 409 mit dem aktuellen Stand.
- **Ids vergibt, wer den Eintrag anlegt.** So kann der Editor ohne Netz
  weiterarbeiten. Eine Id, die zu einem anderen Rezept gehört, wird
  abgelehnt, ein fremdes Foto fällt weg.
- **Ein Weg zum Lesen fürs Kochen:** `rezept_entfalten()` in
  [rezept_entfalten.ts](../app/src/lib/server/rezept_entfalten.ts) setzt
  Rezepte im Rezept an ihre Stelle und rechnet auf die Portionen um.
  Kochmodus, Waage, Bedarf, „Was kann ich kochen“, Verbrauch und
  Schnittstelle benutzen nur das. Was aus einem anderen Rezept kommt,
  hat eine Id, die sich aus dem Weg dorthin ergibt. Sie ist immer
  dieselbe und auch dann eindeutig, wenn dasselbe Rezept zweimal
  drinsteckt.
- **Rezepte im Rezept** höchstens fünf Ebenen tief, zusammen höchstens
  500 Schritte, keins in sich selbst. Wird das innere gelöscht, bleibt
  außen ein Schritt mit seinem Namen. Ein Entwurf lässt sich nicht
  einsetzen.
- **Grenzen gelten für das, was dazukommt.** Ein altes Rezept, das beim
  Umzug schon mehr als 200 Schritte hatte, lässt sich weiter bearbeiten,
  nur nicht verlängern (`grenzen_fuer()`).
- **Dieselbe Zutat in zwei Schritten sind zwei Zeilen.** Listen zählen
  sie zusammen, solange die Einheit gleich ist.
- **Fassungen:** Festgehalten wird der Stand davor, wenn die letzte
  Änderung über 30 Minuten her ist, von jemand anderem kam oder einen
  anderen Anlass hatte (`rezept_fassung`). Dafür merkt sich `rezept`, wer
  zuletzt gesichert hat und wozu.
- **Fotos** werden erst gelöscht, wenn weder das Rezept noch eine
  Fassung sie nennt und sie älter als einen Tag sind. Der Tag Abstand
  gilt dem Hochladen vor dem Sichern und dem Rückgängig danach.
- **Entwürfe** stehen nur in der Übersicht unter „Entwürfe“, nicht in
  „Was kann ich kochen“, im Essensplan, an der Waage oder in der
  Schnittstelle, und kochen lassen sie sich nicht. Ihre Seite führt in den
  Editor. Ein leerer wird beim
  Verlassen gelöscht, geprüft und gelöscht in einem Zug.
- **Zusammengeführte Lebensmittel** erhöhen die Version der Rezepte, die
  das alte nannten. Sonst schriebe ein offener Editor es zurück.

**Der Editor hält das ganze Dokument** und sichert es laufend
([oberflaeche-rezepteditor.md](oberflaeche-rezepteditor.md)). Bei 409 führt
er zusammen, Schritt für Schritt. Feld für Feld zu mischen ergäbe Sätze, die
niemand geschrieben hat, und ein gemeinsames Schreiben Zeichen für Zeichen
(CRDT) lohnt für einen Haushalt nicht. Alle Stände für Rückgängig ziehen
mit um, wenn der Server etwas ergänzt oder jemand anderes sichert.

**Portionen rechnet Styr um** (am 2026-12-14 verworfen, jetzt gebaut).
Der Einwand von damals war, dass in vielen Rezepten das Wasser nur im
Text steht. `text_umrechnen()` in
[portionen.ts](../app/src/lib/portionen.ts) rechnet diese Mengen mit.
Zeiten und Temperaturen bleiben. Die Kochsitzung trägt die Portionen,
damit alle Geräte und die Waage dasselbe zeigen, und `gekocht` merkt sie
sich fürs Abbuchen. Ein Eintrag im Essensplan kann eigene haben, dann
rechnet der Bedarf damit und das Kochen am selben Tag beginnt damit.
Größen bleiben stehen: „je 100 g“, „Kugeln zu 80 g“, „pro Person“, „5 l
Topf“. Gezähltes ohne Einheit („3 Eier“) rechnet mit, wenn die Zutaten des
Schritts es genauso nennen.

**Der Umzug** ([rezept_umzug.ts](../app/src/lib/server/rezept_umzug.ts))
läuft beim Start im Server, nicht in `migrate.ts`: Er braucht dieselben
Leser wie der Import, und die gibt es im Container nur im gebauten
Server. Je Satz ein Schritt, die
Zutat beim ersten Satz, der sie nennt. Der alte Text, die Reihenfolge der
Zutaten und die Stellen der Fotos stehen danach in der ersten Fassung
(„Vor der Umstellung“, `inhalt.vor_dem_umzug`). `rezept.anleitung` sowie
`nr` und `schritt_text` am Foto bleiben als Spalten, denn die Migration
läuft vor dem Umzug, und ein Foto ohne Schritt behält seine Stelle. Sie
können gehen, wenn keine Instanz von vor dem 2026-12-23 mehr umziehen
muss.

## Rezeptbilder: in der Datenbank, nicht im Dateisystem

Entschieden am 2026-11-17. Alle Fotos eines Rezepts liegen als `bytea` in
der Tabelle `rezept_schritt_bild`, nicht als Datei in einem Volume. Bis
2026-12-23 hatte das Titelbild eine eigene Tabelle und einen eigenen Weg
am Dokument vorbei, ohne Version: Ein alter Tab konnte das neue löschen.
Seit Migration 0036 ist es das Feld `bildId` im Rezeptdokument
(`rezept.bild_id`), mit derselben Version, denselben Fassungen, Varianten
und Aufräumregeln wie die Schrittfotos.

**Der Grund ist die Sicherung.** Ein täglicher `pg_dump` ist einzeln
zurückspielbar – das ist der Weg, der im Alltag wirklich benutzt wird.
Ein Bilderverzeichnis wäre davon nicht erfasst, sondern nur von einer
Sicherung des ganzen Hosts: mit Verzug, nur im Ganzen, und ohne dass
Rezept und Bild garantiert zum selben Stand gehören. Im Dump sind sie
untrennbar dasselbe.

Der übliche Einwand gegen Bilder in der Datenbank – aufgeblähte Dumps,
Speicherdruck – trifft bei dieser Größenordnung nicht: Der Browser
verkleinert jedes Bild vor dem Hochladen auf höchstens 1600 px und
JPEG (`app/src/lib/bild.ts`), ein Rezeptbild wiegt damit 25 bis 400 kB.
Bei fünfzig Rezepten wächst der Dump um einen niedrigen zweistelligen
Megabyte-Betrag. Das ist weniger, als ein zweiter Sicherungsweg an
Aufmerksamkeit kostet.

Zwei Vorkehrungen gehören dazu: Das Bild steht in einer **eigenen
Tabelle**, damit die Rezeptliste es nicht versehentlich mitlädt – sie
fragt nur, *ob* es eins gibt, und holt es über `/rezepte/<id>/bild`.
Und diese Route trägt ein ETag aus der Zeilen-Id, sodass der Browser
nach dem ersten Mal nur noch kurz nachfragt.

Sollte Styr eines Tages Fotostrecken je Rezept führen, ist das neu zu
bewerten. Für ein Bild je Rezept im Haushalt ist es der einfachere Weg.

## Abgrenzung zu Home Assistant

| Bereich | Wer führt | Weg |
|---|---|---|
| Einkaufsliste | **Styr** | Einbahnstraße nach `todo.einkaufsliste` |
| Rezepte, Vorräte | **Styr** | HA kennt sie nicht |
| Kalender, Müllabfuhr, Arbeitstage | **HA** | Styr liest höchstens mit |
| Haustechnik, Automationen, Push aus dem Haus | **HA** | unverändert |

Styr wird **kein** zweites Home Assistant. Alles, was mit Geräten und
Sensoren zu tun hat, bleibt drüben.

## Avatare: abgeglichen statt verlinkt (2026-12-04)

Bis dahin übernahm Styr bei der Anmeldung nur die Adresse aus
`picture`, und der Browser lud das Bild direkt beim Anbieter.
Bei 90-Tage-Sitzungen blieb ein altes Bild wochenlang stehen, und war
der Anbieter nicht erreichbar, gab es nur die Initiale. Jetzt, wie in der
Torterei ([abgleich.ts](../app/src/lib/server/abgleich.ts)):

- Der Server holt das Bild und legt die Bytes in `benutzer_bild` ab
  (eine Zeile je Benutzer, `bytea`, damit es im täglichen Dump
  steckt). Styr liefert es unter `/benutzerbild/[id]?v=<Zeitpunkt>`
  aus, ein Jahr cachebar. Die Adresse ändert sich nur, wenn sich die
  Bytes ändern. Ohne diesen Vergleich luden alle Geräte täglich ein
  „neues“ Bild, weil manche Anbieter keinen ETag schicken.
- Einmal am Tag (beim ersten Seitenaufruf nach 24 h, im Hintergrund)
  holt Styr mit einem Refresh-Token die Userinfo und gleicht Name,
  E-Mail und Bild ab, nur für Personen mit `oidc_sub`. Dafür braucht
  es den Scope `offline_access`. Rotiert der Anbieter das Token,
  speichert Styr das neue in `sitzung.refresh_token`.
- Ein selbst hochgeladenes Bild (Einstellungen › Profil, im Browser
  auf 512 px verkleinert) steht mit `benutzer_bild.eigen`; der Abgleich
  überschreibt und löscht es nie. Wird es entfernt, kommt das Bild vom
  Anbieter wieder.
- Ohne Token (alte Sitzungen) holt Styr nur das Bild neu. Scheitert
  der Abgleich, bleibt alles stehen und er wird frühestens nach einer
  Stunde wiederholt (styr-intern #52; vorher galt er sofort wieder als fällig
  und lief bei jeder Anfrage). Scheitert die Userinfo, gilt der
  Abgleich als gescheitert, auch wenn das Bild kam. Nichts davon darf
  eine Seite kaputt machen.
- Welches Token (styr-intern #53): das der jüngsten noch gültigen Sitzung.
  Lehnt der Anbieter es ab (`invalid_grant`: abgelaufen, widerrufen,
  Konto gesperrt), löscht Styr es aus der Sitzung und versucht das
  nächste. Die Sitzung selbst bleibt, ebenso die Kurzbefehl-Schlüssel
  (Entscheidung vom 2026-12-06, styr-intern #54): `invalid_grant` kommt
  auch, wenn ein Token nur abgelaufen ist oder beim Rotieren eine
  Antwort verloren ging, und dann soll niemand rausfliegen. Wer ein
  Gerät verliert oder ein Konto sperrt, beendet die Sitzungen in Styr
  per SQL (`delete from sitzung where benutzer_id = …`).

## Kryptografie und Quantencomputer (Stand 2026-12-06)

Gemessen an einer laufenden Instanz für styr-intern #56. Entscheidend ist „heute
mitschneiden, später entschlüsseln“, also der Schlüsseltausch für
Daten, die den Haushalt verlassen.

| Was | Stand | Gemessen |
|---|---|---|
| Tailscale-Sidecar (Beispiel) | 1.106.3, ML-KEM-768 im WireGuard-Handshake, wenn die Gegenseite auch 1.106.3 hat | `tailscale version` im Container |
| TLS von `tailscale serve` | bietet `X25519MLKEM768` an | `openssl s_client -groups X25519MLKEM768:X25519` (OpenSSL 3.5.5) |
| Ausgehend aus Node (OIDC-Anbieter, Push-Dienste von Apple, Google und Mozilla, Rezeptimport) | handelt überall `X25519MLKEM768` aus | `tls.connect` im Container, `getEphemeralKeyInfo()`; Node 26.13.1 mit OpenSSL 3.5.9 |
| Sitzungs-ID, API-Schlüssel, Kalender-Token, PKCE | symmetrisch oder Zufall ab 192 Bit, unkritisch | Code |
| Web Push (RFC 8291) | Nutzlast mit ECDH P-256 verschlüsselt, VAPID ES256 – legt der Standard fest | – |
| Sicherung | Dumps unverschlüsselt, wie der Dienst `sicherung` sie schreibt | – |

Ob Safari und Chrome am Gerät hybrid aushandeln, lässt sich nur dort
prüfen; der Server bietet es an. Zertifikat und ID-Token bleiben
klassisch signiert, das ist kein Mitschnitt-Problem.

**Entschieden am 2026-12-06: beides bleibt, wie es ist.**
Die Push-Nutzlast (über den Push-Dienst des Herstellers, etwa „Heute:
Linsen-Dal“) bleibt mit Inhalt; eine Mitteilung ohne Inhalt wird nicht
gebaut. Die Dumps bleiben unverschlüsselt und sind nur für den lesbar, dem
der Ordner gehört (styr-intern #50). Wer das neu bewertet: symmetrisch verschlüsseln (`age` mit
Passphrase oder die Schlüsseldatei des Sicherungssystems), nie mit
klassischem öffentlichem Schlüssel.

## Zahlen nach VictoriaMetrics (2026-12-04)

Styr schickt jede Minute Zahlen im Prometheus-Textformat an
`METRIK_URL`, etwa `http://victoriametrics:8428/api/v1/import/prometheus`
([metriken.ts](../app/src/lib/server/metriken.ts)). Ohne `METRIK_URL`
ist das aus. Seit dem 2026-12-22 holt sich Prometheus dieselben Zahlen
auch selbst ab, unter `/metrics` auf dem Port der App:

```yaml
scrape_configs:
  - job_name: styr
    scheme: https
    authorization:
      credentials: styr_…
    static_configs:
      - targets: ['styr.example.org']
```

Ohne Schlüssel gibt es 401. Es genügt der kleinste, Bereich `liste`:
Prometheus braucht keinen Vollzugriff, und wer die Einkaufsliste lesen
darf, erfährt aus den Zahlen nichts Neues. Nur einen der beiden Wege
benutzen, sonst steht alles doppelt da.

Es sind nur Zahlen: Länge der Liste, knapper und abgelaufener Vorrat, geplante
Essen und so weiter (`styr_aufgaben_*` gibt es seit 2026-12-06 nicht
mehr). Namen von Lebensmitteln oder Personen kommen nie in ein Label. `styr_metriken_zeitstempel`
zeigt die Frische; darauf lässt sich ein Alarm bauen, der nach
15 Minuten ohne Zahlen meldet.

**Fallstrick:** In rohem `` sql`…` `` nimmt postgres.js (Betrieb) kein
`Date` als Parameter an, PGlite (Tests) schon. Zeitpunkte deshalb als
ISO-Text mit `::timestamptz` übergeben. Die Tests merken das nicht.

## Zeitzone

Der Container läuft seit dem 2026-12-04 mit `TZ=Europe/Berlin`
(Dockerfile, mit `tzdata`). `termine.ts` rechnet „heute“ mit Ortszeit.
Unter UTC war der Essensplan bis 1 Uhr nachts (im Sommer bis 2 Uhr)
noch beim Vortag.

## Löschen mit Rückgängig

Gelöscht wird sofort und richtig. Es gibt keinen Papierkorb und keine
Spalte `geloescht_am`, die jede Abfrage mitdenken müsste. Die
Löschaktion gibt die gelöschten Zeilen zurück. Tippt man auf
„Rückgängig“, schickt der Browser sie an `?/wiederherstellen`, und sie
kommen mit derselben ID wieder hinein
([rueckgaengig.ts](../app/src/lib/server/rueckgaengig.ts)). Was in der
Zwischenzeit wieder angelegt wurde, wird nicht überschrieben
(`on conflict do nothing`). Nur Spalten der Tabelle werden übernommen,
höchstens 200 Zeilen.

## Morgenmitteilung (2026-12-04, aufs Essen umgebaut 2026-12-06)

`lib/server/morgen.ts`, gestartet im `init`-Hook, nur wenn VAPID
eingerichtet ist. Ein Zeitgeber schaut jede Minute, wer
`melden_morgens` an hat, dessen `morgens_um` erreicht ist und für den
`morgens_gesendet_fuer` noch nicht heute ist. Den Tag vermerkt ein
bedingtes `UPDATE … RETURNING` **vor** dem Versand: Laufen nach einem
Neustart kurz zwei Prozesse, schickt nur einer. Der Tag wird auch
vermerkt, wenn nichts geplant ist – ein Essen, das mittags dazukommt,
löst keine Meldung mehr aus. Läuft der Container zur Uhrzeit nicht,
kommt die Meldung beim nächsten Blick bis Mitternacht nach.

Inhalt: das Essen von heute (`essen_am`) und was dafür fehlt
(`bedarf_fuer([heute])`, dieselbe Rechnung wie die Kachel unter Heute).
Ohne Essen keine Mitteilung – **außer etwas läuft heute oder morgen ab**
(styr-intern #86, entschieden am 2026-12-18). Das ist ein eigener Anlass, aber
keine zweite Mitteilung: Mit Essen steht darunter „Bald verbrauchen: Lauch
(heute), Quark (morgen)“, ohne Essen heißt der Titel „Heute verbrauchen:
Lauch“, und der Tipp führt zum Vorrat. Es zählen Verbrauchsdaten und von
Hand eingetragene Daten, nicht das MHD aus dem Code und kein Datum, von dem
nur der Monat bekannt ist (`morgen_bald()` in `lib/bald.ts`). Bewusst in
Kauf genommen: Im Vorrat stehen fast nur von Hand eingetragene Daten, die Mitteilung
kommt damit an den meisten Tagen. „Heute“ ist der Berliner Tag aus `Intl`
(`tag_berlin`), unabhängig von der Zeitzone des Prozesses.

Bis 2026-12-06 meldete der Morgen fällige Aufgaben, und es gab die Zahl
am Symbol (`zahl_am_symbol`) und die Meldung beim Zuschieben
(`melden_zuschieben`). Beide Spalten und die Tabelle `aufgabe` hat
Migration 0016 entfernt. Das Layout nimmt eine alte Zahl am Symbol
beim Öffnen weg (`clearAppBadge`).

## Kalender-Abo (2026-12-04)

`lib/server/kalender_abo.ts`, Muster und ICS-Teil aus der Torterei.
**Eine** Adresse für den ganzen Haushalt, der Token (192 Bit,
base64url) steht in `haushalt.kalender_token` – eine Tabelle mit genau
einer Zeile (`CHECK (id = 1)`), Platz für weitere Haushaltswerte.
`/kalender/abo/` ist in `hooks.server.ts` ohne Sitzung offen, weil die
Kalender-App keine hat; der Token wird zeitkonstant verglichen, eine
falsche oder beendete Adresse liefert 404. Inhalt: der Essensplan ab
60 Tagen zurück (bis 2026-12-06 auch offene Aufgaben mit Termin), ganztägig und „frei“
(`TRANSP:TRANSPARENT`), nie Einkaufsliste oder Vorrat. Die UID hängt an
der Zeile (`essen-<id>@styr.cj`), so bleibt ein Termin beim Verschieben
derselbe. Ist Styr nur in einem privaten Netz erreichbar, kommt iCloud
nicht heran; abonniert wird dann „Auf meinem iPhone“. Jeder Abruf steht mit 200/404 und User-Agent im Log,
ohne Token.

Seit 2026-12-06 (styr-intern #35, #36): „Abo einrichten“ behält eine schon
geltende Adresse, nur „Neue Adresse erstellen“ ersetzt sie.
`LAST-MODIFIED` kommt aus `geaendert_am` (an `essensplan` und
`rezept`, von Drizzle per `$onUpdate` gepflegt – wer an Drizzle
vorbei per SQL ändert, muss die Spalte selbst setzen), `SEQUENCE` sind
die Sekunden vom Anlegen bis dorthin.

## Rezeptimport: nur JSON-LD, nur öffentlich (2026-12-04)

Gelesen wird **nur** das schema.org-`Recipe` aus
`<script type="application/ld+json">`, kein HTML-Gerüst. Das steht auf
fast jeder Rezeptseite (für Suchmaschinen) und ändert sich nicht mit
jedem Relaunch. Eine Seite ohne `Recipe` bekommt eine klare Absage
statt eines geratenen Rezepts.

Zutaten, die nach einem Satz aussehen („Salz und Pfeffer“, „Öl zum
Braten“), werden **Freitext** statt Lebensmittel. Sonst füllte jeder
Import die Vorschläge beim Tippen und den Vorratsabgleich mit
Halbsätzen.

Der Server holt die Seite aus seinem Container. Damit das kein Weg ins
Heimnetz oder in ein Tailscale-Netz ist, wird jeder Name vor dem Abruf
aufgelöst und private, Loopback-, Link-Local- und Tailscale-Adressen
(100.64/10) sowie MagicDNS-Namen von Tailscale, `*.local` und `*.lan`
werden abgelehnt, bei jeder Weiterleitung neu. Verbunden wird nur mit der
Adresse, die geprüft ist (`abruf.ts`, `node:http` mit eigenem `lookup`,
seit 2026-12-27): `fetch` löste den Namen ein zweites Mal auf, und ein
Nameserver könnte dann anders antworten. Das Auflösen zählt zur Frist.
Höchstens 4 MB Seite, 3 MB Bild, 10 s. Die Kennung ist allgemein
(`Styr-Rezeptimport/1.0`), ohne Angaben über den Haushalt. Das Bild
wird unverändert gespeichert (meist JPEG oder WebP, ein paar hundert
Kilobyte); ein SVG wird nicht übernommen.

Ein kaputtes Zeichen hält den Import nicht auf, ein zu langer Satz geht in
mehreren Schritten weiter. Was über 300 Zutaten oder 200 Schritte
hinausgeht, nennt ein Hinweis.

## Einräumen: nur, was der Vorrat führt (2026-12-04)

„Einräumen“ nach dem Einkauf ([einraeumen.ts](../app/src/lib/server/einraeumen.ts))
bucht Abgehaktes auf den Vorrat – aber nur auf **vorhandene**
Vorratszeilen. Sonst bekäme jedes einmal gekaufte Brot und jeder
Blumenstrauß eine Vorratszeile, und der Vorrat wäre nach drei
Einkäufen unbrauchbar. Wer etwas im Vorrat führen will, legt es dort
einmal an; danach füllt jeder Einkauf es auf.

Wie beim Essensplan wird **nicht umgerechnet**: „1 Packung Butter“
landet nicht auf „250 g Butter“. Ein Posten ohne Menge zählt als 1,
aber nur bei zählbaren Einheiten – „Butter“ ohne Menge auf Gramm zu
buchen hieße 1 g. Was sich so nicht buchen lässt, wird trotzdem
weggeräumt, und der Hinweis sagt, wie viel davon in den Vorrat ging.

**Ausnahme seit 2026-12-06:** Die Scanstation legt Vorratszeilen an.
Wer einen Code zuordnet, will das Ding im Vorrat führen. Siehe
„Scanstation“.

**Vom Kassenbon (2026-12-26)** gilt dieselbe Regel: Er füllt auf, was der
Vorrat führt, und Neues nimmt auf, wer es einmal sagt. Gelesen wird der Bon
von einer anderen App, Styr bekommt Namen und Mengen, keine Preise. Verworfen:
in Styr lesen (Kvit hat Bild, Texterkennung und Modell schon), und jede Zeile
ungefragt anlegen. Gebucht wird höchstens, was über Liste, Station oder Hand
noch nicht eingeräumt ist ([kassenbon.md](kassenbon.md)).

## Scanstation (2026-12-06)

Ein Handscanner im HWR bucht Vorrat ein und aus
([scanstation.md](scanstation.md), alle Entscheidungen mit Issue).
Grundsätzlich daran:

- **Ein Journal für den Vorrat.** Jede Mengenänderung läuft über
  `buchen()` ([vorrat.ts](../app/src/lib/server/vorrat.ts)) und
  hinterlässt eine Zeile in `vorrat_buchung`: Station, Plus/Minus und
  Einräumen der Liste. Damit lässt sich jede Buchung genau einmal
  zurücknehmen, ohne dass der Browser sich etwas merken muss. Ein
  Schlüssel vom Gerät verhindert Doppelbuchungen beim Nachsenden. Nie
  unter null, gerundet auf drei Stellen.
- **Die Station füllt die Liste selbst**, wenn ein Scan die
  Mindestmenge unterschreitet. Das ist der eine Fall, in dem Styr
  ungefragt einträgt. Er ist eng gefasst: nur beim Unterschreiten,
  nicht wenn es schon auf der Liste oder im Wagen ist.
- **Ein Dritter: Open Food Facts.** Unbekannte Codes gehen einmal an
  `world.openfoodfacts.org`, über denselben geprüften Abruf wie der
  Rezeptimport ([abruf.ts](../app/src/lib/server/abruf.ts)). Über die
  Zeit ist das ein Abbild des Einkaufs bei einem Dritten. Bewusst in
  Kauf genommen, weil an der Station niemand tippen soll. Seit dem
  2026-12-06 holt der Server dabei auch das Produktfoto von
  `images.openfoodfacts.org` und legt es in `produkt_bild` ab; die
  Geräte laden Fotos nur bei Styr ([scanstation.md](scanstation.md),
  „Produktfotos“). Die Fotos stehen unter CC BY-SA, die Anzeige nennt
  die Quelle.
- **Mengen werden weiter nicht umgerechnet.** Ein Code bucht in seiner
  Einheit; passt keine Zeile, entsteht eine daneben.

## Chargen im Vorrat (2026-12-18, styr-intern #80, #81)

Eine Vorratszeile hält Packungen mit verschiedenem Datum. Seit dem
2026-12-18 führt `vorrat_charge` sie getrennt
([chargen.ts](../app/src/lib/server/chargen.ts)); gewählt wurde „styr-intern #80
mit den Buchungsregeln aus styr-intern #81“. Die Oberfläche dazu (styr-intern #84) kam am selben
Tag ([oberflaeche-vorrat.md](oberflaeche-vorrat.md) › Haltbarkeit je
Packung).

- **Die Zeile bleibt die Summe.** `vorrat.menge` und `vorrat.haltbar_bis`
  stehen weiter an der Zeile, als Summe der Chargen und frühestes Datum
  mit Bestand, in derselben Transaktion nachgeführt. Essensplan,
  Kochvorschläge, Zähler und Metriken lesen sie unverändert. Die
  Alternative, ein Datum je Zeile und beim Einräumen das frühere
  behalten, stimmt nach der ersten Entnahme nicht mehr.
- **Eine Charge ist Datum, Art, Monatsmerker und Los.** Eine Packung mit
  Seriennummer ist immer eine eigene; dieselbe Seriennummer zweimal
  eingeräumt bucht einmal („Diese Packung ist schon im Vorrat“).
- **Entnommen wird die älteste zuerst**, Chargen ohne Datum dahinter
  nach Einräumdatum. Trägt der Code Datum, Los oder Seriennummer, genau
  diese Charge. Das ist eine Annahme über das Regal, keine Gewissheit.
- **Das Journal trägt die Chargen mit** (`vorrat_buchung.chargen`, JSON
  mit allen Merkmalen). So legt Rückgängig eine geleerte, gelöschte
  Charge mit derselben Id wieder an, und eine Entnahme über zwei Chargen
  geht als Ganzes zurück. JSON statt einer Zwischentabelle, weil es nur
  gelesen wird, um genau diese eine Buchung umzukehren.
- **Selbstheilend statt streng.** Weicht die Summe der Chargen von der
  Zeile ab (Zeile von vor der Migration, Testdaten, Rückgängig einer
  Seite, die vor dem Einspielen geladen wurde), gleicht `angleichen()` sie
  vor der nächsten Buchung an. Ein Trigger in der
  Datenbank wäre strenger, hätte aber jede Testzeile und jede alte Seite
  mit einem Fehler beantwortet.
- **Packungen von Hand** (styr-intern #84) gehen denselben Weg: Menge und Löschen
  über `buchen()` mit `chargeId`, also mit Journal und Rückgängig; Datum
  und Art über `merkmale_setzen()`, das keine Menge bewegt und deshalb
  nicht ins Journal schreibt. Trifft das neue Datum eine gleiche Charge,
  werden beide eine.
- **Der Code wird auf dem Server gelesen.** Station und Kamera schicken
  den gelesenen GS1-Text mit (`gs1`), der Server zerlegt ihn selbst
  (`charge_lesen()` in [gs1.ts](../app/src/lib/gs1.ts)) und nimmt ihn
  nur, wenn die GTIN stimmt. Die Adresse im Digital Link ruft Styr nach
  wie vor nie auf.

## Namen und Codes korrigieren (2026-12-06)

Open Food Facts irrt, der Namensvorschlag rät daneben, und beim
Zuordnen tippt man schnell auf Sichern. Am 2026-12-06 entstanden so
„1 Liter“ (Coca-Cola) und „Kartoffelknödel“ (Semmelknödel); beheben
ging nur per SQL. Seitdem:

- **Umbenennen gilt überall** (Vorrat, Liste, Rezepte, Spiegel in Home
  Assistant). Ist der Name schon vergeben, auch in Ein- oder Mehrzahl,
  wird nicht still umbenannt, sondern gefragt, ob die beiden
  **zusammengeführt** werden.
- **Zusammenführen ist der einzige Weg**, aus zwei Lebensmitteln eins
  zu machen ([zusammenfuehren.ts](../app/src/lib/server/zusammenfuehren.ts)).
  Das Ziel behält Name, Kategorie, Laden und Einheit. Vorratszeilen mit
  gleichem Ort und gleicher Einheit werden über `buchen()` zusammengelegt,
  damit das Journal stimmt; offen bleibt höchstens ein Posten auf der
  Liste. Kein Rückgängig, deshalb eine Rückfrage davor.
- **Waisen nur nach einer Code-Änderung löschen.** Hängt nach dem
  Umhängen eines Codes nichts mehr am alten Lebensmittel (zurückgenommene
  Buchungen zählen nicht), geht es weg. Global wird nicht aufgeräumt:
  Lebensmittel aus der Einkaufsliste ohne Bezug sind gewollter Wortschatz
  für die Vorschläge beim Tippen. Nach „Code löschen“ bleibt es ebenfalls,
  sonst ginge dessen Rückgängig nicht.
- **Alle Codes an einer Stelle** unter `/vorrat/codes`, bewusst nicht
  unter `/vorrat/station/`: Das gekoppelte Gerät im HWR darf dort alles
  (`station_darf()`), Umbenennen und Umhängen gehören Personen.

## Live-Abgleich (2026-12-04)

Die Einkaufsliste wird von zwei Leuten gleichzeitig benutzt: eine
trägt zu Hause ein, einer hakt im Laden ab. Deshalb hält jede offene
Einkaufsliste einen Ereigniskanal `GET /live` (Server-Sent Events,
[live/+server.ts](../app/src/routes/live/+server.ts)).

- **Nur ein Signal, kein Inhalt.** Der Kanal sagt „liste hat sich
  geändert“, die Seite lädt ihre Daten mit `refreshAll()` wie beim
  Ziehen zum Aktualisieren. Es gibt keinen zweiten Weg, auf dem Zeilen
  zur Seite kommen, und nichts, was auseinanderlaufen kann.
- **SSE statt WebSocket.** Eine Richtung reicht, es ist gewöhnliches
  HTTP, auch durch `tailscale serve` (reicht `text/event-stream`
  ungepuffert durch; ein anderer Reverse-Proxy darf nicht puffern), und der Browser verbindet
  sich selbst neu. Ein `puls` alle 25 s hält die Leitung wach. Was
  geschieht, wenn sie abreißt: [stoerungen.md](stoerungen.md).
- **Im Speicher des einen Prozesses**
  ([lib/server/live.ts](../app/src/lib/server/live.ts)). Styr läuft als
  ein Container; bei einem Neustart reißen die Kanäle ab, und die Seite
  verbindet sich neu und lädt einmal nach. Für mehrere Prozesse bräuchte
  es `LISTEN/NOTIFY` in Postgres – erst dann.
- **Jede Änderung an `einkaufsposten` ruft `liste_geaendert()`**, das
  nach HA spiegelt und den Kanal benachrichtigt. Nicht mehr
  `liste_spiegeln()` direkt aufrufen.
- **Die eigene Änderung kommt auch zurück** und löst ein überflüssiges
  Nachladen aus. Bewusst: Eine Absenderkennung durch jedes Formular zu
  reichen kostete mehr Übersicht als die paar Kilobyte.
- **Nicht mitten in einer Handlung** ([lib/live.ts](../app/src/lib/live.ts)):
  Bei offenem Dialog oder mit dem Finger auf dem Glas wartet das
  Nachladen. Ein fokussiertes Eingabefeld hält es nicht auf – das
  angefangene Wort übersteht `refreshAll()`.

Bereiche: `liste`, seit 2026-12-06 `vorrat`, seit 2026-12-14 `kochen`.
Ein weiterer braucht einen `Bereich` in `live.ts` und je ein `melden()`
in seinen Aktionen.

## Mitkochen (2026-12-14)

Alle Geräte, die dasselbe Rezept kochen, teilen sich Seite, abgehakte
Zutaten und Timer. Server: [lib/server/kochen.ts](../app/src/lib/server/kochen.ts),
Browser: [lib/mitkochen.ts](../app/src/lib/mitkochen.ts), Adresse
`POST /rezepte/<id>/kochen`.

- **Eine Sitzung je Rezept, im Speicher**, mit einer Kopie in
  `kochsitzung` (2026-12-27). Geschrieben wird gebündelt nach jeder
  Änderung und beim Herunterfahren, gelesen nur beim Start. Nach dem Essen
  ist sie wertlos und verschwindet.
- **Handlungen statt ganzer Stände:** „Seite 4“, „Timer an“. Blättert
  einer, während der andere einen Timer startet, gilt beides.
- **Nach einer Lücke im Netz** schickt das Gerät jede Handlung einzeln
  nach (2026-12-27). Nur Blättern gilt nicht, wenn inzwischen jemand
  anderes geblättert hat (`gesehen`). Den ganzen Stand schickt es nur,
  wenn der Server die Sitzung nicht mehr kennt.
- **Das Rezept darf sich ändern, während jemand kocht** (2026-12-27). Der
  Stand trägt die Fassung und die Id des Schritts. Alle bleiben bei ihrem
  Schritt und laden das Rezept neu.
- **Zeiten als Rest, nicht als Uhrzeit:** Die Uhren der Geräte dürfen
  verschieden gehen.
- **Ende:** „Fertig“ oben verlässt nur das eigene Gerät. „Fertig für
  alle“ nach dem letzten Schritt beendet die Sitzung; ihre ID bleibt
  zwölf Stunden gemerkt, damit auch ein Gerät ohne Netz es erfährt. Läuft
  noch ein Timer, bleibt er mit allen, die mitgekocht haben, in einer
  neuen, die vorn beginnt. Geht der Letzte, verschwindet die Kachel, außer
  ein Timer läuft noch (dann 15 Minuten über sein Ende hinaus). Ohne
  Lebenszeichen endet eine Sitzung nach zwei Stunden. Ein Gerät, das drei
  Minuten schweigt, zählt nicht mehr mit („auf 2 Geräten“).
- **Portionen gehören zur Sitzung** (2026-12-23). Wer dazukommt, sieht
  die Mengen, für die schon gekocht wird. Hat jemand auf der Rezeptseite
  eine andere Zahl gewählt, fragt der Kochmodus. Timer und Übernommenes
  hängen an der Id des Schritts.
- **Schritte übernehmen** (Teil 2, 2026-12-14): je Schritt beliebig viele
  Personen, jede trägt nur sich selbst ein und aus. Wer das ist, sagt die
  Anmeldung, nicht das Gerät. Nach einer Lücke schickt ein Gerät nur die
  eigenen Schritte mit, die der anderen bleiben stehen.
- **Mitteilung bei Timerende** (2026-12-14): Ein gesperrtes iPhone hält
  die Seite an und klingelt nicht selbst, deshalb meldet der Server. Ein
  Wecker im Prozess steht auf dem nächsten Timerende und wird nach jeder
  Handlung neu gestellt (`wecker_stellen`, `timer_melden`). Bescheid
  bekommt, wer bei diesem Kochen dabei war und `melden_timer` an hat,
  auch wenn die App dort schon zu ist. Nicht bei Pause und nach „OK“.
  Versand `eilig`: Dringlichkeit hoch, verfällt nach zehn Minuten.
- **Ein Neustart** verschluckt keine Mitteilung (2026-12-27). Lief der
  Timer währenddessen ab, kommt sie danach, bis zehn Minuten später. Nimmt
  der Push-Dienst sie nicht an, versucht es Styr noch gut sieben Minuten.

## Nach dem Kochen abbuchen (2026-12-14)

„Fertig“ nach dem letzten Schritt legt eine Zeile in `gekocht` an. Sie
ist nur eine Frage: Was ist verbraucht? Gestellt wird sie auf dem
Schlussfoto und unter Heute, beantwortet im Blatt „Verbraucht“. Server:
[lib/server/verbrauch.ts](../app/src/lib/server/verbrauch.ts), Adresse
`POST /rezepte/<id>/verbrauch`, Texte und Verteilung gemeinsam in
[lib/verbrauch.ts](../app/src/lib/verbrauch.ts).

- **Abbuchbar ist nur dieselbe Einheit.** Umgerechnet wird auch hier
  nicht. Passt die Einheit nicht oder steht im Rezept keine Menge, fragt
  das Blatt nur „Sonst etwas leer?“ und setzt den Bestand auf null.
  Freitext und was nicht im Vorrat ist, erscheint nicht.
- **Mehrere Orte:** zuerst aus der Küche, dann in der Reihenfolge der
  Orte, je Ort zuerst, was früher abläuft. Reicht ein Ort nicht, geht es
  am nächsten weiter, nie unter null.
- **Genau einmal.** Beim Buchen ist die Zeile in `gekocht` gesperrt. Das
  zweite Gerät bucht nichts und erfährt, wer schneller war. Kommt
  innerhalb von drei Stunden nach dem Abbuchen noch ein „Fertig“ für
  dasselbe Rezept, fragt Styr nicht noch einmal.
- **Gemeinsames Rückgängig** über `vorrat_buchung.gekocht_id`. Danach ist
  die Frage wieder offen.
- **Die Frage endet** mit „Abbuchen“, mit „Nichts abbuchen“ oder nach 48
  Stunden. Je Rezept ist höchstens eine offen; kocht ihr es noch einmal,
  ohne geantwortet zu haben, bleibt es bei dieser einen Frage.
- **Nichts kommt von selbst auf die Liste**, auch nicht unter der
  Mindestmenge. Knappes steht wie immer unter „Braucht Nachschub“.
- **Der Essensplan rechnet ein Essen nicht mehr mit**, das am selben Tag
  gekocht und beantwortet ist. Sonst hielte Styr es gegen den Vorrat, den es
  eben geleert hat, und schickte euch dafür noch einmal einkaufen.
  Maßgeblich ist die Antwort, auch „Nichts abbuchen“, nicht „Fertig“: Wer
  sich nur durch die Schritte blättert, verliert so keine fehlende Zutat.
- **Ohne Netz** versucht es das Gerät mit dem „Fertig“ eine halbe Stunde
  lang weiter, solange die App offen ist (2026-12-27). Kommt es nicht an,
  fehlt unter Heute die Kachel. „Vorrat anpassen“ auf dem Schlussfoto geht
  trotzdem, sobald wieder Netz da ist.

## Schnittstelle für Kurzbefehle (2026-12-04)

Ein iOS-Kurzbefehl oder Sprachassistent hat keine Sitzung und kann keinen
Anmeldeablauf durchlaufen. Deshalb gibt es unter `/api/`
einen zweiten Weg hinein ([api/liste/+server.ts](../app/src/routes/api/liste/+server.ts)).

- **Eigene Schlüssel je Person, nicht ein gemeinsames Geheimnis.**
  Was ein Kurzbefehl einträgt, steht unter dem Namen dessen, der den
  Schlüssel angelegt hat; jeder Schlüssel lässt sich einzeln
  widerrufen ([lib/server/api_schluessel.ts](../app/src/lib/server/api_schluessel.ts)).
- **Nur der Hash in der Datenbank.** SHA-256 ohne Salz reicht, weil der
  Schlüssel 192 Bit Zufall hat und nicht aus einem Passwort stammt.
  Der Klartext ist genau einmal zu sehen, gespeichert bleiben Name und
  die ersten neun Zeichen zum Wiedererkennen. `zuletzt_benutzt_am`
  wird höchstens einmal pro Minute geschrieben.
- **Nur unter `/api/`** ([hooks.server.ts](../app/src/hooks.server.ts)).
  Auf jeder anderen Seite wird ein `Bearer`-Kopf übergangen. Ein
  ungültiger Schlüssel ergibt 401 mit JSON, eine Anfrage ganz ohne
  Anmeldung ebenfalls – ein Kurzbefehl kann mit der Weiterleitung zur
  Anmeldung nichts anfangen.
- **JSON, keine Formulardaten.** SvelteKit weist Formular-POSTs ohne
  passenden `Origin` als CSRF ab; das gilt weiter, die Schnittstelle
  braucht es nicht.
- **Antworten zum Vorlesen.** Jede Antwort hat `text`, damit der
  Kurzbefehl ohne eigene Logik „Text sprechen“ kann. Die Sätze stehen
  rein in [lib/sprache.ts](../app/src/lib/sprache.ts).
- **Eintragen an einer Stelle.** Formular und Schnittstelle laufen über
  `posten_eintragen()` in [lib/server/liste.ts](../app/src/lib/server/liste.ts),
  die Schnittstelle mit `doppelt: false`: Was offen auf der Liste
  steht, kommt nicht noch einmal dazu, denn beim Diktieren weiß man
  das nicht. Melden (`liste_geaendert()`) bleibt beim Aufrufer.

**Dritter Weg seit 2026-12-06: die gekoppelte Scanstation** (styr-intern #74,
[scanstation.md](scanstation.md#gerät-koppeln-styr-intern-74-2026-12-06)).
Ein Gerät ohne Person trägt das Cookie `styr_station` und kommt nur an
die Wege aus `station_darf()` in
[lib/server/station_geraet.ts](../app/src/lib/server/station_geraet.ts),
alles andere leitet `hooks.server.ts` zur Station um. Gleiches Muster
wie die Schlüssel: 192 Bit Zufall, nur der Hash gespeichert, „zuletzt
gesehen“ höchstens einmal je Minute.

Home Assistant liest die Schnittstelle seit dem 2026-12-04 für die
Erinnerung am Laden (siehe „Läden“). Eintragen über Assist oder den
Echo Show ist noch nicht gebaut.

## Läden (2026-12-04)

Zwei Läden stehen fest im Code: EDEKA und ALDI.

- **Am Lebensmittel, nicht am Posten.** Wer Butter immer bei ALDI
  holt, ordnet das einmal zu; beim nächsten Mal steht es gleich
  richtig – wie bei der Kategorie. Freitext-Posten haben keinen Laden.
- **Leer heißt überall.** Zugeordnet wird nur, was es nur in einem
  Laden gibt. Der Zettel für EDEKA ist deshalb „alles ohne Laden plus
  das für EDEKA“ (`gilt_fuer()` in [lib/laeden.ts](../app/src/lib/laeden.ts)).
- **Feste Liste im Code**, wie die Kategorien. Ein dritter Laden ist
  eine Zeile in `laeden.ts`, keine Verwaltungsseite. In der Datenbank
  steht nur der Schlüssel (`edeka`, `aldi`).
- **Der Filter ist Ansicht, kein Zustand.** Er steht in der Adresse,
  nicht in der Datenbank, und filtert nur die offenen Posten; der Wagen
  bleibt vollständig.
  Seit 2026-12-06 merkt sich jedes Gerät die letzte Wahl im Cookie
  `styr_laden` – weiter nicht in der Datenbank, denn zwei Personen
  können gleichzeitig in verschiedenen Läden stehen.
- **Den Laden sagt man beim Eintragen mit** (2026-12-06): „Milch von
  ALDI“. Nur mit Vorwort oder `@` am Ende, damit ein Name, der auf
  „aldi“ endet, ein Name bleibt. Die Zuordnung gilt dann wie aus dem
  Menü für das Lebensmittel.
- **Erinnerung am Laden über Home Assistant.** HA kennt den Standort,
  Styr nicht. HA fragt beim Betreten der Zone `GET /api/liste?laden=…`
  ab, statt dass Styr Sensoren nach HA schreibt: So ist der Stand im
  richtigen Moment frisch, und ein HA-Neustart verliert nichts. Dafür
  bekommt HA einen eigenen Schlüssel (Einstellungen › Kurzbefehle), etwa
  für ein `rest_command`.

## Bald wieder dran (2026-12-04)

- **Eigene Kaufgeschichte statt Einkaufsposten.** Posten werden beim
  Aufräumen gelöscht; ihre Zeitstempel taugen nicht als Gedächtnis.
  `kauf` bekommt beim Abhaken eine Zeile (mit Menge und Einheit), beim
  Zurücknehmen des Hakens verschwindet sie wieder über `posten_id`
  (eindeutig, ohne Fremdschlüssel – der Posten geht, der Kauf bleibt).
  Freitext-Posten zählen nicht, sie haben kein Lebensmittel.
- **Abhaken ist der Kauf**, nicht Aufräumen: Wer nie aufräumt, soll
  trotzdem eine Geschichte haben.
- **Einfach und erklärbar** ([lib/server/rhythmus.ts](../app/src/lib/server/rhythmus.ts)):
  Median statt Mittelwert (ein Urlaub verschiebt nichts), Kalendertage
  in Berlin statt Stunden, harte Grenzen statt Gewichte. Jeder
  Vorschlag lässt sich in einem Satz begründen – genau den zeigt das
  Menü am Vorschlag.
- **Gerechnet beim Laden der Liste**, nicht im Hintergrund: Es sind
  höchstens ein paar tausend Zeilen aus 400 Tagen, und so ist der
  Vorschlag nie veraltet.

## Essensplan mit Gedächtnis (2026-12-04)

- **Der Plan ist das Gedächtnis.** Vergangene Planeinträge bleiben
  stehen; „zuletzt gekocht“ ist der letzte Plantag bis heute, „wieder
  geplant“ der nächste danach. Kein Haken „wirklich gekocht“ – den
  pflegt niemand, und wer etwas nicht kocht, nimmt es aus dem Plan.
  Keine neue Tabelle, keine Migration.
- **Eine Abfrage für alle Rezepte** ([lib/server/gedaechtnis.ts](../app/src/lib/server/gedaechtnis.ts),
  `max … filter (where datum <= heute)`), Auswahl und Text rein in
  [lib/gedaechtnis.ts](../app/src/lib/gedaechtnis.ts), damit testbar.
- **Vorschläge:** nicht wieder geplant, zuletzt vor mindestens 14
  Tagen, am längsten her zuerst; danach, was noch nie im Plan stand.
  Höchstens vier.
- **Ein Chip ist ein Absendeknopf** mit `name="rezept_id"` im selben
  Formular wie die Auswahlliste. `planen` nimmt deshalb den ersten
  gefüllten `rezept_id`-Wert statt `get()`.

## Einstellungsblatt (2026-12-04)

- **Flaches Routing** ([lib/einstellungen.ts](../app/src/lib/einstellungen.ts)):
  Der Avatar holt `/einstellungen` per `preloadData` und legt mit
  `pushState('', { einstellungen })` einen Verlaufseintrag an; die
  Adresse bleibt. `EinstellungenBlatt.svelte` im Layout zeigt sich,
  solange `page.state.einstellungen` gesetzt ist, und holt die Werte
  beim Erscheinen noch einmal frisch (Rückkehr aus einer Unterseite).
- **Untermenüs im Blatt:** Jedes Untermenü ist ein weiterer
  `pushState`-Eintrag (`einstellungen_unter`, `einstellungen_tiefe`,
  `einstellungen_zurueck` in `App.PageState`). Ganz schließen heißt
  `history.go(-tiefe)` (`blatt_schliessen`). Der Inhalt jeder Unterseite
  steht in `routes/einstellungen/<name>/Inhalt.svelte`; die
  `+page.svelte` rahmt ihn als Seite, `EinstellungenBlatt.svelte` im
  Blatt. Die Daten holt das Blatt mit `preloadData`.
- **Der Rahmen** ([lib/einstellungen.ts](../app/src/lib/einstellungen.ts))
  ersetzt im Blatt, was SvelteKit sonst für eine Route tut: Er nimmt die
  Formular-Antwort auf (statt `form`) und lädt nach einer Aktion neu.
  Die Untermenüs benutzen dafür `einstellungs_aktion()` statt eines
  nackten `use:enhance` und `neu_laden_holen()` statt `invalidateAll`.
  Als Seite verhalten sich beide wie bisher.
- **Formular-Aktionen** zielen auf absolute Pfade
  (`/einstellungen/kurzbefehle?/anlegen`), damit sie aus dem Blatt über
  jeder Seite funktionieren. `enhance` in SvelteKit 3 wechselt nach einer
  Aktion auf einem anderen Pfad standardmäßig dorthin; die Farbwahl
  nimmt `update({ navigate: false })`, die Untermenüs rufen `update`
  im Blatt gar nicht auf.
- **Nicht `invalidateAll()`, solange das Blatt offen ist:** Es setzt in
  SvelteKit 3 `page.state` zurück und schlösse das Blatt. `refreshAll()`
  lädt dasselbe und behält den Zustand (auch der Live-Abgleich nutzt
  es).

## Rezepte lesen lassen (2026-12-23)

Ein Modell schreibt Rezepte von Fotos, aus Text und Gesprochenem ab und
schlägt klarere Sätze vor ([ki.md](ki.md)).

- **Freiwillig, mit eigenem Schlüssel, ohne Konfiguration aus.** Styr geht
  vollständig ohne. Wer es einrichtet, wählt auch, wohin die Daten gehen,
  bis hin zu einem Server im eigenen Netz.
- **Ein weiterer Dritter, aber nur auf Zuruf.** Hinaus gehen die Fotos oder
  der Text, die jemand gerade lesen lässt, dazu nichts über Haushalt oder
  Person. Jede Person sieht beim ersten Mal, wohin.
- **`KI_ADRESSE` darf ins eigene Netz zeigen**, anders als der geprüfte
  Abruf in `abruf.ts`: Sie trägt der Betreiber ein, keine Person und keine
  Webseite. Umleitungen folgt Styr nicht, sonst wanderte der Schlüssel mit.
- **Das Modell hat keine Werkzeuge.** Fotos und Texte kommen von Fremden,
  Anweisungen darin können deshalb nichts auslösen.
- **`fraglich` am Rezept statt im Browser.** So sieht auch das andere Gerät
  und ein Assistent, was noch niemand geprüft hat. Eine Spalte mit Ids statt
  eines Felds an jeder Zutat: Zwei Leute, die Verschiedenes bestätigen,
  geraten so nicht in Streit um denselben Schritt.
- **Kein SDK**, wie bei MCP: drei kleine Beschreibungen in `ki.ts` statt
  zweier Pakete.

## Was absichtlich (noch) nicht entschieden ist

- **Sicherung.** In der Standarddatei macht das der Dienst `sicherung`, im
  alten Aufbau mit Tailscale `backup_run.sh`. Offen: die Verschlüsselung,
  siehe „Kryptografie und Quantencomputer“.
