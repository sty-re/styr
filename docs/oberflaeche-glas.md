# Oberfläche – Formen von iOS 26 (ab 2026-12-10)

**Seit 2026-12-13 gilt das Glas nur noch am iPhone (unter 768 px Breite oder 500 px Höhe).** iPad
und Mac haben eine feste Seitenleiste und deckende Flächen, siehe
„iPad und Mac: ohne Glas“. Die Grenze ist die Breite, nicht das Gerät:
Ein iPad mini hochkant (744 pt) bekommt die Tab-Kapsel.

Umsetzung der Entwürfe vom 2026-12-10 für Tab-Kapsel, Kopf, iPad mit
Seitenleiste, Blätter und Menüs; gewählt wurden alle vier. Die Grundlagen davor
(Farben, Schrift, Navigation bis 2026-12-09) stehen in
[oberflaeche.md](oberflaeche.md).

**Kein Liquid Glass.** CSS kann unscharf machen, aber nicht brechen. Übernommen
sind die **Formen** von iOS 26 (schwebend, Kapsel, Linse, Randeffekt) und
ein Glas aus Unschärfe, leichter Wölbung und Lichtkante.

## Das Glas (`app.css`, Klasse `.glas`)

- **Eine Klasse für alles, was schwebt:** Tab-Kapsel, kleines Blatt, Kontextmenü,
  Eingabedialog. **Nie ein Knopf** (2026-12-14). Grund `--glas`, darüber ein Verlauf `--woelbung`,
  `blur(16px) saturate(170%)`, Schatten `--schatten-glas` und eine
  halbe Pixel-Kante `--glas-kante`. Die Lichtkante (`::after`) ist ein
  1-px-Ring aus einem Verlauf, ausgeschnitten mit `mask-composite`.
- **Komponenten setzen nur Variablen:** `--glas-grund`,
  `--glas-unschaerfe`, `--glas-deckend`. Nie `background` direkt, sonst
  schlägt es den deckenden Ersatz.
- **Dickeres Glas für Menüs und Blätter** (`--glas-dick`,
  28 px Unschärfe). `materials.md`: Regular für Menüs und Blätter.
- **Deckend ab 768 × 500 px** und bei „Kontrast erhöhen“ und „Transparenz
  reduzieren“, in `app.css` derselbe Block:
  `.glas` bekommt `--glas-deckend` (sonst `--flaeche-hoch`), keinen
  Filter, keine Lichtkante, dafür einen Ring in `--linie` (breit 0,5 px,
  bei erhöhtem Kontrast 1 px). Safari kennt
  nur `prefers-contrast` (siehe [oberflaeche.md](oberflaeche.md),
  „Transparenz in Safari“).

## Tab-Kapsel (iPhone, unter 768 px Breite oder 500 px Höhe)

- Schwebt 16 px über dem Home-Indikator (`--kapsel-unten`), 58 px hoch,
  an beiden Seiten 16 px Rand. `tab-bars.md`: „A tab bar floats above
  content at the bottom of the screen.“
- **Neutrale Linse** hinter dem gewählten Tab, Symbol im Akzent, die
  übrigen in Textfarbe (`color.md › Liquid Glass color`: Symbole auf
  Tab-Leisten monochrom, Farbe sparsam). Die Linse gleitet mit kleinem
  Nachfedern; bei „Bewegung reduzieren“ springt sie.
- **Schrumpft beim Runterscrollen** auf 84 %, am iPhone mit 393 pt also
  303 × 49 statt 361 × 58 pt, und wächst beim Hochscrollen zurück
  (2026-12-14, nach dem Vorbild von Instagram). Umgeschaltet wird
  nach 12 px in eine Richtung; ganz oben und auf jeder neuen Seite ist sie
  groß. Das Zurückfedern von iOS am Seitenende zählt nicht. Die Regel
  steht in `lib/kapsel.ts` (mit Test), gezeichnet wird mit
  `transform: scale()` im Layout: Nichts bricht um, der Platz im Inhalt
  bleibt gleich. Die Trefffläche reicht über die ganze Kapselhöhe, klein
  also 49 pt. Bei „Bewegung reduzieren“ bleibt sie groß.
  Das ist **nicht** das Einklappen auf einen Kreis, das der Entwurf vom
  10.12. verworfen hat: Alle fünf Bereiche bleiben sichtbar und antippbar.
- Unten wird der Inhalt kurz vor der Kapsel unscharf und blendet aus
  (`.rand-unten`), statt hart darunter zu enden. Zwei Stufen, 3 und
  12 px (2026-12-14, aus der Torterei). Die Masken sitzen auf `::before`
  und `::after`; am Rand selbst nähmen sie ihnen den Hintergrund. Aus bei
  „Transparenz reduzieren“ und „Kontrast erhöhen“.

