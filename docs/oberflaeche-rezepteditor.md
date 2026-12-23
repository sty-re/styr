# Oberfläche: Rezepteditor

Seit 2026-12-23. Ausgesucht wurde von drei Entwürfen **B**: eine Seite je
Schritt, so wie er später im Kochmodus steht. **C**, das Rezept auf der
Uhr, ist die zweite Ansicht „Zeitplan“. Ein Rezept wird aus Verben,
Zutaten und Fotos gebaut oder einfach getippt.

Maßstab ist jemand, der nur ein Rezept aufschreiben will. Zeitplan,
Fassungen, Varianten, Quelle und Löschen stehen deshalb hinter „…“.

## Aufbau

| Datei in `app/src/` | Inhalt |
|---|---|
| `lib/rezept_editor.svelte.ts` | Zustand: Dokument, Verlauf, Sichern, Fotos. Ohne Browser prüfbar, `Leitung` und `Ablage` kommen hinein |
| `lib/rezept_leitung.ts` | Beide für den Browser: Anfragen, localStorage, IndexedDB, Nachholen beim Start |
| `lib/geraet.ts` | Anfragen, Ablage und Sperre je Bearbeitung, gemeinsam mit dem Aufnehmen |
| `lib/rezept_abgleich.ts` | Zwei Stände zusammenführen |
| `lib/rezept_bearbeiten.ts` | Handgriffe am Dokument: teilen, verbinden, sortieren, gleichzeitig, Satz lesen |
| `lib/rezept_unterschied.ts` | Was eine Fassung von heute unterscheidet |
| `lib/sortieren.ts`, `lib/feld_verlauf.ts` | Ziehen; Strg+Z zwischen Textfeld und Editor |
| `lib/components/editor/` | Die Komponenten. `Editor.svelte` hält nur, welche Seite und welches Blatt offen ist |

## Seiten

- **Neu:** „+“ legt einen leeren Entwurf an und öffnet gleich den Editor.
  Vorher fragte ein Dialog nach „Name oder Link“. Das Namensfeld nimmt
  beides, ein Link holt das Rezept von dort. Ein Entwurf, in den nichts
  kam, verschwindet beim Verlassen. Solange er leer ist, steht oben
  „Aufnehmen“, danach unter „…“ ([aufnehmen.md](aufnehmen.md)). Wird ein
  Entwurf gerade aufgenommen, führen „Zurück“ und „Fertig“ dorthin.
- **„Was passiert als Nächstes?“** ist das Textfeld selbst, grau, solange
  es leer ist. Darunter stehen die Verben. „oder schreiben“ unten setzt
  nur den Cursor hinein. Verben, mit denen in diesem Haushalt mindestens
  drei Sätze enden, stehen unter „Weitere“ mit dabei.
- **Der Satz wächst mit den Zutaten**, solange er so dasteht, wie Styr ihn
  gebaut hat (`verb_des_satzes()`). Gespeichert wird das nirgends, der
  Satz selbst zeigt es.
- **Getipptes** wird beim Verlassen oder mit Enter gelesen: Mengen werden
  Zutaten, Zeit und Hitze werden Zeilen. Rückgängig gibt den getippten
  Text zurück, und der wird dann nicht noch einmal gelesen. Steht eine
  Zeit auch im Satz und jemand ändert die Zeile, zieht der Satz mit.
- **Enter** am Ende: neuer Schritt danach. Mittendrin: teilen. **Löschen**
  am Anfang: mit dem vorigen verbinden. Ein Schritt, in dem nichts steht,
  verschwindet beim Weitergehen.
- **Name, Titelbild, Portionen** und Zutaten ohne Schritt haben eine eigene
  Seite, das erste Symbol im Streifen. Nur ein leeres Rezept zeigt den
  Namen über der ersten Frage.
- **Am Telefon** füllt der Editor den Bildschirm, ohne Tab-Kapsel. Ab
  768 px steht links die Schrittspalte statt der Rezeptspalte, ab 620 px
  Platz das Foto neben den Worten (Container-Abfrage, nicht Fensterbreite).
- **Tastatur am iPhone:** Der Editor ist so hoch wie `visualViewport`. Der
  Streifen macht Platz, Satz und Knöpfe bleiben über der Tastatur.

## Zeilen und Blätter

Keine Karten: Zeilen mit Haarlinie, die Werte rechts fett. Ein Tipp öffnet
ein kleines Blatt mit einer großen Zahl zwischen Minus und Plus. Die
Sprünge folgen dem, was man abmisst (`lib/schrittweite.ts`): Von 230 g geht
es auf 250. Alles gilt sofort. Nur ein **neuer Name** wartet, bis das Feld
verlassen ist, sonst entstünden Lebensmittel „Tom“ und „Toma“.

„Mit der Waage wiegen“ gibt es nur, wenn eine Waage gekoppelt und
verbunden ist. Was beim Antippen darauf steht, gilt als Schüssel, gezählt
wird der Unterschied.

## Sortieren

Mit der Maus ziehen, mit dem Finger erst lang drücken, sonst rollt der
Streifen. Lang drücken ohne Ziehen öffnet das Menü. Mit der Tastatur Alt
und Pfeil. Danach wartet kein Schritt auf einen, der hinter ihm steht.

