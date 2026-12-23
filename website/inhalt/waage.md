---
titel: Styr-Waage: Küchenwaage für Styr
beschreibung: Eine Küchenwaage, die über WLAN mit dem eigenen Styr-Server spricht. Sie zeigt beim Kochen, was abzuwiegen ist, blättert in den Rezepten und wiegt den Vorrat nach. Ein Entwurf, noch nicht gebaut, die Oberfläche läuft schon im Browser.
og: waage/og.jpg
og_alt: Rendering der Styr-Waage in Graphit mit Display und Drehknopf
---

# Styr-Waage

<p class="vorspann">Eine Küchenwaage, die mit deinem Styr spricht. Beim Kochen zeigt sie, was abzuwiegen ist. Im Vorrat wiegt sie nach, wie viel Mehl noch da ist.</p>

Die Waage ist ein Entwurf. Gebaut ist noch keine, bestellt ist nichts, gemessen auch nichts. Die Bilder sind Renderings, keine Fotos. Der Teil von Styr, der mit der Waage spricht, ist in Styr enthalten und wird mit `WAAGEN=an` eingeschaltet. Mit einer echten Waage geprüft ist er noch nicht.

![Styr-Waage in Graphit, schräg von vorn: oben die Wiegeplatte, vorn die geneigte Front mit Display und Drehknopf](/bilder/waage/studio-dreiviertel-graphit.jpg)

## Ausprobieren

Hier läuft die Firmware der Waage im Browser, derselbe Code wie auf dem Gerät. Tippen geht auf dem Display, der Knopf dreht mit Mausrad, Ziehen am Rand oder den Pfeiltasten und drückt mit Klick, Enter oder Leertaste. Gewicht legst du mit dem Regler auf. Styr ist hier nur gespielt, mit acht Beispielrezepten.

Ein Rezept aufnehmen geht hier auch: auf den Strich unten in der Mitte tippen, dann auf **Aufnehmen**. Gewicht auflegen, benennen und wählen, was damit passiert. Das fertige Rezept steht danach unter **Entdecken**.

<div class="demo"><iframe src="/waage/demo/" title="Styr-Waage zum Ausprobieren" loading="lazy" allow="autoplay"></iframe></div>

<p class="demo-link"><a href="/waage/demo/">Im ganzen Fenster öffnen</a></p>

## Auf dem Display

![Display mit dem Gewicht 248 g, oben links Entdecken](/bilder/waage/wiegen.png "**Wiegen** Ohne Netz und ohne Styr bleibt sie eine Küchenwaage mit Tara.")
![Display im Kochmodus: Mehl, 320 g von 500 g, noch 180 g, darunter Zurück, Beenden, ein Timer und Weiter](/bilder/waage/kochen-ziel.png "**Kochen** Die Fläche füllt sich, je mehr von der Zutat in der Schüssel ist.")
![Display mit Mehl Type 405, 812 g, bisher 1000 g und dem Knopf Übernehmen](/bilder/waage/vorrat.png "**Vorrat** Ein Druck auf den Knopf übernimmt das Gewicht als neuen Bestand.")

Diese Anzeigen sind keine Renderings. Die Firmware hat sie selbst gezeichnet, im Simulator auf dem Rechner.

## Mit Styr

Die Waage verbindet sich über WLAN direkt mit deinem Styr-Server. Es gibt keine Cloud, keine App und kein Konto bei einem Hersteller. Eingerichtet wird am Display: WLAN wählen, die Adresse von Styr eintippen, den Koppelcode aus Styr eingeben.

