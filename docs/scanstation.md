# Scanstation

Stand 2026-12-06. Übersicht in den styr-intern #77 (Station) und styr-intern #87
(GS1 Digital Link).

Neben dem Vorratsregal, etwa im Hauswirtschaftsraum oder Keller, hängt ein Handscanner an einem Display
(iPad, altes Tablet oder Raspberry Pi). Darauf läuft `https://styr…/vorrat/station`
im Vollbild. Wer etwas aus dem Regal nimmt, scannt es. Wer einkauft,
scannt beim Einräumen. Der Vorrat zählt dann mit, ohne dass jemand
tippt.

## Ein Teil zum Einschalten (2026-12-18)

Die Station ist ein optionaler Teil von Styr: **`STATIONEN=an`** schaltet
sie ein, Standard ist aus (`app/src/env.ts`, `stationen_an()` in
`lib/server/station_geraet.ts`). Ohne den Schalter gibt es keine
Stationsseite (`/vorrat/station` führt in den Vorrat), keine
Befehlskarte, kein Koppeln, kein Lebenszeichen, keine Zeile
„Scanstationen“ in den Einstellungen, keine Verweise im Vorrat, und das
Cookie `styr_station` öffnet nichts. Gekoppelte Stationen bleiben in der
Tabelle und gelten wieder, sobald der Schalter an ist.

**Immer da**, weil die Kamera im Vorrat sie braucht: Codes lesen, das
Buchungsjournal, Chargen, der Eingang, Codes und Hauscodes, Open Food
Facts. Die Kamera bucht über die Aktionen von `/vorrat/station`
(`scan`, `zuordnen`, `spaeter`); die bleiben deshalb auch ausgeschaltet
erreichbar, nur die Seite selbst nicht.

Ein Ort ist im Code nicht festgelegt. Eine gekoppelte Station bringt
Name und Lagerort mit; wer die Stationsseite als Person öffnet, bucht als
„Station“ auf den ersten Lagerort (Einstellungen › Lagerorte).

## Gebaut (Stufe 1 + 2 + GS1)

