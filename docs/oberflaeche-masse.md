# Oberfläche – Maße

Seit dem 2026-12-28 hat Styr dieselben Maße wie Pleje, Vink, Kvit und Hus:
Listen, Karten und Schalter wie in iOS 27. Wer eine Ansicht baut, nimmt die
Werte von hier und keine eigenen. Farben, Schrift und Navigation stehen in
[oberflaeche.md](oberflaeche.md), Blätter und Glas in
[oberflaeche-glas.md](oberflaeche-glas.md).

| Was | Maß | in `app.css` |
|---|---|---|
| Karte | Rundung 26, kein Rand, kein Schatten | `--radius` |
| Menü, Rückfrage | Rundung 26 | `--radius` |
| Blatt, Dialog mit Eingabefeld | Rundung 38 | `--radius-gross` |
| was 8 px in einer Karte liegt (Kachelbild, Tag im Plan) | Rundung 18, also 26 − 8 | `--radius-innen` |
| Vorschaubild | Rundung 8 | `--radius-klein` |
| Umschalter, Suchfeld, Eingabefeld, Knopf, Marke, Stepper | Kapsel | `--radius-rund` |
| Zeile mit einer Zeile Text | mindestens 52 hoch | `--zeile` |
| Zeile mit zwei Zeilen Text | 60 hoch | innen 9 px oben und unten |
| Knopf über die ganze Breite, Feld der Anmeldung | 52 | `--zeile` |
| Suchfeld, Knopf im Kopf eines Blatts | 44 | `--treffflaeche` |
| Knopf in der Zeile | 34 sichtbar, mindestens 44 zu treffen | `.kapselknopf` |
| Umschalter | 36 | `.segmente` |
| Schalter | 64 × 28, Griff 39 × 24 | `Schalter.svelte` |
| von Karte zu Karte über eine Überschrift | 56 | |

- **Eine einzelne Zeile ist von selbst eine Kapsel:** 52 hoch, 26 rund.
- **Überschriften** über Karten sind 17 px und halbfett, nie in Großbuchstaben.
  Über Inhalten (Abteilungen, Lagerorte, „Alle Rezepte“) stehen sie in der
  Textfarbe, über Einstellungen und in Blättern grau. Eine Zahl daneben ist grau
  und nicht fett.
- **Kleine Marken** („geht zur Neige“, „zu wenig“) stehen auch nicht in
  Großbuchstaben.

## Trennlinien und gedrückte Zeilen

Linien beginnen beim Text und enden 16 px vor dem Rand. Gezeichnet werden sie in
`app.css`, nicht in der Seite:

- In `.karte` und `.blatt-karte` bekommt jedes Kind außer dem ersten eine.
- In einer Liste und in einer Wischzeile trägt sie das Element mit der Klasse
  `trennt`. Beim Wischen wandert sie so mit der Zeile.
- Steht vorn ein Bild oder ein Kreis, sagt `--trenner-links`, wo der Text beginnt.
- Eine Karte ohne Zeilen, etwa die Meldung nach dem Scannen, heißt dazu `schild`.
- Menü, Rückfrage und das Blatt „Läden“ zeichnen dieselbe Linie selbst.

Unter dem Finger wird die Zeile grau, und die Linien über und unter ihr
verschwinden. Ist der Knopf nur ein Stück der Zeile, wie der Name im Vorrat neben
Minus und Plus, bekommt er die Klasse `kern`. Dann wird trotzdem die ganze Zeile
grau.

## Umschalter

`.segmente` in `app.css`: eine Kapsel, darin gleich breite Knöpfe mit
`aria-checked`, `aria-pressed` oder `aria-current`. Die helle Fläche ist eine für
alle Felder und gleitet zum neuen, bei „Bewegung reduzieren“ springt sie. Beim
Scannen ist sie in der Akzentfarbe, dort sieht man sie im Augenwinkel. Zu sehen
sind 36 px, zu treffen mindestens 44.

## Schriftgrößen

Die Titel und das Kleine folgen Apples Tabelle für Dynamic Type
(`typography.md`), nicht mehr festen Vielfachen. Bei der Standardgröße ist alles
wie vorher. Mit großer Schrift wachsen die Titel gedämpft: Der große Titel wird
bei der größten Stufe 60 px groß, vorher waren es 106. Kleines wird nie kleiner
als 11.

## Mit Absicht anders

- **Zutaten auf der Rezeptseite:** 44 hoch und ohne Linien. Das liest man, man
  tippt es nicht an, und am Herd soll viel auf den Schirm passen. „Zutaten“ und
  „Zubereitung“ sind dort mit 20 px auch größer, wie im Kochbuch.
- **Kochmodus, Rezepteditor und Aufnahme** behalten ihre größeren Knöpfe (56 bis
  72). Neu ist dort nur die Form.
- **Gedrucktes** (Hauscodes, Befehlskarte) bleibt, wie es war.