## Kopf: Randeffekt und Knöpfe

- **Randeffekt statt Haarlinie:** Die schmale Titelleiste
  (`.leisten-grund`) ist fast deckend (`--kopfgrund`, 90 % Seitengrund,
  dunkel 86 % Schwarz) und läuft unten 14 px aus (`--rand-auslauf`,
  `mask-image`). Wie „scroll edge effect: automatic“ in iOS 26. Deckend
  wieder mit Haarlinie und ohne Auslauf.
- **Unterseiten: Text statt Glas** (2026-12-14, wie in der
  Torterei). „‹ Rezepte“ und „Bearbeiten“ stehen als Text im Akzent, nur
  die Hauptaktion („Fertig“) ist eine gefüllte Kapsel. Auf allen Breiten
  gleich; vom 10. bis 14.12. waren es am iPhone ein Glaskreis und eine
  Glaskapsel. Im Einstellungsblatt ebenso („‹ Einstellungen“).
- **Kleiner Titel beim Scrollen:** mittig, solange er zwischen die Knöpfe
  passt, sonst füllt er die Lücke und wird dort gekürzt (`anordnen()` in
  `ZurueckLeiste.svelte`, aus der Torterei). Ohne das liefe
  „Scanstationen“ in „‹ Einstellungen“.
- Unter der Leiste 4 px Luft, damit die Knöpfe im deckenden Fall nicht
  auf der Linie stehen.

## iPad und Mac: ohne Glas (2026-12-13)

Die Glas-Anpassungen passten auf iPad und Desktop nicht. Gewählt aus
drei Fassungen: „Ruhig“.

**Warum es dort nicht trug:** Glas lebt davon, dass Inhalt darunter
durchläuft. Am iPhone tut er das, auf breiten Schirmen schwebten Karten
mit Schatten über leerem Grau. Die Tab-Leiste oben kostete hochkant eine
ganze Zeile, zeigte weder Symbole noch Zahlen, und beim Scrollen lief
Inhalt unruhig unter ihr durch. „Zurück“ und „Bearbeiten“ waren
auffälliger als der Inhalt.

- **Seitenleiste:** feste, deckende Spalte an der Kante, Grund
  `--seitengrund` (eine Stufe neben der Seite), rechts eine Haarlinie.
  Seit dem 2026-12-13 trägt der gewählte Eintrag `--akzent-voll`:
  offen die ganze Zeile, schmal nur eine Kapsel hinter dem Symbol. Die
  übrigen Symbole bleiben grau
  ([oberflaeche.md](oberflaeche.md) › Wo der Akzent steht).
- **Ab 1100 × 500 px** 240 px breit mit „Styr“, Namen und grauen Zahlen.
  Einklappen mit dem Knopf oder **ctrl ⌘ S**; der Zustand steht im
  Cookie `styr_seitenleiste` (`auf`/`zu`, ein Jahr), gelesen in
  `+layout.server.ts`. `sidebars.md`: „Consider letting people hide the
  sidebar“, aber nicht von selbst.
- **Eingeklappt und von 768 bis 1099 px** (iPad hochkant) eine schmale
  Leiste, 84 px: Symbol, kleiner Name, Zahl am Symbol. Der Inhalt
  bekommt fast die volle Breite, die fünf Ziele bleiben sichtbar.
  Hochkant gibt es nichts umzuschalten, der Knopf fehlt dort.
- `--seitenleiste-platz` ist die Breite samt sicherem Bereich links;
  `Hinweis` und `Aktualisieren` rechnen damit.
- **Unterseiten** (`ZurueckLeiste.svelte`): „‹ Rezepte“ und die Aktionen
  als Text im Akzent, nur die Hauptaktion (`.fett`, „Fertig“) gefüllt.
- **Titelleiste:** deckend mit Haarlinie, kein Auslauf. Der kleine Titel
  beim Scrollen ist in jeder Breite wieder da.
- **Menüs, Dialoge, kleine Blätter:** deckende Fläche mit Schatten, die
  Form (Rundung, Kapselknöpfe) bleibt.
- **Profil unten in der Seitenleiste** (2026-12-13): offen
  Bild und Name, schmal das Bild mit kleinem Namen. Vorher stand der
  Avatar oben rechts im Seitenkopf und fehlte auf Unterseiten, etwa im
  geöffneten Rezept. `sidebars.md` rät, unten nichts Wichtiges abzulegen,
  weil am Mac der Fensterrand verdeckt sein kann; Einstellungen braucht
  man selten. Am iPhone bleibt der Avatar im Seitenkopf. Beide stehen im
  Dokument, CSS blendet einen aus.
