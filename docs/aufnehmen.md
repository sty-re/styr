# Beim Kochen aufnehmen

Stand 2026-12-23. Jemand kocht nach Gefühl, und am Ende steht ein Rezept
da: Zutaten werden gewogen oder getippt, ein Verb beginnt den Schritt und
startet die Uhr, Fotos macht das Telefon. Danach schlägt Styr glatte Werte
vor. Es geht mit der Küchenwaage und genauso ohne, auch bei `WAAGEN=aus`.

## Gebaut

| Teil | Wo |
|---|---|
| Was eine Handlung ändert, rein | `app/src/lib/aufnahme.ts` |
| Glätten | `app/src/lib/glaetten.ts` |
| „Was ist das?“ und „Und jetzt?“ | `app/src/lib/namensvorschlag.ts` |
| Nachgekocht: Vergleich und Übernehmen | `app/src/lib/aufnahme_vergleich.ts` |
| Beginnen, handeln, zurücknehmen, beenden | `app/src/lib/server/aufnahme.ts` |
| Woraus geraten wird | `app/src/lib/server/aufnahme_wissen.ts` |
| Nachrichten vom Telefon prüfen | `app/src/lib/server/aufnahme_weg.ts` |
| Feld `aufnahme` im Stand der Waage, Meldungen `aufnahme_…` | `app/src/lib/server/waage_aufnahme.ts` |
| Tabellen `aufnahme`, `aufnahme_handlung` | Migrationen 0034 und 0037 |
| Seite, Blätter | `app/src/routes/rezepte/[id]/aufnehmen/`, `app/src/lib/components/aufnahme/` |
| Eine Aufnahme am Telefon | `app/src/lib/aufnahme.svelte.ts` |
| Was noch nicht oben ist | `app/src/lib/aufnahme_schlange.ts` |
| Ablage, Leitung, Nachholen, Abmelden | wie der Editor: `app/src/lib/rezept_ablage.ts`, `rezept_leitung.ts` |
| Sprechen: Baustein, Deuten, Zerlegen | `app/src/lib/components/aufnahme/Sprechen.svelte`, `lib/gesprochen_deuten.ts`, `lib/server/gesprochen.ts` |
| Befehle | `app/src/lib/server/befehle/aufnahme.ts` |
| Tests | `tests/aufnahme_kern`, `tests/aufnahme`, `tests/aufnahme_gleichzeitig`, `tests/aufnahme_leitung`, `tests/aufnahme_vergleich`, `tests/befehle_aufnahme`, `tests/gesprochen_deuten`, `tests/aufnahme_zwei` (Zufallsfolgen mit zwei Telefonen und Waage, auch nachgekocht), `tests/rezept_editor_zwei` (mit dem Editor), `tests-e2e/aufnehmen` |

Die Seiten und das Protokoll der Waage stehen in `docs/schnittstelle.md`
› Aufnehmen im Repo `styr-waage`. Wer dort etwas ändert, ändert zuerst
diese Vorlage.

## Wege

| Weg | Was |
|---|---|
| `/rezepte/aufnehmen` | beginnt und leitet weiter, mit `?rezept=` das Nachkochen, oder das Aufnehmen in diesem Entwurf. Läuft schon eine Aufnahme, fragt die Seite, ob man dort mitmacht |
| `POST /rezepte/aufnehmen` | `{ id, rezept? }` → `{ rezept }`, die Id des Entwurfs |
| `/rezepte/<id>/aufnehmen` | die Seite, beim Kochen und zum Durchsehen |
| `GET`, `POST …/aufnehmen/stand` | den Stand holen, eine Handlung schicken |
| `POST …/aufnehmen/foto?id=` | ein Foto, Bytes wie beim Rezeptbild |
| `GET …/aufnehmen/namen?q=&g=` | Namen suchen oder nach der Menge raten |

## Entscheidungen

- **Eine Handlung, eine Funktion.** `anwenden()` in `lib/aufnahme.ts`
  sagt, was eine Handlung am Rezeptdokument und an der Aufnahme ändert.
  Server und Telefon benutzen dieselbe: Das Telefon zeigt sofort, was der
  Server danach daraus macht, auch ohne Netz.
- **Das Rezept ist von Anfang an da**, als Entwurf. Jede Handlung sichert
  über `dokument_sichern()`, und in derselben Transaktion (`dazu`) den
  Stand der Aufnahme. Nach einem Neustart geht es genau dort weiter, die
  Uhren stehen als Zeitpunkt in der Datenbank.
