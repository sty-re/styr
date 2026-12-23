---
titel: Styr-Waage
nav: Waage
beschreibung: Die Küchenwaage für Styr: koppeln, wiegen und in den Vorrat buchen, Rezepte entdecken, beim Kochen abwiegen, Firmware aktualisieren. Dazu der Stand des Entwurfs.
reihe: 9
og: waage/og.jpg
og_alt: Rendering der Styr-Waage in Graphit mit Display und Drehknopf
---

# Styr-Waage

Die Styr-Waage ist eine Küchenwaage mit Display und Drehknopf, die über WLAN mit dem eigenen Styr-Server spricht. Diese Seite beschreibt, wie Waage und Styr zusammenarbeiten sollen.

## Stand

Die Waage ist ein Entwurf. Gehäuse, Platinen und Firmware sind gezeichnet und geschrieben, gebaut ist noch keine. Bestellt ist nichts, gemessen ist nichts. Die Bilder auf [sty.re/waage](https://sty.re/waage/) sind Renderings, dort läuft auch die Oberfläche der Waage zum Ausprobieren im Browser. Der Teil von Styr, der mit der Waage spricht, ist in Styr enthalten, aber noch mit keiner echten Waage geprüft. Eine Bauanleitung kommt, wenn ein Muster läuft.

{{waage-baudaten}}

## Einrichten und koppeln

Eingerichtet wird am Display der Waage, ohne App und ohne Rechner. Gekoppelt wird wie bei der [Scanstation](/scanstation/#geraet-koppeln) mit einem Code.

In Styr ist die Waage ein Teil zum Einschalten: `WAAGEN=an` in der Umgebung, in der [App für Home Assistant](/home-assistant/#optionen-der-app) die Option `kitchen_scales`. Ohne gibt es weder Einstellungen › Waagen noch **Mit der Waage wiegen**, und die Wege der Waage antworten mit 404.

1. In Styr unter Einstellungen › **Waagen** eine Waage mit Namen anlegen und **Koppeln** antippen. Styr zeigt einen Code aus zehn Zeichen. Er gilt einmal und zehn Minuten.
2. An der Waage unter Einstellungen › **WLAN und Styr** das WLAN wählen und das Kennwort eingeben.
3. Die Adresse eintippen, unter der die Waage Styr erreicht, etwa `https://styr.example.org:8443`.
4. Hat der Server ein Zertifikat aus einer eigenen CA, zeigt die Waage dessen Fingerabdruck. Mit dem Fingerabdruck auf der Koppelseite in Styr vergleichen und bestätigen.
5. Den Koppelcode eingeben.

Die Waage spricht nur mit Styr, über HTTP oder HTTPS. Einem VPN wie Tailscale kann sie nicht beitreten. Hängt Styr nur in einem solchen Netz, braucht die Waage eine Adresse im WLAN der Küche. Dort muss nur der Pfad `/waage/v1/` offen sein, ein Reverse Proxy kann alles andere sperren.

Der Schlüssel, den die Waage beim Koppeln bekommt, gilt nur für die Wege der Waage, nicht für die App. **Entfernen** in Styr trennt und sperrt sie sofort. Sie wiegt danach weiter, nur ohne Styr.

## Wiegen

Ohne Styr und ohne Netz ist sie eine Küchenwaage: bis 5 kg in Schritten von 1 g, Tara mit einem Druck auf den Knopf, Abgleich mit einem bekannten Gewicht am Gerät. Nichts wartet auf das Netz.

Der Strich unten in der Mitte des Displays öffnet die Werkzeuge:

- **Einheiten:** g, kg, ml für Wasser (1,00 g/ml) und für Milch (1,03 g/ml), oz. Die Standardeinheit steht in den Einstellungen.
- **Zielgewicht:** ein Ziel von 10 bis 5000 g mit Rest und einer Fläche, die sich füllt, auch ohne Rezept.
- **Zuwiegen:** bis zu zwölf Zutaten nacheinander in eine Schüssel. Jede wird für sich tariert, oben steht die Summe.
- **Küchentimer:** 10 s bis 99 min. Er läuft beim Wiegen weiter und hält die Waage wach.
- **Stückzählen:** 5, 10, 20 oder 50 Stück auflegen und einmessen, dann zeigt sie die Stückzahl.
- **Bäckerprozente:** ein Gewicht als 100 % setzen, etwa das Mehl, und jede weitere Zutat in Prozent davon ablesen.
- **Wert halten:** hält die Zahl fest, auch wenn die Schüssel wieder herunter ist.

### Kürzel und Gesten

![Kürzel und Gesten: Knopf kurz Tara, Knopf lang An Styr senden, Drehen Auswahl](/bilder/waage/kuerzel.png)

Unter Einstellungen › **Kürzel und Gesten** lässt sich jeder Auslöser im Wiegen frei belegen, etwa mit Tara, Einheit, Küchentimer, Zuwiegen, Entdecken, Aufnehmen oder Stummschaltung. **Standard** stellt alles zurück. Nur das Ausschalten bleibt fest.

| Auslöser | ab Werk |
|---|---|
| Knopf kurz | Tara, im Kochmodus Weiter, bei einer Bitte vom Telefon Übernehmen |
| Knopf 0,8 bis 3 s | das Gewicht Styr für den Vorrat anbieten |
| Knopf ab 3 s | ausschalten, fest |
| Drehen | auswählen, was sich antippen lässt, Drücken löst es aus |
| Doppeltipp auf die Zahl | Wert halten |
| Wischen nach links | Einheit wechseln |
| Wischen nach rechts | Zuwiegen |
| Wischen nach oben | Werkzeuge |
| Wischen nach unten | Küchentimer |

### Ton

Ein kleiner Lautsprecher im Boden spielt kurze, leise Töne bei Tara, erreichtem Ziel und Fehlern. Eine gewöhnliche Berührung bleibt still. Ist ein Timer um, klingelt die Waage, bis jemand tippt, den Knopf drückt oder am Telefon bestätigt. Unter Einstellungen › **Ton und Lautstärke** lassen sich Lautstärke, Rückmeldungen und Timerton getrennt schalten, oder alles stumm. Auch stumm erscheint der Timeralarm auf dem Display.

## In den Vorrat buchen

![Display mit Mehl Type 405, 812 g, bisher 1000 g und dem Knopf Übernehmen](/bilder/waage/vorrat.png)

1. Am Telefon im Blatt einer Vorratszeile mit der Einheit g oder kg **Mit der Waage wiegen** antippen.
2. Die Waage zeigt den Namen und den bisherigen Bestand. Die Packung auflegen.
3. Den Knopf drücken oder am Telefon **Übernehmen** antippen.

Das Gewicht wird der neue Bestand. Styr bucht den Unterschied im Namen der Person am Telefon. Gewogen wird mit Verpackung: Ein Leergewicht tippt man vor dem Übernehmen am Telefon ein. Kommt zwei Minuten lang kein Gewicht, verfällt die Bitte.

Ohne Bitte vom Telefon bietet ein langer Druck das Gewicht nur an. Es steht dann fünf Minuten oben auf der Vorratsseite, etwa als „Auf der Waage: 412 g“. Wer es antippt, wählt die Zeile dazu. Die Waage bucht nie von selbst.

## Entdecken

![Entdecken: Pizzateig mit Foto, 45 Minuten, 4 Portionen](/bilder/waage/entdecken-liste.png)

**Entdecken** oben links im Wiegen zeigt die Rezepte aus Styr. Blättern geht mit Wischen oder dem Drehknopf. **Ansehen** zeigt die Zutaten, **Schritte** die Zubereitung mit Fotos. **Kochen** startet das Rezept in Styr, wie der Kochmodus am Telefon. Liegt etwas auf der Platte, steht das Gewicht klein oben, und **Wiegen** führt jederzeit zurück.

Entdecken ist zum Lesen und Kochen gedacht, auch für Kinder. Ein Rezept ändern oder löschen lässt sich an der Waage nicht, und gebucht wird nichts. Ohne Verbindung bleibt die zuletzt geladene Liste da.

Entdecken, Aufnehmen und Beenden an der Waage brauchen Styr ab 0.2.0.

## Kochen

![Display im Kochmodus: Mehl, 320 g von 500 g, noch 180 g, darunter Zurück, Beenden, ein Timer und Weiter](/bilder/waage/kochen-ziel.png)

Läuft in Styr der Kochmodus, zeigt die Waage den Schritt mit Text, Foto und Timern. Nennt der Schritt Zutaten in g oder kg, zeigt sie Ziel und Stand, eine Zutat nach der anderen. Eine abgewogene Zutat hakt sie in Styr ab, und am Telefon steht das Gewicht der Waage im Kochmodus.

- **Weiter** und **Zurück** blättern die Kochsitzung, auf allen Geräten.
- **Beenden** fragt einmal nach und beendet die Kochsitzung in Styr für alle. Anders als am Telefon fragt Styr danach nicht nach „Verbraucht“ und bucht nichts vom Vorrat ab.
- Die Zielgewichte lassen sich an der Waage von 50 bis 200 % skalieren. Das Rezept in Styr bleibt, wie es ist.
- Für „2 EL“ oder „200 ml“ gibt es kein Ziel. Styr rechnet keine Einheiten um.
- Timer aus dem Rezept werden in Styr gestellt. Die Waage zeigt sie und klingelt, wenn einer um ist.
- Kochen mehrere Rezepte zugleich, zeigt sie das zuletzt geänderte.

## Rezepte aufnehmen

![Aufnehmen: Was ist das? 503 g, vorgeschlagen sind Hackfleisch, Mehl und Zucker](/bilder/waage/aufnehmen-was.png)
![Aufnehmen: Und jetzt? Zur Wahl stehen Anbraten, Mischen, Köcheln, Kneten, Schneiden und Backen](/bilder/waage/aufnehmen-verb.png)
![Aufnehmen: Anbraten läuft seit 8:12, darunter Rückgängig, Zutat dazu und Schritt fertig](/bilder/waage/aufnehmen-uhr.png)

Du kochst nach Gefühl, und Waage und Styr schreiben mit.

1. In den Werkzeugen **Aufnehmen** antippen.
2. Etwas auflegen. Der Knopf nimmt den vorgeschlagenen Namen, **Andere** zeigt mehr. Danach geht die Waage auf null, für die nächste Zutat in derselben Schüssel.
3. Wählen, was damit passiert, etwa **Anbraten**. Die Uhr läuft.
4. **Schritt fertig** oder gleich die nächste Zutat auflegen. Was allein weiterläuft, steht klein über der Zahl.
5. **Beenden**, dann **Alles runden** oder **Genau lassen**.

**Zutat dazu** trägt ein, was sich nicht wiegen lässt, etwa 2 EL Olivenöl. **Rückgängig** nimmt den letzten Handgriff zurück. Das Telefon zeigt dieselbe Aufnahme und macht die Fotos.

**Aufnehmen** in einem Rezept unter **Entdecken** kocht es nach. Was anders war, steht danach am Telefon zum Übernehmen.

Am Telefon geht das alles auch ohne Waage: [Rezepte beim Kochen aufnehmen](/rezepte-aufnehmen/).

## Aktualisieren

![Einstellungen der Waage mit Fassung: 1.0.1 laden, Kürzel und Gesten und Standardeinheit](/bilder/waage/einstellungen-neue-fassung.png)

Neue Firmware lädt man in Styr unter Einstellungen › **Waagen** hoch. Die Waagen holen sie von dort, nie aus dem Internet.

- Unter Einstellungen › **Fassung** zeigt die Waage dann etwa „1.0.1 laden“. Ein Tipp lädt sie, sobald es passt.
- Sonst lädt sie nachts zwischen 2 und 5 Uhr von selbst.
- Es passt, wenn die Platte leer ist, niemand kocht, keine Bitte vom Telefon offen ist und die Waage am Netzteil hängt oder der Akku mindestens 30 % hat.
- Nach dem Neustart läuft die neue Fassung auf Probe. Kommen Anzeige, Wägezelle und Verbindung zu Styr nicht binnen fünf Minuten zusammen, startet die alte Fassung wieder, und die neue bleibt 24 Stunden liegen.
- Die Waage lädt nur eine neuere Fassung als ihre eigene. **Zurückziehen** in Styr hält eine Fassung von den Waagen fern, die sie noch nicht haben.

## Akku und Neustart

Die Waage läuft mit einem Akku und lädt über USB-C. Geladen wird nur zwischen etwa 3 und 43 °C. Ist es kälter oder wärmer, zeigt sie „Zu warm oder zu kalt zum Laden“ und lädt weiter, sobald die Temperatur wieder passt.

Hängt die Waage, startet ein Taster hinter dem kleinen Loch in der Rückwand sie neu. Dazu mit einer Büroklammer kurz hineindrücken. Einstellungen und Kopplung bleiben dabei erhalten.
