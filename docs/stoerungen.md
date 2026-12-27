# Wenn das Netz oder Styr kurz weg ist

Stand 2026-12-27. Im Laden reißt die Verbindung ab, beim Einspielen startet
Styr neu, iOS friert die App im Hintergrund ein. Hier steht, was dann
geschieht und welcher Baustein dafür da ist. Die Entscheidung, nur die
Einkaufsliste im Gerät zu merken, steht in
[oberflaeche.md](oberflaeche.md) › Offline-Mittelweg.

## Grundsätze

- **Die Seite bleibt stehen.** Scheitert ein Nachladen, lädt SvelteKit sonst
  die ganze Seite neu, und beim Neustart steht dann „502“ da. In der App vom
  Home-Bildschirm gibt es keinen Neu-laden-Knopf.
- **Was nicht von Styr kommt, ist kein Fehler, sondern eine fehlende
  Verbindung.** Beim Neustart antwortet der Proxy davor mit 502, manche mit
  404, das WLAN im Hotel mit einer Anmeldeseite. Styr selbst trägt an jedem
  Fehler das Kennzeichen `x-styr` (`hooks.server.ts`).
- **Was getippt ist, bleibt**, bis Styr es bestätigt hat.
- **Neues zählt einmal, auch wenn nur die Antwort verloren ging.** Es trägt
  einen Schlüssel. Wer dasselbe in den nächsten zwei Minuten noch einmal
  abschickt, schickt denselben mit. Der Schlüssel ist die Id der neuen Zeile
  (Liste, Essensplan), im Vorrat steht er an der Buchung. Gibt es sie schon,
  trägt der Server nichts ein, auch wenn sie inzwischen im Wagen liegt. Hat
  sie jemand gelöscht, gilt der zweite Versuch als neu und bekommt einen
  Schlüssel, der sich aus dem ersten ergibt (`naechster_schluessel()` in
  `lib/server/schon_da.ts`). So zählt auch der dritte nicht doppelt.
- **Wer inzwischen woanders ist, bleibt dort.** Kommt die Antwort erst dann,
  holt SvelteKit einen sonst auf die alte Seite zurück.
- **Es heilt von selbst.** Niemand muss etwas tun, sobald Styr wieder da ist.
- **Lädt eine Seite von selbst neu, werden die Abstände länger**, bis zu
  30 Sekunden (`lib/neu_oeffnen.ts`). Sonst dreht sie sich im Kreis, wenn das
  Laden nicht hilft. Ist die Anmeldung abgelaufen, geht es gleich zur Anmeldung
  und danach zurück zu der Seite, auf der man war. Getipptes steht dann wieder
  im Feld.

## Bausteine

| Datei | Aufgabe |
|---|---|
| `lib/netz.ts` | Alles, was etwas ändert: `aktion_rufen()` ohne Formular, `netz_sicher()` für `use:enhance`. Unterscheidet Styr, Proxy, WLAN im Hotel und eine abgelaufene Anmeldung. Bricht nach 15 s ab. Neues, zweimal abgeschickt, zählt einmal (`NEU`). `ergebnis_setzen()` ruft `update()` nur, wenn das Ergebnis etwas zu sagen hat: Es nimmt dem Knopf den Fokus |
| `lib/nachlesen.ts` | Daten frisch holen. Kommt nichts, versucht es Styr im Hintergrund weiter |
| `lib/still.ts`, `lib/behutsam.ts` | geben SvelteKit nur Antworten, an denen es nicht scheitert |
| `lib/seitenwechsel.ts` | Tippt jemand ohne Verbindung auf einen anderen Bereich, steht da, was dort zuletzt stand, mit Uhrzeit. Sonst bleibt Styr, wo es ist |
| `lib/leitung.ts`, `lib/live.ts` | eine Leitung zu `/live` für die ganze App |
| `lib/warteschlange.svelte.ts` | Postausgang für Haken |
| `lib/neue_fassung.ts` | Nach dem Einspielen lädt der nächste Wechsel die neue Fassung |
| `lib/stelle.ts` | Der zweite Tipp eines Doppeltipps trifft nicht, was darunter zum Vorschein kommt |
| `src/service-worker.ts` | Öffnen ohne Verbindung |