- **Eine Meldung zählt einmal.** Jede trägt eine Id vom Gerät, und
  `aufnahme_handlung` merkt sie sich, solange die Aufnahme besteht. Neue
  Zutaten und Schritte bekommen ihre Id aus der Id der Handlung, dieselbe
  auf Telefon und Server.
- **Rückgängig nimmt den letzten Handgriff zurück, gleich von wem.** In der
  Küche ist das der, den man gerade gesehen hat. Bis zu 40 nacheinander,
  auch das Beenden. Zurück geht nur der Unterschied, den genau diese
  Handlung gemacht hat. Hat daran inzwischen jemand etwas geändert, im
  Editor zum Beispiel, bleibt es, und Rückgängig ist grau. Das Telefon
  nennt dabei die Handlung, die es meint: Kam gerade noch eine von jemand
  anderem dazu, geschieht nichts, und es steht da. Der Waage sagt `tara.g`
  das Gewicht der zurückgenommenen Zutat, es steht an der Handlung.
- **Was allein läuft, läuft daneben weiter.** Köcheln, Backen und Ruhen
  halten niemanden auf: Die nächste Zutat oder das nächste Verb beginnt
  einen Schritt daneben, außer jemand sagt „dazu“. Worauf ein Schritt
  wartet (`nach`), ergibt sich daraus, was fertig war, als er begann. So
  stimmt später der Zeitplan.
- **Unbenanntes heißt „Zutat 1“**, bis jemand es benennt. Es ist Freitext
  am Rezept und wird nie ein Lebensmittel (`ist_freitext()`).
- **Der Satz wächst mit, solange er von Styr ist.** Kommt Olivenöl dazu,
  wird aus „Hackfleisch anbraten.“ „Hackfleisch und Olivenöl anbraten.“
  Einen selbst geschriebenen Satz fasst Styr nicht an.
- **Geglättet wird erst beim Beenden**, je Zeile oder für alles umkehrbar:
  die rundeste Zahl, die höchstens 3 % (unter 100 g 5 %) daneben liegt,
  bei Zeiten 6 %. Liegt keine so nah, bleibt das Gemessene: 7 g Salz
  bleiben 7 g, 1:40 bleibt 1:40. Was jemand von Hand berichtigt
  hat, rundet Styr nicht. Unter 20 Sekunden bekommt ein Schritt keine Zeit.
- **Nachkochen arbeitet auf einer Kopie.** Das Rezept selbst ändert sich
  erst mit „Übernehmen“, dann nur um die gewählten Abweichungen und immer
  mit einer Fassung davor. 5 % mehr oder weniger, eine Minute oder 10 %
  der Zeit gelten nicht als anders. Andere Portionen rechnet Styr zurück.
- **Verglichen wird mit dem, womit gekocht wurde**, der Kopie vom Beginn
  (`vorlage`), in ihrer Einheit. Hat inzwischen jemand das Rezept geändert,
  gilt das weiter: Es steht in der Zeile als das Alte, und nur was gewählt
  ist, ändert sich. Ist dort gelöscht, woran eine Abweichung hängt, kommt
  es als neuer Eintrag zurück, wenn jemand sie wählt.
- **Jede Abweichung ist eine Zeile**, auch was jemand an der Kopie im
  Editor ändert: Name, Hitze, Foto, Reihenfolge, Zeitplan, eine Zutat in
  einem anderen Schritt. Sobald es eine gibt, geht auch „Als Variante“.
- **Vermerke „bitte nachsehen“** gehen am Rezept nur, wo eine gewählte Zeile
  die Stelle ändert oder jemand sie in der Kopie bestätigt hat. Ist die
  Änderung abgewählt, bleibt der Vermerk. Neue Einträge bringen ihren mit. Hat
  jemand sonst nichts getan als bestätigt, gilt das mit „Fertig“ auch am
  Rezept.
- **Übernommen wird nur, was jemand gesehen hat.** Zum Vergleich gehört ein
  Stand (`abweichungen_stand`), und `uebernehmen` schickt ihn mit den
  gewählten Zeilen (`{ mit, stand }`). Haben sich Rezept oder Kopie seither
  geändert, kommt 409, und der Vergleich steht neu da. „Fertig“ ohne
  Abweichung heißt `verwerfen` mit `nur_gleich`: Der Server sieht selbst
  noch einmal nach. Am Telefon gibt es den Vergleich erst, wenn der Server
  alles hat, was dort geschah.