- **Einstellungen** stehen im Inhaltsbereich wie jeder andere Eintrag der
  Seitenleiste; das Profil ist ein gewöhnlicher Link auf
  `/einstellungen`, Untermenüs sind die Seiten darunter. Am selben Tag
  gab es kurz eine Karte, die neben dem Profil schwebte. Verworfen:
  `popovers.md` will dort nur wenige zusammengehörige Aufgaben,
  `modality.md` warnt vor Ebenen in einer modalen Ansicht („an app
  within your app“), und die Karte hatte vier Untermenüs. Das Blatt
  (`EinstellungenBlatt.svelte`) gibt es nur noch am iPhone; dreht man es
  offen quer, bleibt es stehen, höchstens 480 px breit.
- **Kochmodus** (nur iPad und Mac): „Zutaten“ und „Fertig“ als flache graue Kapseln
  (`--linse`).

Weggefallen: die Tab-Leiste oben, die über den Inhalt gelegte
Seitenleiste, die gemessene Linse (`--linse-x`, `--linse-b`),
`--tabs-oben` und `--klein-titel`.

Gemessen in 768, 820, 1099, 1100, 1180 und 1512 px: Breite der Leiste
stimmt, nichts läuft quer über. iPhone im Vergleich unverändert.

## Rezeptspalte am iPad

- **Eine Fläche statt drei:** Die Spalte hat keinen eigenen Grund mehr
  und liegt auf demselben wie das Rezept, getrennt nur durch die dünne
  Linie. `split-views.md`: „Prefer the thin divider style.“ Wie Mail
  und Notizen: Nur die Seitenleiste hat einen eigenen Grund.
- **Auswahl grau, Schrift normal** (`--auswahl`). `split-views.md`:
  „persistently highlight the current selection“;
  `focus-and-selection.md`: ohne Fokus „standard text color and a gray
  background highlight“. Hat die Liste den Tastaturfokus, wird die
  Zeile Akzent mit weißer Schrift. Vorher war sie immer im Akzent
  gefüllt; im Dunkeln leuchtete das helle Petrol als Block.
- Hover nutzt dasselbe Grau wie die Linse.

## Blätter und Menüs

- **Mittig über dem Inhalt** (2026-12-13): Ab 768 px stehen
  Blätter, Rückfragen und Eingaben über der Mitte des **Inhalts**, nicht
  des Fensters; vorher ragten breite Blätter in die feste Seitenleiste.
  `Formblatt`, `Aktionsblatt` und `Eingabedialog` rechnen dafür mit
  `--seitenleiste-platz`. Der Kochmodus füllt den ganzen Bildschirm und
  bleibt davon unberührt; wer darin ein Blatt öffnet, setzt die Variable
  dort auf 0.
- **Kleines Blatt** (`Formblatt.svelte` mit `klein`) schwebt als dickes
  Glas 8 px vom Rand, Ecke 38 px, wie die Blätter in iOS 26. Große
  Blätter bleiben deckend.
- Kopfknöpfe als Kapseln: „Abbrechen“ neutral (`--linse`), die
  Hauptaktion im Akzent mit weißer Schrift, gesperrt grau.
- **Kontextmenü** (`Kontextmenue.svelte`) auf dickem Glas, Ecke 26 px
  (bis 2026-12-28 22 px).
- **Rückfragen** (`Aktionsblatt.svelte`) deckend, Ecke 26 px, wie in der
  Torterei. Vom 10. bis 14.12. lag die Wahl am iPhone auf Glas.
- **Ein einziges Eingabefeld** wie „Menge ändern“ öffnet ein kleines
  Formblatt. Das Feld hat den Fokus und der bisherige Wert ist markiert.
- **Große Blätter** haben seit dem 2026-12-28 dieselbe Ecke wie die kleinen,
  38 px. Alle Maße stehen in [oberflaeche-masse.md](oberflaeche-masse.md).

### Blätter öffnen und schließen

- **Auftritt** in lib/dialog.ts führt Formblätter und Rückfragen. Die
  Feder hat 350 ms Antwortzeit herein und 500 ms hinaus, ohne
  Überschwingen. Der Weg bestimmt, wie lange sie tatsächlich läuft.
  Der Hintergrund wird mit dem Zug heller. Ein zweiter Griff kann das
  Blatt zurückholen. Bei „Bewegung reduzieren“ blendet es nur ein und aus.
- **Sichern** ist bei unveränderten Werten grau. Geht ein Blatt mit einem
  Vorschlag auf, der sich gleich sichern lässt (Ohne Code aus der Suche,
  Zuordnen, Zugriff einschränken), ist der Knopf sofort farbig.
  Abbrechen, Escape, das Zurückwischen und der Tipp daneben fragen vor
  dem Verlust einer Eingabe „Änderungen verwerfen“ oder „Weiter
  bearbeiten“. Was sofort gilt, etwa ein neues Produktfoto, löst die
  Frage nicht aus.