| Teil | Wo |
|---|---|
| Codes lesen: EAN/UPC, GS1-Elementfolgen, GS1 Digital Link, Befehle, Waage-Etiketten | `app/src/lib/gs1.ts`, `app/src/lib/scan.ts` |
| Buchungsjournal, Nachkauf, Zeilenwahl | `app/src/lib/server/vorrat.ts` |
| Was ein Scan bewirkt, Eingang, Rückgängig | `app/src/lib/server/station.ts` |
| Name und Packung von Open Food Facts | `app/src/lib/server/open_food_facts.ts`, `app/src/lib/produktname.ts` |
| Produktfotos | `app/src/lib/server/produktbild.ts`, `app/src/routes/produktbild/[id]/+server.ts`, `app/src/lib/components/ProduktFoto.svelte` |
| Stationsseite (Vollbild, ohne Navigation) | `app/src/routes/vorrat/station/` |
| Befehlskarte und Prüfbogen zum Drucken | `app/src/routes/vorrat/station/karte/`, Inhalt des Bogens in `app/src/lib/pruefbogen.ts`, 1D-Codes aus `app/src/lib/strichcode.ts`, QR und Data Matrix aus `app/src/lib/server/pruefbogen.ts` (bwip-js) |
| Scannen mit der iPhone-Kamera (styr-intern #76) | `app/src/lib/components/KameraScan.svelte`, Erkennung `app/src/lib/kamera.ts`, Blatt auf der Vorratsseite |
| Eingang und Codes am iPhone | Vorratsseite: Abschnitt „Eingang · gescannt, noch nicht zugeordnet“, im Blatt „Codes zum Scannen“ |
| Tests | `app/tests/scan.test.ts`, `app/tests/station.test.ts`, `app/tests/pruefbogen.test.ts`, `app/tests/scan-durchlauf.test.ts` (60 Artikel vom Tastendruck bis zur Buchung) |

Drei neue Tabellen (Migration 0013):

- `produkt`: ein Code (immer 14 Stellen) mit dem Lebensmittel, der Menge
  je Scan, der Einheit und dem Ort für neue Zeilen. Dazu, was Open Food
  Facts gesagt hat.
- `vorrat_buchung`: das Journal. Jede Mengenänderung im Vorrat, von der
  Station, von Plus/Minus und vom Einräumen der Liste.
- `scan_eingang`: Scans, deren Code noch niemand zugeordnet hat.

Dazu `kauf.eingeraeumt_am` und `kauf.eingeraeumt_durch`
(`liste`, `station` oder `kamera`).

## Entscheidungen

**Entnehmen heißt verbraucht** (styr-intern #57). Der Vorrat zählt, was
ungeöffnet im Regal steht. Wer die Dose öffnet, scannt sie.

**Die Richtung wählt die Station selbst** (styr-intern #58). Im Ruhezustand wird
entnommen. Kommt ein Code, von dem es einen **frischen Kauf** gibt
(abgehakt vor höchstens 4 Stunden, `FRISCH_MS`, noch nicht eingeräumt),
dann räumt die Station ihn ein und beginnt eine Einräum-Runde. Die
Runde endet mit „Fertig“ oder nach 2 Minuten Ruhe. „↓ Einräumen“ oben
und der Befehl STREIN schalten von Hand um.

- Der eingeräumte Posten geht aus dem Wagen der Liste (styr-intern #69). Ein
  Rückgängig legt ihn zurück.
- Hat „Einräumen“ auf der Liste denselben Kauf schon gebucht, bucht
  die Station **nichts**. Sie zeigt „Schon über die Liste eingeräumt“
  und bietet „Trotzdem entnehmen“ an. Sie kann nicht wissen, ob gerade
  jemand einräumt oder schon wieder etwas nimmt.

**Welche Zeile ein Scan trifft** (styr-intern #59, Entscheidung vom 2026-12-06):

- Gezählt wird nur in der Einheit des Codes. Styr rechnet nicht um.
- Entnehmen trifft eine Zeile derselben Einheit mit Bestand, die im HWR
  zuerst, sonst die zuletzt geänderte.
- Einräumen trifft die zuletzt geänderte Zeile derselben Einheit.
  Gibt es keine, legt die Station eine an, auch neben einer Zeile in
  anderer Einheit.
- Die Mindestmenge gilt für die Summe aller Zeilen derselben Einheit.
  6 Nudeln im HWR und 1 in der Küche mit Mindestmenge 2 sind nicht knapp.

**Ausnahme von „Einräumen nur, was der Vorrat führt“** (architektur.md):
Die Station darf Vorratszeilen anlegen. Wer einen Code zuordnet, will
das Ding im Vorrat führen. Nimmt man die Buchung zurück, die die Zeile
angelegt hat, verschwindet die Zeile wieder.

**Die Station füllt die Liste selbst** (styr-intern #70). Fällt der Bestand durch
einen Scan unter die Mindestmenge, kommt das Lebensmittel auf die
Liste, mit derselben Menge wie bei „Auf die Liste“.

- Das passiert nur beim Unterschreiten. Sonst trüge jeder weitere Scan
  es neu ein, auch wenn jemand den Posten bewusst gelöscht hat.
- Steht es offen auf der Liste oder liegt es abgehakt im Wagen, kommt
  nichts dazu.
- Der Posten hat keine Person. Rückgängig nimmt ihn wieder weg,
  solange er offen ist.

**Unbekannte Codes** (styr-intern #61, #66):

- Mit `OPEN_FOOD_FACTS=an` fragt Styr Open Food Facts einmal nach Name,
  Marke und Packung. Ohne (Standard) heißt es nur „Unbekannter Code“,
  und der Name kommt von Hand.
- An der Station wird nur **gewählt**, nicht getippt: vorgeschlagene
  Lebensmittel, ein neuer Name aus Open Food Facts, Menge und Einheit
  über Tasten.
- Ohne passenden Vorschlag geht der Code mit „Später zuordnen“ in den
  Eingang. Dort wird er am iPhone mit Tastatur zugeordnet.

**Eingang** (styr-intern #71):

- Beim Zuordnen werden die gewarteten Zugänge nachgebucht. Entnahmen
  werden nur zugeordnet, nicht gebucht. Sie stammen aus einer Zeit, in
  der Styr den Code nicht kannte, und −1 träfe vielleicht eine Zeile,
  die es gar nicht gibt.
- Wartende Codes zählen in der Seitenleiste beim Vorrat mit.

**Ohne Verbindung** (styr-intern #73):

- Die Station merkt sich Scans im Gerät (`localStorage`,
  `styr-station-scans`). Sie sendet sie alle 15 Sekunden und beim
  Wiederverbinden nach.
- Gebucht wird mit der Uhrzeit des Scans. Liegt sie mehr als eine
  Minute in der Zukunft oder ist sie älter als 7 Tage, gilt die Zeit
  des Servers.
- Jeder Scan hat einen Schlüssel vom Gerät. Doppelt gesendet zählt er
  einmal.
- Unbekannte Codes aus dem Nachsenden gehen gleich in den Eingang.

**Befehlskarte** (styr-intern #67): Einräumen, Fertig, Rückgängig, ×2, ×3, ×6 als
Code 128 (`STREIN`, `STRFERTIG`, `STRRUECK`, `STRMAL2/3/6`).

- ×N gilt für den nächsten Scan und verfällt nach 15 Sekunden.
- ×N multipliziert die Menge je Scan. ×6 auf einen Code mit 6 Packungen
  ergibt 36.
- „Rückgängig“ nimmt die letzte Buchung der Station zurück, höchstens
  10 Minuten alt (`RUECKGAENGIG_MS`). Zweimal gescannt nimmt es auch die
  davor zurück.

**Falsches Produkt?** (styr-intern #68): Das nimmt die Buchung zurück und öffnet
das Zuordnen neu. Alte Buchungen bleiben, wie sie sind. Am iPhone lässt
sich ein Code im Vorratsblatt ändern oder löschen (mit Rückgängig).
Danach gilt er an der Station wieder als unbekannt.

**Lesen über `event.code`** (styr-intern #78): Scanner melden sich als Tastatur mit
US-Belegung. Ein deutsch eingestelltes Gerät machte aus `/` ein `-` und
vertauschte y und z. Deshalb übersetzt `ScanLeser` die Tastenposition,
nicht das gemeldete Zeichen.

- Ein Scan sind mindestens 6 Zeichen, höchstens 70 ms auseinander,
  mit Enter am Ende.
- Das GS-Zeichen kommt als Ctrl+] oder als `~` an (am Scanner als
  Ersatz einstellen).

**Doppelt gelesen** (styr-intern #82):

- Derselbe Code aus derselben Quelle innerhalb von 700 ms zählt
  einmal.
- EAN und QR derselben Packung (gleiche GTIN) innerhalb von 2 s zählen
  ebenfalls einmal.

**Waage-Etiketten** werden nicht gebucht: EAN-13 mit 2 vorne (20–29),
UPC mit 2 vorne und GTIN-14 mit der Kennziffer 9 (variable Menge). In
ihnen steckt Preis oder Gewicht, nicht das Produkt. Die Station zeigt
„Frischware“. **Ausnahme seit 2026-12-18 (styr-intern #83):** Ein GS1-Code (Digital
Link, DataBar, Elementfolge) mit GTIN 9… und Gewicht, Volumen oder
Stückzahl darin ist ein Produkt wie jedes andere, siehe unten
„Gewicht aus dem Code“.

**Datum, Los und Seriennummer zählen seit dem 2026-12-18** (styr-intern #80, #81).
Bis dahin galt die Entscheidung vom 2026-12-06, Haltbarkeit spiele
noch keine Rolle. Jetzt bucht ein GS1-Code (Digital Link, Elementfolge) auf eine
**Charge** der Vorratszeile ([architektur.md](architektur.md) › Chargen
im Vorrat):

- Datum aus 17 (zu verbrauchen bis) oder 15 (mindestens haltbar bis);
  stehen beide darin, gilt 17. Tag 00 heißt: nur der Monat ist bekannt,
  das Datum ist sein letzter Tag. Das Jahrhundert nach der GS1-Regel.
- Los aus 10, Seriennummer aus 21, je höchstens 20 Zeichen.
- **Einräumen:** gleiche Charge wird aufgefüllt, sonst eine neue. Eine
  bekannte Seriennummer bucht nichts, die Station zeigt „Diese Packung
  ist schon im Vorrat“.
- **Entnehmen:** genau die Charge aus dem Code, gibt es sie nicht, die
  ohne Datum, sonst die älteste. Hat eine andere Zeile derselben Einheit
  genau diese Charge, geht die vor.
- Eine EAN trägt nichts davon: Einräumen ohne Datum, Entnehmen die
  älteste zuerst.

**Gewicht aus dem Code** (styr-intern #83, seit 2026-12-18). Fleisch, Fisch und
Käse von der Theke tragen auf neueren Etiketten die GTIN, das Nettogewicht
und meist das Verbrauchsdatum:
`https://example.com/01/09520123456788?3103=000195&3922=0299&17=201225`
sind 0,195 kg zu 2,99, zu verbrauchen bis 25.12.2020.

- `menge_aus_code()` ([gs1.ts](../app/src/lib/gs1.ts)) liest das
  Gewicht aus 3100–3105 (die letzte Ziffer sagt, wie viele Stellen
  hinter dem Komma stehen), das Volumen aus 3150–3155 in l und die
  Stückzahl aus 30. Den Preis (392n) überliest Styr.
- **Wird das Produkt in g, kg, ml oder l geführt**, bucht der Scan das
  Gewicht aus dem Code statt der „Menge je Scan“, umgerechnet mit
  `in_einheit()` (die einzige Umrechnung in Styr, entschieden
  am 2026-12-18, [architektur.md](architektur.md) › Essensplan). Ein
  eigenes Merkmal am Produkt gibt es nicht: Die Einheit sagt es schon.
  Ein Produkt in Packungen bucht weiter eine Packung je Scan.
- Ein gewogenes Stück zählt einmal: kein Faktor von der Befehlskarte,
  kein Stepper (die Buchung hat kein `jeScan`).
- **Stückzahl (30):** Der Scan zählt so viele, mal dem Faktor.
- **Entnehmen** nimmt die Charge mit dem Datum aus dem Code und genau das
  Gewicht aus dem Code (styr-intern #81).
- **Doppelsperre:** Bei Ware mit 9 vorn zählt der ganze Text, nicht die
  GTIN (`sperr_schluessel()` in [scan.ts](../app/src/lib/scan.ts)). Zwei
  Stücke Käse derselben Sorte haben dieselbe GTIN.
- **Unbekannt:** Das Blatt „Neues Produkt“ schlägt das Gewicht in der
  Einheit des Lebensmittels vor („412 g“) und sagt, dass jeder Scan
  bucht, was auf seinem Etikett steht. Open Food Facts kennt solche
  GTINs nicht; an der Station heißt das meist „Später zuordnen“.
- **Grenze:** Ein Scan im Eingang (ohne Verbindung, „Später zuordnen“)
  merkt sich das Gewicht nicht und bucht beim Zuordnen die Menge je Scan.
- In den Testdaten ist `99520123456781` „Hackfleisch von der Theke“ in g.

**Nach dem Scan zeigen Station und Kamera das Datum** (styr-intern #84, seit
2026-12-18). `buchung_anzeigen()` liefert dafür `haltbar` (die bewegte
Packung) und `aelter`; den Wortlaut baut `haltbar_meldung()` in
`lib/haltbarkeit.ts` für beide gleich:

- Unter der Zahl grau „haltbar bis 14.03.2027“ oder „zu verbrauchen bis
  22.12.2026“. Ohne Datum steht dort nichts. **Gefragt wird nicht**
  (entschieden am 2026-12-18): An der Station kann man nicht tippen (styr-intern #61),
  nachgetragen wird im Blatt am iPhone.
- **Entnommen nach dem Verbrauchsdatum:** groß und rot „Seit 2 Tagen
  abgelaufen“, roter Rand, rotes Aufblitzen und der Ton `achtung` (zweimal
  tief), Anzeige 10 s statt der üblichen. **Gebucht wird trotzdem**
  (entschieden am 2026-12-18), die Zeile darunter sagt „trotzdem ausgebucht“. Die
  Kamera zeigt nur den roten Rand.
- **MHD vorbei:** eine Zeile in Orange („MHD seit 3 Tagen über“), ohne
  Aufblitzen und Ton. Die Ware ist dann oft noch gut.
- **Ältere Packung im Vorrat:** Trägt der Code ein Datum und liegt noch
  eine Packung mit früherem Datum da (an jedem Ort, dieselbe Einheit),
  steht in Orange „Im Vorrat steht noch eine ältere: 2 Dosen MHD Ende
  12/2026“. Bei einer EAN kommt das nicht vor, die nimmt die älteste.

## Oberfläche

Nach Bild 1–6 im Konzept, für ein Display auf Armlänge:

- **Kopfzeile:** die Richtung als Pille (↑ Entnehmen / ↓ Einräumen), daneben
  der Faktor (× 6), solange er gilt. Rechts „Code von Hand“ (Eingabe
  ohne Scanner) und „Töne an“, bis das Gerät Ton erlaubt. Ohne Netz:
  „Ohne Verbindung · n Scans warten“.
- **Ergebnis:** Name, die gebuchte Zahl groß mit Vorzeichen, „jetzt X“
  und der Balken wie im Vorrat. Darunter Hinweise („Geht zur Neige,
  steht jetzt auf der Einkaufsliste“, „War im Wagen, auf der
  Einkaufsliste eingeräumt“), der
  Stepper für die Anzahl, „Rückgängig“ und „Falsches Produkt?“.
- **Rechte Spalte:** „Zuletzt“, in einer Einräum-Runde „Diese Runde ·
  N Teile“ mit „Fertig“.
- **Rückmeldung ohne Hinsehen:** eigener Ton je Ergebnis (WebAudio)
  und ein kurzes Aufleuchten des ganzen Bildschirms: grün beim
  Einräumen, in der Akzentfarbe beim Entnehmen, Signalfarben für
  „unbekannt“ und „leer“.
- Das Display bleibt an (Wake Lock). Neue Buchungen von anderswo kommen
  über den Live-Abgleich (`vorrat`).

Am iPhone, auf der Vorratsseite:

- **Eingang · gescannt, noch nicht zugeordnet:** wartende Codes.
  Antippen öffnet „Zuordnen“ mit Vorschlägen, Namen (mit Tastatur),
  „Ein Scan zählt“ und Ort, oder „Verwerfen“ mit Rückgängig.
- **Codes für die Scanstation** im Blatt einer Vorratszeile: ändern
  oder löschen, Löschen mit Rückgängig.
- Oben rechts der Knopf **Scannen** (Kamera, siehe unten). Unten im
  Kamera-Blatt die Wege zur Station und zum Prüfbogen.

## Kamera am iPhone (styr-intern #76, 2026-12-06)

Für Küche und Tiefkühler, wo keine Station steht. Der Knopf oben rechts
auf der Vorratsseite öffnet ein Blatt mit dem Kamerabild.

- **Derselbe Weg wie die Station, kein zweiter im Server.** Jeder Scan
  geht an die Aktion `scan` von `/vorrat/station`, mit
  `geraet=kamera`. Die Buchung hat dann die Quelle `kamera` und keinen
  Stationsnamen. Beim Entnehmen wird keine Zeile im HWR bevorzugt,
  sondern die zuletzt geänderte mit Bestand. „Rückgängig“ von der
  Befehlskarte lässt Kamera-Buchungen in Ruhe.
- **Richtung selbst wählen:** Entnehmen oder Einräumen, als Schalter
  unter dem Bild. Die Station rät die Richtung nur, weil sie keinen
  Schalter hat. Einräumen nimmt wie dort einen frischen Kauf aus dem
  Wagen.
- **Eine Packung im Bild bucht einmal.** Erst wenn sie 1,5 s nicht
  mehr zu sehen war, zählt sie neu (`DoppelSperre` mit Mindestlücke).
  So lassen sich zwei gleiche Dosen nacheinander scannen.
- **Unbekannter Code:** Das Zuordnen-Blatt des Eingangs legt sich über
  das Kamera-Blatt. Die Kamera läuft weiter, nur die Erkennung pausiert
  (`pause`). Bis 2026-12-06 ging das Kamera-Blatt zu und startete danach
  neu. Sichern schickt an die Aktion `zuordnen` der Station und bucht
  den Scan gleich. Danach steht das Ergebnis im Kamera-Blatt, mit
  „Rückgängig“. „Später zuordnen“ legt den Scan in den Eingang und sagt
  das im Kamera-Blatt.
- **Richtung beim Zuordnen** (seit 2026-12-06): Das Blatt hat die Zeile
  „Dieser Scan“ mit Entnehmen und Einräumen. Ist vom gewählten
  Lebensmittel nichts im Vorrat, ist Einräumen vorgewählt, auch wenn
  der Scanner auf Entnehmen steht. Vorher endete das Zuordnen eines
  neuen Codes beim Entnehmen immer mit „keins mehr da, nichts gebucht“,
  und das Lebensmittel bekam keine Vorratszeile.
- **„Stattdessen einräumen“:** Meldet der Scanner bei einem bekannten
  Code „keins mehr da“, bucht ein Tipp auf diesen Knopf denselben Code
  als Einräumen.
- **Meldekarten** haben Schrift in `--text-auf-knapp` bzw.
  `--text-auf-leer` (`app.css`), nicht mehr Grau auf Orange. Beim
  Öffnen des Scanners ist die Meldung vom letzten Mal weg.
- **Erkennung:** Hat der Browser `BarcodeDetector` mit EAN, Code 128,
  QR und Data Matrix, nimmt Styr den (Chrome am Mac). Sonst die
  Bibliothek `barcode-detector` mit zxing-cpp als WebAssembly (Safari
  am iPhone, Stand 2026-12-06 ohne eingebaute Erkennung). Beides wird
  erst beim Öffnen geladen. Die `.wasm`-Datei (rund 950 kB, 415 kB
  gepackt) liefert Styr selbst aus. Ab Werk holte zxing-wasm sie von
  jsDelivr. Das wäre bei jedem Öffnen ein Abruf bei einem fremden
  Dienst gewesen.
- **Ohne Kamera** (keine Erlaubnis, Gerät ohne Kamera) geht „Foto
  aufnehmen“. Das Foto wird genauso gelesen. Der Knopf erscheint erst,
  wenn die Kamera nicht kommt, nicht schon während sie startet.
- **Fehler korrigieren** (seit 2026-12-06): Die Ergebniskarte hat
  „Ändern“ mit „Lebensmittel umbenennen“ und „Code gehört zu etwas
  anderem“. Das Zweite nimmt über die Aktion `falsch` der Station die
  Buchung zurück und öffnet das Zuordnen-Blatt; Sichern bucht denselben
  Scan auf das richtige Lebensmittel, das falsche geht weg, wenn nichts
  mehr daran hängt. Im Blatt „Vorrat ändern“ steht oben die Zeile
  „Name“. Alle Codes, auch ohne Vorrat, unter `/vorrat/codes` (Link
  „Alle Codes“ im Fuß des Scan-Blatts und unter Einstellungen ›
  Scanstationen). Grundsätze in [architektur.md](architektur.md) ›
  Namen und Codes korrigieren.
- **Namensvorschlag** (`lib/produktname.ts`): Ausgeschriebene Mengen
  („1 Liter“, „1 Kilogramm“) fallen ebenfalls aus dem Namen. Bleibt
  danach keine Bezeichnung übrig, heißt die Ware wie die Marke. Am
  2026-12-06 wurde „Coca-Cola 1 Liter“ sonst zum Lebensmittel „1 Liter“.

Geprüft am 2026-12-06 im Browser mit Fotos statt Live-Bild: Buchen,
Rückgängig, unbekannter Code mit Zuordnen und Buchen, Werbe-QR, GS1
DataMatrix über die Bibliothek (`BarcodeDetector` dafür abgeschaltet).
Das Live-Bild am echten iPhone ist **noch nicht ausprobiert**. Die
Kamera braucht HTTPS, etwa über einen Reverse-Proxy oder Tailscale.

## Open Food Facts: Daten verlassen das Haus

**Nur mit `OPEN_FOOD_FACTS=an`** (Standard: aus). Ohne fragt Styr Open
Food Facts nie: Die Station sagt bei einem unbekannten Code nur
„Unbekannter Code“, der Name kommt von Hand, und auch das Nachziehen der
Produktfotos beim Start läuft nicht.

Mit `an` geht beim ersten Scan eines unbekannten Codes der Code an
`world.openfoodfacts.org` (API v3, `product_type=all`, also auch Open
Products Facts). Mit ihm geht die IP des Servers hinaus. Über die Zeit
ist das ein Abbild des Einkaufs des Haushalts bei einem Dritten.

- Jeder Code geht nur einmal hinaus. Das Ergebnis steht in
  `produkt.nachschlag`, auch „unbekannt“. Nur nach einem Fehler wird
  neu gefragt.
- Die Zeitgrenze ist 2,5 s. An der Station wartet jemand, und ohne
  Antwort geht es ohne Namen weiter.
- Höchstens 10 Abfragen je Minute. Open Food Facts erlaubt 15 und
  sperrt darüber.
- Die Kennung ist `Styr/1.0 (<OFF_KONTAKT>)`. Open Food Facts möchte
  dort eine Kontaktadresse (Umgebungsvariable `OFF_KONTAKT`, freiwillig).
  Ohne sie steht dort „Haushalts-App“.

## Produktfotos (2026-12-06)

Open Food Facts liefert zu den meisten Produkten ein Foto der
Vorderseite mit. Styr zeigt es, damit man an der Station und im
Eingang sieht, was gescannt wurde.

- **Einmal geholt, im Haus abgelegt.** Beim Nachschlagen kommt die
  Adresse des Fotos mit (deutsche Vorderseite, sonst das Hauptfoto,
  400 px). Der Server holt es sofort und legt es in `produkt_bild` ab
  (ein Foto je Produkt, Migration 0015). Geräte laden es nur bei Styr
  unter `/produktbild/<produkt>?v=<foto>`, nie bei Open Food Facts.
  Die Adresse ändert sich mit jedem neuen Foto und ist dauerhaft im
  Cache.
- **Nur die Bildserver** `images.open(food|products|beauty|petfood)facts.org`,
  nur HTTPS, höchstens 1 MB, 2,5 s. Hinaus geht dabei nur die IP des
  Servers, kein Code.
- **Lizenz:** Die Fotos stehen unter CC BY-SA. Wo ein Foto groß
  erscheint (Station, Zuordnen), steht „Foto: Open Food Facts“
  darunter.
- **Eigenes Foto:** Im Vorrat (Zuordnen-Blatt, aufgeklappter Code)
  ist das Foto ein Knopf. Das iPhone bietet Kamera oder Mediathek an,
  der Browser verkleinert auf 800 px JPEG und lädt hoch. Ein eigenes
  Foto ersetzt das von Open Food Facts und wird von dort nie wieder
  überschrieben. Die Station selbst ändert keine Fotos.
- **Nachziehen:** Produkte, die vor dem 2026-12-06 nachgeschlagen
  wurden oder deren Foto nicht zu holen war, holt der Server 30 s nach
  dem Start nach, eins alle 7 s (nur mit `OPEN_FOOD_FACTS=an`). Das Ergebnis steht in
  `produkt.bild_nachschlag` (`gefunden`, `keins`, `fehler`); nur
  `fehler` wird beim nächsten Start erneut versucht.
- Wo Fotos erscheinen: Station (Zuordnen, Karte nach dem Scan,
  „Zuletzt“), Kamera-Scan am iPhone, Vorrat (Eingang, Zuordnen,
  Codes). Ohne Foto steht ein ruhiger Platzhalter.

## Scanner einstellen

Mit dem Prüfbogen (`/vorrat/station/karte`) prüfen. Jeder Code muss
das Erwartete auslösen:

- Tastatur-Emulation (HID), Belegung **US**, Enter als Abschluss.
- GS als `~` ausgeben, falls der Scanner Ctrl+] nicht kann.
- Symbologie-Kennung (AIM ID) darf an oder aus sein. Styr versteht
  `]C1`, `]d2`, `]Q3` und `]e0`.
- Kommt der Digital Link mit `-` statt `/` an, stimmt die Belegung
  nicht.

Der Prüfbogen (styr-intern #85) hat zwei Teile:

- **Strichcodes:** EAN-13 bekannt und unbekannt, Waage-Etikett,
  Digital Link als Code 128 (Test der Belegung).
- **GS1:** je Zeile derselbe Inhalt als QR (Digital Link),
  GS1 DataMatrix, GS1-128 und, wo es eine gibt, als EAN-13 daneben.
  Zeilen: mindestens haltbar bis, zu verbrauchen bis, Los und
  Seriennummer, Datum mit Tag 00, Gewicht (GTIN mit 9 vorn, bucht
  500 g Hackfleisch aus den Testdaten), variables Maß ohne Gewicht (nur
  QR, die Station sagt „Frischware“), eigene Domain mit Pfadteilen vor
  `/01/`, Werbe-Adresse als Gegenprobe.
- Zwischen zwei Codes derselben Zeile mehr als 2 s warten. Sonst zählt
  die Doppelsperre sie als eine Packung. Das ist zugleich der Test für
  styr-intern #82.

`tests/pruefbogen.test.ts` schickt den Text jedes Codes, wie ein
Scanner ihn tippt, durch `code_lesen()` und prüft die Erwartung. QR und
Data Matrix zeichnet bwip-js (MIT) auf dem Server und prüft dabei die
GS1-Elementfolge. Im Browser kommt nur das SVG an.

Am 2026-12-06 ist der ganze Bogen als PDF gedruckt (Chrome headless)
und mit Apples Vision-Erkennung gegengelesen. Alle 32 Codes lesen sich
zurück wie erzeugt, auch GS in GS1 DataMatrix und GS1-128.

## Gerät koppeln (styr-intern #74, 2026-12-06)

Das Gerät an der Wand meldet sich nicht mit einem Konto an. Wer dort mit dem
eigenen Konto angemeldet bliebe, gäbe jedem im HWR die ganze App unter
seinem Namen. Stattdessen wird es einmal **gekoppelt**
([lib/server/station_geraet.ts](../app/src/lib/server/station_geraet.ts)):

1. Styr › Einstellungen › **Scanstationen** › „Neue Station …“ (Name,
   Ort HWR). Jede angemeldete Person darf das.
2. **Koppeln** zeigt einen Code: als Text (`ABCDE-FGH23`), als Code 128
   mit Vorsatz `STRKOPPEL` und als Adresse
   `…/station/koppeln?code=…`. Er gilt **einmal und zehn Minuten**;
   gespeichert ist nur sein Hash. Zeichen ohne 0/O, 1/I, Y/Z, damit
   man ihn abtippen kann und eine deutsche Tastaturbelegung des
   Scanners nichts vertauscht.
3. Das Gerät öffnet die Adresse, oder jemand hält den Strichcode vor
   den Scanner der offenen Koppelseite `/station/koppeln` (das Feld hat
   den Fokus, der Scanner tippt und schickt mit Enter ab). Der Kiosk
   kann immer `/station/koppeln` als Startseite haben: Ein schon
   gekoppeltes Gerät geht von dort gleich zur Station.
4. Das Gerät bekommt das Cookie **`styr_station`**: eigener Schlüssel
   (192 Bit, nur der Hash in der Tabelle `station`), `httpOnly`,
   `secure`, 400 Tage, bei Benutzung erneuert (höchstens einmal je
   Minute, zusammen mit „zuletzt gesehen“).

**Was das Cookie öffnet** steht in `station_darf()`: `/vorrat/station`
mit Aktionen, Befehlskarte und Prüfbogen, und den Live-Kanal `/live`.
Jeder andere Weg leitet zur Station um, `/api/` nimmt das Cookie gar
nicht an. Ist im selben Browser eine Person angemeldet, gilt die
Person. Die Stationsseite zeigt gekoppelt keine Wege zurück in die App.

**Buchungen der Station** tragen ihren Namen (`vorrat_buchung.station`)
und keinen Benutzer; neue Vorratszeilen bekommen ihren Ort. „Rückgängig“
an der Station nimmt nur deren eigene letzte Buchung zurück.

**Neu koppeln** ersetzt den Schlüssel, sobald der neue Code benutzt
ist; das alte Gerät landet dann wieder auf der Koppelseite.
**Entfernen** wirkt beim nächsten Aufruf des Geräts. Das Journal behält
den Namen.

Ohne gekoppeltes Gerät bleibt alles wie vorher: Angemeldet gilt
`STATION` aus `lib/server/station.ts` (Name „Station“, erster Lagerort).

## Lebenszeichen und neue Fassung (styr-intern #75, 2026-12-06)

Die Stationsseite ruft alle 30 Sekunden `/vorrat/station/lebenszeichen`
auf (`lib/lebenszeichen.ts`, Endpunkt daneben in `routes/`).

- **Zuletzt gesehen:** Das schreibt der Hook bei jedem Aufruf mit dem
  Cookie nach (`station_pruefen()`, höchstens einmal je Minute). Der
  Live-Kanal allein reicht nicht: Er ist eine einzige lange Anfrage.
- **Metriken** (`metriken.ts`, jede Minute an VictoriaMetrics):
  `styr_station_sekunden_seit_lebenszeichen{station="HWR"}` je
  gekoppeltem Gerät (nie gemeldet: ab dem Koppeln gezählt),
  `styr_stationen_gekoppelt` und `styr_scan_eingang_wartend`. Im
  Normalbetrieb liegen die Sekunden unter 90. Eine Station, die nur
  angelegt, aber nicht gekoppelt ist, liefert keine Reihe. Darauf lässt
  sich ein Alarm im Monitoring bauen, etwa ab 10 Minuten ohne
  Lebenszeichen.
- **Neue Fassung:** Die Antwort nennt die Fassung des Servers. Weicht sie
  von der eigenen ab, lädt die Seite neu, aber nur im Ruhezustand
  (`darf_neu_laden()`): nichts angezeigt, keine Einräum-Runde, kein
  Faktor, keine wartenden Scans, kein offener Dialog und seit
  `RUHE_MS` (60 s) keine Taste und keine Berührung. Hat das Neuladen
  die Fassung nicht gebracht, wird es für dieselbe Fassung erst nach
  zehn Minuten wieder versucht (sessionStorage).
- **Entfernt:** Leitet der Hook das Lebenszeichen zum Koppeln um,
  geht die Seite dorthin.

## Offen

- **styr-intern #75** Rest am Gerät: Neustart des Servers, Einspielen und
  Stromausfall am Pi ohne Handgriff überstehen ([station-pi.md](station-pi.md),
  „Probe“).
- **Kamera am echten iPhone ausprobieren** (styr-intern #76): Live-Bild,
  Erlaubnis, auch als App auf dem Home-Bildschirm.
- **styr-intern #60** (Hardware und Montage): Raspberry Pi mit Kabel, Aufbau in
  [station-pi.md](station-pi.md).
- **Labeldrucker:** Chargen (styr-intern #80, #81), ihre Anzeige (styr-intern #84), das Gewicht
  aus dem Code (styr-intern #83) und die Meldungen zu bald Ablaufendem (styr-intern #86,
  Morgenmitteilung, Kochvorschläge, Essensplan) sind seit 2026-12-18
  gebaut. Seit 2026-12-07 mit einem Labeldrucker gedacht,
  der je Stück ein Etikett druckt; Einzelheiten in
  [offene-punkte.md](offene-punkte.md) › Noch zu bauen.
- **Schwellen messen**: 70 ms je Zeichen, 700 ms und 2 s für die
  Doppelsperre. Sie sind geschätzt und gehören mit dem echten Scanner
  nachgemessen (Konstanten oben in `lib/scan.ts`).

## Hauscodes (2026-12-07)

Für Ware ohne Strichcode (Brot, Eier, Obst, Selbstgemachtes).
Entscheidung vom 2026-12-07: neben dem Blatt „Ohne Code“ am iPhone auch
eigene Codes, damit die Station im HWR solche Sachen buchen kann.

- **Format** `STRH` + vier Ziffern (`STRH0001`), als Code 128 gedruckt.
  Der Vorsatz `STR` kann wie bei den Befehlen kein Produktcode sein, nur
  Großbuchstaben ohne Y/Z und Ziffern – kommt auch bei deutscher
  Tastaturbelegung des Scanners richtig an. `code_lesen()` (`lib/scan.ts`,
  `HAUSCODE`) liefert ihn als `produkt` mit `quelle: 'haus'`.
- **Warum nicht der GS1-Bereich für ladeninterne Nummern** (`2…`): den
  lehnt `ist_waage()` als Waage-Etikett ab, und er wäre mit echten
  Etiketten aus dem Laden verwechselbar.
- **Gespeichert** als gewöhnliche `produkt`-Zeile mit dem Hauscode in
  `code`, fest einem Lebensmittel zugeordnet. Damit läuft er durch
  denselben Weg wie jede EAN (`scan_verarbeiten` → `produkt_buchen`), an
  der Station und an der Kamera. Keine Migration. Die Aktion `scan`
  der Stationsseite prüft eingehende Codes mit `gtin14()` und lässt
  Hauscodes vorher eigens durch (seit 2026-12-07 abends, vorher lehnte
  sie jeden Hauscode mit „Das ist kein Produktcode.“ ab).
- **Open Food Facts** wird nie gefragt: `nachschlagen()` fragt nur
  Ziffernfolgen von 8 bis 14 Stellen; angelegte Hauscodes stehen ohnehin
  auf `nachschlag: 'unbekannt'`, `bild_nachschlag: 'keins'`.
- **Anlegen** mit `hauscode_anlegen()` in `lib/server/codes.ts` (nächste
  Nummer nach der höchsten, keine Lücken füllen; der eindeutige Index
  sichert gleichzeitiges Anlegen). Zwei Wege: im Blatt „Vorrat ändern“
  unter „Codes für die Scanstation“ › „Hauscode anlegen“ (fragt, was ein
  Scan zählt; gibt es schon einen, heißt sie „Weiteren Hauscode
  anlegen“ – mehrere je Lebensmittel sind gewollt, Eier gibt es zu 6 und
  zu 12), oder im Blatt
  „Ohne Code“ mit dem Schalter „Hauscode für die Station“ – dann zählt ein
  Scan die eingetragene Menge („6 Eier“ → 6 Stück je Scan); gibt es schon
  einen mit derselben Menge, bleibt es bei dem, eine andere
  Packungsgröße bekommt einen eigenen. Auf dem Bogen steht die
  Bezeichnung („Eier, 6er-Packung“), sonst der Name.
- **Drucken** auf `/vorrat/codes/hauscodes` (Bogen „Ohne Strichcode“, wie
  die Befehlskarte, ⌘P): je Code eine gestrichelte Kachel mit Name,
  Strichcode und „1 Stück je Scan“ – laminiert neben den Scanner oder
  ausgeschnitten auf Brotkasten und Glas. Die Seite gehört Personen, nicht
  der gekoppelten Station (`station_darf`).
- Bearbeiten und Löschen wie jeder Code (`CodeBearbeiten.svelte`,
  `/vorrat/codes`, dort als „Hauscode STRH…“ gekennzeichnet). Ein
  gelöschter Hauscode gilt an der Station wieder als unbekannt.
- Der Prüfbogen hat eine Zeile `STRH0000`, um den Scanner darauf zu testen.
