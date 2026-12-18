# Oberfläche: Vorrat

Wie `/vorrat` aussieht und warum. Grundlagen (Farben, Schrift, Akzent,
Menge und Stepper) in [oberflaeche.md](oberflaeche.md), die Station in
[scanstation.md](scanstation.md).

## Lagerorte einstellbar (2026-12-18)

Bis hierhin standen vier Orte fest in `lib/orte.ts`. Jetzt pflegt sie
jeder Haushalt unter **Einstellungen › Lagerorte** (Abschnitt „Vorrat“).

- **Tabelle `lagerort`** (Migration 0022): Schlüssel, Name, Rang,
  Vorauswahl. `vorrat.ort`, `produkt.ort` und `station.ort` zeigen per
  Text auf den Schlüssel, der beim Umbenennen bleibt. Neue Orte bekommen
  einen aus dem Namen (`kuehlschrank-keller`), nie `sonstiges` oder
  `suessigkeiten`.
- **Startorte:** Die Migration legt `hwr`, `kueche`, `tiefkuehler`,
  `sonstiges` an. Gibt es schon Personen, heißt der erste weiter „HWR“,
  sonst „Vorratsraum“. Eine leere Tabelle füllt `lagerorte_lesen()`
  selbst (Tests).
- **„Sonstiges“** fängt Zeilen ohne Ort auf, lässt sich umbenennen, aber
  nicht entfernen, und steht immer zuletzt.
- **Reihenfolge** = Abschnitte im Vorrat. Der erste Ort gilt für die
  Stationsseite ohne gekoppeltes Gerät (`station_vorgabe()`).
- **Vorauswahl** beim Eintragen (vorher fest die Küche): genau ein Ort.
  Beim Kochen wird zuerst von dort abgebucht. Tiefkühlkost geht in den
  Tiefkühler, solange es den Schlüssel `tiefkuehler` gibt.
- **Entfernen:** leer sofort. Liegt etwas darin oder zeigt ein Code oder
  eine Station darauf, fragt die Seite „Wohin damit?“ und verschiebt
  alles dorthin. Das Journal behält den alten Schlüssel. War der Ort die
  Vorauswahl, wird es das Ziel.
- **Eintragen prüft den Ort:** Ein unbekannter Ort wird zur Vorauswahl
  statt als freier Text gespeichert.
- Höchstens 12 Orte, Namen bis 30 Zeichen, kein Name doppelt.
- **Seite:** wie die iOS-Einstellungen. Tippen öffnet Umbenennen und
  Vorauswahl, „Bearbeiten“ zeigt rotes Minus und Griff. Gezogen wird mit
  Pointer-Events (geht am iPhone), am Griff auch mit den Pfeiltasten.
- Code: `lib/server/lagerorte.ts`, `routes/einstellungen/lagerorte/`,
  die reinen Regeln weiter in `lib/orte.ts` (bekommen die Liste
  übergeben). Tests: `tests/lagerorte.test.ts`, Browser in
  `tests-e2e/einstellungen.spec.ts`.

## Haltbarkeit je Packung (2026-12-18, styr-intern #84)