- **Eine eingetragene Zeit geht der Uhr vor**, auch bei einem Schritt, der
  noch läuft (`von_hand` in der Lage).
- **Dasselbe Gewicht zählt einmal.** Telefon und Waage zeigen es beide, und
  beide können es bestätigen. Mit dem Gewicht kommt `tara_nr`, die Nummer
  der Null, auf die es sich bezieht. Hat inzwischen jemand eingetragen, ist
  sie eine andere: 409 „Das ist schon eingetragen.“ Ohne das Feld wird
  eingetragen wie bisher.
- **Was am Telefon danach geschah, bleibt.** Ohne Netz hat das Telefon mit
  dem doppelten Gewicht vielleicht schon einen Schritt begonnen. In der
  Schüssel ist es einmal, also kommen Text, Zeit, Foto und Name an den
  Schritt und die Zutat, wo es schon steht (`statt` in der Lage,
  `doppeltes_gewicht()`). Hat die Zutat noch keinen Namen, gilt der aus der
  abgelehnten Meldung, vom Telefon wie von der Waage. Rückgängig nimmt
  dieses Benennen für sich zurück. Dasselbe Verb an beiden Geräten ist ein Schritt.
  Ein anderes Verb wird ein eigener Schritt ohne die Zutat, ebenso alles am
  Telefon, wenn jemand den anderen Schritt inzwischen weggenommen hat. Die
  Absage bringt den Stand gleich mit.
- **Die Waage beginnt nur Neues oder ein fertiges Rezept.** Einen Entwurf
  aus dem Editor macht sie nicht zur Aufnahme (409). Läuft in ihm schon
  eine, steigt sie ein, löschen kann sie ihn nicht (`aus_entwurf`).
- **Ein falsches Feld gilt nie als fehlend**, weder von der Waage noch vom
  Telefon: 400. Sonst hieße ein falsch geschriebenes `nur_leer` löschen.
- **Gesichert wird im Namen dessen, der begonnen hat.** Wechseln Waage und
  Telefon sich ab, entstünde sonst jedes Mal eine Fassung. Zwischenstände
  einer Aufnahme werden mit „Fertig“ gelöscht, was unter „Nicht
  übernommen“ liegt oder einen Namen hat, bleibt.
- **Namen raten** nach vier Dingen, in dieser Reihenfolge: übliche Mengen
  dieses Lebensmittels in Rezepten, was mit den schon genannten zusammen
  vorkommt, was in g oder kg da ist, was in den letzten Tagen gekauft oder
  angebrochen wurde. „Angebrochen“ heißt: aus dem Vorrat genommen, einen
  eigenen Vermerk gibt es nicht. Was eben gewogen wurde, steht nie vorn.
- **Die Aufnahme geht dem Kochen vor**, solange sie läuft: Die Waage zeigt
  sie, und der Kochmodus zeigt kein Gewicht. `kochen` bleibt im Stand, für
  Waagen, deren Firmware `aufnahme` nicht kennt.
- **Gemeldet wird `aufnahme` nur an `/live`**, nicht an
  `/api/v1/ereignisse`.

## Zu mehreren und ohne Netz

- **Eine offene Seite ist eine Bearbeitung**, wie im Rezepteditor
  ([oberflaeche-rezepteditor.md](oberflaeche-rezepteditor.md) › Sichern):
  Person, Rezept, eigene Kennung. Was sie noch nicht losgeworden ist,
  liegt als ein Datensatz in derselben Ablage, nur mit Handlungen statt
  einem Dokument, Fotos eingeschlossen. Zwei Tabs und zwei Personen am
  selben Gerät schicken nur Eigenes.
- **Der Reihe nach, mit der Zeit von damals.** Angekommen ist eine
  Handlung erst, wenn der Server den Stand der Aufnahme zurückgibt. Was
  ein geschlossener oder abgestürzter Tab zurückließ, holt `nachholen()`
  zusammen mit dem Editor nach. Ohne Web Locks (http) steht es in der
  Aufnahme und im Editor zur Wahl, statt von selbst hochzugehen.
  Beginnen, Fertig und Übernehmen brauchen Netz.
- **Genau einmal:** `aufnahme_handlung` hängt am Rezept und bleibt auch nach
  „Fertig“. Ging nur die Antwort verloren und dieselbe Handlung kommt noch
  einmal, zählt sie nicht wieder.
