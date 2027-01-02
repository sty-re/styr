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
| `lib/rezept_leitung.ts` | **Jede** Anfrage des Editors, Nachholen, Anbieten und Abmelden. Kein `fetch` daneben, ein Test sucht danach |
| `lib/rezept_ablage.ts` | Was im Gerät liegt: Dokument und Fotos in einer Transaktion in IndexedDB |
| `lib/rezept_abgleich.ts` | Zwei Stände zusammenführen |
| `lib/rezept_bearbeiten.ts` | Handgriffe am Dokument: teilen, verbinden, sortieren, gleichzeitig, Satz lesen |
| `lib/satz_zutaten.ts`, `lib/satz_mengen.ts` | Was Mengen im Satz mit den Zutatzeilen zu tun haben: beim Tippen, und danach |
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
  Zeit auch im Satz und jemand ändert die Zeile, zieht der Satz mit. Ist
  nicht eindeutig, was die Zahl meint („2 oder 3“, „1 Klecks Schmand“),
  bleibt der Satz, wie er ist.
- **Steht die Zutat schon am Schritt**, wird eine Menge nur dann zur Zeile,
  wenn klar ist, was sie dort soll (`lib/satz_zutaten.ts`): Sie ist dieselbe,
  sie berichtigt („Mehl sieben“ wird „600 g Mehl sieben“), oder sie kommt
  dazu („noch 100 g Mehl dazu“, „mit 50 g Mehl bestäuben“). Alles andere
  bleibt im Satz stehen, und die Zeile bleibt, wie sie ist: Teile davon
  („200 g Mehl verrühren, das restliche Mehl unterkneten“) und alles
  Unklare. „6 Kartoffeln schälen“ sagt nichts über 1 kg an der Zeile. So geht
  nichts verloren, und nichts zählt doppelt.
- **Teilen sich mehrere Mengen eine Zeile** („60 g Zucker zum Eigelb, 120 g
  zum Eiweiß“), bleiben sie auch im Satz, denn nur dort steht, wie viel wohin
  gehört. Danach sollen beide weiter dasselbe sagen (`lib/satz_mengen.ts`):
  - Erklärt der alte Satz die Zeile ganz, gilt danach der neue, so als wäre
    er frisch getippt. Sonst zählt nur, was eindeutig ist. Ist eine Zahl weg
    und das Wort noch da, oder spricht der Satz jetzt vom Rest, bleibt die
    Zeile.
  - Wird der Schritt dazwischen geteilt, bekommt jede Hälfte ihren Teil.
    Werden zwei verbunden, die dieselbe Zutat brauchen, schreibt Styr beide
    Mengen in den Satz.
  - Heißt eine Zutat im sonst gleichen Satz anders, zieht ihre Zeile mit, wenn
    der Satz sie ganz erklärt. Nannte er nur einen Teil („250 g Mehl“ von
    500), bleibt sie, und das Neue kommt dazu.
  - Hat die andere schon eine Zeile, zieht die Menge um: hier ab, dort dazu.
    Steckt sie dort schon drin („das restliche Mehl“, oder genau so viel steht
    schon da), ändert sich an beiden nichts. Im Zweifel bleibt eine Zeile zu
    viel stehen, es verschwindet keine.
  - Was zu „Mehl kneten“ dazugekommen war, geht mit seinem Halbsatz wieder ab.
  - Stellt jemand die Zeile um, und der Satz nennt genau die alte Menge,
    steht dort danach die neue.
- **Steht gleich wieder der Satz von eben da, gelten auch seine Zeilen von
  eben** (`lib/satz_gedaechtnis.ts`). Wer sich nur vertippt hat, bekommt so
  genau das zurück, was dastand. Hat inzwischen jemand eine Zeile geändert
  oder eine Menge berichtigt, wird gelesen wie immer.
- **Ein Blatt öffnet erst, wenn der Satz gelesen ist** (`erst_lesen()` in
  `Schrittseite.svelte`). Mit der Maus kommt der Klick vor dem Verlassen des
  Felds, sonst stünde unter „Hitze“ der Stand von vorher.
- Rund 500 alltägliche Sätze stehen in `tests/saetze.ts`. Jeder wird auch an
  jeder Stelle geteilt, verbunden, gekürzt und wieder ergänzt. **Wer eine der
  beiden Regeln ändert, schreibt erst neue Sätze dazu.** Beim Bau hat fast jede
  Änderung an anderer Stelle Mengen verloren oder verdoppelt.
- **Zeit und Hitze** liest Styr seit dem 2026-12-27 anders („1/2 Stunde“,
  zwei Ofenangaben). `rezept.lesart` sagt, womit ein Rezept gesichert ist.
  Ältere berichtigt `berichtigt()` beim Lesen, ab dem nächsten Sichern gilt,
  was dasteht. Wer die Lesart ändert, zählt `LESART` hoch.
