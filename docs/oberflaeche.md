# Oberfläche – Styr

Die Gestaltungsgrundlage und warum sie so aussieht. Die Werte stehen in
[app/src/app.css](../app/src/app.css), diese Datei erklärt sie.

Grundlage sind Apples Human Interface Guidelines. Belege stehen als
`datei.md › Überschrift` dabei; gemeint sind die HIG-Seiten, die über
den Skill `apple-design` vorliegen.

## Die These

Styr ist kein Dashboard und kein Produktivitätswerkzeug. Es ist der
Zettel am Kühlschrank: Jemand trägt etwas ein, jemand anders sieht es
und hakt es ab. Jede Entscheidung unten misst sich daran, ob sie diesen
einen Vorgang schneller macht.

Daraus folgt die wichtigste Festlegung: **Die Einkaufsliste ist die
Startseite.** `/` leitet auf `/liste` um. Es gibt keine Übersichtsseite,
die erst erklärt, was es alles gibt.

## Das Merkmal: Mengen in einer Spalte

Styr dreht sich um Mengen. 2 Liter Milch, 500 g Mehl, noch 3 Tage
haltbar, 4 Aufgaben offen. Jede Zahl in der App steht deshalb in
**SF Pro Rounded mit Tabellenziffern** (`.menge` in `app.css`, über
`font-family: ui-rounded` und `font-variant-numeric: tabular-nums`).

Das hat einen Zweck, keinen Schmuck: Tabellenziffern sind alle gleich
breit. In einer Liste stehen „2 l“, „500 g“ und „12 Stück“ dadurch
exakt untereinander und sind auf einen Blick vergleichbar, statt bei
jeder Zeile neu zu wandern. Die runde Schnittform setzt die Zahlen
gleichzeitig vom Fließtext ab, ohne eine zweite Schriftfamilie
einzuführen – `ui-rounded` liefert auf Apple-Geräten eine Variante
derselben Familie.

`typography.md › Conveying hierarchy`: „Minimize the number of
typefaces you use, even in a highly customized interface.“

Alles andere bleibt bewusst zurückhaltend. Die Boldness ist an dieser
einen Stelle ausgegeben.

### Nachtrag 2026-12-04: Einzahl und Mehrzahl der Einheit

Alle Mengen laufen durch **eine** Funktion, `menge_zeigen()` in
[app/src/lib/menge.ts](../app/src/lib/menge.ts) (vorher vier Kopien in
Liste, Vorrat, Essen und Rezept, zwei davon ohne Runden). Gebinde
passen sich der Zahl an: genau 1 in der Einzahl, alles andere in der
Mehrzahl – „1 Kiste“, „2 Kisten“, „1,5 Packungen“. Maße, „Stück“,
Wörter ohne eigene Mehrzahl (Bund, Becher, Beutel) und fremde Einheiten
bleiben stehen, wie sie sind. Anlass: „1 Kisten“ auf der Liste, gefunden
beim Durchsehen aller Bereiche in drei Formaten.

