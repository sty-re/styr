# Prüfliste am Gerät: „so nativ wie möglich“ (2026-12-05)

Zum Durchgehen an einem iPhone und iPad, in der App vom
Home-Bildschirm (nicht in Safari, dort verhalten sich Leisten, Startbild
und Kürzel anders). Alles hier ist am Mac im Browser geprüft. Was nur das
Gerät zeigt, steht unten. Was auffällt, kommt unter „Notizen“.

**Vorweg:** Styr einmal ganz schließen (App-Umschalter, nach oben
wischen) und neu öffnen, damit der neue Service Worker übernimmt.

## 1. Abhaken (Liste)

- [ ] Eine Sache abhaken: Der Haken steht **sofort**, mit einem kurzen
      Tick (Haptik). Die Zeile bleibt gut eine Sekunde stehen und gleitet
      dann in „Im Wagen“.
- [ ] In dieser Sekunde nochmal tippen: Der Haken ist weg, nichts
      wurde gesendet.
- [ ] Spürst du den Tick? (iOS 18+, nur am iPhone. Bei „Systemhaptik“
      aus kommt keiner.)

## 2. Titelleiste und Übergänge

- [ ] Auf der Liste nach unten scrollen: Der große Titel verschwindet
      unter einer schmalen Leiste mit kleinem Titel, Inhalt läuft
      unscharf darunter durch, nicht ungeschützt unter Uhrzeit und Akku.
- [ ] Ein Rezept öffnen: Die Seite schiebt sich von rechts herein.
      „‹ Rezepte“ schiebt zurück.
- [ ] Zurück per **Wischen vom linken Rand**: Es darf nur **einmal**
      schieben (Safaris eigene Animation), nicht doppelt.
- [ ] Tab wechseln: keine Bewegung.
- [ ] **Oberer Rand** (2026-12-15): Der große Titel und „‹ Rezepte“
      stehen direkt unter der Uhr, ohne zusätzliche Lücke darüber
      (vorher 16 pt tiefer). Am iPad und quer bleibt etwas Luft.

## 3. Startbild

- [ ] Styr ganz schließen, im **Dunkelmodus** öffnen: kein weißes
      Aufblitzen, dunkler Grund mit leerer Kapsel unten (seit
      2026-12-10; iPad hochkant leere Leiste oben, quer die
      Seitenleiste links).
- [ ] Dasselbe im Hellmodus.
- [ ] iPad hochkant und quer.
  (Falls weiterhin weiß: iOS merkt sich Startbilder beim Hinzufügen.
  Dann Styr vom Home-Bildschirm entfernen und neu hinzufügen.)

## 4. Blatt und Kontextmenü

- [ ] Vorrat: Tipp auf einen Namen öffnet sein Blatt (Mindestmenge,
      Haltbar bis, Ort). Unter den Zeilen steht kein „Ändern“ mehr.
- [ ] **Langes Drücken** auf eine Zeile in Vorrat, Essen und
      Rezepte: Das Menü von Styr erscheint, **nicht** Safaris
      Linkvorschau oder die Textauswahl.
- [ ] Essen: „Einen Tag später“ schiebt das Essen.
- [ ] Rezepte: „Morgen kochen“ trägt es ein, der Hinweis sagt es.
- [ ] **Kontrast erhöhen** (Einstellungen › Bedienungshilfen ›
      Anzeige & Textgröße) einschalten: Tab-Leiste, schmale
      Titelleiste und Kontextmenü sind deckend, nichts scheint
      durch. Danach wieder ausschalten (seit 2026-12-10).

## 5. Rezepte

- [ ] Liste mit kleinen Bildern, alle Zeilen gleich hoch.
- [ ] Ab 6 Rezepten das Suchfeld, ab 12 Abschnitte A–Z.
- [ ] Eine alte Rezept-Adresse (gelöschtes Rezept) zeigt „Das gibt es
      nicht mehr“ mit Tab-Leiste, nicht die weiße Standardseite.

## 6. iPad

