# Offene Punkte – Styr

Was gebaut, aber am Gerät noch nicht geprüft ist, was noch zu bauen ist
und was zu entscheiden bleibt. Erledigtes fliegt raus, die Geschichte
steht im [Änderungsverlauf](aenderungsverlauf.md). Fehler und
Wünsche gehören in die GitHub-Issues.

## Am Gerät noch nicht geprüft

Am Mac im Browser und mit Playwright durchgespielt, am iPhone und iPad
offen. Die Schritte zum Abhaken stehen in
[pruefliste-iphone.md](pruefliste-iphone.md).

- **Rezepteditor:** Bleiben Satz und Knöpfe über der Tastatur, geht das
  Ziehen im Streifen nach langem Druck, öffnet „Foto aufnehmen“ gleich die
  Kamera, und stimmt das Wiegen mit einer echten Waage?
- **Rezepte lesen lassen:** Mit einem echten Modell ist noch nichts
  geprüft: `node werkzeuge/ki-pruefen.mjs` ([ki.md](ki.md)), danach echte
  Buchseiten und Handschrift vom Telefon. Stimmen die Kosten auf der
  Webseite, und liest ein Modell auf eigener Hardware brauchbar? Am iPhone:
  Kamera für mehrere Seiten, Mikrofon mit Halten und Antippen, Pegel.
- **Ohne Netz:** Der Flugmodus-Test der Liste, und ob der Start bei
  zähem Netz nach vier Sekunden zur gemerkten Liste springt
  (`start_laden` im Service Worker).
- **Essen, Vorrat, Rezepte und Heute ab 2026-12-13:** Steht heute oben,
  auch wenn Styr über Nacht offen war? Passen Überschriften und Knöpfe
  mit großer Textgröße in eine Zeile? Bleibt „Fast alles da“ nach dem
  Neustart eingeklappt?
- **Vorrat: Suche und „Ohne Code“:** Kommt beim Blatt die Tastatur,
  ohne dass das Blatt unter ihr verschwindet?
- **Mitkochen auf zwei Geräten:** Klingelt der Timer auf beiden? Kommt
  die Mitteilung bei Timerende auf dem gesperrten iPhone pünktlich?
- **Abbuchen nach dem Kochen:** Liegt „Vorrat anpassen“ gut erreichbar,
  und reichen 9 s? Nach ein paar Wochen nachsehen, wie oft abgebucht
  wird (`vorrat_buchung.quelle = 'kochen'`).
- **Live-Abgleich:** Erscheint ein Eintrag von einem anderen Gerät ohne
  Ziehen, auch nach einer Weile im Hintergrund?
- **Kochmodus:** Bleibt das Display an (Wake Lock in der App vom
  Home-Bildschirm erst seit iOS 18.4 zuverlässig)?
- **Aufnehmen beim Kochen:** Öffnet der große Knopf gleich die Kamera?
  Bleibt das Display an? Flugmodus mitten im Kochen, zwei Zutaten und ein
  Foto, App schließen, Netz an: Ist alles da?
- **Langes Drücken und Ziehen zum Aktualisieren:** Passen 500 ms, und
  kollidiert das Ziehen mit dem Gummiband von Safari?
- **Einstellungsblatt:** Fühlt sich das Hochschieben richtig an, und
  führt die Zurück-Geste im Untermenü eine Ebene zurück?
- **Akzentfarben hell:** besonders Graphit (wirkt womöglich wie
  ausgegraut) und Bernstein neben „knapp“ im Vorrat.
- **Abmelden mit eingeschalteten Mitteilungen:** Danach muss
  Einstellungen › Mitteilungen „Einschalten“ zeigen.
- **Scanstation und Hauscodes:** Scanner mit dem Prüfbogen
  (`/vorrat/station/karte`) einstellen, die Schwellen in `lib/scan.ts`
  (70 ms je Zeichen, Doppelsperre 700 ms / 2 s) mit einem echten
  Scanner messen, Hauscodes vom gedruckten Bogen mit der Kamera lesen
  ([scanstation.md](scanstation.md), [station-pi.md](station-pi.md)).

## Im Alltag beobachten

- **„Bald wieder dran“:** Vorschläge kommen erst, wenn dieselbe Sache
  an drei Tagen abgehakt wurde. Passen sie? Die Stellschrauben stehen
  oben in `lib/server/rhythmus.ts`.
