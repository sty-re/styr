---
titel: Styr-Waage
nav: Waage
beschreibung: Die Küchenwaage für Styr: koppeln, wiegen und in den Vorrat buchen, beim Kochen abwiegen, Firmware aktualisieren. Dazu der Stand des Entwurfs.
reihe: 9
og: waage/og.jpg
og_alt: Rendering der Styr-Waage in Graphit mit Display und Drehknopf
---

# Styr-Waage

Die Styr-Waage ist eine Küchenwaage mit Display und Drehknopf, die über WLAN mit dem eigenen Styr-Server spricht. Diese Seite beschreibt, wie Waage und Styr zusammenarbeiten sollen.

## Stand

Die Waage ist ein Entwurf. Gehäuse, Platinen und Firmware sind gezeichnet und geschrieben, gebaut ist noch keine. Bestellt ist nichts, gemessen ist nichts. Die Bilder auf [sty.re/waage](https://sty.re/waage/) sind Renderings. Der Teil von Styr, der mit der Waage spricht, ist noch nicht in Styr enthalten, Einstellungen › Waagen gibt es also noch nicht. Eine Bauanleitung kommt, wenn ein Muster läuft.

{{waage-baudaten}}

## Einrichten und koppeln

Eingerichtet wird am Display der Waage, ohne App und ohne Rechner. Gekoppelt wird wie bei der [Scanstation](/scanstation/#geraet-koppeln) mit einem Code.

1. In Styr unter Einstellungen › **Waagen** eine Waage mit Namen anlegen und **Koppeln** antippen. Styr zeigt einen Code aus zehn Zeichen. Er gilt einmal und zehn Minuten.
2. An der Waage unter Einstellungen › **WLAN und Styr** das WLAN wählen und das Kennwort eingeben.
3. Die Adresse eintippen, unter der die Waage Styr erreicht, etwa `https://styr.example.org:8443`.
4. Hat der Server ein Zertifikat aus einer eigenen CA, zeigt die Waage dessen Fingerabdruck. Mit dem Fingerabdruck auf der Koppelseite in Styr vergleichen und bestätigen.
5. Den Koppelcode eingeben.

Die Waage spricht nur mit Styr, über HTTP oder HTTPS. Einem VPN wie Tailscale kann sie nicht beitreten. Hängt Styr nur in einem solchen Netz, braucht die Waage eine Adresse im WLAN der Küche. Dort muss nur der Pfad `/waage/v1/` offen sein, ein Reverse Proxy kann alles andere sperren.

Der Schlüssel, den die Waage beim Koppeln bekommt, gilt nur für die Wege der Waage, nicht für die App. **Entfernen** in Styr sperrt sie beim nächsten Aufruf. Sie wiegt danach weiter, nur ohne Styr.

## Wiegen

Ohne Styr und ohne Netz ist sie eine Küchenwaage: bis 5 kg in Schritten von 1 g, Tara mit einem Druck auf den Knopf, Abgleich mit einem bekannten Gewicht am Gerät. Nichts wartet auf das Netz.

| Knopf | Wirkung |
|---|---|
| kurz drücken | Tara, im Kochmodus Weiter, bei einer Bitte vom Telefon Übernehmen |
| 0,8 bis 3 s halten | das Gewicht Styr für den Vorrat anbieten |
| ab 3 s halten | ausschalten |
| drehen | wählen |

## In den Vorrat buchen

![Display mit Mehl Type 405, 812 g, bisher 1000 g und dem Knopf Übernehmen](/bilder/waage/vorrat.png)

1. Am Telefon im Blatt einer Vorratszeile mit der Einheit g oder kg **Mit der Waage wiegen** antippen.
2. Die Waage zeigt den Namen und den bisherigen Bestand. Die Packung auflegen.
3. Den Knopf drücken oder am Telefon **Übernehmen** antippen.

Das Gewicht wird der neue Bestand. Styr bucht den Unterschied im Namen der Person am Telefon. Gewogen wird mit Verpackung: Ein Leergewicht tippt man vor dem Übernehmen am Telefon ein. Kommt zwei Minuten lang kein Gewicht, verfällt die Bitte.

Ohne Bitte vom Telefon bietet ein langer Druck das Gewicht nur an. Es steht dann fünf Minuten oben auf der Vorratsseite, etwa als „Auf der Waage: 412 g“. Wer es antippt, wählt die Zeile dazu. Die Waage bucht nie von selbst.

## Kochen

![Display im Kochmodus: Ring um 320 g, daneben Mehl von 500 g, Weiter und Zurück](/bilder/waage/kochen-ziel.png)

Läuft in Styr der Kochmodus, zeigt die Waage den Schritt mit Text, Foto und Timern. Nennt der Schritt Zutaten in g oder kg, zeigt sie Ziel und Stand, eine Zutat nach der anderen. Eine abgewogene Zutat hakt sie in Styr ab, und am Telefon steht das Gewicht der Waage im Kochmodus.

- **Weiter** und **Zurück** blättern die Kochsitzung, auf allen Geräten.
- Für „2 EL“ oder „200 ml“ gibt es kein Ziel. Styr rechnet keine Einheiten um.
- Timer zeigt die Waage nur an. Gestellt werden sie in Styr.
- Kochen mehrere Rezepte zugleich, zeigt sie das zuletzt geänderte.

## Aktualisieren

![Einstellungen der Waage mit Helligkeit, Schlafen nach, WLAN und Styr, Abgleich und der Zeile Fassung: 1.0.1 laden](/bilder/waage/einstellungen-neue-fassung.png)

Neue Firmware lädt man in Styr unter Einstellungen › **Waagen** hoch. Die Waagen holen sie von dort, nie aus dem Internet.

- Unter Einstellungen › **Fassung** zeigt die Waage dann etwa „1.0.1 laden“. Ein Tipp lädt sie, sobald es passt.
- Sonst lädt sie nachts zwischen 2 und 5 Uhr von selbst.
- Es passt, wenn die Platte leer ist, niemand kocht, keine Bitte vom Telefon offen ist und die Waage am Netzteil hängt oder der Akku mindestens 30 % hat.
- Nach dem Neustart läuft die neue Fassung auf Probe. Kommen Anzeige, Wägezelle und Verbindung zu Styr nicht binnen fünf Minuten zusammen, startet die alte Fassung wieder, und die neue bleibt 24 Stunden liegen.
- Die Waage lädt nur eine neuere Fassung als ihre eigene. **Zurückziehen** in Styr hält eine Fassung von den Waagen fern, die sie noch nicht haben.
