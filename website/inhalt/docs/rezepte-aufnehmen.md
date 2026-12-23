---
titel: Rezepte beim Kochen aufnehmen
nav: Rezepte aufnehmen
beschreibung: Kochen und nebenbei ein Rezept entstehen lassen. Zutaten wiegen oder tippen, Schritte antippen, Fotos machen, danach glatte Werte übernehmen. Mit und ohne Küchenwaage.
reihe: 8.5
---

# Rezepte beim Kochen aufnehmen

Du kochst nach Gefühl, und Styr schreibt mit. Am Ende steht ein Rezept mit Mengen, Schritten, Zeiten und Fotos da. Es reicht ein Telefon. Diese Funktion ist neu und kommt mit der nächsten Fassung von Styr.

![Aufnahme am Telefon: der entstehende Text, darunter die laufende Uhr und die Kamera](bild:aufnehmen "**Aufnehmen** Die Uhr läuft mit, während der Text entsteht.")
![Durchsehen: gemessene Werte durchgestrichen, daneben die glatten](bild:durchsehen "**Durchsehen** Aus 503 g werden 500 g, wenn du willst.")

## Aufnehmen

1. Bei **Rezepte** oben auf das Zeichen mit dem Punkt im Kreis tippen, **Beim Kochen aufnehmen**.
2. Mit **+** eintragen, was in den Topf kommt: „500 g Hackfleisch“, „2 EL Olivenöl“ oder „Salz“.
3. Antippen, was damit passiert: **Anbraten**, **Köcheln**, **Backen**. Jetzt läuft die Uhr. Ein eigenes Verb tippst du unter **+** und nimmst **Als Schritt**.
4. Mit dem großen Knopf in der Mitte ein Foto machen. Es gehört zum laufenden Schritt.
5. Der Haken beendet den Schritt, **Beenden** oben die Aufnahme.

Köchelt etwas allein, beginnt mit der nächsten Zutat oder dem nächsten Verb ein Schritt daneben, und beide Uhren laufen. Gehört eine Zutat noch in den Topf, unter **+** den Haken bei **Zu „Köcheln“** setzen.

Alles im Text lässt sich antippen und berichtigen. Der Pfeil oben nimmt den letzten Handgriff zurück, auch mehrmals. Für mehr geht es in den Editor: beim Kochen unter **Abbrechen** und **Im Editor öffnen**, beim Durchsehen mit **Bearbeiten**. **Fertig** führt von dort zurück zur Aufnahme.

Ein neues, leeres Rezept hat oben **Aufnehmen**. Steht schon etwas darin, liegt es unter **…** als **Beim Kochen aufnehmen**.

## Sprechen statt tippen

Hast du [das Mikrofon eingerichtet](/rezepte-lesen-lassen/), halte **+** gedrückt und sag, was du tust. Loslassen heißt fertig. Oder tippe auf **+** und dann auf das Mikrofon.

- „Zwei Esslöffel Olivenöl und eine Zwiebel“ trägt beides ein.
- „Jetzt anbraten“ beginnt den Schritt, „fertig“ beendet ihn.
- „Das waren 300 Gramm Linsen“ oder „nein, 400“ berichtigt die Zutat von eben.
- „Mehl“ genügt, wenn es auf der Waage liegt.
- Ein ganzer Satz wird ein Schritt, mit den Mengen und Zeiten darin.

Der Pfeil oben nimmt auch Gesprochenes zurück. Löschen und Beenden geht nur mit dem Finger.

## Zu mehreren und ohne Netz

Mehrere Leute können an derselben Aufnahme arbeiten, jeder am eigenen Gerät. Ohne Netz geht es weiter: Zutaten, Schritte und Fotos bleiben im Gerät und gehen hoch, sobald Styr wieder erreichbar ist. Zum Sprechen braucht es Netz.

## Durchsehen

Nach dem Beenden steht je Schritt, was gemessen wurde und was Styr daraus macht: aus 47:30 werden 45 Minuten, 7 g Salz bleiben 7 g. Ein Tipp auf eine Zeile wechselt zwischen beidem. **Alles runden** oder **Genau lassen** gilt für alles. Danach fehlen nur noch Name und Portionen. Dort schlägt **Sätze glätten** klarere Sätze vor, wenn [ein Modell eingerichtet](/rezepte-lesen-lassen/) ist.

## Ein Rezept nachkochen

Auf der Seite eines Rezepts dasselbe Zeichen antippen. Du kochst wie gewohnt, und Styr merkt sich, was anders war. Danach stehen die Abweichungen nebeneinander, etwa 500 g im Rezept und 620 g beim Kochen, dazu alles, was du währenddessen im Editor geändert hast. Was du nicht willst, tippst du weg.

- **Übernehmen** ändert das Rezept. Der Stand davor bleibt erhalten.
- **Als Variante** lässt das Rezept, wie es ist, und legt ein zweites an.

Vorher ändert sich am Rezept nichts.

## Mit der Styr-Waage

Die [Styr-Waage](/waage/) ist ein Entwurf, gebaut ist noch keine. Styr und die Firmware können das Aufnehmen schon. So ist es gedacht: Etwas auflegen, die Waage zeigt das Gewicht und schlägt vor, was es sein könnte, ein Druck auf den Knopf nimmt den ersten Namen. Die Waage geht danach auf null, für die nächste Zutat in derselben Schüssel. Das Telefon zeigt live dasselbe und macht die Fotos.

## Im Terminal

```sh
styr aufnahme beginnen
styr aufnahme zutat-dazu 500 g Hackfleisch
styr aufnahme verb Anbraten
styr aufnahme beenden
styr aufnahme fertig --titel Ragù
```