- **Ein Foto** gehört zu dem Schritt, der bei der Auswahl dran war, und
  steht sofort da. Es hat seinen Platz in der Reihe, auch wenn es noch
  verkleinert wird: „Schritt fertig“, „Beenden“ und „Fertig“ warten auf es.
  Ist sein Schritt inzwischen gelöscht, bekommt es der jetzige.
- **Sitzung abgelaufen:** Die Seite sagt es, behält alles und führt zur
  Anmeldung und zurück. Meldet sich jemand anderes an, bleibt es liegen,
  bis die Person wieder da ist. **Abmelden** fragt, wenn noch etwas
  wartet, löscht es dann und beendet die Aufnahme auch in anderen Tabs.
- **Der Editor am selben Entwurf** darf mitschreiben. Beides bleibt, und
  Waage und Telefon zeigen es sofort. Eine dort eingetragene Menge oder
  Zeit rundet das Beenden nicht. Fertig wird der Entwurf nur in der
  Aufnahme.
- **Ungesicherte Eingaben am Herd.** „Abbrechen“, Escape und Wegziehen
  fragen bei geänderten Zutaten, Sätzen und Minuten nach. Auch vor dem
  Löschen oder dem Wechsel des Verbs kannst du weiter bearbeiten. Im Blatt
  „Und jetzt?“ steht der Cursor gleich im Feld für die Zutat.
- **Fertig, Übernehmen, Verwerfen und das Wegräumen leerer Aufnahmen**
  prüfen und ändern in einer Transaktion mit Sperre auf dem Entwurf. Was
  bis dahin gesichert war, ist dabei. „Abbrechen“ in einer leeren Aufnahme
  verwirft nur, wenn am Server auch nichts steht.
- **Nachzügler:** Was nach dem Beenden ankommt, gehört noch dazu. Kommt es
  nach „Fertig“, ändert sich das Rezept nicht mehr. Das Telefon spielt dann
  alles Wartende auf dem Stand ab, den es kannte, mit den laufenden
  Schritten von damals, und schickt das Ergebnis zusammen (`nachtrag`). Es
  liegt als eine Fassung „Nicht übernommen“ am Rezept. Einzeln fände die
  Milch den Schritt nicht, den sie begonnen hat.
- **Gelöscht oder verworfen, und hier wartet noch etwas:** Es bleibt liegen,
  bis jemand entscheidet. „Behalten“ macht aus dem letzten bekannten Stand
  und allem Wartenden wieder einen Entwurf unter derselben Id, auf der
  offenen Seite geht die Aufnahme darin weiter, sonst steht die Frage unter
  Rezepte. Was ein zweites Gerät danach noch schickt, kommt mit hinein, und
  als Fassung daneben, wenn es dem widerspricht.
- **Ein Foto, das der Server nicht nimmt,** bleibt im Gerät, bis es jemand
  noch einmal schickt oder entfernt. „Fertig“ wartet darauf.
- **Zusammengeführte Lebensmittel** werden auch in dem ersetzt, was
  Rückgängig zurückholen könnte, und fallen aus den Vorschlägen.

## Sprechen

Nur, wo `KI_SPRACHE_ADRESSE` steht ([ki.md](ki.md)). Das Mikrofon ist im
Blatt hinter „+“, neben dem Feld „500 g Mehl“. **„+“ gedrückt halten** spricht
gleich, Loslassen heißt fertig. Die Seite selbst bekommt keinen Knopf dazu:
Haken, Kamera und „+“ braucht man mit nassen Händen groß, und ein viertes
Zeichen hätte sie kleiner gemacht. Solange jemand spricht, stehen dort Uhr,
Pegel, „Abbrechen“ und „Fertig“. Wann das Mikrofon zuhört und wann es aus
ist, steht in [ki.md](ki.md) › Entscheidungen.

| Gesagt | Wird |
|---|---|
| „Zwei Esslöffel Olivenöl und eine Zwiebel“ | zwei Zutaten |
| „Mehl“, und 503 g liegen auf der Waage | 503 g Mehl |
| „Jetzt anbraten“, „fünf Minuten anbraten“ | ein Schritt, die Uhr läuft |
| „Fertig“, „Die Zwiebeln sind fertig“ | der Schritt ist fertig |
| „Das waren 300 Gramm Linsen“, „nein, 400“ | berichtigt die Zutat von eben |
| „800 Gramm Tomaten dazugeben, 45 Minuten köcheln“ | ein Schritt mit Zutat und Zeit |
| „Ganz vorsichtig, mit Deckel“ | kommt zum Satz des laufenden Schritts, wenn Styr den gebaut hat, sonst ein neuer Schritt |