- **Entdecken:** Die Rezepte aus Styr lassen sich an der Waage durchblättern und ansehen, mit Foto, Zutaten und Schritten. **Kochen** startet das Rezept, **Beenden** schließt es in Styr wieder. Das geht auch ohne Telefon in der Hand, etwa für Kinder.
- **Kochen:** Hat ein Schritt Zutaten in Gramm, zeigt die Waage Ziel und Stand. Weiter und Zurück blättern das Rezept in Styr auf allen Geräten.
- **Aufnehmen:** Nach Gefühl kochen, und ein Rezept entsteht. Auflegen, den vorgeschlagenen Namen mit dem Knopf nehmen, wählen, was damit passiert, und die Uhr läuft. Fotos macht das Telefon. Es geht dort auch [ganz ohne Waage](https://docs.sty.re/rezepte-aufnehmen/).
- **Vorrat:** Am Telefon tippt man bei einer Zeile auf **Mit der Waage wiegen** und legt die Packung auf. Gebucht wird erst, wenn jemand das Gewicht übernimmt. Die Waage selbst bucht nichts.
- **Aktualisieren:** Neue Firmware kommt von deinem Styr-Server, nachts oder auf einen Tipp. Läuft die neue Fassung nicht sauber an, startet wieder die alte.

![Entdecken: Pizzateig mit Foto, 45 Minuten, 4 Portionen](/bilder/waage/entdecken-liste.png)
![Rezept Pizzateig mit fünf Zutaten, darunter Zurück, Schritte, Aufnehmen und Kochen](/bilder/waage/entdecken-rezept.png)
![Erster Schritt des Pizzateigs mit Foto und Text](/bilder/waage/entdecken-schritt.png)

![Aufnehmen: Was ist das? 503 g, vorgeschlagen sind Hackfleisch, Mehl und Zucker](/bilder/waage/aufnehmen-was.png)
![Aufnehmen: Und jetzt? Zur Wahl stehen Anbraten, Mischen, Köcheln, Kneten, Schneiden und Backen](/bilder/waage/aufnehmen-verb.png)
![Aufnehmen: Anbraten läuft seit 8:12, darunter Rückgängig, Zutat dazu und Schritt fertig](/bilder/waage/aufnehmen-uhr.png)

## Ohne Styr

- **Einheiten:** g, kg, ml für Wasser und Milch, oz.
- **Zuwiegen:** bis zu zwölf Zutaten nacheinander in dieselbe Schüssel, jede für sich tariert, mit Gesamtsumme.
- **Küchentimer:** läuft beim Wiegen weiter. Ist die Zeit um, klingelt die Waage, auch bei einem Timer aus dem Rezept in Styr.
- **Stückzählen** und **Bäckerprozente:** einmal eine Referenz auflegen, dann zeigt sie Stück oder Prozent vom Mehl.
- **Kürzel und Gesten:** Knopf kurz und lang, Drehen, Doppeltipp und Wischen in vier Richtungen lassen sich frei belegen.
- **Ton:** dezente Töne bei Tara, erreichtem Ziel und Fehler, dazu der Timeralarm. Lautstärke, Rückmeldungen und Timerton sind getrennt schaltbar.

![Zuwiegen: vierte Zutat mit 145 g, Gesamt 637 g](/bilder/waage/zuwiegen.png)
![Stückzählen: 10 Stück als Referenz, je 12,5 g](/bilder/waage/stueck.png)
![Küchentimer mit 3:14, darunter Abbrechen und Pause, oben Löschen](/bilder/waage/timer-laeuft.png)

## Aufbau

![Zwei Styr-Waagen auf einer Arbeitsplatte, links in Graphit, rechts in Weiß mit dem Vorratsauftrag für Mehl auf dem Display](/bilder/waage/kueche-beide-farben.jpg)

<dl class="daten">
<dt>Display</dt><dd>4,3 Zoll mit Touch, 800&nbsp;×&nbsp;480 Pixel, in einer um 30° geneigten Front</dd>
<dt>Bedienung</dt><dd>Drehknopf mit Taster neben dem Display</dd>
<dt>Wiegen</dt><dd>bis 5 kg in Schritten von 1 g</dd>
<dt>Ton</dt><dd>kleiner Lautsprecher hinter Schlitzen im Boden</dd>
<dt>Strom</dt><dd>Akku, geladen über USB-C, nur zwischen etwa 3 und 43&nbsp;°C</dd>
<dt>Neustart</dt><dd>eigener Taster hinter einem kleinen Loch in der Rückwand, mit einer Büroklammer</dd>
<dt>Funk</dt><dd>WLAN direkt zum eigenen Styr-Server</dd>
<dt>Gehäuse</dt><dd>11 Teile aus PETG, gedruckt ohne Stützen auf einem Druckbett von 300&nbsp;×&nbsp;300&nbsp;mm</dd>
<dt>Platinen</dt><dd>zwei, bestückt bei JLCPCB</dd>
<dt>Farben</dt><dd>Graphit und Weiß (RAL 9003)</dd>
</dl>

Die Fugen liegen bündig und haben innen eine Lippe. Spritzer und Übergelaufenes von oben laufen nicht ins Gehäuse. Unter den Wasserhahn gehört die Waage nicht.

![Styr-Waage in Graphit von hinten unten: vier Füße, die Lautsprecherschlitze, an der Rückwand USB-C und das Loch für den Neustart](/bilder/waage/studio-hinten-unten-graphit.jpg)

{{waage-baudaten}}

Wie Koppeln, Wiegen, Kochen und Aktualisieren im Einzelnen gehen, steht in der [Doku zur Waage](https://docs.sty.re/waage/).
