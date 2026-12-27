# Oberfläche: Heute

Wie `/heute` aussieht und warum. Grundlagen (Farben, Schrift, Akzent) in
[oberflaeche.md](oberflaeche.md).

## Kacheln (2026-12-06)

Die Startseite. Kacheln wie Widgets: Jede zeigt einen Stand und führt mit
einem Tipp in ihren Bereich, keine handelt selbst. Zwei Spalten, breite
Kacheln über beide; ab 1000 px vier. Bleibt eine kleine Kachel allein in
ihrer Reihe, wird sie breit. Zahlen in der runden Schrift wie jede Menge,
bei null steht statt der Zahl ein Satz („Alles reicht“). Die Kacheln
springen nicht per Anker in einen Bereich, das schob das Eingabefeld der
Liste unter die Titelleiste.

## Kachel „Mitkochen“ (2026-12-14)

Kocht gerade jemand, steht es ganz oben: wer, welches Rezept, welcher
Schritt und die Restzeit der Timer (höchstens zwei, der nächste zuerst).
Ein Tipp öffnet den Kochmodus auf demselben Schritt
(`/rezepte/<id>?kochen=1`, der Zusatz verschwindet gleich aus der
Adresse). Niemand wird ungefragt hineingezogen. Getönt wie das Essen von
heute und als einzige Kachel mit gefülltem Knopf. Die Seite hört auf
`kochen`, `essensplan`, `vorrat` und `liste`. Regeln in
[architektur.md](architektur.md), „Mitkochen“.

## Kachel „… gekocht“ (2026-12-14)

„Lasagne gekocht – Was ist verbraucht? Vorrat anpassen“, mit Foto und
getönt wie das Essen von heute, unter der Kachel „Mitkochen“. Ein Tipp
öffnet auf der Rezeptseite das Blatt „Verbraucht“
(`/rezepte/<id>?verbraucht=1`); danach ist man wieder unter Heute, auch
nach „Abbrechen“. Ist alles von heute gekocht, ersetzt sie die Kachel mit
dem geplanten Essen, sonst stünde die Lasagne doppelt da, einmal davon mit
„Es fehlt“. Sie verschwindet auf allen Geräten, sobald einer geantwortet
hat, sonst nach zwei Tagen, und kommt nur, wenn etwas davon im Vorrat
steht. Wird das Rezept gerade wieder gekocht, zeigt Heute nur „Mitkochen“,
läuft nur noch die Uhr, steht beides da.
Regeln in [architektur.md](architektur.md), „Nach dem Kochen abbuchen“.

## Namen und Foto (2026-12-13)

„9 Sachen auf der Liste“ sagt, wie viel, aber nicht, was. Jetzt stehen
die Namen darunter, und die Essen-Kachel zeigt das Foto des Rezepts.

- **Bis zu vier Namen**, danach „und 5 mehr“ (`aufzaehlen()` in
  `lib/aufzaehlen.ts`, auch für die Morgenmitteilung).
- **Dieselben Regeln wie die Zahl** (`zaehler_namen()` neben `zaehler()`),
  im Vorrat also `braucht_nachschub()`, zuerst, was alle ist. Die Liste
  steht in der Reihenfolge der Abteilungen wie auf `/liste`.
- **Zahl und Namen dürfen auseinandergehen:** Ist etwas an zwei Orten
  knapp, zählt die Zahl beide, der Name steht einmal.
- **Scans haben keine Namen**, viele kennt Styr noch nicht.
- **Das Foto** füllt rechts etwa ein Drittel der Kachel, höchstens
  14 rem. Bei mehreren Essen ist es das erste von heute mit Bild. Ohne
  Bild bleibt die Kachel wie bisher, ohne graue Fläche. Es ist Schmuck
  (`alt=""`), der Name steht daneben.
- **Nur lange Wörter werden getrennt** (ab zwölf Buchstaben), sonst stand
  auf schmalen iPhones „Äp-fel“.
- **Über Nacht offen:** Beim Zurückkehren am nächsten Tag lädt die Seite
  neu (`nach_tageswechsel_laden()` in `lib/tageswechsel.ts`, dieselbe
  Stelle wie im Essensplan).