- **Gedeutet wird am Telefon**, auf dem Stand, der dort steht, und jedes Stück
  auf dem Stand nach dem vorigen. Heraus kommen gewöhnliche Handlungen: Sie
  warten ohne Netz, zählen einmal und lassen sich zurücknehmen. Dazu gibt es
  zwei neue: `satz` (Schritt mit Zutaten und Zeit in einem Zug) und `saetze`.
- **Nichts Zerstörendes.** Löschen, Zurücknehmen, Verwerfen und Beenden
  gehen nur mit dem Finger, Styr sagt dann, wo. Nach so einem Wort zählt auch
  der Rest nicht mehr.
- **Eigener Text wird nie ersetzt** (`beschreibbar()` in `lib/aufnahme.ts`).
  Verben und Gesprochenes schreiben nur in einen leeren Schritt oder über
  einen Satz, den Styr selbst gebaut hat („2 Zwiebeln anbraten“ wird „Die
  Zwiebeln langsam anbraten“), gleich ob die Uhr läuft. Sonst beginnt ein
  neuer Schritt, auch wenn jemand anderes den Satz gerade erst schrieb. Die
  Sätze eines nachgekochten Rezepts sind eigene.
- **Das Gewicht** ist das vom Ende des Sprechens, nicht das von danach. Hat
  es beim Sprechen oder Aufschreiben schon jemand an der Waage bestätigt,
  zählt es nicht noch einmal: Name, Verb, Satz und Zeit gehen an die Zutat und
  den Schritt, wo es steht, wie bei getippten Handlungen.
- **Unsicheres** geht an ein Modell, wenn eines eingerichtet ist, sonst gilt,
  was Styr verstanden hat ([ki.md](ki.md) › Entscheidungen).
- **Aufschreiben braucht Netz.** Ohne sagt es das, und Tippen geht weiter.

**Sätze glätten** steht beim Durchsehen unter Name und Portionen, wenn
`KI_ANBIETER` gesetzt ist. Es ist dasselbe Blatt wie im Editor. Übernommenes
wird eine Handlung `saetze`; hat inzwischen jemand den Satz geändert, bleibt
seiner. Den Stand davor hält der Server als Fassung „Vor dem Glätten“ fest,
auch über „Fertig“ hinaus. War beim Lesen etwas unsicher, weist „Fertig“ einmal darauf hin, wie
im Editor.

## Die Seite

Ein Blickfang: die Uhr, oder das Gewicht, wenn etwas auf der Waage liegt,
oder die Verben, wenn gerade nichts läuft. Darüber der Text, der
entsteht, jeder Name zum Antippen. Unten Schritt fertig, die Kamera und
„+“. Ab 900 px steht der Text links, die Zahl mit den Knöpfen rechts. Die
Seite füllt den Bildschirm ohne Tab-Leiste und Rezeptspalte
(`+page@.svelte`), das Display bleibt an (`lib/wach.ts`).

Über http im Hausnetz geht alles ebenso, nur bleibt das Display nicht von
selbst an.

**Zum Editor und zurück:** Beim Durchsehen steht oben „Bearbeiten“, beim
Kochen steht „Im Editor öffnen“ unter „Abbrechen“. Der Editor führt von
dort mit „Zurück“ und „Fertig“ wieder hierher. In einem neuen, leeren
Rezept steht oben „Aufnehmen“ mit rotem Punkt, sonst unter „…“ „Beim Kochen
aufnehmen“. Ein Entwurf wächst dabei weiter, was darin steht, gilt als
getan. Ein fertiges Rezept wird nachgekocht.

Der Text besteht aus `<span role="button">` statt `<button>`: Ein Knopf
bricht nicht mit der Zeile um.

## Ausprobieren ohne Waage

```sh
cd app
node werkzeuge/waage-spielen.mjs aufnehmen 2      # ein ganzes Ragù, 2 s je Handgriff
node werkzeuge/waage-spielen.mjs live &           # Kanal offen halten, dann von Hand:
node werkzeuge/waage-spielen.mjs aufnahme beginnen
node werkzeuge/waage-spielen.mjs legen 503
node werkzeuge/waage-spielen.mjs knopf            # nimmt den ersten Namen
node werkzeuge/waage-spielen.mjs aufnahme verb '{"verb":"Anbraten"}'
node werkzeuge/waage-spielen.mjs aufnahme         # was auf der Anzeige stünde
```
