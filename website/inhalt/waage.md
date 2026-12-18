---
titel: Styr-Waage: Küchenwaage für Styr
beschreibung: Eine Küchenwaage, die über WLAN mit dem eigenen Styr-Server spricht. Sie zeigt beim Kochen, was abzuwiegen ist, und wiegt den Vorrat nach. Ein Entwurf, noch nicht gebaut.
og: waage/og.jpg
og_alt: Rendering der Styr-Waage in Graphit mit Display und Drehknopf
zeichen: waage
---

# Styr-Waage

<p class="vorspann">Eine Küchenwaage, die mit deinem Styr spricht. Beim Kochen zeigt sie, was abzuwiegen ist. Im Vorrat wiegt sie nach, wie viel Mehl noch da ist.</p>

<!-- auftakt -->

Die Waage ist ein Entwurf. Gebaut ist noch keine, bestellt ist nichts, gemessen auch nichts. Die Bilder sind Renderings, keine Fotos. Auch der Teil von Styr, der mit der Waage spricht, ist noch nicht in Styr enthalten.

![Styr-Waage in Graphit, schräg von vorn: oben die Wiegeplatte, vorn die geneigte Front mit Display und Drehknopf](/bilder/waage/studio-dreiviertel-graphit.jpg)

## Auf dem Display

![Display mit dem Gewicht 248 g](/bilder/waage/wiegen.png "**Wiegen** Ohne Netz und ohne Styr bleibt sie eine Küchenwaage mit Tara.")
![Display im Kochmodus: Ring um 320 g, daneben Mehl von 500 g, Weiter und Zurück](/bilder/waage/kochen-ziel.png "**Kochen** Der Ring zeigt, wie viel von der Zutat schon in der Schüssel ist.")
![Display mit Mehl Type 405, 812 g, bisher 1000 g und dem Knopf Übernehmen](/bilder/waage/vorrat.png "**Vorrat** Ein Druck auf den Knopf übernimmt das Gewicht als neuen Bestand.")

Diese drei Anzeigen sind keine Renderings. Die Firmware hat sie selbst gezeichnet, im Simulator auf dem Rechner.

## Mit Styr

Die Waage verbindet sich über WLAN direkt mit deinem Styr-Server. Es gibt keine Cloud, keine App und kein Konto bei einem Hersteller. Eingerichtet wird am Display: WLAN wählen, die Adresse von Styr eintippen, den Koppelcode aus Styr eingeben.

- **Kochen:** Hat ein Schritt Zutaten in Gramm, zeigt die Waage Ziel und Stand. Weiter und Zurück blättern das Rezept in Styr auf allen Geräten.
- **Vorrat:** Am Telefon tippt man bei einer Zeile auf **Mit der Waage wiegen** und legt die Packung auf. Gebucht wird erst, wenn jemand das Gewicht übernimmt. Die Waage selbst bucht nichts.
- **Aktualisieren:** Neue Firmware kommt von deinem Styr-Server, nachts oder auf einen Tipp. Läuft die neue Fassung nicht sauber an, startet wieder die alte.

## Aufbau

![Zwei Styr-Waagen auf einer Arbeitsplatte, links in Graphit, rechts in Weiß mit dem Vorratsauftrag für Mehl auf dem Display](/bilder/waage/kueche-beide-farben.jpg)

<dl class="daten">
<dt>Display</dt><dd>4,3 Zoll mit Touch, 800&nbsp;×&nbsp;480 Pixel, in einer um 30° geneigten Front</dd>
<dt>Bedienung</dt><dd>Drehknopf mit Taster neben dem Display</dd>
<dt>Wiegen</dt><dd>bis 5 kg in Schritten von 1 g</dd>
<dt>Strom</dt><dd>Akku, geladen über USB-C</dd>
<dt>Funk</dt><dd>WLAN direkt zum eigenen Styr-Server</dd>
<dt>Gehäuse</dt><dd>11 Teile aus PETG, gedruckt ohne Stützen auf einem Druckbett von 300&nbsp;×&nbsp;300&nbsp;mm</dd>
<dt>Platinen</dt><dd>zwei, bestückt bei JLCPCB</dd>
<dt>Farben</dt><dd>Graphit und Weiß (RAL 9003)</dd>
</dl>

Die Fugen liegen bündig und haben innen eine Lippe. Spritzer und Übergelaufenes von oben laufen nicht ins Gehäuse. Unter den Wasserhahn gehört die Waage nicht.

{{waage-baudaten}}

Wie Koppeln, Wiegen, Kochen und Aktualisieren im Einzelnen gehen, steht in der [Doku zur Waage](https://docs.sty.re/waage/).