- [ ] Seitenleiste: oben „Styr“, rechts graue Zahlen bei Liste und Vorrat
      (Aufgaben gibt es seit 2026-12-06 nicht mehr). Stimmen sie?
- [ ] **Quer:** Ein Rezept öffnen, links steht die Rezeptliste, ein Tipp
      wechselt das Rezept ohne Schieben.
- [ ] **Hochkant:** keine Rezeptspalte, alles wie bisher.
- [ ] Mit Tastatur: **⌘1–⌘5** wechseln den Bereich, **⌘N** setzt den
      Cursor ins Eingabefeld, **⌘F** auf Rezepte in die Suche.
      *Offen:* Ob Safari diese Kürzel an die Home-Bildschirm-App
      durchreicht, lässt sich nur am Gerät prüfen. Wenn nicht, bitte
      notieren.

## 7. Ohne Netz (der wichtigste Test)

- [ ] Liste öffnen, Styr in den Hintergrund schicken (Home), kurz warten.
- [ ] **Flugmodus an**, Styr öffnen: Die Liste erscheint mit dem Schild
      „Ohne Verbindung · Stand HH:MM“. Stimmt die Uhrzeit ungefähr?
- [ ] Ohne Netz zwei Sachen abhaken: Sie bleiben abgehakt, das Schild
      sagt „2 Haken warten“, unten „Ohne Verbindung – wird nachgeholt.“
- [ ] Ohne Netz etwas Neues eintragen: „Keine Verbindung – … ist
      unverändert.“ (so gewollt, nichts wird gemerkt)
- [ ] Ohne Netz auf „Vorrat“ tippen: bleibt auf der Liste mit Hinweis.
- [ ] **Flugmodus aus**: Innerhalb von etwa 20 Sekunden „2 Haken
      nachgeholt.“, das Schild verschwindet. Am Mac in Styr nachsehen,
      dass die beiden abgehakt sind.
- [ ] Ganz ohne gemerkte Liste (direkt nach dem ersten Öffnen des neuen
      Stands mit Flugmodus): Safaris Fehlerseite ist dann noch möglich,
      das ist bekannt.

## 8. Rückweg, falls etwas klemmt

Jeder Schritt ist ein eigener Commit (`git log --oneline` in
`sty-re/styr`, 2026-12-05). Rückgängig: Commit zurücknehmen und
einspielen. Der Offline-Weg allein: `src/service-worker.ts` auf die
Fassung vor `dfa70f5` zurück, dann löscht der neue Worker beim
Übernehmen aber **nicht** den alten Speicher. Dafür einmalig in Safari
› Einstellungen › Erweitert › Website-Daten die Adresse von Styr
entfernen.

## 9. Formen von iOS 26 (2026-12-10)

Gestaltung: [oberflaeche-glas.md](oberflaeche-glas.md).

- [ ] **iPhone:** Die Tab-Kapsel schwebt über dem Home-Indikator, nicht
      darauf; die Linse gleitet beim Tab-Wechsel hinüber.
- [ ] **Kapsel schrumpft** (2026-12-14): Beim Runterscrollen wird sie
      kleiner, beim Hochscrollen wieder groß. Läuft das flüssig, ohne dass
      das Glas flackert? Am Ende der Liste loslassen: Sie bleibt klein,
      wenn die Seite zurückfedert. Klein einen Tab tippen trifft.
- [ ] Liste nach unten scrollen: Oben ein fast deckender Rand, der
      unten weich ausläuft (keine Linie). Sieht das in Safari sauber
      aus, ohne Streifen oder Flackern?
- [ ] Rezept öffnen: „‹ Rezepte“ und „Bearbeiten“ sind Text in der
      Akzentfarbe, „Fertig“ eine gefüllte Kapsel. Planen: Das kleine Blatt schwebt mit Abstand
      zum Rand.
- [ ] Butter lange drücken: Das Kontextmenü ist Glas.
- [ ] **Kontrast erhöhen** an: Kapsel, Knöpfe, Blatt und Menü deckend
      mit Linie, die Linse mit Rand im Akzent.