**Seit 2026-12-06 (styr-intern #12) wird die Einzahl gespeichert**
(`einheit_grundform()`, Migration 0011), nicht mehr die getippte Form:
„2 Dosen“ und „1 Dose“ waren sonst zwei Vorratszeilen, und der
Essensplan meldete „andere Einheit“. Verglichen wird überall mit
`gleiche_einheit()`. **Ohne Zahl zeigt `menge_zeigen()` nichts** (Issue
styr-intern #10): Ein Posten „Hefe“ erbt zwar die Standardeinheit „Stück“, allein
sagte die aber nichts.

### Nachtrag 2026-12-04: Menge und Stepper im Vorrat

Im Vorrat steht die Menge rechtsbündig direkt vor dem Stepper, nicht
zwischen Minus und Plus. Nur so bilden die Mengen aller Zeilen eine
Spalte; zwischen zwei Knöpfen hing ihre Lage an der Breite der Zahl.
Der Stepper ist ein Stück wie `UIStepper` (steppers.md): graue Kapsel,
32 px hoch, zwei 44 px breite Hälften mit Trennstrich, Zeichen in
Textfarbe. Zwei lose Kreise mit Rand wirkten wie zwei unabhängige
Knöpfe und rahmten die Zahl ein. Ab 1024 px rücken „Auf die Liste“ und
„Ändern“ in die Zeile, mit fester Breite, damit die Stepper auch dann
untereinander stehen.

## Farben

Der Standard-Akzent ist Petrol, seit dem 2026-11-22; vorher war es ein
Blau (`#1B3FA8` / `#9DB4F5`). Petrol ist nur der **Standard**: Jeder
kann sich eine andere Akzentfarbe wählen, siehe „Eigene Akzentfarbe“.

| Rolle | Hell | Dunkel | Kontrast |
|---|---|---|---|
| Text | `#1C1C1E` | `#F2F2F7` | 16,1:1 / 15,0:1 |
| Text, zweite Ebene | `#66666A` | `#98989F` | 5,7:1 / 5,9:1, hell auch auf den grauen Flächen (Marken, Seitenleiste, gedrückte Zeile) mindestens 4,5:1. Bis 2026-12-15 `#6C6C70`, dort nur 4,32:1 (#UX-1) |
| Text, dritte Ebene | `#8E8E93` | `#8E8E93` | 3,5:1, auf dem Seitenhintergrund 2,9:1 – nur ab 18 px oder fett. Kleine Schrift nimmt die zweite Ebene |
| Akzent | `#0B6274` | `#6CCFDD` | 7,0:1 / 9,4:1 |
| Akzent, leise Fläche | `#E3F1F3` | `#12343A` | Akzent darauf 6,0:1 / 7,4:1 |
| Akzent, erhöhter Kontrast | `#074553` | `#A6E6EF` | 10,6:1 / 12,3:1 |
| Fläche | `#FFFFFF` | `#1C1C1E` | – |
| Seitenhintergrund | `#F2F2F7` | `#000000` | – |
| Zerstörende Aktion (`--zerstoerend`, Schrift weiß) | `#D13438` | `#D13438` | 4,9:1, erhöhter Kontrast `#A4262C` 7,3:1 |

Gerechnet sind die Akzentfassungen gegen die
jeweilige Fläche nach WCAG; `accessibility.md` verlangt 4,5:1 für Text
bis 17 pt und 3:1 ab 18 pt oder fett.

Rot und Grün kommen als Akzent nicht in Frage: Das sind typische
Personenfarben an der Plakette (etwa `#d13438` und `#2f9e44`), ein
gleichfarbiger Akzent würde sie entwerten. Petrol liegt weit
genug von beiden und vom iOS-Standardblau `#007AFF` – die App sieht
verwandt aus, aber nicht wie eine Systemeinstellung.

**Signalfarben tragen nie allein.** `color.md › Inclusive color`:
„Avoid relying solely on color to differentiate between objects,
indicate interactivity, or communicate essential information.“ Ein
Vorrat, der zur Neige geht, bekommt deshalb Farbe **und** Füllstand
**und** Text.

Rot für „alle“ und Fehler heißt `--schwere-kritisch`, Orange für
„knapp“ `--schwere-warnung`, Grün für „genug da“ `--schwere-behoben`.
Die kräftigen Flächen der Kamera und der Füllstände haben den Zusatz
`-flaeche`. Auf Orange steht dunkle Schrift (5,39:1 hell, 7,62:1
dunkel), auf Rot weiße bzw. dunkle Schrift (4,93:1 und 6,13:1).
Weiß auf Grün nutzt `--erledigt` (5,11:1), Löschen beim Wischen
`--zerstoerend`.

**Fokus.** Der Ring (3 px Akzent, 2 px Abstand) liegt in Karten und
Wischzeilen **innen**, weil deren `overflow: hidden` ihn außen
abschneidet (`.zeilen`, `.karte`, `.blatt-karte`, `.kochbar`,
`.huelle` in `app.css`). In der ersten und letzten Zeile folgt er den
Ecken der Karte. Eingabefelder in einer Kapsel (`.eingabe`,
`.suche`) zeigen den Fokus als 2-px-Rand an der Kapsel, das Feld selbst
trägt keinen (styr-intern #49).

## Eigene Akzentfarbe (seit 2026-11-22)

Jeder wählt unter **Einstellungen → Akzentfarbe** eine von acht Farben.
Standard ist Petrol. Die Wahl hängt am **Benutzer**
(`benutzer.akzent`), nicht am Gerät: Wer am iPhone Beere wählt, sieht
Beere auch am iPad. Jede Person hat ihre eigene.

**Die acht:** Petrol, Blau (der Akzent bis 2026-11-22), Indigo, Pflaume,
Beere, Terrakotta (wie das App-Symbol), Bernstein (wie die Flipdot-App)
und Graphit. **Kein Rot, kein Grün:** Das sind die Personenfarben an
der Plakette (`#d13438`, `#2f9e44`) und zugleich die Signale
für *leer* und *genug da*. Ein gleichfarbiger Akzent würde beides
entwerten. Terrakotta und Bernstein liegen nah an *knapp*
(`--schwere-warnung`); das ist hinnehmbar, weil Signale nie allein über
die Farbe sprechen (siehe „Farben“).

**Vier Fassungen je Farbe**, wie bei jeder anderen Farbe der App:
hell, dunkel, erhöhter Kontrast hell und dunkel, dazu die leise
Fläche hinter aktiven Elementen. Die Werte stehen einmal in
[app/src/lib/akzente.ts](../app/src/lib/akzente.ts); der Test
`tests/akzente.test.ts` rechnet die Kontraste aller acht nach und
schlägt an, wenn eine neue Farbe sie unterschreitet:

| Prüfung | Mindestens | Schwächste der acht |
|---|---|---|
| Weiß auf Akzent (hell) | 6:1 | Bernstein 6,6:1 |
| Akzent auf `#F2F2F7` (hell) | 5,5:1 | Bernstein 6,0:1 |
| Akzent auf `#1C1C1E` (dunkel), dunkle Schrift darauf | 8:1 | Indigo 8,2:1 |
| Akzent auf der leisen Fläche | 5,5:1 / 6,5:1 | Terrakotta, Beere 5,8:1 / Blau 6,9:1 |
| Erhöhter Kontrast | 10:1 | Bernstein 10,1:1 |

**Die Auswahl:** acht Kreise in zwei Reihen zu vier, darunter der Name.
In einer Reihe wären es am iPhone keine 44 px Trefffläche mehr
(`accessibility.md`). Die gewählte Farbe trägt Häkchen, Ring und den
Namen fett: `color.md › Inclusive color`, Farbe allein trägt keine
Information. Jeder Kreis ist ein eigener Absende-Knopf
(`aria-pressed`), ein Tipp genügt, ein „Sichern“ gibt es nicht. Mit
JavaScript wechselt die Farbe sofort und springt bei einem Fehler
zurück; ohne JavaScript lädt die Seite in der neuen Farbe neu.

**Kein Aufblitzen:** `hooks.server.ts` schreibt `data-akzent` schon ins
ausgelieferte `<html>` und das CSS aller acht Farben in einen
`<style>`-Block im Kopf (erzeugt aus `akzente.ts`). Über das Layout
allein käme die Farbe erst nach dem Skript an, und jede Seite zeigte
kurz Petrol. `:root[data-akzent=…]` wiegt schwerer als das blanke
`:root` in `app.css`, deshalb stehen dort alle vier Fassungen – sonst
überstimmte die helle die dunkle.

### Wo der Akzent steht (2026-12-13)

Die Farbe sollte „etwas mehr rauskommen“. Die Regel dahinter:
**kräftig ist nur, was gewählt ist oder als Nächstes kommt; was heute
gilt, ist zart getönt.**

- **Gefüllt** (`--akzent-voll`, Schrift `--text-auf-voll`): der gewählte
  Eintrag der Seitenleiste (offen die Zeile, schmal eine flache Kapsel
  hinter dem Symbol, der Name darunter im Akzent). „Kochen“ im Rezept war
  es vom 13. bis 14.12. auch; die Reihe soll ruhig sein. Im Dunkeln bleibt es die gesättigte
  helle Fassung mit weißer Schrift; der helle Akzent leuchtete als Fläche
  zu grell. Bei erhöhtem Kontrast gilt die jeweilige Kontrastfassung.
- **Getönt** (`--akzent-leise`): das heutige Essen unter Heute und der
  heutige Tag unter Essen. Ohne Plan bleibt die Kachel weiß. Orange und
  Grün bleiben darauf lesbar (Test), Grau nicht bei jeder Farbe, dort
  steht kräftigere Schrift.
- **Grau** bleiben die übrigen Symbole der Seitenleiste. `sidebars.md`
  sieht dort von Haus aus den Akzent vor; so war es am 2026-12-13 kurz,
  aber dann hob sich der gewählte Eintrag nur noch durch Masse ab.

Verworfen: ein Hauch Akzent auf Seite und Leiste (zu viel, dazu
fiel graue Schrift auf 3,9:1), eine voll gefüllte Essen-Kachel (sah aus
wie ein Knopf, die Warnung verlor ihr Orange), farbige Zahlen und in der
schmalen Leiste der ganze Eintrag gefüllt (fast quadratisch, wie ein
App-Symbol).

## Dunkle Fassung

Kein eigener Umschalter in der App. `dark-mode.md › Best practices`:
„Avoid offering an app-specific appearance setting. [...] they may
think your app is broken because it doesn’t respond to their
systemwide appearance choice.“ Styr folgt nur `prefers-color-scheme`.

Der Haupttext im Dunkeln ist `#F2F2F7`, nicht reines Weiß – dark-mode.md
rät ausdrücklich dazu, Weiß abzudunkeln. Der Seitenhintergrund ist
Schwarz (`base`), Karten sind `#1C1C1E` (`elevated`), wie es die
zwei Ebenen des Systems vorsehen.

Zusätzlich gibt es eine Fassung für `prefers-contrast: more`, in beiden
Erscheinungen.

## Schrift und Dynamic Type

Auf iPhone und iPad ist die Basis `font: -apple-system-body` auf
`:root`. Safari setzt damit die vom Nutzer gewählte Textgröße ein –
echtes Dynamic Type im Web, nicht nur ein Zoom. Alle weiteren Größen
hängen daran und wachsen mit, die Titel und das Kleine seit dem 2026-12-28
nach Apples Tabelle statt in festen Vielfachen
([oberflaeche-masse.md](oberflaeche-masse.md)). Überall sonst
gilt 17 px, der Standardwert von `typography.md`.

Die Weiche ist `@supports (-webkit-touch-callout: none)`: Das kennt nur
WebKit auf iOS und iPadOS, auch in der Desktop-Ansicht am iPad. Ohne sie
würde der Mac kleiner, denn macOS-Safari liefert für
`-apple-system-body` 13 px. Bis zum 2026-12-15 stand die 17-px-Angabe
für alle hinter dem Systemwert und hat Dynamic Type damit auch am iPhone
abgeschaltet (#UX-4). Die Weiche gehört deshalb in einen eigenen Block
**nach** der Grundregel, nicht als Rückfall davor oder dahinter.

| Rolle | bei 17 px | bei der größten Schrift (53 px) |
|---|---|---|
| Großer Titel | 34 px | 60 px |
| Titel 2 | 22 px | 58 px |
| Körper | 17 px | 53 px |
| Unterzeile | 15 px | 49 px |
| Fußnote | 13 px | 44 px |

Die Leisten oben, der Kopf eines Blatts und die Kapsel unten wachsen
kaum mit, höchstens bis 20 px. Leichte Schnitte kommen nicht vor.

Bei großer Schrift darf die Menge unter den Namen rücken. Im Vorrat
bleibt der Name ein eigener Knopf, auch unter „Braucht Nachschub“.
In der Einkaufsliste wandern auch Laden und „Aufräumen“ bei Bedarf in
die nächste Zeile. Die Ladenwahl wächst bis 24 px, die kleine Fassung
beim Zuordnen bis 20 px. Lange Rezeptnamen brechen bei Bedarf um.

## Navigation

Fünf Bereiche: **Heute, Essen, Liste, Vorrat, Rezepte** (in dieser
Reihenfolge seit 2026-12-14). Bis zum 2026-11-17 waren es vier; der Essensplan kam als
eigener Punkt dazu, weil er keinem der anderen untergeordnet ist – er
verbindet sie. Am 2026-12-06 kam Heute vorn dazu, und die **Aufgaben
sind ganz entfernt** (Entscheidung: Sie gehörten zu keinem der
Bereiche ums Essen). Ihre Gestaltung – zwei Ansichten, die
Aufgabenzeile, Kacheln wie in Erinnerungen – steht im Git-Verlauf
dieser Datei.
`tab-bars.md` nennt fünf als Grenze: „aim for a default list of five or
fewer to preserve continuity between compact and regular view sizes.“
Ein sechster Bereich ginge nur noch mit einem „Mehr“-Tab, und „Avoid
overflow tabs“ gilt weiter – **hier ist Schluss**. Einstellungen
gehören deshalb auch jetzt nicht dazu: „Use a tab bar to support
navigation, not to provide actions.“

Die Reihenfolge: was ist heute (Heute), was gibt es (Essen), was
brauchen wir (Liste), was haben wir (Vorrat), am Rand das Nachschlagewerk
(Rezepte). Die Liste steht in der Mitte, weil man sie unterwegs mit einer
Hand bedient. Bis zum 14.12. stand Essen hinter dem Vorrat, obwohl man
erst plant und dann einkauft. **Die Mitte ist nicht hervorgehoben:** Ein
gefüllter Knopf dort steht in vielen Apps für „Neu anlegen“ und sähe
immer gewählt aus. Das Symbol für Essen ist eine
Servierglocke – ein Teller allein wäre nur ein Kreis, und Besteck wird
bei 24 px zu Gekritzel.

Dieselben Ziele erscheinen in zwei Darstellungen:

- **unter 768 px Breite oder 500 px Höhe** als schwebende Leiste am unteren Rand, mit
  `backdrop-filter` auf der Bedienebene;
- **ab 768 × 500 px** als Seitenleiste links.

Seit dem 2026-12-10 schwebt die Leiste am iPhone als Kapsel. Am iPad und
Mac steht die Seitenleiste seit dem 2026-12-13 fest an der Kante, ab
1100 px mit Namen, darunter oder eingeklappt als schmale Leiste. Gestaltung und Belege:
[oberflaeche-glas.md](oberflaeche-glas.md).

Die Umschaltung hängt am Platz, nicht am Gerät. `layout.md › Size
classes`: „Determine layout based on size classes, not device type or
orientation.“ Ein schmales Fenster auf dem Mac bekommt deshalb dieselbe
Leiste wie das iPhone.

**Für die Zeilen zählt die Breite.** Unter 768 px steht „Ändern“
unter der Zeile, sonst nimmt es dem Titel die Breite; darüber steht es
wieder darin, sonst bleibt eine halbe Karte leer. Am 2026-11-17 waren
beide Fassungen nötig – erst zeigte das iPhone das eine Problem, dann
das iPad das andere. Keine der beiden Anordnungen ist für sich falsch,
sie gehören nur zu verschiedenen Breiten.

Der aktive Tab trägt ein gefülltes Symbol („Prefer filled symbols“),
die übrigen eine Strichfassung. Die Symbole sind `aria-hidden`; die
Beschriftung steht immer daneben.

**Links nach Pleje und Kvit** (Kachel auf „Heute“, Einstellungen › Verbindungen)
bekommen `onclick={nach_safari}` (`lib/nach_safari.ts`): Vom
Home-Bildschirm aus öffnete iOS sie sonst in einem Fenster innerhalb von
Styr, ohne die Anmeldung aus Safari. Direkt in eine andere App vom
Home-Bildschirm führt in iOS kein Link. Rezeptquellen bleiben
gewöhnliche Links, damit iOS die App der Seite öffnen kann.

Die Symbole kommen seit dem 2026-12-06 aus Framework7 Icons, vorher
waren sie selbst gezeichnet. Woher, wie ein neues dazukommt und was zur
Herkunft zu sagen ist, steht in [symbole.md](symbole.md).

Platzhalterseiten für noch nicht gebaute Bereiche bleiben erreichbar
und erklären, was kommt – `tab-bars.md`: „Don’t disable or hide tab bar
buttons [...] If a section is empty, explain why its content is
unavailable.“

## Wischen: zwei Seiten, zwei Verhalten

`gestures.md` führt Wischen als Standardgeste mit der Bedeutung
„Reveal actions and controls“ und warnt zugleich: „Avoid using a
familiar gesture like tap or swipe to perform an action that's unique
to your app.“ Deshalb liegt links das Löschen, wie überall im System,
und rechts das Aufbauende („Auf die Liste“ im Vorrat).

Die beiden Seiten sehen dabei **verschieden** aus, und das ist kein
Versehen. Maßgeblich ist, dass der Name der Zeile lesbar bleibt – er
sagt, was man gerade anfasst:

- **Nach links** schiebt sich die farbige Fläche **über** die Zeile.
  Rechts ist in Styrs Zeilen ohnehin Platz. Verschöbe man stattdessen
  den Inhalt, wanderte der Name nach links aus dem Bild – in der ersten
  Fassung war „Chips“ nach 104 Pixeln weg und zurück blieb eine leere
  weiße Fläche neben einem roten Knopf.
- **Nach rechts** wandert die Zeile mit, wie im System. Die Fläche
  liegt dort, wo der Name steht; verdeckte sie ihn, wäre dasselbe
  Problem spiegelverkehrt. Dass dabei die Mengenknöpfe am rechten Rand
  kurz abgeschnitten werden, ist der kleinere Verlust.

Durchgewischt löst sofort aus, ein kurzer Weg deckt nur auf und wartet
auf den Tipp – das Muster aus Mail. Ein Tipp daneben oder Scrollen
schließt wieder, und es steht immer nur eine Zeile offen.

Die Geste ist eine **Zugabe, kein Weg für sich**.
`accessibility.md › Offer alternatives to gestures`: „Make sure your
UI's core functionality is accessible through more than one type of
physical interaction. [...] offer onscreen ways to achieve the same
outcome.“ Die aufgedeckten Knöpfe sind deshalb echte Knöpfe im
Tastaturlauf – wer hineintabbt, bekommt die Zeile aufgeschoben zu
sehen – und sie tragen den Namen der Zeile: „Chips löschen“ statt
dreimal „Löschen“ hintereinander.

## Der Essensplan

Seit dem 2026-12-13 in einer eigenen Datei:
[oberflaeche-essen.md](oberflaeche-essen.md).

## Mitteilungen: zwei Anlässe, zwei Schalter

Seit dem 2026-12-14 meldet sich Styr auch, wenn beim Kochen **ein Timer
um ist**: „Zeit ist um: Lasagne“, darunter der Schritt. Ein Tipp öffnet
den Kochmodus an derselben Stelle. Aus, bis man es einschaltet, und nur
für den, der mitkocht. Sie kommt auch, wenn Styr gerade offen ist und
selbst klingelt; das zu unterdrücken hieße, am anderen Gerät etwas zu
verpassen.

Der andere Anlass, seit dem 2026-12-06: morgens, was
es heute zu essen gibt und was dafür noch fehlt – nur für wen das
selbst einschaltet, und nur, wenn ein Essen geplant ist. Bis dahin
waren es das Zuschieben einer Aufgabe, fällige Aufgaben am Morgen und
die Zahl am Symbol; das ging mit den Aufgaben.
`managing-notifications.md › Best practices`: „Build trust by
accurately representing the urgency of each notification.“ Eine App,
die beim Eintragen von Milch klingelt, ist in einer Woche
stummgeschaltet.

Auf dem Sperrbildschirm steht „Heute: Linsen-Dal“ als Überschrift und
darunter „Es fehlt noch: Kokosmilch“, „Was fehlt, steht auf der Liste.“
oder „Alles da.“ – dieselbe Rechnung wie die Essen-Kachel unter Heute.
Ein Tipp öffnet Heute. Der Name „Styr“ steht ohnehin schon darüber.

Einstellungen › Mitteilungen, wie in den iOS-Einstellungen: oben der
beiden Schalter, morgens mit der Uhrzeit (je Person, für alle ihre Geräte),
darunter **dieses Gerät** (Erlaubnis, Probemitteilung, Geräteliste),
unten der Kalender. Die Uhrzeit ist eine Kapsel mit unsichtbarem
`<select>` darüber (Viertelstunden von 5 bis 11 Uhr): Das Zeitrad von
iOS ignoriert `step`. Schalter senden sofort, ohne „Sichern“. Wer
einschaltet, nachdem die Zeit schon vorbei ist, bekommt die Meldung
erst am nächsten Tag.

Die Erlaubnis des Systems kommt erst nach einem bewussten Tippen auf
„Einschalten“ (`onboarding.md`), auf iOS geht es auch nur so. Zwei
Sackgassen werden benannt: Wer abgelehnt hat, liest, dass sich das nur
in den Geräteeinstellungen zurücknehmen lässt. Und wer Styr auf dem
iPhone im Safari-Tab öffnet, liest, dass es Mitteilungen nur in der
Fassung vom Home-Bildschirm gibt.

**In der Seitenleiste von Home Assistant** fehlen Mitteilungen und, außer
bei einem Konto von Styr, auch Abmelden: Beides geht dort nicht oder gehört
Home Assistant ([architektur.md](architektur.md), „Push-Mitteilungen“).

**„Zuletzt gemeldet: …“** steht unten, wenn iOS den Tipp auf eine
Mitteilung wohl verschluckt hat, „Ansehen“ führt hin. Von selbst springt
Styr nicht: Angetippt und weggewischt sieht für die App gleich aus
([architektur.md](architektur.md), „Push-Mitteilungen“). Wer schon dort
ist, sieht den Hinweis nicht. Das gilt auch im Kochmodus, wenn dessen
Timer um ist.

Eine **Zahl am Symbol** gibt es nicht mehr. Sie zählte fällige
Aufgaben; die Einkaufsliste wird nie „fertig“, eine Zahl dort wäre
Dauerrauschen. Eine Zahl, die ein Gerät noch trägt, nimmt Styr beim
Öffnen weg.

## Rezept: Leiste und Blätter (2026-12-04)

Die Rezeptseite folgt der Torte in der Torterei. Oben eine
Werkzeugleiste (`ZurueckLeiste.svelte`, navigation-bars.md: „Use a back
button … labeled with the title of the previous screen“): „‹ Rezepte“
links, rechts Teilen und „Bearbeiten“. Kam man von der Übersicht, geht
Zurück per `history.back()`, dann steht die Liste an derselben Stelle.

**„＋ Auf den Essensplan …“** öffnet ein kleines Blatt (sheets.md,
„Abbrechen“ links, „Sichern“ rechts) statt in den Essensplan zu
springen: Der Tag liegt fast immer in dieser oder nächster Woche, also
stehen diese vierzehn Tage als Chips da. Ein Punkt unter dem Tag heißt
„da ist schon etwas geplant“; vergangene Tage sind gesperrt, „Danach“
nimmt alles Spätere. Der Schalter „Fehlendes gleich auf die Liste“ steht
an, wenn etwas fehlt, und darunter steht, was. Wer einen Tag gewählt
hat und abbricht, wird gefragt (action-sheets.md: „Änderungen
verwerfen“ / „Weiter bearbeiten“).

**„Bearbeiten“** ist ebenfalls ein Blatt: Name, Portionen mit − und +,
darunter rot „Rezept löschen“ mit Rückfrage. Die aufklappbare Zeile
„Rezept umbenennen oder löschen“ am Seitenende ist weg.

**Teilen** schickt das Rezept als Text – Titel, Zutaten mit Portionen,
Zubereitung –, damit es in Nachrichten, Notizen und Mail gleich gut
ankommt; das Bild geht mit, wo `navigator.canShare({ files })` es
erlaubt. Ohne Teilen-Menü wird kopiert.

**Kein Stapel je Tab:** Ein Tipp auf einen Tab führt immer an den
Anfang des Bereichs, nie an die zuletzt offene Stelle darin. Der aktive
Tab führt aus der Tiefe zur Übersicht und auf der Übersicht nach oben.
So hält es die Torterei seit einem Befund vom 2026-11-29: Ein Tab, der
sich seine Stelle merkt, führte über Umwege wieder ins Profil.
Styr hatte den Stapel nach iOS-Vorbild (tab-bars.md) am 2026-12-04
für einige Stunden und folgt seitdem der Torterei.

## Die Plakette: Bild oder Initiale

Am iPhone oben rechts, ab 768 × 500 px unten in der Seitenleiste (seit
2026-12-13) steht die Plakette des angemeldeten Benutzers, der einzige
Weg zu Profil und Abmelden. Seit dem 2026-11-16 zeigt sie das Bild vom
OIDC-Anbieter oder ein selbst hochgeladenes, wenn eines da ist, sonst die Initiale auf dem Akzent
([Plakette.svelte](../app/src/lib/components/Plakette.svelte)).

Drei Entscheidungen dahinter:

- **Die Initiale ist der Normalfall, nicht der Fehlerfall.** Ein Anbieter
  liefert den `picture`-Anspruch nur für Benutzer mit hinterlegtem Bild,
  lokale Konten haben anfangs keins;
  wer keines hat, soll keine graue Lücke sehen.
- **Die Initiale ist Bild, nicht Text** (seit 2026-12-15, #UX-2). Sie
  steht für das fehlende Foto, das selbst `alt=""` hat, und kommt
  deshalb aus CSS (`content: attr(data-initiale) / ''`). Als Textknoten
  gehörte das sichtbare „A“ sonst zum Namen jedes Links mit Plakette,
  und „Angemeldet als Anna. Einstellungen“ enthielte den sichtbaren Text
  nicht (WCAG 2.5.3).
- **Lädt das Bild nicht, fällt die Anzeige still auf die Initiale
  zurück.** Ein kaputtes Bildsymbol wäre das schlechtere Ergebnis als
  ein Buchstabe. Seit dem 2026-12-04 kommt das Bild aus Styr selbst
  (`/benutzerbild/[id]?v=…`, täglich mit dem Anbieter abgeglichen, siehe
  [architektur.md](architektur.md)), nicht mehr direkt vom Anbieter.
  Fällt der aus, bleibt es also stehen.
- **Dieselbe Komponente an beiden Stellen**, 36 px im Seitenkopf, 28 px
  in der Seitenleiste und 72 px als Profilkopf in den Einstellungen. Die Trefffläche um die
  kleine Plakette bleibt die vollen 44 px (`accessibility.md`); der
  Kreis ist nur das, was man sieht.

Das Bild ist `alt=""` und damit für Hilfstechnik unsichtbar – die
Beschriftung trägt der Link darum herum („Angemeldet als …“), sonst
würde der Name doppelt vorgelesen.

## Aus der Torterei übernommen (2026-12-04)

Die Torterei hat vor Styr einige Dinge am Gerät gelernt. Fünf davon
gelten hier genauso.

**Ziehen zum Aktualisieren** auf allen fünf Seiten
([Aktualisieren.svelte](../app/src/lib/components/Aktualisieren.svelte)).
Die Schwelle liegt bei 70 px, gezogen wird höchstens 110 px, gedämpft
auf die Hälfte. Es greift nicht, wenn ein Dialog offen ist, ein Feld den
Fokus hat oder man quer wischt (dann ist die Wischgeste der Zeile
gemeint). Wer Styr nach mehr als einer Minute im Hintergrund wieder
öffnet, bekommt die Daten still neu geladen, denn jemand anders hat in
der Zwischenzeit vielleicht etwas eingetragen.

**Ohne Netz bleibt alles stehen** ([netz.ts](../app/src/lib/netz.ts)).
Im Laden ist der Empfang oft schlecht. SvelteKit hätte sonst die ganze
Seite neu geladen, und Safari hätte seine Fehlerseite gezeigt statt der
Einkaufsliste. Jetzt steht unten zum Beispiel „Keine Verbindung –
„Milch“ ist unverändert.“, und der Haken springt nicht um.
Seit 2026-12-06 (styr-intern #5, #6) gilt das für **jedes** Formular, auch
Eintragen und Sichern (`netz_sicher(was, nachher, NEU)`): Der getippte
Text bleibt im Feld, unten steht „… ist noch nicht eingetragen.“ Und es
greift auch, wenn das Gerät Empfang hat, Styr aber nicht erreicht:
SvelteKit 3 meldet den gescheiterten `fetch` nur noch als „Internal
Error“, `hooks.client.ts` kennzeichnet ihn deshalb als `netz: true`.

**Rückgängig statt Rückfrage**
([Hinweis.svelte](../app/src/lib/components/Hinweis.svelte)). Löschen
und Aufräumen fragen nicht nach. Stattdessen steht sechs Sekunden lang
„„Butter“ gelöscht · Rückgängig“ über der Tab-Leiste. `alerts.md`:
„Avoid using an alert merely to provide information“, und eine
Rückfrage bei jedem Löschen wird nach dem dritten Mal weggetippt. Die
Farbe von „Rückgängig“ ist der Akzent der dunklen Fassung, `#6ccfdd`
auf `#1c1c1e`, 7,7:1.

**Langes Drücken auf eine Zeile der Einkaufsliste**
([Kontextmenue.svelte](../app/src/lib/components/Kontextmenue.svelte),
[druck.ts](../app/src/lib/druck.ts)). Das Menü bietet Menge ändern,
Kategorie und Löschen. `context-menus.md`: „Prefer showing the most
frequently used items at the top“ und „Use a destructive style for
destructive actions […] at the bottom“. Löschen steht deshalb rot und
unten. Das Menü öffnet nach 500 ms Druck mit Finger oder Stift, am Mac
mit Rechtsklick. Der Klick, der auf das Loslassen folgt, wird
verschluckt, sonst hakt die Zeile ab. „Menge ändern“ öffnet einen
kleinen Dialog mit **einem** Feld, „500 g“, „2 Liter“, „ein Glas“
(`menge_zerlegen()` in `eingabe.ts`), getreu dem Merkmal „Mengen in
einer Spalte“. Die Kategorie gilt für das Lebensmittel, nicht nur für
die Zeile; beim nächsten Mal steht die Butter gleich richtig.

**Den aktiven Tab noch einmal antippen** springt nach oben, und von
einer Unterseite (ein Rezept) zurück zur Übersicht, wie in jeder
iOS-App mit Tab-Leiste. Bei offener Tastatur blendet Styr die
Leiste aus (`visualViewport`), sonst schwebt sie über dem Feld.

**Heute** (2026-12-06) steht vorn und ist die Startseite, mit Kacheln
wie Widgets. Seit dem 2026-12-13 in einer eigenen Datei:
[oberflaeche-heute.md](oberflaeche-heute.md).

**Am iPhone nur Symbole** (seit 2026-12-06). Die Leiste ist
49 px hoch wie die des Systems; die Namen der Bereiche stehen weiter im
Link, nur unsichtbar (`.name`), VoiceOver liest „Liste, 9“. In der
Seitenleiste ab 768 × 500 px bleiben die Namen sichtbar. Abweichung von
`tab-bars.md`, das Beschriftungen empfiehlt: Bei fünf festen Bereichen,
die jeder im Haushalt kennt, trägt das Symbol allein.


Treffflächen sind mindestens 44 × 44 px groß. Bei kleinen Knöpfen
ergänzt `.treffziel::after` die fehlende Fläche im freien Raum. Bei
mehreren Reihen braucht es mindestens 44 px von Mitte zu Mitte. Die
Ortsüberschrift nutzt den Abstand darüber, damit der erste Eintrag
darunter bis zum Rand antippbar bleibt.

`viewport-fit=cover` in `app.html` ist die Voraussetzung dafür, dass
`env(safe-area-inset-*)` überhaupt Werte liefert. Ohne das sitzt die
Tab-Leiste auf dem Home-Indikator des iPhone. Seitenränder nutzen
`max(16px, env(safe-area-inset-left))` – im Querformat schiebt die
Kameraleiste den Inhalt dann weg statt darunter.

## Eingabe

Ein Feld statt drei. Styr zerlegt „2 Liter Milch“ selbst in Menge,
Einheit und Namen ([app/src/lib/eingabe.ts](../app/src/lib/eingabe.ts)).
Passt das Muster nicht, ist die ganze Eingabe der Name – es gibt keine
Fehlermeldung für eine Schreibweise.

`entering-data.md` verlangt, Eingaben dynamisch zu prüfen und Auswahl
dem Tippen vorzuziehen. Auf dem Handy im Laden ist eine Zeile aber
schneller als drei Felder; die Auswahl kommt über **Vorschläge aus den
bereits bekannten Lebensmitteln**, die ab dem zweiten Buchstaben unter
dem Feld erscheinen.

Dieses Feld steht seit dem 2026-11-17 **einmal** in
[Vorschlagsfeld.svelte](../app/src/lib/components/Vorschlagsfeld.svelte)
und wird an zwei Stellen benutzt: in der Einkaufsliste und bei den
Rezeptzutaten. Es bringt sein Formular selbst mit, weil die schwebende
Vorschlagsliste ein Geschwister des Formulars sein muss und nicht darin
stehen darf. Was schon auf der Liste – oder schon im Rezept – steht,
wird nicht vorgeschlagen.

Die Einkaufsliste ist nach dem **Weg durch den Laden** sortiert, nicht
alphabetisch: Obst und Gemüse vorn, Tiefkühl zuletzt
([app/src/lib/kategorien.ts](../app/src/lib/kategorien.ts)). „Süßigkeiten“
(seit 2026-12-13) stehen zwischen Vorratsschrank und Getränken; Schokolade,
Kekse, Lakritz und Ähnliches ordnet `kategorie-raten.ts` selbst dort ein.

## Unter dem Finger rückt nichts weg (2026-12-27)

Wer tippt, zielt auf das, was er eben gesehen hat. Verschwindet darüber eine
Zeile oder ein Abschnitt, trifft der nächste Tipp die Sache darunter, hakt sie
ab oder bucht darauf. Deshalb:

- **Was gleich gehen könnte, wartet**, bis niemand mehr tippt. Abgehaktes
  bleibt an seiner Stelle, bis 2,5 Sekunden Ruhe ist, und geht dann gemeinsam
  (`lib/abhaken.svelte.ts`). „Braucht Nachschub“ ordnet sich vier Sekunden
  nach dem letzten „+“ oder „−“ (`stehen_lassen()` im Vorrat).
- **Was beim Verlassen eines Felds die Seite ändert, wartet auf das Loslassen**
  (`lib/nach_dem_tipp.ts`). Mit der Maus verliert ein Feld den Fokus schon beim
  Drücken, und der Klick ginge sonst ins Leere.
- **Ein Doppelklick gilt dem, was der erste traf** (`lib/doppelklick.ts`, einmal
  am Fenster). Liegt unter dem zweiten etwas anderes, zählt er nicht, auch
  nicht neben einem Blatt. Mit der Maus sagt das System, ob es einer war, denn
  zwei einfache Klicks sind gemeint. Knöpfe, die sofort gehen, halten ihre
  Stelle zusätzlich fest (`lib/stelle.ts`), das hilft auch gegen Gesten.
- **Eine gehaltene Taste drückt einmal** (`gehalten()` in derselben Datei).
  Sonst löste Enter aus, was nach dem ersten Mal an derselben Stelle steht.
- **Escape und die rechte Maustaste brechen das Ziehen einer Zeile ab**
  (`Wischzeile.svelte`). Bisher galt es beim Loslassen trotzdem.
- **Der Hinweis unten** zieht in ein offenes Blatt um, damit sich „Rückgängig“
  dort drücken lässt, und beim Schließen wieder hinaus. Geht das Blatt erst
  nach ihm auf, wartet er darunter, und seine Zeit steht so lange.
- **Eine Datei, die ins Fenster fällt**, öffnet der Browser nicht mehr anstelle
  von Styr (`lib/fallen.ts`). Der Editor nimmt Bilder weiter selbst an.
- **Kein Knopf schiebt sich unter einen anderen.** „Wiederholen“ steht im
  Editor von Anfang an ausgegraut neben „Rückgängig“. Käme es erst nach dem
  ersten Tipp, stellte der zweite alles wieder her.
- **Eine Zahl ist beim Antippen ganz markiert** (`ganz_markieren()` in
  `lib/nach_dem_tipp.ts`), Tippen ersetzt sie. Safari hebt eine Markierung aus
  `onfocus` beim Loslassen wieder auf, deshalb kommt sie danach noch einmal.

## Drucken (2026-12-27)

Aufs Papier kommt nur der Inhalt, über die ganze Breite und immer hell. Der
Rahmen (Bereiche, Titelleiste, Rezeptspalte) ist in `app.css` ausgeblendet, was
nur eine Seite betrifft, steht bei ihr. Die dunklen Farben gelten deshalb nur
für `screen`. Safari bricht eine Flexbox und alles mit `overflow: hidden` nicht
um, im Druck sind solche Listen gewöhnliche Blöcke.

## Bewegung

Nur Zustandswechsel, nichts Erzählerisches. `prefers-reduced-motion:
reduce` schaltet alles ab. `motion.md` verlangt, dass Bewegung nie der
einzige Träger von Bedeutung ist – das Abhaken ändert deshalb Kästchen,
Durchstreichung und Position, nicht nur eine Animation.

## Nachgebessert nach dem ersten Blick am Gerät (2026-11-16)

Ein Bildschirmfoto vom iPhone 15 Pro hat fünf Dinge gezeigt, die im
gerechneten Entwurf nicht aufgefallen waren. Alle behoben:

**Der Plus-Knopf sah defekt aus.** Deaktiviert war er der Akzent mit 35 %
Deckkraft – ein blasses Lila-Blau, das auf der sonst leeren Seite als
Erstes ins Auge fiel und nach kaputtem Knopf aussah, nicht nach „noch
nichts einzutragen“. Jetzt ist er im Ruhezustand grau (`--ruhend`) und
färbt sich erst bei Eingabe in den Akzent. Ein ruhendes Bedienelement
soll ruhig wirken, nicht beschädigt.

**Dieselbe Aussage stand zweimal.** Unter dem Titel „Nichts offen“, zehn
Zeilen tiefer „Die Liste ist leer“. Die Zählung erscheint jetzt nur,
wenn es etwas zu zählen gibt.

**Der leere Zustand klebte oben**, darunter lag eine handgroße leere
Fläche. Er sitzt jetzt mittig im verbleibenden Raum. Dafür reicht das
Layout die Höhe durch (`main` ist Flex-Spalte, `Seite` und der leere
Zustand nehmen `flex: 1`).

**Die leere Seite bot nichts zum Tun.** `writing.md`: „An empty screen can
be daunting if it isn’t obvious what to do next, so guide people on
actions they can take, **and give them a button or link to do so if
possible**.“ Jetzt stehen dort bis zu sechs antippbare Vorschläge – was
Styr schon kennt und gerade nicht auf der Liste steht, beim allerersten
Mal sechs Startvorschläge. Ein Tipp ist schneller als tippen, und die
Fußzeile zeigt nebenbei das Merkmal der App: „Mengen versteht Styr
nebenbei: *2 Liter* Milch, *500 g* Mehl.“ Vorher war bei leerer Liste
nichts Charakteristisches zu sehen – ausgerechnet bei der ersten
Begegnung.

**Unter der Tab-Leiste lag ein grauer Streifen.** Die Leiste ist
durchscheinend (82 %), und im Bereich des Home-Indikators hat sie nichts
zu überlagern – dort schlug der graue Seitenhintergrund durch und sah
aus wie ein Rand, der nicht dazugehört. Jetzt ist die Leiste deckender
(94 %), und ein Pseudo-Element füllt die sichere Zone deckend aus.

Dazu zwei kleinere Dinge: Das **Vorrat-Symbol** war am Gerät nicht als
Vorrat lesbar – das Regal sah aus wie ein Fenster. Es ist jetzt ein
Vorratsglas mit Füllstandslinie, dieselbe Idee wie der Balken am
Vorratseintrag. Und es gab **keinen Weg zu Profil oder Abmelden**; die
Plakette mit der Initiale oben rechts führt jetzt zu den Einstellungen.
Kein fünfter Tab dafür – `tab-bars.md`: „Use a tab bar to support
navigation, not to provide actions.“

**Die Lehre:** Kontraste und Größen lassen sich rechnen, Wirkung nicht.
Der blasse Knopf und der graue Streifen waren beide regelkonform und
sahen trotzdem falsch aus.

## Das App-Symbol

Ein **Vorratsglas, in dem ein Haken ausgespart ist**, creme auf Petrol
(Entscheidung vom 2026-12-18, aus zwei Runden mit zusammen 20
Entwürfen; vorher ein Kochtopf auf Terrakotta). Das Glas steht für den
Vorrat, der Haken für die Liste. Quelle ist
[app/static/symbol.svg](../app/static/symbol.svg), die Fassung für
`purpose: maskable` (Motiv auf 80 %, damit es im sicheren Kreis liegt)
[werkzeuge/symbol-maskable.svg](../app/werkzeuge/symbol-maskable.svg).
Die PNGs erzeugt `node werkzeuge/symbol-erzeugen.mjs` mit Chromium.

**Kein Abbild der Oberfläche.** `app-icons.md` rät davon ab, Bedienelemente
nachzubauen („avoid replicating UI components“). Ein Gegenstand aus der
Küche trägt weiter als Listenzeilen.

**Flach.** Kein Verlauf, kein Schatten, kein Glanz, keine gerundeten
Ecken: Die Maske und die Effekte legt das System darüber („Let the
system handle blurring and other visual effects“). Die Datei ist ein
schlichtes Quadrat.

**Kräftige Flächen statt dünner Linien.** Geprüft in 112, 48 und 29 px:
Glas und Deckel bleiben auch klein eine klare Silhouette, der Haken ist
8 von 100 Einheiten stark.

## Was noch fehlt

- **Das Neue vom 2026-12-04 am Gerät.** Ziehen, langes Drücken und
  Rückgängig sind nur im Browser bei 375 px gesehen.
- **Wischgesten** auf Listenzeilen (Löschen, Verschieben). Das Muster
  erwartet man auf dem iPhone.
- **Sichtprüfung im Dunkeln und auf dem iPad.** Hell auf dem iPhone ist
  geprüft, die dunkle Fassung und die Seitenleiste ab 768 × 500 px noch nicht.

## Bald wieder dran (2026-12-04)

- **Eine Zeile Chips zum Wischen** unter dem Eingabefeld, nicht
  mehrere umbrechende Zeilen: Die Liste darunter bleibt oben, wo der
  Daumen sie erwartet. Dieselben Chips wie auf der leeren Seite
  („+ Milch“), damit sie als „antippen = auf die Liste“ gelesen werden.
- **Keine Zahl auf dem Chip.** Takt und letzter Kauf stehen im Titel
  des Kontextmenüs – wer wissen will, warum, drückt lange; wer nur
  einkaufen will, wird nicht mit „alle 5 Tage“ belästigt.
- **„Diesmal nicht“ statt Löschen.** Ein Vorschlag, den man nicht
  loswird, nervt; einer, den man für immer loswird, fehlt beim
  nächsten Mal. Er schweigt einen Takt lang, mit Hinweis „Vorschlag
  „Eier“ kommt in 7 Tagen wieder“.
- Die Leiste erscheint nur, wenn es etwas vorzuschlagen gibt.

## Einstellungen als Blatt von oben (2026-12-04)

- **Von oben, nicht von unten:** Das Blatt kommt dort her, wo man
  getippt hat – der Avatar sitzt oben rechts. Ein Blatt von unten (wie
  `Blatt.svelte`) hätte den Bezug verloren.
- **Der Avatar bleibt stehen** und liegt über Blatt und Grund; Titel
  und Rand des Blatts richten sich an ihm aus, so dass er zum Kopf des
  Blatts gehört. Derselbe Knopf öffnet und schließt
  (`aria-expanded`, Beschriftung „Einstellungen schließen“).
- **Schließen auf jedem gewohnten Weg:** Avatar, Hochschieben, Tipp
  auf den Grund, Escape, Zurück-Geste. Alle laufen über
  `history.back()`, damit der Verlauf stimmt.
- **Hochschieben folgt dem Finger**, darunter wird der Grund heller.
  Losgelassen schließt es ab einem Viertel der Höhe (höchstens 120 px)
  oder bei schnellem Schnippen, sonst federt es zurück. Nach unten
  gibt es nur ein Stück mit Widerstand nach.
- **Kompakt:** ohne großes Profilbild und Erklärzeilen, die drei
  Verweise in einer Karte – passt auf 375 × 812 ohne Scrollen. Reicht
  der Platz nicht, scrollt der Inhalt; erst am Ende schiebt ein
  Wischen nach oben das Blatt weg.
- **Untermenüs bleiben im Blatt** (Befund vom 2026-12-04: auf einer eigenen
  Seite ließ sich nichts mehr wegschieben). Sie werden von rechts
  eingeschoben wie in einer iOS-Navigation, links oben steht
  „‹ Einstellungen“ (bzw. „‹ Mitteilungen“ beim Kalender-Abo), darunter
  der große Titel. Der Avatar bleibt rechts oben und schließt alles.
- **Dunkel eine Stufe höher:** Das Blatt liegt auf #1c1c1e, die Karten
  darin auf #2c2c2e, der Grund dunkelt mit 60 % ab – sonst verschwimmt
  ein schwarzes Blatt mit der schwarzen Seite.
- Bewegung reduziert: nur Ein- und Ausblenden.
- Seit 2026-12-10 endet es am iPhone über der Tab-Kapsel; am iPad und
  Mac stehen die Einstellungen seit 2026-12-13 als Seite im
  Inhaltsbereich
  ([oberflaeche-glas.md](oberflaeche-glas.md)).

## Läden auf der Einkaufsliste (2026-12-04)

- **Segmentierter Umschalter** „Alle · EDEKA · ALDI“ unter dem
  Eingabefeld, nach `segmented-controls.md`: wenige, gleichrangige
  Ansichten desselben Inhalts, gleich breite Segmente, kurze
  Beschriftung. **Seit 2026-12-06 immer da**, sobald etwas offen ist,
  mit der Zahl je Laden („ALDI 8“). Vorher erschien er erst nach der
  ersten Zuordnung, und niemand fand heraus, wie man dahin kommt. Die
  Wahl merkt sich jedes Gerät (Cookie `styr_laden`, Pfad `/liste`); die
  Adresse `?laden=…` geht vor und wird dann ebenfalls gemerkt.
- **Im Laden zuerst, was es nur dort gibt:** Gefiltert steht oben ein
  Abschnitt „Nur bei ALDI“, darunter die Kategorien mit dem Rest. Die
  Marke „ALDI“ entfällt dort, sie stünde doppelt.
- **Was gefiltert ausfällt, wird gesagt**, nicht verschwiegen: „Dazu
  1 Sache nur bei ALDI. Alle zeigen“. Ohne den Satz sähe die Liste im
  Laden vollständig aus.
- **Marke statt Spalte.** Zugeordnete Posten tragen ein kleines „ALDI“
  in der Akzentfläche vor der Menge. Nicht zugeordnete tragen nichts –
  der Normalfall bleibt ruhig.
- **Zuordnen auf drei Wegen (2026-12-06):** beim Eintragen („Milch von
  ALDI“, „bei“, „vom“, „@aldi“ …, `laden_abtrennen()` in `lib/laeden.ts`,
  danach der Satz „Milch gibt es ab jetzt nur bei ALDI.“); im
  Kontextmenü als Segmentschalter „Überall · EDEKA · ALDI“ ganz oben,
  ein Tipp statt Untermenü (`Kontextmenue.svelte`, Eigenschaft
  `auswahl`); und gesammelt im Blatt „Läden zuordnen“ (Knopf
  „Zuordnen“ neben dem Umschalter) mit allen offenen Lebensmitteln.
  Dort bleibt „Überall“ neutral, nur echte Zuordnungen tragen die
  Akzentfarbe. Gesendet wird erst bei „Fertig“ (Aktion `laeden`).

## Kochmodus (2026-12-04)

Ganzer Bildschirm statt Blatt: Kochen ist eine in sich geschlossene
Aufgabe, und am Herd stört alles, was von der Rezeptseite noch zu sehen
wäre (modality.md: „full-screen modal … for an in-depth task“).
„Fertig“ steht oben rechts (sheets.md: Done auf der hinteren Seite),
links erscheint „Zutaten“, sobald man über die erste Seite hinaus ist.
Am iPhone Text im Akzent, am iPad und Mac flache Kapseln ([oberflaeche-glas.md](oberflaeche-glas.md)).

- **Ein Schritt, große Schrift.** `clamp(1.45rem, 5.2vw, 2.1rem)`,
  lesbar mit einem Schritt Abstand. Lange Schritte scrollen.
- **Knöpfe unten, 56 px hoch.** Mit nassen oder mehligen Fingern ist
  die Trefffläche wichtiger als sonst; „Weiter“ doppelt so breit wie
  „Zurück“, weil es der häufige Weg ist.
- **Wischen** links/rechts blättert, senkrecht scrollt. **Pfeiltasten**
  für das iPad mit Tastatur.
- **Kein `<main>`** im Kochmodus: Das Ziehen zum Aktualisieren
  verschiebt per CSS jedes `main`.


## Abhaken wie in Erinnerungen (2026-12-05)

- **Sofort.** Der Kreis füllt sich im selben Moment (`feedback.md`:
  Rückmeldung in der Oberfläche, sofort). Vorher wartete er auf die
  Antwort des Servers – im Laden mit schwachem Netz
  spürbar.
- **Die Zeile wartet** an ihrer Stelle, abgehakt, durchgestrichen,
  auf der leisen Akzentfläche, dann gleitet sie in „Im Wagen“
  (`animate:flip`). Im Laden sprang sie sonst unter dem Finger weg, und
  der nächste Tipp traf die Zeile darunter. Alle warten, bis 2,5 s niemand
  mehr getippt hat, und gehen gemeinsam (2026-12-27, vorher jede für sich
  nach 1,4 s). Zum Server geht jeder Haken weiter nach 1,4 s. Ein zweiter
  Tipp in der Zeit ist ein Rückgängig ohne Netzverkehr. Dasselbe beim
  Zurückholen aus dem Wagen. Bei „Bewegung reduzieren“ springt nichts, die
  Wartezeit bleibt.
- **Der Haken springt kurz auf** (Skalierung 0,6 → 1), wie in Erinnerungen.
- **Haptik** (`lib/haptik.ts`): Safari kann nicht vibrieren, aber der
  Systemschalter `<input type="checkbox" switch>` gibt am iPhone von
  selbst ein Signal (`playing-haptics.md`). Ein unsichtbarer Schalter
  leiht uns den Tick, nur an drei Stellen: Abhaken, Durchwischen,
  Kontextmenü öffnen („Avoid overusing haptics“). Er folgt der
  Systemeinstellung „Systemhaptik“, ein eigener Schalter ist deshalb
  nicht nötig. `Schalter.svelte` trägt dasselbe Attribut.

## Schmale Titelleiste beim Scrollen (2026-12-05)

- **Wie in iOS:** Der große Titel scrollt mit; ist er unter der Leiste
  verschwunden, steht er klein und mittig darin (toolbars.md, großer
  Titel). Vorher lief der Inhalt in der Home-Bildschirm-App ungeschützt
  unter der Statusleiste durch; status-bars.md verlangt dort einen
  unscharfen Rand.
- **Bereiche:** Die Leiste steckt im `Seitenkopf`, klebt oben und nimmt
  keinen Platz weg (negativer Rand oben und unten). Durchsichtig lässt
  sie jeden Tipp durch, auch auf die Plakette.
- **Unterseiten:** Die `ZurueckLeiste` ist die Leiste. Ihr Grund kommt,
  sobald etwas darunter durchläuft, der kleine Titel, sobald der große
  weg ist. Die Plakette fehlt dort jetzt, wie in der Torterei.
- **Der Grund** (`.leisten-grund` in `app.css`) ist derselbe Stoff wie
  die Tab-Leiste: 80 % Seitengrund, Unschärfe, Haarlinie. Er reicht
  seitlich bis an den Rand von `main` (`overflow-x: clip`), damit die
  Leiste am iPad nicht mitten in der Spalte aufhört. Deckend bei
  „Transparenz reduzieren“ und „Kontrast erhöhen“ (unten, „Transparenz
  in Safari“).
- **Kein Liquid Glass.** CSS kann unscharf machen, aber nicht brechen
  wie das Glas von iOS 26; eine Nachahmung wirkt billig. Übernommen ist
  nur der Rand-Effekt.
- **Seit 2026-12-10** ist der Grund fast deckend und läuft unten aus
  statt mit einer Haarlinie zu enden; „Zurück“ war bis 2026-12-14 ein Glaskreis
  ([oberflaeche-glas.md](oberflaeche-glas.md)).

## Startbild und Schieben (2026-12-05)

- **Startbild** (`launching.md`: fast wie die erste Seite, ohne Text,
  ohne Logo, passend zu hell/dunkel): nur Seitengrund und die leere
  Navigation. Seit dem 2026-12-13 ist das die Tab-Kapsel unten
  (unter 768 pt Breite oder 500 pt Höhe, gezeichnet wie `.glas`), die schmale Leiste links (768
  bis 1099 pt) oder die Seitenleiste (ab 1100 pt), beide deckend ([oberflaeche-glas.md](oberflaeche-glas.md)).
  Kein Titel, keine Namen, keine Linse, weil der Bereich beim Start
  noch nicht feststeht. 54 Bilder, `werkzeuge/startbilder-erzeugen.py`;
  ändern sich Maße der Navigation oder eine Grundfarbe, dort nachziehen
  und neu erzeugen.
- **Schieben** wie in einer Navigation: neue Ebene von rechts, die alte
  rückt 30 % nach links und dunkelt leicht ab, 0,38 s. Nur innerhalb
  eines Bereichs und nur beim Wechsel der Tiefe; Tabs wechseln ohne
  Bewegung wie im System. Die Wischgeste vom Rand zeigt Safari selbst –
  sie soll nicht doppelt schieben, deshalb bewegt sich ein Zurück aus der
  Geschichte nur nach dem Knopf „‹ …“ (`zurueck_per_knopf()`).

## Ändern im Blatt, mehr im Kontextmenü (2026-12-05)

Unter Aufgaben und Vorrat stand bis heute in jeder Zeile „Ändern“, das
ein Formular in die Liste klappte. Das ist ein Web-Muster: Die Zeile
wird doppelt so hoch, die Liste springt, und die Bearbeitung sitzt
mitten zwischen anderen Einträgen. In Erinnerungen und Dateien öffnet
ein Tipp auf den Eintrag eine Detailansicht, langes Drücken ein Menü.

- **Tipp auf den Text** öffnet ein kleines Blatt (sheets.md: kurze,
  in sich geschlossene Aufgabe, „Abbrechen“ links, „Sichern“ rechts).
  Der Name/Titel ist dafür ein Knopf, der wie Text aussieht.
- **Langes Drücken** (Mac: Rechtsklick) öffnet ein Kontextmenü mit den
  häufigen Wegen. context-menus.md: wenige Einträge, nichts nur im Menü
  – „Ändern“ (Blatt), Abhaken (Kreis), Löschen (Wischen, Blatt) und
  „Auf die Liste“ (Wischen) gibt es auch sichtbar.
- **Löschen** steht im Blatt unten rot und abgesetzt, ohne Rückfrage,
  aber mit Rückgängig (undo-and-redo.md).
- **Vorrat:** Was schon auf der Liste steht, zeigt eine graue Marke
  neben dem Namen statt einer eigenen Zeile. Sichtbar unter der Zeile
  blieb nur „Auf die Liste“, wenn etwas knapp oder alle war; seit dem
  2026-12-13 steht das gesammelt oben
  ([oberflaeche-vorrat.md](oberflaeche-vorrat.md)).
- **Essen:** Das „×“ bleibt. Neu im Menü: einen Tag früher oder später
  schieben, weil Pläne fast immer um einen Tag rutschen.
- Links in Zeilen mit Kontextmenü bekommen `-webkit-touch-callout:
  none`, sonst öffnet Safari seine Linkvorschau statt des Menüs.

## Rezepte als Liste, Fehlerseite (2026-12-05)

- **Liste statt Karten.** lists-and-tables.md: Für Einträge, die man
  am Namen sucht, ist die gruppierte Liste der iOS-Weg (Notizen,
  Kontakte). Das Bild bleibt als Erkennungshilfe, aber klein (44 pt)
  und immer gleich groß – mit und ohne Bild stehen die Zeilen
  gleich hoch. Die Trennlinie beginnt erst beim Text.
- **Suche** (search-fields.md) erst ab 6 Rezepten, darunter wäre sie
  Ballast. Sie steht über der Liste, nicht ganz oben. (Das Eingabefeld
  zum Anlegen, das bis 2026-12-06 darüber stand, ist dem „+“ gewichen,
  siehe unten.)
- **Abschnitte A–Z** erst ab 12 Rezepten. Bei weniger zerlegen sie die
  Liste in Einzelzeilen.
- **Kontextmenü:** Öffnen, Heute kochen, Morgen kochen. Löschen bewusst
  nicht: Ein Rezept hat Zutaten und Bild, und es gibt kein Rückgängig.
  Löschen bleibt auf der Rezeptseite.
- **Fehlerseite** im Rahmen der App, mit Tab-Leiste und einem klaren
  Weg (feedback.md, writing.md): keine Fachbegriffe, der Statuscode nur
  klein darunter.

## iPad: Spalte, Zahlen, Tastatur (2026-12-05)

- **Geteilte Ansicht für Rezepte** (split-views.md): Ab 1100 × 500 px steht
  neben einem offenen Rezept die Liste aller Rezepte, wie Notizen am
  iPad quer. 1100, weil Seitenleiste (240) + Spalte (300) + ein
  lesbares Rezept (≥ 560) erst dann passen; am iPad hochkant (820)
  bliebe für das Rezept zu wenig. Die Übersicht `/rezepte` bekommt
  keine Spalte, sie ist selbst die Liste. In der geteilten Ansicht
  schiebt nichts: Die Liste bleibt stehen, nur der Inhalt wechselt.
- **Zahlen in der Seitenleiste** (sidebars.md): grau und rechtsbündig
  wie die ungelesenen in Mail, keine roten Plaketten – die stehen auf
  iOS für Mitteilungen. Nur, was etwas von einem will; null bleibt
  leer. In der Tab-Leiste am iPhone keine Zahlen.
- **„Styr“ über der Seitenleiste**, wie der App-Name in Mail und
  Notizen am iPad. Nur in der Seitenleiste, für VoiceOver verborgen
  (die Seite hat ihren eigenen Titel).
- **Tastenkürzel** (keyboards.md): ⌘1–⌘5 für die Bereiche, ⌘N ins
  Feld für Neues, ⌘F in eine Suche, wo es eine gibt. Ohne Suchfeld
  bleibt ⌘F beim Browser. Ob Safari am iPad ⌘N und ⌘1–⌘5 an die
  Home-Bildschirm-App durchreicht, ist am Gerät zu prüfen
  (Prüfliste).

## Offline-Mittelweg (2026-12-05)

**Entscheidung:** Bis heute galt „kein Offline-Speicher“, weil eine
veraltete Einkaufsliste im Laden schlimmer ist als gar keine. Am
2026-12-05 kam der Mittelweg dazu. Er hält die Begründung von damals ein, indem nie etwas
Altes ohne Zeitangabe erscheint.

- **Nur die Liste.** Sie ist der Grund, Styr im Laden zu öffnen.
  Vorrat, Rezepte und Aufgaben brauchen ohne Netz niemand.
- **Netz zuerst, mit Geduld.** Der Worker wartet 4 s auf den Server,
  dann zeigt er die gemerkte Liste. Im Laden ist das Netz oft nicht
  weg, sondern zäh, und dann meldet das iPhone kein „offline“.
- **Immer mit Stand.** „Ohne Verbindung · Stand 07:23“ (gestern bzw.
  Datum, wenn es nicht von heute ist) als Schild unter dem Titel, in
  der Farbe für „knapp“. feedback.md: Status in der Oberfläche, kein
  Dialog. Das Schild verschwindet, sobald frische Daten geladen sind.
- **Haken warten, alles andere nicht.** Abhaken ohne Netz bleibt stehen
  und wird nachgeholt, „Ein Haken nachgeholt.“ meldet den Erfolg.
  Neue Einträge, Mengen und Löschen bleiben ohne Netz „unverändert“:
  Dort könnte spätes Nachsenden Doppeltes erzeugen. Der Text eines neuen
  Eintrags steht wieder im Feld; ist dort schon der nächste getippt, bietet
  der Hinweis „Noch einmal“ an.
- **Auch wenn nur Styr weg ist** (seit 2026-12-27, etwa beim Einspielen):
  Das Schild kommt nach fünf Sekunden, eine andere Seite zeigt, was dort
  zuletzt stand, oder „Keine Verbindung“ ([stoerungen.md](stoerungen.md)).
- **Frisch beim Weggehen.** Wenn Styr in den Hintergrund geht, merkt
  der Worker die Liste neu. Meist ist das der Moment vor dem Laden.
- **Abmelden löscht.** Die gemerkte Liste liegt nur im Gerät und geht
  mit dem Abmelden (und jeder Anmeldeseite) weg.

**Nachtrag 2026-12-05, nach einer Aufnahme am iPhone:** Auf den Bereichen
liegt die Leiste über dem Titel und reicht bis sicherer Bereich + 44 px.
Am iPhone mit Dynamic Island (59 px) steht der große Titel im
Ruhezustand schon darin. Gemessen wird dort deshalb gegen die
Statusleiste, nicht gegen die Unterkante der Leiste. Solange der große
Titel noch teilweise zu sehen ist, ist nur die Statusleiste unterlegt.
Merke: Oberflächen mit `env(safe-area-inset-*)` im Browser immer auch
mit nachgestelltem Rand prüfen (`.seite{padding-top:59px}` u. a.).

**Nachtrag 2026-12-15, aus der Torterei:** In der App vom Home-Bildschirm
hält iOS die Statusleiste inzwischen teils selbst frei (schwarzer
Balken hinter der Uhr) und meldet `safe-area-inset-top` 0
([WebKit-Bug 301994](https://bugs.webkit.org/show_bug.cgi?id=301994),
seit iOS 26.1, offen für iOS 27.2). Dann kamen die 16 px Mindestabstand
aus `max(16px, env(…))` dazu, alles saß 16 pt zu tief. Der Rand steht
jetzt an einer Stelle, `--rand-oben` in `app.css` (Seite, Seitenkopf,
ZurueckLeiste); in der App vom Home-Bildschirm hochkant unter 768 px ist
er nur `env(safe-area-inset-top)`. Meldet iOS die 59 pt wieder, ändert
sich nichts. Merke: Auch mit nachgestelltem Rand **0 unter einem
59-pt-Balken** prüfen (WKWebView 393 × 793).

## Rezept als Kochbuch, Bearbeiten wie in Kontakte (2026-12-05)

Vorbild waren die Kunden in der Torterei. Das Rezept war bis dahin ein Formular: großes leeres Bildfeld,
Zutatenfeld und Textfeld mit „Sichern“ mitten im Lesen, dazu ein Blatt
für Name und Portionen.

- **Lesen:** Titelbild (nur wenn es eins gibt), darunter eine
  **Knopfreihe** wie unter dem Namen in Kontakte und bei den
  Torterei-Kunden: feste Viertel, Symbol über Beschriftung, Akzentfarbe –
  Kochen, Planen, Einkaufen, Teilen, seit 2026-12-14 alle vier gleich
  ruhig (Entwurf B). „Einkaufen“ trägt in einer orangen
  Marke die Zahl der fehlenden Sachen und setzt sie mit einem Tipp auf die
  Liste (Aktion `einkaufen`). Ohne Fehlendes sagt er, was gilt
  (`einkaufsstand` in `essensplan.ts`): „Alles da“ oder „Auf Liste“, je
  mit Haken in `--text-zweit`. Weiß Styr es nicht sicher (andere Einheit,
  keine Zutaten), bleibt „Einkaufen“ grau.
- **Zutaten** mit Stand je Zeile: „fehlt“, „knapp“ (orange) oder „auf der
  Liste“ (grau), aus `bedarf_fuer_rezept`.
- **Zubereitung** als nummerierte Schritte (dieselben wie im
  Kochmodus), Abschnittsüberschriften („Teig“) klein
  darüber. Ohne Zutaten oder Zubereitung steht eine Zeile „+ Zutaten
  eintragen“, die direkt ins Bearbeiten führt.
- **Bearbeiten** (bis 2026-12-23, seitdem eine eigene Seite, siehe
  [oberflaeche-rezepte.md](oberflaeche-rezepte.md)) machte dieselbe Seite bearbeitbar, wie
  Kontakte (`designing-for-ios.md`: vertraute Muster): Bild ändern oder
  entfernen, Name, Portionen, Zutaten mit rotem Minus und Wischen, das
  Zutatenfeld, die Zubereitung als Textfeld, „Rezept löschen“ unten.
  „Fertig“ sichert Name, Portionen und Zubereitung in einem Griff
  (`bearbeiten` nimmt `anleitung` jetzt mit); Zutaten und Bild gehen wie
  bisher sofort. Wer mit ungesicherten Änderungen weg will, wird gefragt
  (`sheets.md` › „If people have unsaved changes …“), nach „Verwerfen“
  geht es dorthin weiter. Ein anderes Rezept beginnt immer im Lesen.
- Das Blatt „Rezept bearbeiten“ ist weg. Symbole `kochen`, `kalender`,
  `wagen`, `teilen`, `foto` in `Symbol.svelte`.

## Rezepte geteilt wie die Torterei-Kunden (2026-12-05)

Ab 1100 × 500 px steht die Rezeptliste **immer** links, auch auf `/rezepte`
selbst (vorher nur neben einem offenen Rezept, schmal und ohne Suche).
`split-views.md` › „Persistently highlight the current selection“:

- Spalte 320 px mit Titel und Zahl, Suchfeld ab sechs Rezepten, A–Z ab
  zwölf. Jede Zeile: 40-px-Bild, Name, darunter „alles da“ oder in der
  Akzentfarbe (bis 2026-12-06 Orange) „fehlt: Kokosmilch, Zwiebeln“ (ab
  drei: „n Zutaten fehlen“), aus
  `kochbare_rezepte()` in `+layout.server.ts`. Die gewählte Zeile ist in
  der Akzentfarbe **gefüllt** wie bei den Kunden, nicht nur getönt.
- Rechts auf `/rezepte`: „Das geht mit dem Vorrat“, seit dem 2026-12-13
  in zwei Abschnitten mit flachen Kacheln
  ([oberflaeche-rezepte.md](oberflaeche-rezepte.md)). Suche und „Alle
  Rezepte“ stehen dort nicht noch einmal (`.nur-schmal`).
- Im Rezept daneben ist „‹ Rezepte“ ausgeblendet (der Platz bleibt, damit
  „Bearbeiten“ nicht springt); das Titelbild ist dort ein Band
  (`min(34vh, 320px)`), damit die Zutaten ohne Scrollen zu sehen sind.
- ↑ und ↓ blättern am Mac durch die Rezepte, solange kein Feld den Fokus
  hat (`keyboards.md`).
- Unter 1100 px Breite oder 500 px Höhe bleibt es ein Stapel.

## Rezepte: „+“ statt Eingabefeld (2026-12-06)

Den Dialog gibt es seit 2026-12-23 nicht mehr: „+“ öffnet gleich den
[Rezepteditor](oberflaeche-rezepteditor.md), dessen Namensfeld auch einen
Link nimmt.

Nach einem Bildschirmfoto: Das Feld „Name oder Link zum
Rezept“ rechts über den Kacheln sah neben der Suche links wie eine zweite
Suchleiste aus. Neue Rezepte kommen jetzt über ein **„+“ in der
Akzentfarbe**, nur das Zeichen ohne Grund, wie in Notizen und bei den
Torterei-Kunden (`buttons.md`, 44 pt Trefffläche):

- Ab 1100 × 500 px im Kopf der Rezeptspalte, rechts neben „Rezepte 18“; es
  steht damit auch auf der Seite eines Rezepts. Darunter (iPad hochkant,
  iPhone) im Seitenkopf links neben dem Avatar – `Seitenkopf.svelte`
  nimmt dafür ein Snippet `aktion`.
- Beide öffnen denselben Dialog „Neues Rezept“ (`Eingabedialog.svelte`,
  `alerts.md`: ein Alert darf ein Textfeld tragen) mit Name oder Link.
  „Anlegen“ ist grau, solange das Feld leer ist (`pflicht`). Beim Link
  steht „Rezept wird von … geholt“, Fehler rot im Dialog, die Eingabe
  bleibt stehen.
- Logik in `lib/neues_rezept.svelte.ts`, der Dialog hängt am Layout. Er
  schickt an die unveränderte Aktion `anlegen` von `/rezepte` und folgt
  deren Weiterleitung ins neue Rezept.
- Am selben Tag: Was fehlt („fehlt: …“, „n Zutaten
  fehlen“ in der Spalte, „es fehlt: …“ auf den Kacheln) steht in der
  **Akzentfarbe** statt in Orange bzw. Grau. „alles da“ und „Mengen
  prüfen“ bleiben grau. In der gewählten Zeile erbt der Text die Farbe
  auf dem Akzentgrund. Die Zutaten im Rezept selbst behalten ihr Orange
  für „knapp“.

## Rezeptübersicht

„Alles da“ und „Fast alles da“, Fotos und Einklappen:
[oberflaeche-rezepte.md](oberflaeche-rezepte.md).

## Scanstation (2026-12-06)

Die Station (`/vorrat/station`) ist die einzige Seite ohne Navigation
und ohne Ziehen-zum-Aktualisieren: ein Gerät an der Wand, kein
Bereich der App. Gestaltung und Begründung in
[scanstation.md](scanstation.md) › Oberfläche, damit diese Datei unter
60 kB bleibt.

## Vorrat

Seit dem 2026-12-13 in einer eigenen Datei:
[oberflaeche-vorrat.md](oberflaeche-vorrat.md).

## Transparenz in Safari (2026-12-10)

- **Safari kennt `prefers-reduced-transparency` nicht**, auch Safari 27
  nicht (WebKit-Bug 175497, caniuse). Der deckende Ersatz für Tab-Leiste,
  Titelleiste und Kontextmenü griff deshalb auf iPhone und iPad nie, nur
  in Chrome. `accessibility.md` und `liquid-glass.md` (Checkliste 5)
  verlangen ihn.
- **Jetzt hängt er zusätzlich an `prefers-contrast: more`**
  („Kontrast erhöhen“), das Safari seit 14.1 versteht:
  `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)`.
  Wer nur „Transparenz reduzieren“ einschaltet, sieht in Safari
  weiterhin Glas; eine Web-App erfährt davon nichts.
- Formen von iOS 26 (ohne Brechung), umgesetzt am 2026-12-10: [oberflaeche-glas.md](oberflaeche-glas.md).

## Mitkochen, Teil 2: Plaketten, Glühen, Schlussfoto (2026-12-14)

- **„Ich mach das“** steht neben „Schritt 2 von 11“, nur wenn mehrere
  Geräte mitkochen oder jemand den Schritt schon hat. Danach stehen dort
  die Plaketten und „Du machst das“, „Anna macht das“ oder „Du und Anna“.
  Nicht unter dem Text: Dort schob es am iPhone die Uhr aus dem Bild.
- **Schein:** Hinter dem Kochmodus liegt von unten die Farbe des
  Rezeptfotos ([lib/bildfarbe.ts](../app/src/lib/bildfarbe.ts)). Vom Foto
  kommt nur der Farbton, die Helligkeit ist fest (hell 90 %, dunkel 17 %).
  Ohne Foto gibt es keinen Schein, die Glut aber doch.
- **Glut:** Darüber ein warmes Orange, dessen Deckkraft dem Timer folgt,
  der am weitesten ist. Pause wärmt nicht.
- **Kontrast gerechnet** gegen jeden Farbton und alle acht Akzente, an der
  kräftigsten Stelle: nirgends unter 4,5:1. `--text-zweit` ist im
  Kochmodus dafür etwas kräftiger. Wer am Schein dreht, rechnet neu. Bei
  „Kontrast erhöhen“ ist beides aus.
- **Schlussfoto:** „Fertig“ nach dem letzten Schritt lässt das Foto vom
  Knopf aus über den Bildschirm wachsen („Guten Appetit!“), auf allen
  Geräten. Ein Tipp schließt, „Vorrat anpassen“ öffnet das Blatt
  „Verbraucht“ ([oberflaeche-rezepte.md](oberflaeche-rezepte.md)), sonst geht es nach 9 s zu. Ohne Foto endet
  es wie bisher. Bewusst erst danach und nicht hinter dem letzten Schritt:
  Den muss man noch lesen. Bei „Bewegung reduzieren“ steht es sofort da.