- **„Lange nicht gegessen“:** Ein Planeintrag zählt als gekocht. Wer
  Geplantes nicht kocht und stehen lässt, verfälscht „zuletzt“. Ob vier
  Vorschläge und 14 Tage passen: `LANGE_NICHT_AB` in
  `app/src/lib/gedaechtnis.ts`.
- **Einräumen:** Ob „nur was der Vorrat führt, nur gleiche Einheit“
  passt, zeigt der erste große Einkauf. Wird vieles wegen der Einheit
  nicht gebucht, ist das das Signal für „Einheiten umrechnen“.
- **Rezeptimport:** Durchgespielt mit Chefkoch. Scheitert eine Seite,
  steht `[rezeptimport] <host>` im Log. Englische Einheiten (cup, tbsp,
  oz) versteht `eingabe.ts` nicht, sie landen im Namen.
- **Mitteilungen einschalten:** Styr fragt nicht ungefragt nach. Findet
  man den Schalter unter Einstellungen nicht, gehört ein Hinweis an eine
  Stelle, die man ohnehin sieht, etwa einmalig unter Heute.

## Noch zu bauen

- **Küchenwaage: Gerät fehlt.** Die Serverseite ist mit
  `werkzeuge/waage-spielen.mjs` und dem Kern der Firmware durchgespielt,
  nicht mit einer echten Waage. Am iPhone noch prüfen: Kommt das Gewicht
  im Kochmodus und im Vorratsblatt ohne spürbare Verzögerung? Lässt sich
  die `.bin` aus der Dateien-App wählen?

- **Labeldrucker für Eingefrorenes und Selbstgemachtes.** Chargen
  (styr-intern #80, #81), ihre Anzeige (styr-intern #84), das Gewicht aus dem Code (styr-intern #83) und die
  Meldungen zu bald Ablaufendem (styr-intern #86) sind seit 2026-12-18 gebaut. Für
  Eingefrorenes und Selbstgemachtes bekäme jedes Stück ein eigenes
  Etikett aus einem Labeldrucker, den der Server ohne Treiber im LAN
  ansteuert. Dafür bräuchte jede Charge einen eigenen Code, etwa als
  Seriennummer; dann bucht die Entnahme genau diese.
- **Einheiten umrechnen.** „1 Packung Mehl“ im Vorrat gegen „500 g“ im
  Rezept ergibt heute *andere Einheit*. Eine Umrechnung bräuchte
  Angaben je Lebensmittel. Erst, wenn es im Alltag stört.
- **Aufnehmen an der Waage.** Der Server ist fertig und mit
  `waage-spielen.mjs` durchgespielt, das Protokoll steht in
  `docs/schnittstelle.md` im Repo `styr-waage`. Es fehlt die Firmware.
- **Aufnehmen mit Sprache.** Das Mikrofon neben der Kamera kommt mit der
  KI ([aufnehmen.md](aufnehmen.md)).
- **Alte Spalten entfernen:** `rezept.anleitung`, dazu `nr` und
  `schritt_text` an `rezept_schritt_bild`, sobald keine Instanz mehr
  umziehen muss. Fotos, zu denen der Umzug keinen Schritt fand, stehen
  im Log und haben noch eine `nr`.
- **Mehrzahl mit Umlaut.** „Apfel“ und „Äpfel“ sind weiter zwei
  Lebensmittel; `lib/mehrzahl.ts` kennt nur Endungen.
- **Eintragen aus Home Assistant.** HA kann die Schnittstelle schon
  lesen. Ob Assist mit eigenem Schlüssel direkt in Styr einträgt, ist
  offen.

- **Essensplan mit krummen Portionen.** „Nach einer Zutat gerechnet“
  rundet beim Planen auf ganze Portionen, weil die Schnittstelle ganze
  Zahlen zusagt.

## Entschieden, neu zu bewerten

- **Native iOS-App:** zunächst nein, siehe [ios-app.md](ios-app.md).
- **Mitteilungen ohne Inhalt, Sicherungen verschlüsseln** (styr-intern #56):
  beides vorerst nein, siehe [architektur.md](architektur.md) ›
  Kryptografie und Quantencomputer.

## Ideen

- „Was kann ich kochen?“ weiter ausbauen: Aus Vorrat und Rezepten
  ableitbar, das ist der eigentliche Gewinn der gemeinsamen Tabelle
  `lebensmittel`.