- [ ] **iPad quer** (seit 2026-12-13 ohne Glas): links eine feste Spalte
      mit Haarlinie. Der Knopf neben „Styr“ klappt sie zur schmalen
      Leiste ein. App schließen und neu öffnen: Der Zustand bleibt.
- [ ] Mit Tastatur: **ctrl ⌘ S** klappt die Seitenleiste ein und aus.
      Kommt das Kürzel in der Home-Bildschirm-App an?
- [ ] **iPad hochkant:** links die schmale Leiste mit Symbol, Name und
      Zahl; „‹ Rezepte“ und „Bearbeiten“ als Text. Startbild und erste
      Seite zeigen dieselbe Leiste, nichts springt.
- [ ] Rezepte quer: Liste und Rezept auf einem Grund, die gewählte
      Zeile grau.
- [ ] **Einstellungen** (Avatar): am iPhone endet das Blatt über der
      Kapsel und läuft unten weich aus; am iPad steht das Profil
      unten in der Seitenleiste, ein Tipp öffnet die
      Einstellungen rechts im Inhaltsbereich, nichts schwebt.
- [ ] **Kochmodus:** „Fertig“ und „Zutaten“ am iPhone als Text,
      am iPad flach und grau.

## 10. Dynamic Type (2026-12-15)

Seit #UX-4 folgt Styr auf iPhone und iPad der Textgröße aus den
Einstellungen. Bis dahin stand es fest auf 17 pt.

- [ ] **Einstellungen › Anzeige & Helligkeit › Textgröße** zwei Stufen
      größer, Styr neu öffnen: Die Schrift ist größer, Titel und
      Unterzeilen wachsen mit, die Tab-Kapsel passt noch.
- [ ] Liste, Vorrat und eine Rezeptseite: Nichts ist abgeschnitten oder
      ragt seitlich heraus. Danach die Textgröße zurückstellen.
- [ ] Bei der Standardgröße sieht Styr aus wie vorher (17 pt).
- [ ] Am Mac bleibt Styr bei 17 px, nicht kleiner.

## 11. Rezepteditor (2026-12-23)

- [ ] **+** bei Rezepte: Der Editor füllt den Bildschirm, ohne Tab-Kapsel.
- [ ] In „Was passiert als Nächstes?“ tippen: Der Satz und die Knöpfe
      unten bleiben über der Tastatur, auch bei drei Zeilen Text.
- [ ] „800 g Tomaten dazugeben, 45 Minuten köcheln“, dann Enter: Zutat und
      Zeit sind Zeilen, der nächste Schritt hat den Cursor, die Tastatur
      bleibt offen.
- [ ] **Foto aufnehmen** öffnet gleich die Kamera. Das Bild steht sofort
      da, hochkant wie quer richtig herum. „Einfügen“ nimmt ein kopiertes
      Foto.
- [ ] Im Streifen **lang drücken und ziehen**: Der Schritt hebt sich mit
      einem Tick und lässt sich verschieben. Nur wischen rollt.
- [ ] Zutat: Die Vorschläge stehen ganz über der Tastatur. Minus und Plus
      schnell hintereinander tippen zoomt nicht.
- [ ] **Flugmodus an**, einen Satz ändern, ein Foto machen, Styr ganz
      schließen. Flugmodus aus, Styr öffnen: „… ist jetzt gesichert.“
- [ ] Auf zwei Geräten dasselbe Rezept offen, verschiedene Schritte ändern:
      Beides erscheint auf beiden.
- [ ] VoiceOver: Der Streifen liest „Schritt 3: …“, nach dem Umsortieren
      sagt es die neue Stelle.
- [ ] Größte Textgröße: Nichts liegt übereinander, die Seite rollt.
- [ ] **Rezept abfotografieren** (nur eingerichtet, [ki.md](ki.md)): drei
      Seiten nacheinander aufnehmen, alle stehen richtig herum im Blatt.
      Während des Lesens den Namen tippen, er bleibt.
