# Oberfläche: Rezepte im Detail

Ausgelagert aus [oberflaeche.md](oberflaeche.md), als diese an die
60-kB-Grenze kam. Hier stehen die Teile der Rezeptseite und des
Kochmodus, die nach dem 2026-12-06 dazugekommen sind. Die Grundlage
(Farben, Abstände, HIG-Belege) bleibt in `oberflaeche.md`.

Die Seiten zum Aufnehmen beim Kochen (2026-12-23) stehen in
[aufnehmen.md](aufnehmen.md) › Die Seite. Hinein führen das Zeichen neben
„+“ in der Übersicht, dasselbe auf der Rezeptseite und „Beim Kochen
aufnehmen“ im Menü einer Zeile.

## Übersicht: „Alles da“ und „Fast alles da“ (2026-12-13)

Ein Block „Das geht mit dem Vorrat“ mischte, was sofort geht, mit
Rezepten, denen bis zu zwei Zutaten fehlen. Von zwei Entwürfen ist A
gebaut; B hatte einen
Abschnitt mit zwei Gruppen und am iPad flachere Fotokacheln.

- **Zwei Abschnitte**, jeder für sich einklappbar. Die ganze Überschrift
  ist der Schalter (44 pt, `aria-expanded`, `disclosure-controls.md`),
  zugeklappt steht die Zahl dahinter. Ein leerer Abschnitt entfällt.
- **Unter „Alles da“** steht nicht mehr bei jedem „alles da“, sondern was
  beim Aussuchen hilft: „Mengen prüfen: …“, sonst „geplant am …“ oder
  „vor 4 Wochen gekocht“, sonst die Zahl der Zutaten. „fehlt: …“ bleibt
  in der Akzentfarbe (seit 2026-12-06).
- **Ab 1100 px flache Kacheln:** 64-px-Bild links, mit und ohne Foto
  gleich hoch. Vorher stand das Bild groß oben, ohne Foto eine ebenso
  große graue Fläche. Darunter 1100 px Zeilen wie „Alle Rezepte“.
- **Der Titel rechts** heißt ab 1100 px „Das geht mit dem Vorrat“
  (`titel_breit` in `Seitenkopf.svelte`). „Rezepte 9“ steht schon in der
  Spalte daneben.
- **Nichts kochbar:** „Gerade nichts. Wähle links ein Rezept.“, beides
  zugeklappt nur der zweite Satz.
- **Gemerkt je Gerät** im Cookie `styr_vorrat_zu` (Pfad `/rezepte`) als
  „da“, „fast“ oder beides, damit der Server die Seite gleich richtig
  ausliefert. Das alte „1“ gilt als beide zu.
