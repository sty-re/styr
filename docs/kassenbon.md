# Kassenbons

Was auf einem Kassenbon steht, kommt mit einem Tipp in den Vorrat. Lesen kann
Styr einen Bon nicht, das tut eine andere App, etwa Kvit, das neben Paperless
läuft, oder ein Assistent über MCP. Styr weiß, was die
Zeilen im eigenen Haushalt sind, und bucht.

| | |
|---|---|
| Regeln (rein), auch: was gehört zu welchem Einkauf | [`lib/kassenbon.ts`](../app/src/lib/kassenbon.ts) |
| Abgleichen, einräumen, merken | [`lib/server/kassenbon.ts`](../app/src/lib/server/kassenbon.ts) |
| Nichts doppelt, zurücknehmen | [`lib/server/bon_zeilen.ts`](../app/src/lib/server/bon_zeilen.ts) |
| Befehle | [`lib/server/befehle/kassenbon.ts`](../app/src/lib/server/befehle/kassenbon.ts) |
| Verbindung mit Kvit | [`lib/server/kvit.ts`](../app/src/lib/server/kvit.ts) |
| Tests | `tests/kassenbon.test.ts`, `kassenbon_reihenfolge.test.ts` (auch gewürfelt), `kassenbon_wochen.test.ts` (ganze Wochen vom Schrank aus gedacht), `kassenbon_zugleich.test.ts` (nur mit echtem PostgreSQL) |

## Befehle

