# Beim Kochen aufnehmen

Stand 2026-12-23. Jemand kocht nach Gefühl, und am Ende steht ein Rezept
da: Zutaten werden gewogen oder getippt, ein Verb beginnt den Schritt und
startet die Uhr, Fotos macht das Telefon. Danach schlägt Styr glatte Werte
vor. Es geht mit der Küchenwaage und genauso ohne, auch bei `WAAGEN=aus`.

## Gebaut

| Teil | Wo |
|---|---|
| Was eine Handlung ändert, rein | `app/src/lib/aufnahme.ts` |
| Glätten | `app/src/lib/glaetten.ts` |
| „Was ist das?“ und „Und jetzt?“ | `app/src/lib/namensvorschlag.ts` |
| Nachgekocht: Vergleich und Übernehmen | `app/src/lib/aufnahme_vergleich.ts` |
| Beginnen, handeln, zurücknehmen, beenden | `app/src/lib/server/aufnahme.ts` |
| Woraus geraten wird | `app/src/lib/server/aufnahme_wissen.ts` |
| Nachrichten vom Telefon prüfen | `app/src/lib/server/aufnahme_weg.ts` |
| Feld `aufnahme` im Stand der Waage, Meldungen `aufnahme_…` | `app/src/lib/server/waage_aufnahme.ts` |
| Tabellen `aufnahme`, `aufnahme_handlung` | Migrationen 0034 und 0035 |
| Seite, Blätter | `app/src/routes/rezepte/[id]/aufnehmen/`, `app/src/lib/components/aufnahme/` |
| Seite des Browsers, Schlange ohne Netz | `app/src/lib/aufnahme.svelte.ts`, `aufnahme_schlange.ts` |
| Befehle | `app/src/lib/server/befehle/aufnahme.ts` |
| Tests | `tests/aufnahme_kern`, `tests/aufnahme`, `tests/befehle_aufnahme`, `tests-e2e/aufnehmen` |

Die Seiten und das Protokoll der Waage stehen in `docs/schnittstelle.md`
› Aufnehmen im Repo `styr-waage`. Wer dort etwas ändert, ändert zuerst
diese Vorlage.

## Wege

| Weg | Was |
|---|---|
| `/rezepte/aufnehmen` | beginnt und leitet weiter, mit `?rezept=` das Nachkochen. Läuft schon eine Aufnahme, fragt die Seite, ob man dort mitmacht |
| `POST /rezepte/aufnehmen` | `{ id, rezept? }` → `{ rezept }`, die Id des Entwurfs |
| `/rezepte/<id>/aufnehmen` | die Seite, beim Kochen und zum Durchsehen |
| `GET`, `POST …/aufnehmen/stand` | den Stand holen, eine Handlung schicken |
| `POST …/aufnehmen/foto?id=` | ein Foto, Bytes wie beim Rezeptbild |
| `GET …/aufnehmen/namen?q=&g=` | Namen suchen oder nach der Menge raten |

## Entscheidungen

- **Eine Handlung, eine Funktion.** `anwenden()` in `lib/aufnahme.ts`
  sagt, was eine Handlung am Rezeptdokument und an der Aufnahme ändert.
  Server und Telefon benutzen dieselbe: Das Telefon zeigt sofort, was der
  Server danach daraus macht, auch ohne Netz.
- **Das Rezept ist von Anfang an da**, als Entwurf. Jede Handlung sichert
  über `dokument_sichern()`, und in derselben Transaktion (`dazu`) den
  Stand der Aufnahme. Nach einem Neustart geht es genau dort weiter, die
  Uhren stehen als Zeitpunkt in der Datenbank.
- **Eine Meldung zählt einmal.** Jede trägt eine Id vom Gerät, und
  `aufnahme_handlung` merkt sie sich, solange die Aufnahme besteht. Neue
  Zutaten und Schritte bekommen ihre Id aus der Id der Handlung, dieselbe
  auf Telefon und Server.
- **Rückgängig nimmt den letzten Handgriff zurück, gleich von wem.** In der
  Küche ist das der, den man gerade gesehen hat. Bis zu 40 nacheinander,
  auch das Beenden. Hat inzwischen jemand im Editor geschrieben, gibt es
  kein Rückgängig mehr für das davor: Sonst ginge dessen Arbeit verloren.