- **Enter** am Ende: neuer Schritt danach. Mittendrin: lesen, dann teilen. **Löschen**
  am Anfang: mit dem vorigen verbinden, solange beide zusammen höchstens
  2000 Zeichen haben. Ein Schritt, in dem nichts steht, verschwindet beim
  Weitergehen. Geht der erste Schritt eines Abschnitts, bekommt der
  nächste seine Überschrift.
- **Name, Titelbild, Portionen** und Zutaten ohne Schritt haben eine eigene
  Seite, das erste Symbol im Streifen. Nur ein leeres Rezept zeigt den
  Namen über der ersten Frage.
- **Am Telefon** füllt der Editor den Bildschirm, ohne Tab-Kapsel. Ab
  768 × 500 px steht links die Schrittspalte statt der Rezeptspalte, ab 620 px
  Platz das Foto neben den Worten (Container-Abfrage, nicht Fensterbreite).
- **Tastatur am iPhone:** Der Editor ist so hoch wie `visualViewport`. Der
  Streifen macht Platz, Satz und Knöpfe bleiben über der Tastatur.

## Lesen lassen und Sprechen

Nur eingerichtet zu sehen, der Rest steht in [ki.md](ki.md).

- **Die Kamera** neben „oder schreiben“ fragt bei einem leeren Rezept:
  „Rezept abfotografieren“ oder „Foto fürs Rezept“. Das Blatt sammelt bis zu
  fünf Seiten, ein gefüllter Knopf: erst „Foto aufnehmen“, dann „Lesen“.
- **Das Mikrofon** steht daneben. Während jemand spricht, ersetzt die
  Sprechleiste die Knöpfe unten: Abbrechen, Pegel, Zeit, Fertig. An einem
  geschriebenen Schritt heißt es im Menü „Weitersprechen“.
- **Während gelesen wird**, steht oben eine Zeile mit „Abbrechen“, kein
  Balken und nichts, was sich bewegt. Alles andere bleibt bedienbar.
- **Fragliches** steht in der Farbe für „knapp“, daneben „Stimmt“. Unter
  einem Satz steht dazu „Schlecht zu lesen“, im Streifen ein Punkt.
- **Langer eingefügter Text** wird auch ohne Einrichtung ein Rezept
  (`lib/text_lesen.ts`). Eine umbrochene Zeile aus einem PDF bleibt ein Satz.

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
und Pfeil. Danach wartet kein Schritt auf einen, der hinter ihm steht. Ein
zweiter Finger bricht ab. Kommt währenddessen ein Schritt dazu, wandert
trotzdem der gezogene.

## Sichern

- 0,7 s nach der letzten Änderung, nie zwei Anfragen zugleich. Zu sehen ist
  davon nur etwas, wenn es nicht geht.
- **Rückgängig** hält 200 Stände. Tippen und mehrfaches Plus zählen
  zusammen als einer, ebenso, was das Lesen des Satzes nur im Hintergrund
  setzt (Platz am Herd, `ergaenzen()`): Jeder Tipp soll etwas ändern, das zu
  sehen ist. Im Textfeld nimmt erst der Browser Getipptes zurück,
  dann der Editor.
- **Ausgewertet** wird ein Satz nur, wenn jemand darin getippt hat, und
  nur das Neue. Eine Menge, die schon im Text stand, bleibt dort.
- **Eine Bearbeitung** ist ein offener Editor: Person, Rezept, eigene
  Kennung, der Stand des Servers, von dem sie ausgeht, das Dokument und
  seine Fotos. Beschrieben im Kopf von `lib/rezept_editor.svelte.ts`.
- **Im Gerät** liegt sie an einem Ort, in IndexedDB. Dokument und Fotos
  werden zusammen geschrieben, gleich nach jeder Änderung, und gelten erst
  mit dem Abschluss der Transaktion. Nur die Anfrage an den Server wartet
  auf eine Pause. Geht die Ablage nicht (gesperrt, voll, von einem Tab mit
  einer älteren Fassung blockiert), sichert der Server trotzdem, und der
  Editor sagt es. Vor dem Verlassen fragt er, solange weder Gerät noch
  Server die letzte Eingabe bestätigt hat.
- **Bestätigt** ist etwas nur durch eine Antwort von Styr. Jede Anfrage
  nennt im Kopf `x-styr-person` ihre Person, jede Antwort darauf trägt
  `x-styr`. Ein 404 von einem Proxy, eine Anmeldeseite oder ein Fehler 500
  heißen: offen, also behalten. „Rezept gelöscht“ ist 410 mit seiner Id.