- Regeln und Texte in `lib/rezept_uebersicht.ts`.
- **Bald Ablaufendes zuerst** (styr-intern #86, seit 2026-12-18):
  Verbraucht ein Rezept etwas, das heute bis in drei Tagen abläuft (jedes
  Datum, egal welcher Art; schon Abgelaufenes nicht), rückt es in seinem
  Abschnitt nach vorn, das früheste zuerst (`sortieren()` in
  `kochbar.ts`). Die Zeile sagt es in der Farbe von „bald“ auf der
  Vorratsseite: „verbraucht Lauch · heute“, „verbraucht Quark und Sahne ·
  bis morgen“, „· bis So“. Es ersetzt „vor 4 Wochen gekocht“; „fehlt: …“
  steht dahinter. Ohne Artikel, weil Styr das Geschlecht der Wörter nicht
  kennt. Rechnung in `lib/bald.ts`.

## Kochschritte: Zutaten, Fotos, Timer, Abhaken (2026-12-06)

Die Schritte der Zubereitung sahen „zu fad“ aus. Es gab
vier Vorschläge mit Vorschaubildern (A Zutaten/Zeit/Hitze im Schritt,
B Fotos zu einzelnen Schritten, C Zeitleiste zum Abhaken, D Kochmodus
mit allem). Gebaut sind **A, B und D**. **C nur als Einstellung je Person.**

### A: Was im Schritt steckt

Seit 2026-12-23 stehen Zutaten, Zeit und Hitze als Felder am Schritt.
Die Regeln zum Anzeigen stehen für Rezeptseite, Kochmodus und Waage
einmal in `schritt_anzeige()` (`app/src/lib/kochseiten.ts`),
`schritt_details.ts` liest den Satz.

- **Zutaten** des Rezepts, die der Satz nennt, stehen fett im Text. Die
  Zutaten des Schritts stehen mit Menge als graue Marke darunter („500 g Hackfleisch“,
  „2 Zwiebeln“; „Stück“ fällt weg). Erkannt werden nur großgeschriebene
  Wörter, damit „salzen“ nicht zu Salz wird. Einzahl und Mehrzahl
  (`namensvarianten`), Wortanfang („Knoblauchzehen“ zu Knoblauch) und
  Namensende („Tomaten“ zu Dosentomaten) zählen mit. Lieber eine Marke
  zu wenig als eine falsche.
- **Zeiten** („5 Minuten“, „zwanzig Minuten“, „30–40 Min.“, „1 ½
  Stunden“) als Marke mit Uhr in der Akzentfarbe. Bei einer Spanne läuft
  der Timer im Kochmodus bis zur ersten Zahl, dann nachsehen, und sie
  steht in der Einheit aus dem Satz („45–60 Min.“). Mehrere Zeiten zählen
  zusammen, außer was währenddessen geschieht („alle 10 Minuten
  umrühren“, „nach 15 Minuten wenden“). Es gilt
  das Feld am Schritt, auch wenn es leer ist: Wer die Zeit entfernt, hat
  auch beim Kochen keine Uhr. Sagt der Satz dasselbe, kommt die Angabe von
  dort, weil er auch Spannen und zwei Zeiten kennt.
- **Hitze** („180 °C Umluft“, „mittlere Hitze“) als Marke mit
  Thermometer, ebenfalls in der Akzentfarbe. Jede Temperatur hat ihre
  eigene Betriebsart: „180 °C Ober-/Unterhitze (160 °C Umluft)“ sind zwei
  Marken, am Schritt steht die erste.

Die Zutaten-Marken haben `--ruhend` als Grund, nicht `--flaeche`: In
der geteilten Ansicht am Mac und iPad ist der Grund rechts selbst weiß,
weiße Marken verschwanden dort.

Achtung beim Bauen: Die Rezeptseite hat schon eine Klasse `.zutat` für
die Zeilen der Zutatenliste (flex, mit Innenabstand). Das fette Wort im
Schritt heißt deshalb `.zutatwort`. Mit `.zutat` stand jede Zutat auf
einer eigenen Zeile.

### B: Fotos zu einzelnen Schritten

Tabelle `rezept_schritt_bild`, wie das Titelbild als `bytea` in der
Datenbank, damit die Fotos im täglichen Dump stecken. Welcher Schritt
eins zeigt, steht am Schritt (`bild_id`, seit 2026-12-23).

**Lesen:** Das Foto steht breit unter dem Schritt (höchstens 420 px,
4:3, abgerundet). Kein Foto, kein Platzhalter, nur wo es hilft.

**Endpunkte:** `POST /rezepte/<id>/schrittbild` nimmt rohe Bytes
(höchstens 3 MB) und antwortet mit der Id. Am Schritt steht sie erst,
wenn das Rezeptdokument sie nennt. `GET /rezepte/<id>/schrittbild/<bild>`
liefert es aus. Jedes Foto hat eine eigene Id und ändert sich nie,
deshalb `cache-control: immutable`. Einzeln löschen geht nicht, das
erledigt `fotos_aufraeumen()` ([architektur.md](architektur.md) ›
Rezepte als Dokument aus Schritten).

**Import:** WordPress-Rezeptplugins schreiben Fotos als `image` in den
`HowToStep`. `rezept_aus_html` liest sie mit (`schrittbilder` in
`GelesenesRezept`, höchstens zwölf), `rezept_uebernehmen` holt sie
nebeneinander, jedes für sich Beiwerk wie das Titelbild.

### D: Kochmodus

**Eine Handlung je Seite (2026-12-06).** Wunsch: größere
Bedienung, keine kleine Schrift, Mengen und Zeiten groß in der Mitte,
ohne Karten, schlicht, und „eher wie ein Thermomix, ein Schritt nach
dem anderen“. Ein erster Wurf mit Kacheln und einer mit einem Raster
großer Zahlen fielen durch („zu unruhig“).

- **Jeder Schritt ist eine Seite**, auf der Rezeptseite dieselbe Nummer.
  Beim Import und beim Umzug alter Rezepte wird jeder Satz ein Schritt:
  `teilschritte()` in `kochschritte.ts` trennt an Punkt, Ausrufe- und
  Fragezeichen, nicht nach Abkürzungen („ca.“) und nicht nach einer Zahl
  („die 2. Hälfte“). „Hackfleisch 8 Minuten anbraten. Tomaten dazu, 20
  Minuten köcheln.“ sind zwei Seiten mit je einer Uhr.
- **Eine Spalte, mittig:** der Satz groß mit fetten Zutaten, darunter
  je Zutat eine Zeile mit der Menge („500 g Hackfleisch“, Zahl fett in
  `--schrift-menge`), die Hitze in der Akzentfarbe („180 °C Umluft“,
  „mittlere Hitze“), darunter die Uhr. Keine Kästen, keine Flächen.
  Zutaten ohne Menge bekommen nur dann eine Zeile, wenn der Satz sie
  nicht nennt.
- **Die Uhr ist ein Ring**, der abläuft, mit der Zeit darin. Der Ring
  ist der Knopf: Tipp startet, Tipp hält an, Tipp setzt fort. Darunter
  „Zurücksetzen“. Ist die Zeit um, pocht der Ring, ein Tipp räumt ihn
  weg. Stehen zwei Zeiten in einem Satz („45 Minuten backen, danach
  10 Minuten ruhen“), stehen zwei kleinere Ringe nebeneinander.
- **Platz:** Der Ring richtet sich nach der Höhe zwischen Kopf und
  Knöpfen (`cqh`, `.inhalt` ist ein Container), damit er auf dem iPhone
  nicht unten herausfällt. Hat eine Seite eine Uhr und drei oder mehr
  Angaben, fließen die Angaben auf schmalen Geräten nebeneinander
  statt untereinander.
- **Breit (ab 60 rem, iPad quer, Mac):** Hat die Seite eine Uhr, steht
  sie rechts neben dem Satz, sonst reicht die Höhe nicht. Ohne Uhr
  bleibt es bei der einen Spalte.
- **Größen:** Nichts ist kleiner als 1,2 rem (`--k-klein`), Knöpfe
  60 px, „Weiter“ 72 px. Alle Größen stehen als `--k-…` oben im Stil
  von `Kochmodus.svelte`. Ein gefüllter Knopf je Seite („Weiter“),
  alles andere ist Schrift in der Akzentfarbe.
- Der Fortschritt ist ein durchgehender Balken, keine Striche mehr:
  Bei einer Seite je Satz wären es zu viele.
- Die Zutaten zum Abhaken sind schlichte Zeilen mit Haarlinien, die
  Menge rechts fett.
- Der Satz „Das Display bleibt an, solange gekocht wird“ ist weg. Das
  Display bleibt weiter an.

Die Teile für die Mengen liefert `schritt_details.ts`: `zutat_teile()`
(Zahl, Einheit, Name) und `grad`/`art` an der Hitze.

**Kein Scrollen, oder man sieht es (2026-12-08).** Entweder passt
alles auf eine Seite, mindestens auf dem iPad Air M1 quer, oder es muss
zu sehen sein, dass es weitergeht. Gemessen mit der Lasagne: Bei
1180×820 lief die Zutatenseite (zwölf Zutaten) um 245 px über, Schritt 1
mit Foto um 63 px. Jetzt, beides:

- **Passen (breit, ab 60 rem):** Ab sieben Zutaten stehen sie in **zwei
  Spalten**, von oben nach unten gelesen (`grid-auto-flow: column`,
  Zeilenzahl als `--zeilen`). Die Zeilen gehen über beide Spalten, die
  Haarlinien liegen auf einer Höhe; die erste Zeile jeder Spalte
  (`.spaltenkopf`) hat keine. Das **Foto eines Schritts ohne Uhr** steht
  rechts neben dem Satz (`.mit-foto`), wo sonst die Uhr steht. Mit Uhr
  bleibt das Foto über dem Satz; seine Höhe richtet sich nach dem Platz
  (`min(30vh, 34cqh)`, schmal mit Uhr `26cqh`). Ergebnis: Die Lasagne
  passt auf jeder Seite ohne Scrollen bei 1180×820 (Home-Bildschirm),
  1180×740 (Safari mit Leisten) und 820×1110 (iPad hochkant).
- **Sichtbar machen (überall):** Läuft eine Seite trotzdem über (lange
  Zutatenliste, iPhone), blendet der untere Rand aus und darauf steht
  **„Mehr“** mit Winkel nach unten in der Akzentfarbe. Ein Tipp rollt
  um 70 % der Höhe hinunter, Wischen geht wie immer; unten angekommen
  verschwindet „Mehr“. Ist man nicht mehr oben, blendet auch der obere
  Rand aus. HIG-Beleg: scroll-views.md, "Make it apparent when content
  is scrollable … displaying partial content at the edge of a view
  indicates that there's more content in that direction." Unter „Mehr“
  ist der Streifen ganz frei (Maske bis `100% - 3.75rem`), sonst stand
  die Schrift auf einer halb sichtbaren Zeile.
- Jede Seite beginnt oben. Vorher behielt `.inhalt` beim Blättern die
  Rollposition, und die nächste Seite begann mittendrin.
- Gemessen wird mit einem `ResizeObserver` auf dem Bereich und der
  Seite darin (Drehen, Foto geladen) und **zusätzlich sofort** beim
  Seitenwechsel: Der Beobachter meldet sich erst beim nächsten Zeichnen,
  und in einem Tab im Hintergrund blieb „Mehr“ sonst von der vorigen
  Seite stehen.

Timer von **anderen** Seiten stehen als Zeile unter dem Fortschritt:
Restzeit und „Schritt 3“, ein Tipp springt hin. Anhalten und
Zurücksetzen gibt es nur an der Uhr selbst. Ist einer um, pocht die
Zeile (nicht bei „Bewegung reduzieren“) und bekommt „OK“, dazu drei
Doppeltöne über Web Audio und Vibration, wo das Gerät es kann
(iPhone-Safari kann nicht vibrieren; der Stummschalter macht den Ton
stumm). Der Ton braucht einmal einen Fingertipp – das ist der Tipp auf
den Ring selbst.

**Klick neben die Spalte:** Der Kochmodus ist ein `<dialog>` über den
ganzen Bildschirm. `schliessbar` schließt bei einem Tipp auf das
`<dialog>` selbst, und das war am Mac jeder Klick neben die schmale
Spalte. Jetzt füllt eine `.buehne` den Dialog, der Klick trifft sie.
Escape und „Fertig“ schließen wie bisher.

Gemerkt wird das **Ende als Zeitpunkt** in `sessionStorage`, nicht die
Restzeit: Die Uhr stimmt auch nach einer Weile im Hintergrund.
„Fertig“ behält Timer, die noch laufen (der Ofen weiß nichts von
„Fertig“), und setzt nur Schritt und Haken zurück, seit 2026-12-27 auch
auf dem Server. „Fertig“ nach dem letzten Schritt gilt erst 600 ms nach
dem Blättern: Ein Doppeltipp auf „Weiter“ beendete sonst das Kochen für
alle.

Dabei gefunden und behoben: Das Sichern im Tab lief beim Öffnen vor
dem Laden und schrieb den alten Stand aus dem Speicher der Seite
zurück. Nach „Fertig“ landete man beim nächsten Öffnen deshalb wieder
beim letzten Schritt. Jetzt wird erst nach dem Laden gesichert
(`geladen`).

**Was läuft, was kommt (2026-12-23).** Läuft in einem Rezept etwas
nebeneinander, steht bei den Zutaten „Essen um“. Unter jedem Schritt
stehen dann laufende Timer mit ihrem Ende, die zwei nächsten Schritte und
das Essen mit Uhrzeit (`lib/kochablauf.ts`). Wer später dran ist als
geplant, sieht alles Weitere um so viel später. Ohne gewählte Zeit zählt
der jetzige Schritt als Anfang. Timer von anderen Seiten stehen dann hier
statt oben; abgelaufene und angehaltene bleiben oben. Hat der Schritt am
Telefon selbst eine Uhr, steht nur die nächste Zeile da, sonst verdeckte
die Liste den Ring. In einem Rezept, das der Reihe nach geht, und ohne
Timer bleibt alles wie vorher. Die Essenszeit gilt wie die Portionen für
alle Geräte der Sitzung.

### C: Abhaken als Einstellung

Einstellungen → „Rezepte“ → Schalter **Schritte abhaken**, je Person
(`benutzer.schritte_abhaken`, ab Werk aus), im Blatt wie auf der Seite.
Ist er an, wird die Zubereitung zur Zeitleiste: Die Nummer ist ein
Knopf (Treffläche 44 pt), erledigt füllt sie sich mit Haken in der
Akzentfarbe, der Text wird grau, die Linie zum nächsten Schritt farbig.
Über der Liste „2 von 4“ und „Zurücksetzen“. Gemerkt je Rezept im Tab
(`styr-schritte-<id>`, unter der Id des Schritts), wie im Kochmodus.

## Rezeptseite nach dem neuen Modell (2026-12-23)

- **„Bearbeiten“ führt in den Editor**
  ([oberflaeche-rezepteditor.md](oberflaeche-rezepteditor.md)).
- **Portionen** stehen mit Minus und Plus neben „Zutaten“. Die gewählte
  Zahl steht in der Adresse (`?portionen=6`), der Server rechnet damit
  Mengen, Fehlendes, Einkaufen, Planen und den Kochmodus. Das Rezept ändert
  sie nicht. Ohne Wahl gilt, wie gerade gekocht wird, sonst wie es heute
  geplant ist. Im Kochmodus steht sie neben „Zuerst bereitstellen“. Kocht
  schon jemand für eine andere Zahl, fragt ein Aktionsblatt, die sichere
  Antwort („Bei 4 bleiben“) ist die fette.
- **„Nach einer Zutat rechnen“** (`NachZutat.svelte`): Man ändert eine
  Menge, die übrigen ziehen sofort mit. Dabei kommen krumme Portionen
  heraus („5,8“), die der Kochmodus so nimmt. Der Essensplan rundet auf
  ganze.
- **Varianten** verweisen unten aufeinander.
- **Die Dauer** kommt aus dem Zeitplan, sobald ein Schritt eine Zeit hat,
  mit „etwa“, wenn etwas geschätzt ist.
- **Ein Rezept im Rezept** steht mit seinen Schritten an seiner Stelle.
  Sein Name ist die Überschrift über dem ersten davon und führt zu ihm.
- **Dieselbe Zutat in zwei Schritten** ist in der Zutatenliste eine
  Zeile. Die Liste folgt den Schritten, dahinter steht, was zu keinem
  gehört.
- **Entwürfe** stehen am Ende der Übersicht und der Rezeptspalte unter
  „Entwürfe“ und führen gleich zum Bearbeiten.

## Blatt „Verbraucht“ (2026-12-14)

Nach dem Kochen, über „Vorrat anpassen“ auf dem Schlussfoto oder die
Kachel unter Heute ([VerbrauchBlatt.svelte](../app/src/lib/components/VerbrauchBlatt.svelte)).

- **Alles ist angehakt.** Meist stimmt das Rezept, dann reicht ein Tipp
  auf „Abbuchen“. Ein Tipp auf die Zeile nimmt sie heraus, ein Tipp auf
  die graue Kapsel ändert die Menge.
- **Darunter steht der Rest**, nicht der jetzige Bestand: „danach 250 g“,
  „danach leer“, herausgenommen „bleibt bei 500 g“. Bei mehreren Orten
  steht davor, woher es kommt: „Küche, danach 0,25 l“. Wer die Menge
  ändert, sieht „im Rezept 150 g“.
- **Mengenfeld:** Leer oder unlesbar springt beim Verlassen auf die
  Rezeptmenge zurück, null nimmt die Zeile heraus.
- **„Sonst etwas leer?“** steht nur da, wenn es etwas gibt, dessen Einheit
  nicht passt. Nichts ist dort vorausgewählt.
- **„Abbrechen“ fragt bei geänderten Mengen oder Häkchen nach.** Die Kachel
  unter Heute bleibt, bis der Haushalt die Buchung abschließt.
- **Der Knopf auf dem Foto** ist in beiden Erscheinungen hell mit dunkler
  Schrift. Er fehlt, wenn nichts vom Rezept im Vorrat steht. Ohne
  Rezeptfoto gibt es kein Schlussbild, dann bleibt die Kachel.