- **Was allein läuft, läuft daneben weiter.** Köcheln, Backen und Ruhen
  halten niemanden auf: Die nächste Zutat oder das nächste Verb beginnt
  einen Schritt daneben, außer jemand sagt „dazu“. Worauf ein Schritt
  wartet (`nach`), ergibt sich daraus, was fertig war, als er begann. So
  stimmt später der Zeitplan.
- **Unbenanntes heißt „Zutat 1“**, bis jemand es benennt. Es ist Freitext
  am Rezept und wird nie ein Lebensmittel (`ist_freitext()`).
- **Der Satz wächst mit, solange er von Styr ist.** Kommt Olivenöl dazu,
  wird aus „Hackfleisch anbraten.“ „Hackfleisch und Olivenöl anbraten.“
  Einen selbst geschriebenen Satz fasst Styr nicht an.
- **Geglättet wird erst beim Beenden**, je Zeile oder für alles umkehrbar:
  die rundeste Zahl, die höchstens 3 % (unter 100 g 5 %) daneben liegt,
  bei Zeiten 6 %. 7 g Salz bleiben 7 g. Was jemand von Hand berichtigt
  hat, rundet Styr nicht. Unter 20 Sekunden bekommt ein Schritt keine Zeit.
- **Nachkochen arbeitet auf einer Kopie.** Das Rezept selbst ändert sich
  erst mit „Übernehmen“, dann nur um die gewählten Abweichungen und mit
  einer Fassung davor. Verglichen wird mit dem Rezept, wie es dann ist.
  5 % mehr oder weniger, eine Minute oder 10 % der Zeit gelten nicht als
  anders. Andere Portionen rechnet Styr zurück.
- **Gesichert wird im Namen dessen, der begonnen hat.** Wechseln Waage und
  Telefon sich ab, entstünde sonst jedes Mal eine Fassung. Zwischenstände
  einer Aufnahme werden mit „Fertig“ gelöscht.
- **Namen raten** nach vier Dingen, in dieser Reihenfolge: übliche Mengen
  dieses Lebensmittels in Rezepten, was mit den schon genannten zusammen
  vorkommt, was in g oder kg da ist, was in den letzten Tagen gekauft oder
  angebrochen wurde. „Angebrochen“ heißt: aus dem Vorrat genommen, einen
  eigenen Vermerk gibt es nicht. Was eben gewogen wurde, steht nie vorn.
- **Die Aufnahme geht dem Kochen vor**, solange sie läuft: Die Waage zeigt
  sie, und der Kochmodus zeigt kein Gewicht. `kochen` bleibt im Stand, für
  Waagen, deren Firmware `aufnahme` nicht kennt.
- **Gemeldet wird `aufnahme` nur an `/live`**, nicht an
  `/api/v1/ereignisse`.
- **Ohne Netz** liegen Handlungen und Fotos in IndexedDB und gehen der
  Reihe nach hoch, mit der Zeit, zu der sie geschahen, auch wenn die Seite
  längst zu ist (`hooks.client.ts`). Beginnen, Fertig und Übernehmen
  brauchen Netz.

## Die Seite

Ein Blickfang: die Uhr, oder das Gewicht, wenn etwas auf der Waage liegt,
oder die Verben, wenn gerade nichts läuft. Darüber der Text, der
entsteht, jeder Name zum Antippen. Unten Schritt fertig, die Kamera und
„+“. Ab 900 px steht der Text links, die Zahl mit den Knöpfen rechts. Die
Seite füllt den Bildschirm ohne Tab-Leiste und Rezeptspalte
(`+page@.svelte`), das Display bleibt an (`lib/wach.ts`).

Der Text besteht aus `<span role="button">` statt `<button>`: Ein Knopf
bricht nicht mit der Zeile um.

## Ausprobieren ohne Waage

```sh
cd app
node werkzeuge/waage-spielen.mjs aufnehmen 2      # ein ganzes Ragù, 2 s je Handgriff
node werkzeuge/waage-spielen.mjs live &           # Kanal offen halten, dann von Hand:
node werkzeuge/waage-spielen.mjs aufnahme beginnen
node werkzeuge/waage-spielen.mjs legen 503
node werkzeuge/waage-spielen.mjs knopf            # nimmt den ersten Namen
node werkzeuge/waage-spielen.mjs aufnahme verb '{"verb":"Anbraten"}'
node werkzeuge/waage-spielen.mjs aufnahme         # was auf der Anzeige stünde
```
