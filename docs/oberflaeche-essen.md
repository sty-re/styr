# Oberfläche: Essensplan

Wie `/essen` aussieht und warum. Grundlagen (Farben, Schrift, Akzent) in
[oberflaeche.md](oberflaeche.md), die Rechnung gegen den Vorrat in
`app/src/lib/server/essensplan.ts`.

## Heute steht oben (2026-12-13)

Sieben Karten, **heute** zuerst und zart im Akzent getönt, danach die
nächsten sechs Tage. Die Zeile darüber sagt „Heute bis Sa, 19.12.“. Bis
dahin ging der Plan von Montag bis Sonntag: Am Sonntag standen sechs
vergangene Tage über dem heutigen, und die kommende Woche lag hinter dem
Pfeil. `layout.md › Best practices`: „Order content by relative
importance.“

- **Die Pfeile gehen in Siebenerschritten ab heute**
  (`abschnitt_anfang()` in `lib/termine.ts`), nicht nach Kalenderwochen.
  Die Abschnitte überlappen sich nicht, und vergangene enden gestern.
- **Die Adresse trägt weiter einen Tag** (`/essen?woche=2026-12-24`).
  Gezeigt wird der Abschnitt, in dem dieser Tag liegt. Damit treffen die
  Links aus dem Kalender-Abo immer, auch Monate später. Der Abschnitt ab
  heute hat keine Angabe, sonst zeigte ein Lesezeichen morgen gestern.
- **Aktionen nehmen den Tag aus der Adresse mit** (`aktion()` in der
  Seite). SvelteKit 3 geht nach einer Aktion auf die Adresse aus
  `action`; ohne den Tag sprang man beim Planen der nächsten Woche
  zurück in die laufende. Gilt für jedes Formular auf einer Seite, deren
  Zustand in der Adresse steht.
- **Über Nacht offen:** Kommt man am nächsten Tag zurück, lädt die Seite
  neu, und heute rückt nach oben.
- **Vergangene Tage bleiben** und lassen sich nachtragen. Der Plan ist
  das Gedächtnis ([architektur.md](architektur.md)).

Ein Essen je Tag ist der Normalfall, mehrere verbietet nichts. Geplant
wird aus einer Liste der Rezepte oder als freier Text („Reste“, „essen
gehen“) – wer auswärts isst, soll den Tag nicht leer lassen müssen. „×“
hat „Rückgängig“ wie jedes Löschen (2026-12-27).

## Läuft vorher ab (2026-12-18, styr-intern #86)

Unter einem geplanten Rezept steht in der Farbe von „bald“, wenn eine
Zutat vor dem Tag abläuft und am Tag nicht mehr genug da ist, das dann
noch gilt: „Mozzarella läuft vorher ab · bis So“. Ist es schon vorbei,
der Wortlaut der Vorratsseite („Paprika: MHD seit 2 Tagen über“).

- Gezählt wird in der Einheit der Zutat; Packungen ohne Datum und mit
  späterem Datum gelten. Reichen sie, sagt Styr nichts.
- Am Ablauftag selbst gilt die Packung noch. Vergangene Tage bekommen
  keinen Hinweis.
- Nur ein Hinweis, kein Umplanen und nichts auf der Liste (so im Issue).
- `ablauf_hinweise()` in `essensplan.ts`, Rechnung `ablauf_vor()` in
  `lib/bald.ts`.

## Noch besorgen (2026-12-13, vorher „Was fehlt“)

Darunter stehen die Zutaten der geplanten Rezepte, gegen den Vorrat
gehalten, aber **nur, was nicht reicht**. Vorher standen dort alle
Zutaten mit einer Marke je Zeile; was zu tun war, musste man heraussuchen.

- **Gerechnet wird ab heute**, in der Anzeige und beim Knopf
  (`ab_heute()`). Vorher zählten vergangene Tage derselben Woche mit, und
  der Knopf schrieb Zutaten für längst Gekochtes auf die Liste. Der
  Knopf schickt den ersten angezeigten Tag mit; kurz nach Mitternacht
  gilt deshalb, was auf der Seite stand, ohne gestern. Ein vergangener
  Abschnitt zeigt den Bereich gar nicht.
- **Der Knopf steht neben der Überschrift** („3 Sachen auf die Liste“),
  als Text im Akzent. Steht alles schon auf der Liste, fällt er weg; das
  sagt dann jede Zeile selbst. Die Rückmeldung steht direkt darunter
  statt oben auf der Seite, wo man sie am iPhone nicht sah.
- **Steht zu wenig auf der Liste**, sagt die Zeile, wie viel („0,75 l auf
  der Liste“), und der Knopf lässt den Posten wachsen (2026-12-27).
- **Ohne Marke heißt: fehlt.** Das sagt schon die Überschrift. Die beiden
  Sonderfälle behalten ihr Wort neben der Farbe (`color.md`): *zu wenig*
  mit „250 g da“, und *andere Einheit*. Beide zählen nie zu „schon da“.
- **„6 Sachen sind schon da“** klappt auf
  (`disclosure-controls.md`: „hide details until they’re relevant“).
  Reicht alles, steht dort „Alles da · 3 Sachen“.

**Andere Einheit** ist die ehrliche Antwort auf ein echtes Problem: Im
Vorrat liegt „1 Packung Mehl“, das Rezept will „500 g“. Styr rechnet
das nicht um – er wüsste nicht, wie schwer die Packung ist. Statt zu
raten, sagt er es und überlässt die Entscheidung dem Menschen. Der Knopf
nimmt solche Sachen deshalb auch nicht mit.

## Essensplan mit Gedächtnis (2026-12-04)

- **Vorschläge im Planen-Formular**, nicht als eigene Liste auf der
  Seite: Sie sind nur in dem Moment nützlich, in dem man einen Tag
  füllt. Eine Zeile Chips zum Wischen, darüber klein „Lange nicht
  gegessen“; ein Tipp trägt ein und schließt das Formular.
- **Auf dem Chip steht die Zeit leise daneben** („Pfannkuchen vor 4
  Wochen“, „neu“ für noch nie Geplantes) – hier ist sie der Grund des
  Vorschlags, anders als bei „Bald wieder dran“.
- **Die Auswahlliste trägt das Gedächtnis im Text** („Gulasch · vor 3
  Wochen“, „· geplant am 6.12.“): Eine native Auswahl kann nichts
  anderes zeigen, und so sieht man es auch beim Durchblättern.
- **Rezeptliste:** „3 Zutaten · vor 4 Wochen gekocht“ in der
  vorhandenen Unterzeile, ohne neue Zeile.

## Für wie viele (2026-12-23)

Neben jedem Rezept steht, für wie viele es geplant ist. Ein Tipp öffnet ein
Blatt mit Minus und Plus, dasselbe steht im Menü nach langem Drücken. „Noch
besorgen“ und der Kochmodus am selben Tag rechnen damit. So viele wie im
Rezept heißt: keine eigene Angabe, dann zieht der Eintrag mit, wenn das
Rezept sich ändert.