- **Ausgang unbekannt:** Bleibt eine Antwort aus, gilt nichts als
  gesichert, auch wenn jemand die Änderung inzwischen zurückgenommen hat.
  Jede Anfrage hat eine Id, und der Server nennt in jedem Stand die letzten
  zwanzig, die ankamen (`rezept.sicherungen`). Was ein anderer Tab
  zurückließ, sieht erst dort nach. Entscheiden kann es nur der nächste
  Versuch selbst: Kam die alte an, passt die Version nicht
  und die Antwort nennt sie. Kam sie nicht an, zählt der neue Versuch die
  Version weiter (`neue_version`), und die alte kommt zu spät. Zwischen
  einem Nachsehen und dem Schreiben könnte sie sonst noch ankommen.
- **409:** Verschiedene Schritte werden zusammengeführt, ohne ein Wort.
  Derselbe Schritt: Der fremde Stand gilt, und der eigene liegt als „Nicht
  übernommen“ unter Fassungen, mit allem, was währenddessen noch getippt
  wurde. Seine Fotos gehen vorher hoch. Rückgängig nimmt nur Eigenes
  zurück: Was einer fremden Änderung widerspricht, fällt aus dem Verlauf.
- **„Fertig“** veröffentlicht, was auf dem Schirm stand, mit allen Fotos.
  Kam im 409 etwas dazu, steht es danach da, und es braucht einen zweiten
  Tipp.
- **Liegen geblieben:** Was ein geschlossener oder abgestürzter Tab
  zurückließ, geht mit Web Locks von selbst hoch, sobald seine Sperre
  fällt. Über http gibt es keine Web Locks. Dann könnte es jemandem
  gehören, der noch tippt, und der Editor bietet es nur an: „Nicht
  gesicherte Änderungen von 14:32“, Übernehmen oder Verwerfen. Genau ein
  Tab bekommt es. Das Angebot gilt für den Stand, den es zeigt: Schreibt
  der andere Tab inzwischen weiter, geschieht nichts, und das neue steht
  da. Wird einem offenen Tab sein Datensatz genommen, legt er ihn neu ab.
- **Gelöscht:** Einen leeren Entwurf räumt jeder Tab beim Verlassen weg.
  Hat ein anderer inzwischen etwas hineingeschrieben, entsteht der Entwurf
  von selbst wieder. Hat jemand das Rezept absichtlich gelöscht, fragt der
  Editor, und in der Übersicht, wer seine Seite schon geschlossen hat:
  „Deine Änderungen als neues Rezept behalten?“ Es bekommt dieselbe Id und
  eine Version, die kein Editor von früher kennt
  (`rezept_wieder_anlegen()`).
- **Ein abgelehntes Foto** betrifft nur sich selbst. Ein Satz nennt es
  („Das Titelbild ließ sich nicht hochladen“), alles andere geht hoch, und
  es bleibt im Gerät, bis jemand es noch einmal versucht oder wegnimmt.
  Auch nach einem Streit: Die Fassung kann es nicht nennen, also bleibt es
  an seinem Schritt, oder an einem eigenen, wenn dort ein anderes steht.
- **Sitzung abgelaufen:** Der Editor sagt es, behält alles und führt zur
  Anmeldung und zurück. Ist inzwischen jemand anderes angemeldet, nimmt der
  Server nichts an.
- **Abmelden** löscht alles von dieser Person aus dem Gerät und hinterlässt
  eine Marke in derselben Datenbank. Jeder Schreibvorgang liest sie in
  seiner Transaktion, auch einer, der gerade noch lief. Liegt noch
  Ungesichertes da, versucht Styr es vorher hochzubringen und fragt sonst.
  Offene Editoren in anderen Tabs hören sofort auf und gehen zur Anmeldung.
- **Fotos** hängen mit der Auswahl an ihrem Schritt und stehen sofort da,
  auch wenn man gleich weitergeht. Verkleinern und Hochladen folgen, und
  „Fertig“ wartet auf beides. Das Titelbild ist ebenso ein Foto, ein Feld
  im Dokument (`bildId`). Bis eins oben ist, bleibt
  beim Server das bisherige. Dasselbe Foto zweimal zu schicken schadet
  nicht. Haben beide Schritte beim Verbinden eins, fragt der Editor, welches
  bleibt.

- **Über http** im Heimnetz fehlen dem Browser `crypto.randomUUID`, Web
  Locks, Zwischenablage, Service Worker und Kamera-Zugriff. Der Editor
  kommt ohne aus. Kennungen macht im Browser nur `neue_id()` in
  `lib/uuid.ts`, ein Test sucht nach allem anderen.

`tests/rezept_editor_zwei.test.ts` spielt zufällige Folgen mit dem echten
Editor in einem nachgebauten Browser (`tests/browser_pappe.ts`): zwei Tabs
mit gemeinsamer Ablage, ein zweites Gerät, Abstürze, verlorene Antworten,
volle und blockierte Ablage, gelöschte Rezepte, Personenwechsel, mit und ohne Web Locks. Im Kopf der Datei
steht, was am Ende gelten muss. `LAUF=123` spielt eine Folge nach,
`AB=1000 LAEUFE=1000` sucht weiter.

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