- **Beim Sichern im Vorrat** warten die Felder und der Knopf auf die
  Antwort. Abbrechen bleibt erreichbar. Eine späte Antwort lädt die
  Daten nach und meldet, was geschehen ist, samt „Rückgängig“. Sie
  schließt nicht das nächste Blatt und wechselt nie die Seite
  (`blatt_sichern()` in `lib/netz.ts`, `im_blatt` und `melden`). Nach
  einem Fehler steht der Fokus wieder im Feld.
- **Packungen und Codes** haben jeweils ein eigenes Formular über dem
  Vorrat. Wer dort eine Menge sichert oder verwirft, behält die Eingaben
  im Blatt darunter. Auch nach einer Wägung bleiben Änderungen offen.
- **Inhalt bleibt stehen, bis das Blatt weg ist** (`lib/zuletzt.svelte.ts`).
  Hängt der Inhalt eines Blatts am offenen Eintrag (`{#if blatt}`), fiele
  es sonst unterwegs leer zusammen. Dazu gehört `onweg={….leeren}`, damit
  der Inhalt danach abgebaut wird und nichts Getipptes stehen bleibt.
- **Fokusrahmen nur bei Tastaturbedienung:** Ein Dialog setzt den Fokus
  beim Öffnen auf den ersten Knopf, Safari zeichnete am iPhone den Ring
  um „Abbrechen“. `html.zeiger` (Layout, beim Tippen gesetzt, weg bei Tab
  und Pfeiltasten) blendet ihn aus, außer an Textfeldern.
- **„Läden“** (Einkaufsliste) ist nur noch so hoch wie der Inhalt. Volle
  Höhe hat nur noch „Scannen“.
- Kontextmenü und Kochmodus schließen weiter sofort.

## Zweiter Durchgang (2026-12-10)

Nach dem Einspielen war es noch nicht ganz rund. Rundgang
mit 58 Aufnahmen (iPhone, iPad hochkant und quer, Seitenleiste offen,
eingeklappt und darübergelegt, hell, dunkel, „Kontrast erhöhen“).
Behoben (was am iPad seit dem 2026-12-13 anders ist, steht oben):

- **Einstellungen am iPad** (`EinstellungenBlatt.svelte`): Das Blatt
  hing am oberen Rand und schnitt die Tab-Leiste mitten durch. Jetzt
  bis 2026-12-13 eine schwebende Karte, seitdem eine Seite im
  Inhaltsbereich (siehe oben).
- **Einstellungen am iPhone:** Das Blatt endete 12 px in der Kapsel.
  Jetzt endet es 8 px über ihr; was nicht passt, läuft unten 16 px weich
  aus (Maske) und scrollt.
- **Kochmodus** (`Kochmodus.svelte`): „Zutaten“ und „Fertig“ waren
  reiner Text im Akzent, dann Glaskapseln. Seit 2026-12-14 am iPhone
  wieder Text im Akzent (keine Glasknöpfe), 52 px hoch; gefüllt
  ist allein der Knopf unten (buttons.md: eine hervorgehobene Aktion je
  Ansicht).

Bewusst nicht geändert:

- **Kontextmenü:** Die gedrückte Zeile wird nicht wie im System
  hervorgehoben über den Grund gehoben. Kleiner Mangel, eigener Umbau.

## Was angepasst werden musste

- `Hinweis` (Rückgängig-Meldung) sitzt am iPhone über der Kapsel, am
  iPad rechts der Seitenleiste (`--seitenleiste-platz`).
- Neues Symbol `seitenleiste` (`sidebar_left`, [symbole.md](symbole.md)).

## Grenzen

- Geprüft am Mac in Chrome (iPhone- und iPad-Größen, hell, dunkel,
  „Kontrast erhöhen“). **Safari am Gerät ist nicht geprüft:** ob
  `backdrop-filter` zusammen mit `mask-image` sauber zeichnet, ob die
  Kapsel richtig über dem Home-Indikator sitzt, ob ctrl ⌘ S an der
  iPad-Tastatur ankommt. Punkte dafür in
  [pruefliste-iphone.md](pruefliste-iphone.md), Abschnitt 9.
- **Startbilder** zeigen dieselben Formen: unter 768 pt Breite oder 500 pt Höhe die Kapsel,
  bis 1099 pt die schmale Leiste, darüber die Seitenleiste (siehe
  [oberflaeche.md](oberflaeche.md), „Startbild und Schieben“). Ist die
  Seitenleiste eingeklappt, zeigt das Startbild quer trotzdem die
  offene; das Cookie kennt erst die Seite.
