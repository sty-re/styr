---
titel: Scanstation
beschreibung: Ein Gerät mit Handscanner am Vorratsregal bucht Entnehmen und Einräumen. Koppeln, Scanner einstellen, Befehlskarte, Hauscodes und Open Food Facts.
reihe: 8
---

# Scanstation

Die Scanstation ist ein Bildschirm mit einem USB-Handscanner neben dem Vorratsregal, etwa ein altes Tablet oder ein Raspberry Pi mit Display. Darauf läuft die Stationsseite von Styr im Vollbild. Wer etwas aus dem Regal nimmt, scannt es. Wer einkauft, scannt beim Einräumen. Der Vorrat zählt dann mit, ohne dass jemand tippt.

Die Station ist ein Teil zum Einschalten: `STATIONEN=an` in der Umgebung, in der [App für Home Assistant](/home-assistant/#optionen-der-app) die Option `scan_stations`. Ohne gibt es weder die Stationsseite noch Einstellungen › Scanstationen. Mit der Kamera im Vorrat scannen geht in beiden Fällen.

## Was ein Scan macht

- **Entnehmen** ist der Normalfall. Entnehmen heißt verbraucht: Der Vorrat zählt, was ungeöffnet im Regal steht.
- **Einräumen** wählt die Station selbst, wenn es zu dem Code einen frischen Kauf gibt, also etwas, das in den letzten vier Stunden auf der Einkaufsliste abgehakt und noch nicht eingeräumt wurde. Die Einräum-Runde endet mit **Fertig** oder nach zwei Minuten Ruhe.
- Fällt ein Bestand durch einen Scan unter die Mindestmenge, kommt das Lebensmittel auf die Einkaufsliste.
- Ein unbekannter Code wird an der Station zugeordnet: vorgeschlagene Lebensmittel, Menge und Einheit über Tasten. Passt nichts, geht er mit **Später zuordnen** in den Eingang. Dort ordnet man ihn auf der Vorratsseite mit Tastatur zu.
- Ohne Netz merkt sich die Station die Scans und schickt sie nach, sobald die Verbindung wieder steht.
- Enthält ein Code ein Haltbarkeitsdatum (GS1 DataMatrix, GS1-QR, GS1-128), bucht Styr auf eine Packung mit diesem Datum. Entnommen wird die älteste zuerst.

Jede Buchung trägt den Namen der Station. **Rückgängig** auf dem Bildschirm oder auf der Befehlskarte nimmt die letzte Buchung zurück, wenn sie höchstens zehn Minuten alt ist.

## Gerät koppeln

Die Station meldet sich nicht mit einem Konto an. Sonst bekäme jeder, der davorsteht, die ganze App unter fremdem Namen. Sie wird einmal gekoppelt und kommt danach nur an die Stationsseite.

1. In Styr unter Einstellungen › **Scanstationen** › **Neue Station …** einen Namen vergeben.
2. Bei der Station **Koppeln** antippen. Styr zeigt einen Code als Text, als Strichcode und als Adresse. Er gilt einmal und zehn Minuten.
3. Am Gerät `https://<styr>/station/koppeln` öffnen und den Strichcode vom Telefon mit dem Scanner lesen. Den Code abtippen oder die Adresse öffnen geht auch.

Das Gerät bleibt danach 400 Tage gekoppelt, jede Benutzung verlängert das. **Neu koppeln** ersetzt den Schlüssel, **Entfernen** sperrt das Gerät beim nächsten Aufruf. Was es gebucht hat, bleibt.

`/station/koppeln` taugt als feste Startseite im Kiosk: Ein gekoppeltes Gerät geht von dort gleich zur Station, ein entferntes bleibt dort stehen.

Eine neue Fassung von Styr lädt die Station von selbst, sobald sie eine Minute nicht benutzt wurde.

## Gerät und Browser

Jeder Browser geht. Auf einem Raspberry Pi eignet sich ein Kiosk aus `cage` und Chromium:

```sh
cage -s -- chromium --kiosk --noerrdialogs --no-first-run \
  --autoplay-policy=no-user-gesture-required \
  https://styr.example.org/station/koppeln
```

- Kein privates Fenster (`--incognito`): Die Kopplung steckt in einem Cookie und muss einen Neustart überleben.
- `--autoplay-policy=no-user-gesture-required` erlaubt die Töne, mit denen die Station jeden Scan bestätigt.
- Die Tastaturbelegung des Systems auf US stellen, passend zum Scanner (`XKB_DEFAULT_LAYOUT=us` bei `cage`).

## Scanner einstellen

Der Scanner meldet sich als Tastatur.

- Tastatur-Emulation (HID) mit US-Belegung und Enter am Ende jedes Codes.
- Das GS-Zeichen in GS1-Codes als `~` ausgeben, wenn der Scanner Ctrl+] nicht kann.
- Die Symbologie-Kennung (AIM ID) darf an oder aus sein.

Zum Prüfen gibt es die Befehlskarte mit Prüfbogen (`/vorrat/station/karte`). Jeder Code darauf muss das Erwartete auslösen. Kommt eine Adresse mit `-` statt `/` an, stimmt die Belegung nicht. Zwischen zwei Codes derselben Zeile mehr als zwei Sekunden warten, sonst zählen sie als eine Packung.

## Befehlskarte

Die Befehlskarte zum Ausdrucken hat Strichcodes für **Einräumen**, **Fertig**, **Rückgängig** und **×2**, **×3**, **×6**. Ein Faktor gilt für den nächsten Scan und verfällt nach 15 Sekunden.

## Hauscodes

Für Ware ohne Strichcode, etwa Brot, Eier oder Eingemachtes, legt Styr eigene Codes an (`STRH0001`, `STRH0002`, …).

- Auf der Vorratsseite im Blatt eines Lebensmittels unter **Codes für die Scanstation** › **Hauscode anlegen**. Styr fragt, was ein Scan zählt. Für verschiedene Packungsgrößen gehen mehrere Hauscodes je Lebensmittel.
- Oder beim Anlegen über **Ohne Code** mit dem Schalter **Hauscode für die Station**.
- Gedruckt wird auf `/vorrat/codes/hauscodes`, je Code mit Name und Strichcode zum Ausschneiden.

## Scannen mit dem iPhone

Wo keine Station steht, scannt die Kamera: Auf der Vorratsseite oben rechts **Scannen**. Unter dem Bild wählt man Entnehmen oder Einräumen. Die Kamera braucht HTTPS.

## Open Food Facts

Kennt Styr einen Code nicht, kann es Name, Marke, Packungsgröße und ein Foto bei [Open Food Facts](https://world.openfoodfacts.org) nachschlagen. Das ist aus, bis `OPEN_FOOD_FACTS=an` gesetzt ist.

Ist es an, geht jeder unbekannte Strichcode einmal an `world.openfoodfacts.org`, und mit ihm die Adresse des Servers. Über die Zeit sieht Open Food Facts damit, was im Haushalt gekauft wird. Styr fragt höchstens zehnmal je Minute, legt das Ergebnis ab und fragt denselben Code nicht noch einmal. Fotos holt der Server einmal und liefert sie selbst aus, die Geräte fragen Open Food Facts nie direkt. Die Fotos stehen unter CC BY-SA, Styr nennt die Quelle darunter.

Open Food Facts bittet um eine Kontaktadresse in der Kennung jeder Anfrage. Die steht in `OFF_KONTAKT`. Hauscodes gehen nie hinaus.