Alle mit einem Schlüssel für den Bereich `haushalt`, über HTTP, MCP und die
CLI ([mcp-cli.md](mcp-cli.md)). Über HTTP auch mit dem engen, den Kvit beim
Anklopfen bekommt ([unten](#mit-kvit-verbinden)).

| Befehl | Was |
|---|---|
| `kassenbon.wissen` | Lebensmittel und Lagerorte. Vor dem Lesen holen, damit Vorschläge die Namen aus Styr tragen |
| `kassenbon.abgleichen` | sagt zu jeder Zeile, was geschähe, und ändert nichts |
| `kassenbon.einraeumen` | bucht, was `bereit` ist. Noch einmal aufgerufen, bucht es nur, was dazukam |
| `kassenbon.merken` | was eine Zeile ist, von einem Menschen gesagt. Berichtigt auch Eingeräumtes |
| `kassenbon.vergessen` | das Rückgängig dazu: Es gilt wieder, was davor gemerkt war |
| `kassenbon.zuruecknehmen` | zurück, was dieser Bon eingeräumt hat, auch auf der Liste, alles oder nur einzelne `zeilen` |

```sh
curl -X POST https://styr.example.org/api/v1/befehle/kassenbon.abgleichen \
  -H @kopf.txt -H 'content-type: application/json' -d '{
    "beleg": "kvit:1234", "laden": "EDEKA", "tag": "2026-12-20", "uhrzeit": "17:43",
    "zeilen": [
      { "nr": 1, "text": "G&G SPAGHETTI", "name": "Nudeln", "vorschlag": "Spaghetti",
        "anzahl": 2, "packung": { "menge": 500, "einheit": "g" } },
      { "nr": 2, "text": "BANANEN", "name": "Bananen", "gewicht": 1.034 }
    ] }'
```

- `beleg` ist die Kennung beim Absender. Derselbe Bon hat immer dieselbe,
  daran hängt, dass er nur einmal bucht. `nr` zählt die Zeilen und bleibt
  ebenfalls gleich.
- **Preise, Summe und Bild nimmt Styr nicht an**, es braucht sie nicht. Pfand
  und Rabatt lässt der Absender weg, dreimal dasselbe ist eine Zeile mit
  `anzahl: 3`.
- Jede Antwort sagt mit `eingeraeumt`, ob von diesem Bon schon etwas
  eingeräumt ist. Ging dem Absender eine Antwort verloren, erfährt er es so.
  `kassenbon.einraeumen` nennt dazu die `zeilen`, die gerade dazukamen: Damit
  nimmt „Rückgängig“ genau diese zurück.
- `person` ist der Benutzername dessen, der getippt hat. Kennt Styr ihn, steht
  die Person im Journal, sonst die, der der Schlüssel gehört.
- Räumt der Absender von selbst ein, schickt er `nur_sichere: true`.

## Was eine Zeile ist

| `stand` | Heißt |
|---|---|
| `bereit` | kommt beim Einräumen in den Vorrat |
| `menge_fehlt` | was es ist, steht fest, aber nicht, wie viel |
| `neu` | steht nicht im Vorrat, bleibt liegen, bis es jemand aufnimmt |
| `ohne` | kommt nie in den Vorrat, das hat jemand so gesagt |
| `eingeraeumt` | lag schon im Vorrat, ehe der Bon kam |
| `gebucht` | von diesem Bon eingeräumt |

`sicher` heißt, ein Mensch hat es bestätigt. Zugeordnet wird in dieser
Reihenfolge:

1. **Gemerkt**, für diese Kette und diesen Text (`bon_name`). Verglichen wird
   nur nach Buchstaben und Ziffern, „JA! H-Milch 3,5 %“ und „JA!H-MILCH 3,5%“
   sind dasselbe. EDEKA, E center und Marktkauf sind eine Kette.
2. Gemerkt in einer anderen Kette: vermutet.
3. Der Vorschlag des Absenders oder ein Lebensmittel, das genauso heißt, auch
   in der Mehrzahl: vermutet.

Wer einräumt, bestätigt damit, was vermutet war. Beim nächsten Bon ist es
sicher.

**Eingeräumt wird nur, was der Vorrat führt**, wie beim Einräumen der Liste
([architektur.md](architektur.md)). Sonst stünden nach drei Einkäufen Brot,
Blumen und Zeitschriften darin.

## Wie viel es ist

Geraten wird nie. Sagt der Bon es nicht, heißt es `menge_fehlt`.

- Steht der Inhalt da („500 G“), zählt er, sonst je Zeile eine Packung.
- Gewogenes rechnet Styr mit `in_einheit()` in g um, wie das Gewicht aus einem
  GS1-Code. Sonst rechnet es keine Einheiten um.
- Führt der Vorrat Bananen in Stück, fragt der erste Bon. „6 Stück“ auf 1,2 kg
  merkt sich Styr als fünf je Kilo.
- War beim letzten Mal kein Gewicht zu lesen, sagt „1 Stück“ über 1,2 kg
  nichts. Dann fragt es wieder.
- „5 Becher“ bei sechs auf dem Bon, oder „3 l“ bei zwei Packungen zu 1 l:
  Das gilt für diesen Bon (`bon_menge`), denn einer ist schon gegessen, oder
  die Anzahl war falsch gelesen. Gemerkt wird, was ein Stück ist, also weiter
  1 Becher und 1 l (`menge_merken()`).
- Wer „1 kg“ Mehl sagt, und der Vorrat führt es in g, meint dieselbe Zeile.
- 1 kg Zwiebeln ist nicht eine Zwiebel: Bei Obst und Gemüse gilt eine Packung
  mit Gewicht nicht als ein Stück.

## Nichts doppelt

Eine Zeile ist eingeräumt, wenn ihre Menge im Vorrat angekommen ist, egal auf
welchem Weg. Tabelle `bon_zeile` hält fest, was die Zeile im Ganzen ausmacht,
`bon_deckung`, wie viel davon über Liste, Station, Kamera oder von Hand kam.
**Die eigene Buchung des Bons ist immer genau der Rest**, in jeder Reihenfolge:

- Erst die Station, dann der Bon: Er bucht nur, was fehlt.
- Erst der Bon, dann Station oder Liste: Der Scan gilt, denn er kennt
  vielleicht das Datum, und die Buchung des Bons schrumpft um dasselbe. Der
  Bestand bleibt.
- Nimmt jemand den Scan zurück oder stellt die Anzahl um, zieht sie nach. Hat
  jemand zweimal gescannt, springt dann der andere Scan ein.
- Zwei Bons vom selben Tag teilen sich eine Einräumrunde. Von jeder Buchung
  zählt jede Menge einmal.
- Was zwischendurch verbraucht ist, bleibt verbraucht. Styr bewegt nur den
  Unterschied und nimmt nie eine Buchung ganz zurück, um sie neu zu machen:
  Unter null geht kein Bestand, und dabei ginge das Verbrauchte verloren.

Gerechnet wird an einer Stelle, `verteilen()` in `lib/kassenbon.ts`, für die
Vorschau wie fürs Buchen. `ins_lot()` in `bon_zeilen.ts` gehört hinter jede
Änderung an Zeilen und an dem, was sie deckt.

Was zu einem Einkauf gehört (`zeiten()`, `dabei()`):

| | mit Uhrzeit auf dem Bon | ohne |
|---|---|---|
| Station, Kamera | 1½ Stunden vor der Kasse bis zum nächsten Mittag, höchstens 24 Stunden | der ganze Tag bis zum nächsten Mittag |
| von Hand, Waage | ab der Kasse, ebenso weit | nie, es ist nur vermutet |
| über die Liste | abgehakt 4 Stunden davor bis 36 danach | der ganze Tag und der nächste |

- **Bis zum nächsten Mittag**, denn das Wasser steht manchmal über Nacht im
  Auto, und mancher räumt abends die Hälfte ein und morgens den Rest. Kauft
  jemand an dem Vormittag dasselbe noch einmal, ohne Liste und ohne Bon, und
  scannt es, gilt es deshalb als der Einkauf vom Vorabend. Kommt der zweite Bon,
  stimmt es wieder.
- **Der Kauf sagt es genauer als die Uhr**, beim Einräumen der Liste und bei
  einem Scan, der einen nennt: Kam der Posten erst nach der Kasse auf die Liste
  (`kauf.notiert_am`), ist es ein anderer Einkauf. Sonst gehört es dazu, auch
  wenn es erst Tage später eingeräumt wird. Von sechs Packungen, einzeln
  gescannt, nennt nur die erste den Kauf. Er gilt aber für die Runde, bis seine
  Menge beisammen ist. Hat ein Bon den Kauf schon von der Liste genommen, nennt
  ihn kein Scan mehr. Einen Tag lang gilt er trotzdem, sonst hinge es davon ab,
  ob der Bon oder die Station schneller war.
- **Von Hand** und mit der Waage zählt nur, was nach der Kasse und vor dem Bon
  kam. Wer davor etwas berichtigt, zählt nach, was fehlt. Wer nach dem Bon auf
  + tippt oder wiegt, sieht den Bestand vor sich und meint ihn so. Plus und
  gleich wieder Minus war ein Versehen, außer es traf eine andere Packung.
  „Vor dem Bon“ gilt für jedes Lebensmittel einzeln (`seit()`): Räumt die App
  das Bestätigte von selbst ein, und jemand trägt den Rest von Hand ein, ehe
  ihn jemand am Beleg bestätigt, ist er einmal da. Berichtigt jemand die Menge
  am Bon nach oben, zählt auch, was seitdem von Hand dazukam: Das war dieselbe
  Berichtigung.
- **In welche Zeile:** Hat ein Bon eben in die Küche gebucht, kommt auch der
  Scan danach dorthin (`eben_vom_bon()`), denn dort nimmt der Bon seine Menge
  zurück.
- **Andere Einheit:** Ein Scan ist ein Stück auf dem Bon, auch wenn er 250 g
  bucht und der Vorrat Packungen führt (`je_einheit()`). Lässt es sich nicht
  vergleichen, etwa 500 g über die Liste und „1 Packung“ auf dem Bon, ist die
  Zeile nur vermutet, und von selbst geschieht nichts.
- **Zwei zugleich:** Bons, Station, Liste und Zurücknehmen kommen einer nach
  dem anderen dran (`bon_sperren()`). Das prüft
  `tests/kassenbon_zugleich.test.ts` an einem echten PostgreSQL, PGlite kennt
  nur eine Verbindung.
- **Zusammengeführte Lebensmittel** behalten ihre Bons. Was in den letzten fünf
  Tagen als „H-Milch“ auf dem Bon stand und als „Milch“ gescannt wurde, ist
  danach einmal da. Hat jemand das Doppelte schon vorher von Hand
  herausgenommen, fehlt es dann, denn das sieht aus wie verbraucht. Das
  Umhängen steht als `umzug` im Journal und gilt dort gleich als zurückgenommen,
  denn die Buchungen, mit denen die Ware einmal kam, ziehen mit um.
- **Löscht jemand die Vorratszeile**, ist die Ware weg, und sie deckt keinen Bon
  mehr. Die Zeile bleibt gelöscht, auch wenn danach ein Scan von vorher
  zurückgenommen wird. „Rückgängig“ gibt auch dem Journal die Zeile zurück und
  holt nach, was sich dort inzwischen geändert hat.

## Die Einkaufsliste

Was auf dem Bon steht, ist gekauft: Der Posten geht von der Liste, abgehakt
oder nicht, und ein Kauf steht im Gedächtnis von „Bald wieder dran“. Das gilt
auch für Brot, das der Vorrat nicht führt, wenn ein Mensch einräumt. Als
eingeräumt gilt Brot damit nicht: Scannt es jemand an der Station, nimmt sie
es auf. Was erst nach dem Einkauf auf die Liste kam, bleibt stehen, auch
abgehakt. Mit `liste: false` bleiben offene Posten ebenfalls stehen.

`kassenbon.zuruecknehmen` legt alles zurück, wie es war. Was der Posten dafür
wissen muss, hängt am Kauf (`kauf.posten_zurueck`), denn eine Buchung gibt es
nicht immer. Stehen zwei Zeilen Milch auf dem Bon, bleibt der Kauf, bis beide
zurück sind. Hat die Station es inzwischen eingeräumt, bleibt es gekauft: Der
Kauf gehört dann dem Scan (`kaeufe_uebergeben()`).

## Mit Kvit verbinden

Laufen Styr und Kvit als Apps auf demselben Home Assistant, finden sie sich automatisch.

1. Öffne [Kvit](https://github.com/bryggers/kvit-homeassistant) und melde dich mit deinem persönlichen Paperless-Konto mit Superuser-Rechten an. Das Dienstkonto von Kvit darf auf „Nur lesen“ bleiben.
2. Öffne Styr in der Seitenleiste. Tippe unter **Einstellungen › Verbindungen** bei **Kvit** auf **Verbinden**.
3. Vergleiche die Zahl in beiden Apps. Tippe in Kvit nur bei gleicher Zahl auf **Erlauben**.

Styr vergibt einen Schlüssel nur für Kassenbons. Du musst ihn weder anlegen noch kopieren. Der Styr-Port kann geschlossen bleiben. Die Home-Assistant-Integration brauchst du dafür nicht.

**Kvit in Home Assistant** öffnet die App-Seite für Home-Assistant-Administratoren. Wähle **Benutzeroberfläche öffnen** und dann **Kvit öffnen**. Du kannst Kvit auch direkt über seine Adresse öffnen, im Heimnetz normalerweise am Port 3400. Hat Kvit eine feste Adresse angegeben, führt **Kvit öffnen** in Styr direkt dorthin.

Startet Kvit noch, öffne **Verbindungen** erneut, sobald Kvit läuft. Styr sucht dann sofort wieder.

Ab Kvit 0.8.9 genügt der Text, den Paperless beim Einlesen erkennt. Prüfe die Zuordnung der Artikel in Kvit. Eine Bilderkennung kannst du dort zusätzlich einschalten. Die Rezept-Einstellung von Styr gilt nur für Styr.

In Docker genügt auf einem Rechner ein gemeinsamer Hostname
oder eine IP mit den Standardports (Styr 3000, Pleje 3100, Vink 3300, Kvit 3400).
Auch getrennte Namen wie `styr.example.net` und `kvit.example.net` gehen.
Beide Adressen müssen aus den Containern erreichbar sein. Dann steht die andere App in den Einstellungen unter
„Gefunden“. „Verbinden“ antippen, drüben die Zahl vergleichen und erlauben.
Der Schlüssel, den Kvit dabei bekommt, öffnet nur die Befehle oben, wie das
geht, steht in [api.md](api.md#anklopfen).

Sonst in Styr unter Einstellungen › Siri und Kurzbefehle einen Schlüssel mit
Bereich „Haushalt (API v1)“ anlegen und in Kvit unter Einstellungen › Styr
eintragen. Der darf mehr, als Kvit braucht. Kvit meldet sich mit ihm einmal an
(`POST /api/v1/verbund` mit `app: "kvit"`). So oder so steht es danach unter
Einstellungen › Verbindungen.

Anders als bei Pleje geht alles in eine Richtung, Styr hat keinen Schlüssel
von Kvit. Trennt man in Styr, endet der Schlüssel, mit dem Kvit hereinkam.
Verbindet es sich mit einem neuen, endet der alte auch.

## Was der Bon nicht weiß

- Kein Haltbarkeitsdatum. Es entsteht eine Charge ohne Datum, wie beim
  Einräumen der Liste.
- Keinen Strichcode. Die Texte auf dem Bon und die Codes der Station sind
  getrennt gemerkt.
- Ob die Ware schon im Schrank steht. Im Ruhezustand räumt die Station vier
  Stunden nach dem Einkauf nicht mehr ein, sondern entnimmt
  ([scanstation.md](scanstation.md)). Wer erst am nächsten Morgen auspackt,
  wählt dort „Einräumen“, sonst geht heraus, was der Bon gebucht hat.