## Sichern

- 0,7 s nach der letzten Änderung, nie zwei Anfragen zugleich. Zu sehen ist
  davon nur etwas, wenn es nicht geht.
- **Rückgängig** hält 200 Stände. Tippen und mehrfaches Plus zählen
  zusammen als einer. Im Textfeld nimmt erst der Browser Getipptes zurück,
  dann der Editor.
- **Ausgewertet** wird ein Satz nur, wenn jemand darin getippt hat, und
  nur das Neue. Eine Menge, die schon im Text stand, bleibt dort.
- **Eine Bearbeitung** ist ein offener Editor: Person, Rezept, eigene
  Kennung. Dazu gehören der Stand des Servers, von dem sie ausgeht, das
  Dokument auf dem Schirm und die Fotos, die noch nicht oben sind.
  Bestätigt ist sie, wenn der Server einen Stand zurückgibt, der alles
  enthält, und die Fotos angenommen hat. Eine Umleitung, die Seite eines
  Proxys oder halbes JSON bestätigen nichts. Beschrieben ist das im Kopf
  von `lib/rezept_editor.svelte.ts`.
- **Im Gerät** liegt, was nicht bestätigt ist, unter Person, Rezept und
  Bearbeitung (`lib/rezept_leitung.ts`): der Text in localStorage, Fotos
  in IndexedDB. Jede Bearbeitung löscht nur ihre eigene Ablage, zwei Tabs
  kommen sich also nicht in die Quere.
- **Nachgeholt** wird, was ein geschlossener oder abgestürzter Tab
  zurückließ: beim Start von Styr, beim Öffnen des Editors und wenn das
  Netz wiederkommt. Ob ein Tab noch lebt, sagt eine Sperre des Browsers
  (Web Locks).
- **409:** Verschiedene Schritte werden zusammengeführt, ohne ein Wort.
  Derselbe Schritt: Der fremde Stand gilt, und der eigene liegt als „Nicht
  übernommen“ unter Fassungen, mit allem, was währenddessen noch getippt
  oder fotografiert wurde. „Fertig“ bricht dabei ab. Rückgängig nimmt nur
  Eigenes zurück: Was einer fremden Änderung widerspricht, fällt aus dem
  Verlauf.
- **Sitzung abgelaufen:** Der Server antwortet mit 401 statt mit einer
  Umleitung. Der Editor sagt es, behält alles und führt zur Anmeldung und
  zurück. Jede Anfrage nennt im Kopf `x-styr-person` ihre Person: Ist am
  selben Gerät inzwischen jemand anderes angemeldet, nimmt der Server
  nichts an.
- **Abmelden** löscht alles von dieser Person aus dem Gerät, wie den
  Zwischenspeicher der Liste. Liegt noch Ungesichertes da, versucht Styr es
  hochzubringen und fragt sonst vorher.
- **Fotos** bekommen ihre Id im Editor und stehen sofort da. Bis eins oben
  ist, nennt das gesendete Dokument es nicht. Dasselbe Foto zweimal zu
  schicken schadet nicht. Haben beide Schritte beim Verbinden eins, fragt
  der Editor, welches bleibt.

Zufällige Folgen mit zwei Editoren, Lücken im Netz und geschlossenen Tabs
prüft `tests/rezept_editor_zwei.test.ts`: Jede Eingabe steht am Ende im
Rezept oder in einer Fassung.

## Zeitplan

Gerechnet wird von der Essenszeit zurück (`lib/zeitplan.ts`). Kräftig ist,
wobei man selbst zu tun hat, blass, was von allein läuft. Geschätzte
Zeiten haben einen gestrichelten Rand, am Telefon dazu „etwa“.

- **Telefon:** untereinander, ein Tipp öffnet das Blatt mit Zeit, Platz und
  „Gleichzeitig mit dem vorigen“.
- **Ab 620 px Platz:** Spuren für Hände, Herd und Ofen, leere entfallen.
  Auf den kürzesten Schritt passt noch seine Nummer, sonst rollt es. Text
  steht nur, wo er ganz hineinpasst.
- **Ziehen** heißt: Der Schritt wartet auf das, was dort fertig wird, und
  was gleich danach beginnt, wartet auf ihn. Der Plan legt alles so spät
  wie möglich, deshalb springt der Block an die errechnete Stelle. In eine
  andere Spur gezogen wechselt er den Platz.
- **„Gleichzeitig“** lässt den Schritt danach auf alle warten, die
  nebeneinander laufen. Ein neuer Schritt dahinter wartet ebenso auf alle.
- **Ein eingesetztes Rezept** ist ein Block und dauert so lange wie seine
  Schritte zusammen, gerechnet wie im Kochmodus.

Platz und „Läuft von allein“ leitet Styr aus dem letzten Verb und der Hitze
ab (`ablauf_ableiten()` in `lib/verben.ts`), auch beim Import und beim
Umzug alter Rezepte. Wer es selbst stellt, behält seine Wahl.

## Fassungen

Gezeigt wird die Fassung gegen den jetzigen Stand: durchgestrichen, was
beim Zurückholen ginge, fett in der Akzentfarbe, was käme. Der jetzige
Stand wird dabei selbst eine Fassung, und Rückgängig geht auch.
