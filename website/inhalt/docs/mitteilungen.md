---
titel: Mitteilungen auf dem iPhone
nav: Mitteilungen
beschreibung: Styr auf den Home-Bildschirm legen und Mitteilungen einschalten. Voraussetzungen, welche Mitteilungen es gibt und was tun, wenn keine ankommen.
reihe: 11
---

# Mitteilungen auf dem iPhone

Styr schickt Mitteilungen über Web Push. Auf iPhone und iPad geht das nur in der App vom Home-Bildschirm, nicht in einem Safari-Tab.

## Voraussetzungen

- Styr ist über HTTPS erreichbar ([Installation](/installation/#https)).
- iOS oder iPadOS 16.4 oder neuer.
- Auf dem Server gibt es VAPID-Schlüssel. Mit der Compose-Datei aus der Installation entstehen sie beim ersten Start von selbst. Fehlen sie, läuft Styr ohne Mitteilungen.

## Einschalten

1. Styr in Safari öffnen und anmelden.
2. Im Teilen-Menü **Zum Home-Bildschirm**.
3. Styr vom Home-Bildschirm öffnen und noch einmal anmelden. Die App hat eigene Cookies.
4. Einstellungen › **Mitteilungen**, unter **Dieses Gerät** den Schalter **Mitteilungen hier** einschalten und die Rückfrage von iOS erlauben.
5. Mit **Probemitteilung senden** prüfen, ob es ankommt.

Der Schalter gilt für das Gerät. Welche Mitteilungen kommen, gilt für die Person auf allen ihren Geräten. Am Computer geht dasselbe in jedem Browser mit Web Push.

**Ein dauerhaft dunkles Symbol** gibt es auf Wunsch. Öffne in Safari die Adresse von Styr
mit `/dunkel/akzent.html` am Ende. Wähle „Akzent“ oder „Ganz in Farbe“ und tippe dann auf
**Teilen › Zum Home-Bildschirm**. Dieser Eintrag bleibt auch im hellen Stil dunkel.
Dein bisheriger Eintrag bleibt erhalten. Prüfe Anmeldung und Mitteilungen im neuen Eintrag.

## Welche Mitteilungen es gibt

Beide sind aus, bis man sie selbst einschaltet:

- **Morgens, was es heute gibt:** höchstens eine Mitteilung am Morgen, zu einer selbst gewählten Viertelstunde zwischen 5 und 11 Uhr. Sie sagt, was heute auf dem Essensplan steht, was dafür noch fehlt und was heute oder morgen abläuft. Ein MHD aus dem Strichcode zählt dabei nicht. Ist nichts geplant und läuft nichts ab, kommt nichts.
- **Wenn beim Kochen ein Timer um ist:** im Kochmodus, für alle, die das Rezept gerade mitkochen. Ein gesperrtes iPhone hält die Seite an und klingelt sonst nicht.

Eine Zahl am App-Symbol gibt es nicht.

## Wenn nichts ankommt

- Steht unter **Dieses Gerät** ein Hinweis, sagt er, was fehlt: die App vom Home-Bildschirm, ein Browser mit Web Push oder die Schlüssel auf dem Server.
- **Abgelehnt** lässt sich nur in den Einstellungen des Geräts zurücknehmen: Einstellungen › Mitteilungen › Styr.
- Nach einem Umzug auf einen neuen Server ohne das Volume `geheim` passen die Schlüssel nicht mehr. Dann auf jedem Gerät die Mitteilungen aus- und wieder einschalten.