Keine Seite ruft `refreshAll()`, `invalidateAll()` oder `update()` ohne
`refreshAll: false` selbst auf. `tests/still.test.ts` prüft das.

## Die Leitung

Der Browser gibt eine `EventSource` nach einem Fehler für immer auf. Vorher war
eine offene Liste nach jedem Einspielen taub. Jetzt fragt `lib/leitung.ts` alle
drei Sekunden nach und verbindet neu. Der Server schickt:

- `stand` beim Verbinden: wann sich welcher Bereich zuletzt geändert hat, und
  seit wann er läuft. Die Seite vergleicht das mit `page.data.stand` und lädt
  nur, wenn sie etwas verpasst hat.
- `puls` alle 25 s. Bleibt er 60 s aus, ist die Leitung tot, auch wenn es
  niemand gemeldet hat. Am Puls merkt die Seite auch, dass ein neuer Tag
  begonnen hat.

Im Hintergrund ruht sie nach drei Sekunden ganz.

## Haken

Ein Haken steht erst im Gerät, dann geht er hinaus, und erst die Bestätigung
nimmt ihn wieder heraus. Er bleibt liegen, wenn die Verbindung fehlt, Styr neu
startet oder die Anmeldung abgelaufen ist, und er gehört der Person, die ihn
gesetzt hat: Meldet sich am selben Gerät jemand anderes an, steht die Sache dort
noch offen. An seinem Schlüssel erkennt ihn der Server beim zweiten Mal
(`lib/server/schon_da.ts`). Ist Styr in zwei Tabs offen, ändern beide, was im
Gerät liegt, statt es zu überschreiben. Wartende Scans der Station folgen
derselben Regel.

## Kochen

„Fertig“ ohne Verbindung wird bis zu 30 Minuten lang nachgeholt
(`lib/mitkochen.ts`). Kocht inzwischen jemand weiter, gilt es nur noch für das
eigene Gerät: Das Kochen der anderen endet davon nicht. Die Timer laufen auf
dem Server, und was in einem Neustart um war, klingelt danach.

## Öffnen ohne Verbindung

| Was | Kein Netz oder nach 4 s nichts | Styr startet neu (502) |
|---|---|---|
| Einkaufsliste | gemerkte Liste | gemerkte Liste |
| Start | gemerkte Liste | gemerkte Liste |
| alles andere | gemerkte Liste (nach 12 s) | „Keine Verbindung“, versucht es von selbst wieder |

Ist nichts gemerkt, kommt überall „Keine Verbindung“. Die Hülle der Fassung
davor bleibt nach dem Einspielen noch liegen: Eine offene Seite holt vielleicht
noch etwas nach.

## Zurückspielen

Läuft wieder die Fassung davor, arbeitet eine offene neue Seite noch eine Weile
mit ihr weiter. Deshalb:

- Ein Blatt schickt alle Felder und nennt extra, welche jemand geändert hat
  (`geaendert`). Eine ältere Fassung leert, was fehlt.
- Rezepte, die sie ändert, liest sie auf ihre Art. Danach wieder nach vorn:
  `update rezept set lesart = 1 where geaendert_am > '<Zurückspielen>'`.
- Die ältere `/live` nennt keinen `stand`. Dann genügt der Seite, dass die
  Leitung offen ist, sonst stünde dort „Ohne Verbindung“.

## Zwei zugleich

- Wer etwas auf die Liste oder in den Vorrat setzt, hält dabei das Lebensmittel
  fest (`lib/server/sperre.ts`). Reihenfolge überall: `bon_sperren()`,
  Lebensmittel nach Id, Vorratszeilen. Legt es im selben Moment jemand mit
  einem anderen zusammen, sucht `mit_lebensmittel()` den Namen noch einmal.
- Ein Blatt schickt nur, was jemand geändert hat. Bei der Menge einer Packung
  geht die mit, die er vor sich hatte. Stimmt sie nicht mehr, sagt Styr es,
  statt sie zu überschreiben.
- „Einräumen“ und „Aufräumen“ nehmen nur mit, was im Wagen zu sehen war.

Der wirklich gleiche Moment lässt sich nur mit echtem PostgreSQL prüfen:

```sh
TEST_POSTGRES=postgres://postgres@127.0.0.1:5432/test npx vitest run --no-file-parallelism tests/zugleich.test.ts tests/kassenbon_zugleich.test.ts
```
