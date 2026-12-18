# Vorschläge zur Oberfläche (2026-12-13)

Ergebnis eines Durchgangs durch die Hauptseiten auf iPad, Mac und iPhone,
nach dem Umbau von Seitenleiste, Profil und Akzent am selben Tag.
**Alle gebaut:** 1 und 5
([oberflaeche-essen.md](oberflaeche-essen.md)), 2
([oberflaeche-vorrat.md](oberflaeche-vorrat.md)), 3
([oberflaeche-heute.md](oberflaeche-heute.md)) und 4
([oberflaeche-rezepte.md](oberflaeche-rezepte.md)). Zu 4 gab es zwei
Entwürfe, gebaut ist A.

Leitgedanke: Am Aussehen wenig ändern, dafür das Wichtige nach vorn
(`layout.md`: „Order content by relative importance“).

Empfohlene Reihenfolge: 1 zusammen mit 5, dann 2, 3, 4.

## 1 · Essen beginnt bei heute

- **Befund:** Der Plan zeigt Montag bis Sonntag. Am Sonntag stehen
  sechs vergangene Tage mit „+ Essen planen“ über heute, die kommende
  Woche liegt hinter dem Pfeil.
- **Fehler dabei:** „Was fehlt“ und der Knopf auf die Liste rechnen die
  ganze Woche, also auch vergangene Tage (`essen/+page.server.ts`,
  `load` und Aktion `auf_die_liste`, beide über `bedarf_fuer`).
- **Vorschlag:** Ohne Angabe in der Adresse steht heute oben, danach die
  nächsten sechs Tage; die Zeile darüber sagt „Heute bis Sa, 19.12.“.
  Zurück zu früheren Tagen über den Pfeil.
- **„Noch besorgen“** statt „Was fehlt“: nur, was nicht reicht. Der
  Knopf „3 Sachen auf die Liste“ steht neben der Überschrift. Was da
  ist, wird eine Zeile „6 Sachen sind schon da“ zum Aufklappen.
- **Zu beachten:**
  - Bedarf nur ab heute rechnen, in `load` **und** in der Aktion.
  - „andere Einheit“ (`unklar`) und „zu wenig“ (`knapp`) bleiben
    sichtbar und behalten ihr Wort, sie gehören nicht zu „schon da“.
  - Das Kalender-Abo verlinkt `/essen?woche=<Datum>`
    (`lib/server/kalender_abo.ts`), auch für vergangene Tage. Der
    verlinkte Tag muss weiter zu sehen sein.
  - Vergangene Einträge bleiben erhalten, der Plan ist das Gedächtnis
    (`architektur.md`).

## 2 · Vorrat: Nachschub gesammelt oben

- **Befund:** „3 Sachen brauchen Aufmerksamkeit“ steht im Kopf, die
  Sachen selbst sind über alle Orte verteilt. „Auf die Liste“ macht
  einzelne Zeilen höher als andere.
- **Vorschlag:** Abschnitt „Braucht Nachschub“ unter der Suche, je Zeile
  Name, Grund („alle“, „geht zur Neige“, „noch 6 Tage“), Menge und ein
  „+“; daneben ein Knopf für alle auf einmal. Was schon auf der Liste
  steht, sagt das statt des „+“. In den Orten entfällt die Textzeile
  „Auf die Liste“; Wischen und Kontextmenü bleiben.
- **Zu beachten:** Gleiche Regel wie `achtung_in` in
  `vorrat/+page.svelte`, damit Kopfzeile und Abschnitt dieselbe Zahl
  zeigen. Beim Suchen ausblenden, bei null weglassen.

## 3 · Heute sagt, was, nicht nur wie viel

- **Vorschlag:** Unter den Zahlen die Namen („Kartoffeln, Spaghetti,
  Milch“, bei vielen „und 6 mehr“), in der Essen-Kachel das Foto des
  Rezepts, falls es eins gibt.
- **Zu beachten:** Kacheln führen weiter nur in ihren Bereich, sie
  handeln nicht selbst (`oberflaeche.md`).

## 4 · Rezepte aufräumen

- „Das geht mit dem Vorrat“ zeigt auch Rezepte, denen bis zu zwei
  Zutaten fehlen. Trennen in „Alles da“ und „Fast alles da“
  (`kochbar.machbar` und `kochbar.fast` gibt es schon).
- Am iPad quer und am Mac steht „Rezepte 4“ doppelt, in der Spalte und
  im Seitenkopf.
- Rezepte ohne Foto zeigen große graue Flächen; kleiner machen.
- **Zu beachten:** „fehlt: …“ in der Akzentfarbe und das Einklappen
  gelten seit dem 2026-12-06 und bleiben. Vor dem Bauen Bilder
  zeigen.

## 5 · Codes

- „Hauscodes drucken“ auf `/vorrat/codes` ist nur 15 px hoch;
  `accessibility.md` nennt 28 pt als Minimum, 44 pt als Standard.
- Dem Suchfeld dort fehlt die Lupe, die der Vorrat hat.