- [ ] **Mikrofon** antippen und „Fertig“; gedrückt halten und loslassen:
      Beides schreibt den Satz auf, der Pegel schlägt aus, und nach dem
      Aufhören ist der orange Punkt von iOS weg.
- [ ] **Kochmodus** mit der Lasagne: „Essen um“ öffnet das Zeitrad. Unter
      dem Schritt steht, was läuft und was kommt, der Ring ist ganz zu
      sehen.

## 12. Beim Kochen aufnehmen (2026-12-23)

- [ ] Rezepte › Zeichen mit dem Punkt im Kreis: Die Seite füllt den
      Bildschirm, keine Tab-Kapsel, nichts unter der Dynamic Island.
- [ ] Der große Knopf öffnet gleich die Kamera, das Foto steht danach
      neben dem Text, richtig herum.
- [ ] „+“: Das Blatt bleibt über der Tastatur, Vorschläge kommen beim
      Tippen.
- [ ] Zehn Minuten liegen lassen: Das Display bleibt an, die Uhr stimmt.
- [ ] Flugmodus, zwei Zutaten und ein Foto, App schließen, Flugmodus aus,
      Styr öffnen: Alles ist da, die Zeiten stimmen.
- [ ] Zweites Gerät: Es erscheint ohne Ziehen dasselbe.
- [ ] „+“ gedrückt halten, „zwei Esslöffel Olivenöl“ sagen, loslassen
      (nur eingerichtet, [ki.md](ki.md)): Kein Menü von iOS, keine Lupe, das
      Blatt bleibt zu, die Zutat steht da. Dasselbe über das Mikrofon im
      Blatt mit „Fertig“.
- [ ] Beim Sprechen das iPhone sperren, dann entsperren: Der orange Punkt ist
      weg, nichts wurde abgeschickt, und Styr sagt, dass die Aufnahme endete.
- [ ] Beim allerersten Halten fragt iOS nach dem Mikrofon: Danach nimmt nichts
      auf, bis man noch einmal hält.

## Mitteilung antippen (2026-12-27)

- [ ] Styr auf „Rezepte“ stehen lassen und in eine andere App wechseln.
      Kommt morgens „Heute: …“, antippen: Es öffnet sich „Heute“.
- [ ] Dasselbe mit „Zeit ist um: …“: Es öffnet sich der Kochmodus an
      derselben Stelle.
- [ ] Steht Styr stattdessen noch auf „Rezepte“, kommt unten „Zuletzt
      gemeldet: …“. „Ansehen“ führt hin.
- [ ] Im Kochmodus das iPhone sperren, bis der Timer um ist, die Mitteilung
      wegwischen und entsperren: Oben steht „Zeit ist um“, unten nichts.

## Netz weg (2026-12-27)

- [ ] Flugmodus an, etwas abhaken, App beenden, Flugmodus aus, App öffnen:
      „Ein Haken nachgeholt.“
- [ ] Flugmodus an, auf „Vorrat“ tippen: Der Vorrat von vorhin steht da, unten
      „Keine Verbindung – Stand …“.
- [ ] Während des Wischens an einer Zeile die Mitteilungszentrale
      herunterziehen: Die Zeile geht wieder zu, nichts ist gelöscht.

## Neue Maße (2026-12-28)

- [ ] Umschalter „Alle, EDEKA, ALDI“: Die helle Fläche gleitet, ohne zu ruckeln.
- [ ] Schalter in den Einstellungen: Der Griff folgt dem Finger, auch beim Ziehen.
- [ ] Kleines Blatt: Die Ecken passen zur Ecke des iPhones.
- [ ] Zeile im Vorrat gedrückt halten: Sie wird ganz grau, und die Linien darüber
      und darunter sind weg.
- [ ] Größte Schrift (Einstellungen › Bedienungshilfen): Heute, Liste und Vorrat
      bleiben lesbar, die Kapsel unten bleibt klein.

## Notizen

-