Seit den Chargen (styr-intern #80) hat eine Zeile mehrere Daten. Entwurf mit Bildern:
Der Wortlaut steht einmal in `lib/haltbarkeit.ts`.

- **Zwei Arten, zwei Wortlaute.** Mindestens haltbar (und ein Datum von
  Hand ohne Art): „noch 5 Tage“, „läuft heute ab“, danach „MHD seit 3
  Tagen über“ in **Orange**, weil die Ware dann oft noch gut ist. Zu
  verbrauchen bis: „in 5 Tagen verbrauchen“, „heute verbrauchen“, danach
  „seit 3 Tagen abgelaufen“ in **Rot**. Neben der Farbe steht immer ein
  Wort (color.md › Inclusive color). Ist nur der Monat bekannt: „bis Ende
  Dezember“.
- **Eine Angabe je Zeile**, wie bisher erst ab sieben Tagen vorher: die
  früheste Packung mit Datum. Betrifft sie nur einen Teil, steht „2 von 4
  · “ davor. „Braucht Nachschub“ und die Zähler rechnen unverändert mit
  `vorrat.haltbar_bis` („in zwei Tagen über“), das ist seit styr-intern #80 das
  früheste Datum mit Bestand.
- **Im Blatt „Vorrat ändern“** ist die Zeile „Haltbar bis“ weg. Darunter
  steht der Abschnitt „Haltbarkeit · 4 Dosen“ mit jeder Packung in
  Entnahme-Reihenfolge: Menge, Los oder Nummer, rechts das Datum
  („MHD 14.03.2027“, „verbrauchen bis 22.12.2026“) und, wenn es bald so
  weit ist, die Frist. Ohne Datum steht „Datum nachtragen“ in der
  Akzentfarbe. Die Fußnote sagt „Entnommen wird von oben nach unten“.
- **Tippen öffnet ein kleines Blatt darüber** (Muster „Ohne Code
  eintragen“): Umschalter Mindestens haltbar / Zu verbrauchen, Datum,
  „Nur der Monat“ (gilt bis zum Monatsende) und Menge. Mehr oder weniger
  wird gebucht wie Plus und Minus an der Zeile, nur auf genau diese
  Packung. Los und Seriennummer bleiben.
- **Löschen** durch Wischen nach links oder mit „Packung löschen“ im
  kleinen Blatt, danach unten „2 Dosen MHD Ende 12/2026 gelöscht ·
  Rückgängig“. Gelöscht wird als Entnahme über `buchen()`; Rückgängig
  legt die Packung mit ihrer Id wieder an.

## Braucht Nachschub (2026-12-13)

Unter der Suche steht gesammelt, was knapp, alle oder bald über ist. Bis
dahin sagte nur der Kopf „3 Sachen brauchen Aufmerksamkeit“, die Sachen
selbst waren über alle Orte verteilt. `layout.md › Best practices`:
„Order content by relative importance.“

- **Eine Regel für alle Zahlen:** `braucht_nachschub()` in `lib/orte.ts`
  gilt für den Abschnitt, die Zeile im Kopf, die Orte, die Seitenleiste
  und Heute.
- **Süßigkeiten nie** (seit 2026-12-13, `ohne_nachschub()` in
  `lib/kategorien.ts`): Man kauft sie nach Lust, nicht nach Bestand. Sie
  zählen nirgends mit, auch wenn sie ablaufen, und die Station setzt sie
  nicht von selbst auf die Liste. An der Zeile steht weiter „alle“, und
  von Hand kommen sie wie alles andere auf die Liste.
- **Die Kategorie** steht im Blatt „Vorrat ändern“ unter dem Ort. Sie
  gehört dem Lebensmittel, gilt also an jedem Ort und auf der Liste. Bei
  „Süßigkeiten“ sagt die Fußnote gleich, dass der Nachschub entfällt.
- **Je Zeile** Name, Grund („alle“, „geht zur Neige · noch 6 Tage“,
  „läuft heute ab“), Menge und „+“ (44 px). Liegt dasselbe Lebensmittel
  noch an einem anderen Ort, steht der Ort dabei, sonst hieße „alle“,
  es sei keins im Haus. Tippen auf den Namen und langes Drücken tun
  dasselbe wie in den Orten.
- **Der Knopf daneben** setzt alle auf einmal auf die Liste (Aktion
  `alle_auf_die_liste`). Er zählt jedes Lebensmittel einmal, auch wenn es
  an zwei Orten knapp ist, denn es wird ein Posten. Auf schmalen iPhones
  steht dort „2 auf die Liste“, sonst bräche die Zeile um.
- **Was auf die Liste kommt, bleibt stehen** und sagt „auf der Liste“.
  So rückt unter dem Finger nichts weg, und die Zahl im Kopf stimmt. Weg
  ist es, wenn der Vorrat wieder reicht.
- **Zuerst, was alle ist**, sonst nach Namen. Die Mengen stehen
  untereinander, egal was daneben steht.
- Beim Suchen ist der Abschnitt ausgeblendet, ohne Nachschub fehlt er.
- **In den Orten** entfällt die Textzeile „Auf die Liste“; sie machte
  einzelne Zeilen höher. Wischen und Kontextmenü bleiben.
- **Menge auf der Liste:** bis zur doppelten Mindestmenge wie bisher.
  Ist genug da und es läuft nur ab, bleibt sie offen. Vorher stand dann
  „1 g“ auf der Liste.

Überschrift mit Aktion daneben ist `Abschnittskopf.svelte`, auch für
„Noch besorgen“ im Essensplan.

## Abschnitt „Süßigkeiten“ (2026-12-13)

Der Vorrat ist nach Orten gegliedert, mit einer Ausnahme: Süßigkeiten
stehen beisammen, egal ob sie im HWR oder in der Küche liegen. Gesucht wird Lakritz unter
„Süßigkeiten“, nicht unter „HWR“.

- **Nach den Orten, vor „Sonstiges“.** Der Ort steht klein an der Zeile,
  dahinter die Haltbarkeit („Küche · noch bis morgen“).
- Klappt ein und aus wie ein Ort, im selben Cookie.
- **Der Ort bleibt gespeichert.** Stellt man die Kategorie um, steht die
  Sache wieder unter ihrem Ort.
- Andere Kategorien bekommen keinen Abschnitt, sonst stünde dieselbe
  Sache mal hier, mal dort. Regeln in `lib/orte.ts` (`abschnitt_von()`).

## Vorrat: Orte zuklappen (2026-12-04)

- **Die Überschrift ist der Knopf**, mit Pfeil rechts in der
  Akzentfarbe (nach unten offen, nach rechts zu) – das Muster der
  Disclosure-Gruppen aus `disclosure-controls.md`. Sie sieht aus wie
  vorher und ist auf ganzer Breite zu treffen.
- **Zugeklappt fasst sie zusammen:** Anzahl in Grau, dazu in der
  Warnfarbe, was Aufmerksamkeit braucht. Zuklappen darf „knapp“ nicht
  verstecken.
- **Langes Drücken = nur dieser Ort.** Der häufigste Wunsch („was ist
  in der Truhe?“) in einem Griff statt drei. Tippen bleibt das
  sichtbare, einfache Verhalten; das lange Drücken ist die Abkürzung
  wie beim Kontextmenü der Liste.
- **Je Gerät gemerkt**, nicht je Person: Am iPad in der Küche will man
  anderes sehen als am iPhone vor der Truhe.

## Vorrat: Suche und Scannen (2026-12-07)

Oben eine Suche, Hinzufügen vor allem über den Scanner.
Die Eingabezeile „Was ist da?“ mit Ortsauswahl ist weg.

- **Suchfeld** wie bei den Rezepten (search-fields.md: oben, über dem
  Inhalt, „Suchen“ als Platzhalter). Es filtert sofort beim Tippen,
  Teilstring im Namen, Groß- und Kleinschrift und Akzente gleich.
  Zugeklappte Orte zeigen beim Suchen ihre Treffer, ohne dass das
  Cookie `styr_vorrat_zu` sich ändert; der Pfeil an der Überschrift
  verschwindet so lange, Tippen und langes Drücken ruhen. Der Eingang
  (unzugeordnete Scans) ist beim Suchen ausgeblendet.
- **Ohne Treffer** stehen zwei Zeilen da: „„Hefe“ ohne Code eintragen“
  und „Scannen“ – die Suche führt so direkt zum Anlegen, wie die Suche
  in Kontakte zu „Neuer Kontakt“.
- **Ein Knopf im Kopf**: der Strichcode, Scannen mit Umschalter
  Entnehmen/Einräumen (Entnehmen vorgewählt). Am Vormittag des
  2026-12-07 stand daneben ein „+“, das denselben Scanner auf Einräumen
  öffnete; zwei Zeichen für dieselbe Kamera waren zu viel, das
  „+“ ist wieder weg. Hinzufügen heißt also: scannen und auf Einräumen
  umschalten, oder im Scanner „Ohne Code eintragen“. Nur „Scannen“ aus
  der Suche ohne Treffer öffnet gleich auf Einräumen.
- **„Ohne Code eintragen“** steht im Scan-Blatt unter dem Umschalter
  und öffnet ein kleines Blatt darüber (Abbrechen / Sichern): „Was“ mit
  Menge („6 Eier“, Vorschläge aus den bekannten Lebensmitteln) und
  „Ort“, der dem Namen folgt, bis man ihn selbst wählt. Fehler wie
  „Wie viel? Etwa „500 g Hackfleisch““ stehen im Blatt, das Feld bleibt.
  Nach dem Sichern geht es zurück in den Scanner, die Kamera ruht
  solange (`pause`).
