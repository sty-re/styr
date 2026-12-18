# Symbole

Ausgelagert aus [oberflaeche.md](oberflaeche.md), als diese an die
60-kB-Grenze kam. Alles, was ein Symbol ist, kommt aus einem Satz und
über eine Komponente.

## Framework7 Icons (seit 2026-12-06)

Bis dahin waren es 16 selbst gezeichnete SVGs in `Symbol.svelte`, dazu rund 20
einzelne `<svg>` in den Seiten und Textzeichen wie „‹“, „›“, „×“ und
„↓“. Jetzt kommt jedes Symbol aus einem Satz:

- `app/werkzeuge/symbole.ts` holt die Pfade aus Framework7 Icons v5.0.5
  und schreibt `app/src/lib/symbole.ts`. Ein neues Symbol wird dort als
  Zeile eingetragen (Name in Styr, Name bei Framework7, gefüllte
  Fassung), dann `node --experimental-strip-types werkzeuge/symbole.ts`.
  Kein Paket, nichts wird zur Laufzeit geladen.
- `Symbol.svelte` zeichnet sie im Raster 56 × 56 mit `fill:
  currentColor`. Kein eigenes `<svg>` mehr in einer Seite. Ausnahmen,
  die keine Symbole sind: das Rad beim Aktualisieren, der Ring der Uhr
  im Kochmodus, der gedruckte Strichcode.
- Die Zuordnung der Bereiche: Liste = Einkaufswagen, Vorrat =
  Ablagekasten, Essen = Keule, Rezepte = Buch, Heute = Sonne
  (seit 2026-12-06; vorher Aufgaben = Haken im Kreis, das Symbol bleibt
  für `/aufgaben`). Framework7 hat weder Besteck noch Teller noch Topf; die Keule
  ist das einzige Symbol für Essen, der Knopf „Kochen“ trägt die
  Flamme. Die Keule gibt es dort nur gefüllt. Ihre Strichfassung für
  den nicht gewählten Tab ist derselbe Pfad als Umriss gezeichnet
  (`poultry_leg/umriss` im Werkzeug, Strichstärke 3,4 im Raster wie die
  Linien der übrigen Symbole).
- `seitenleiste` (`sidebar_left`, seit 2026-12-10) ist der Knopf, der am
  iPad die Seitenleiste ein- und ausklappt
  ([oberflaeche-glas.md](oberflaeche-glas.md)).
- Der rote Kreis zum Entfernen einer Zutat ist ebenfalls ein Symbol
  (`minus-kreis`), vorher war er mit CSS gezeichnet.
- **Ausrichtung.** In Flex und Grid richtet der Behälter das Symbol
  aus. Steht es mitten im Text, legt `Symbol.svelte` seine Mitte auf
  die optische Mitte der Schrift, 0,32 em über der Grundlinie
  (`vertical-align: calc(0.32em - Größe / 2)`), gleich wie groß es ist.
  Knöpfe, die nur ein Symbol tragen, sind `display: grid; place-items:
  center`. Nachgemessen am 2026-12-06 auf allen Seiten in 390 und
  1280 px: keine Abweichung über 1 px.
- Winkel und Pfeile haben im Raster links und rechts Luft. Wo sie am
  Rand stehen sollen (Zurück-Leiste, Zeilen der Rezeptliste), nimmt ein
  negativer Rand oder eine feste Breite am umgebenden `span` sie weg.

## Herkunft

SF Symbols selbst und die Schrift SF Pro darf eine
Web-App nicht einbetten (Apples Lizenz der Schrift: nur für Entwürfe
von Apps auf Apple-Systemen, „You may not embed the Apple Font in any
software programs“). Framework7 Icons steht unter MIT, sieht den
Apple-Symbolen aber sehr ähnlich, und der Quellordner im Repo heißt
`src/sf`. Wir haben uns in Kenntnis dessen für diesen Satz
entschieden; die Alternative mit eigenen Zeichnungen wäre Ionicons.
