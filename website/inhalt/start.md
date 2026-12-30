---
titel: Styr: Einkaufsliste, Vorrat, Essensplan und Rezepte
beschreibung: Styr ist eine selbst gehostete App für den Haushalt mit Einkaufsliste, Vorrat, Essensplan und Rezepten.
---

# Styr

<p class="spruch">Der Haushalt im Griff.</p>

Einkaufsliste, Vorrat, Essensplan und Rezepte für alle im Haushalt, in Home Assistant oder auf deinem eigenen Server.

<div class="wege"><a class="knopf" href="https://my.home-assistant.io/redirect/supervisor_addon/?addon=caed59fb_styr&amp;repository_url=https%3A%2F%2Fgithub.com%2Fsty-re%2Fstyr-homeassistant">In Home Assistant hinzufügen</a><a href="#installieren">Mit Docker installieren</a><a href="https://docs.sty.re/">Doku</a><a href="https://github.com/sty-re/styr">Quellcode auf GitHub</a></div>

<!-- auftakt -->

![Startseite Heute mit dem Essen des Tages und dem, was dafür fehlt](bild:heute "**Heute** Was es zu essen gibt, was dafür fehlt und was im Vorrat zur Neige geht.")
![Einkaufsliste nach Abteilungen des Ladens geordnet](bild:liste "**Einkaufsliste** Eine Liste für alle. Wer abhakt, hakt es für alle ab.")
![Vorrat nach Orten mit Mengen und Mindestmengen](bild:vorrat "**Vorrat** Was zur Neige geht, kommt mit einem Tipp auf die Liste.")
![Essensplan der Woche mit der Spalte Noch besorgen](bild:essen "**Essensplan** Rechnet die Woche gegen den Vorrat und sagt, was noch fehlt.")
![Rezeptseite mit Zutaten und Zubereitung](bild:rezept "**Rezepte** Zeigen, was sich mit dem Vorrat kochen lässt, und rechnen auf deine Portionen um.")
![Kochmodus mit einem Schritt, seinen Zutaten und einem Timer](bild:kochen "**Kochmodus** Schritt für Schritt, mit Timern, auf mehreren Geräten zugleich.")

## Rezepte

Ein Rezept besteht aus Schritten, jeder mit Satz, Zutaten, Zeit und Foto. Du tippst es ein, holst es von einer Rezeptseite im Netz oder [nimmst es beim Kochen auf](https://docs.sty.re/rezepte-aufnehmen/). Der Zeitplan rechnet von der Essenszeit zurück und zeigt, was nebeneinander läuft.

![Zeitplan der Lasagne am Rechner: Schritte auf einer Uhr von 17:15 bis 19:00, getrennt nach Hände, Herd und Ofen](bild:zeitplan)

Styr kann ein Rezept auch [vom Foto lesen oder aufschreiben, was du sagst](https://docs.sty.re/rezepte-lesen-lassen/). Dafür braucht es einen eigenen Schlüssel bei Anthropic oder OpenAI oder einen eigenen Server. Ohne ist es aus. Mehr zu [Rezepten](https://docs.sty.re/rezepte/).

## Installieren

Am einfachsten läuft Styr als App in Home Assistant OS. Der Knopf fügt Styr im App-Store hinzu. Die App bringt ihre eigene Datenbank, eine Seite für die Seitenleiste und die Integration mit.

<div class="wege"><a class="knopf" href="https://my.home-assistant.io/redirect/supervisor_addon/?addon=caed59fb_styr&amp;repository_url=https%3A%2F%2Fgithub.com%2Fsty-re%2Fstyr-homeassistant">In Home Assistant hinzufügen</a><a href="https://docs.sty.re/home-assistant/">Mehr zu Home Assistant</a></div>

Ohne Home Assistant kommt Styr als Docker-Abbild mit einer Compose-Datei. Auf einem Server mit Docker reichen vier Zeilen. In die dritte kommt die Adresse deines Servers:

```sh
mkdir -p styr/sicherungen && cd styr
curl -O https://raw.githubusercontent.com/sty-re/styr/main/docker/docker-compose.yml
echo 'ORIGIN=http://192.168.1.20:3000' >> .env
docker compose up -d
```

Danach läuft Styr auf Port 3000, und die erste Person legt ihr Konto an. Datenbank-Passwort und Schlüssel für Mitteilungen entstehen beim ersten Start von selbst. Für die App auf dem Home-Bildschirm braucht Styr HTTPS. Wie das geht, steht in der [Anleitung zur Installation](https://docs.sty.re/installation/).

## Anmelden

Styr hat eigene Konten mit Passwort. Wer schon einen Anbieter für Single Sign-on betreibt, meldet sich über OpenID Connect an, etwa mit [Authentik, Keycloak oder Pocket ID](https://docs.sty.re/anmeldung-oidc/). Weitere Personen kommen über einen Einladungslink dazu.

## Styr-Waage

![Zwei Styr-Waagen auf einer Arbeitsplatte, links in Graphit, rechts in Weiß mit dem Vorratsauftrag für Mehl auf dem Display](/bilder/waage/kueche-beide-farben.jpg)

Eine Küchenwaage, die mit Styr spricht. Beim Kochen zeigt sie, was abzuwiegen ist, oder schreibt mit, was du hineingibst. Im Vorrat wiegt sie nach, wie viel noch da ist. Sie ist ein Entwurf, gebaut ist noch keine, das Bild ist ein Rendering. [Mehr zur Waage](/waage/)

## Mehr

- [Scanstation](https://docs.sty.re/scanstation/): ein Tablet mit Handscanner am Vorratsregal bucht, was herausgenommen und eingeräumt wird.
- [Siri und Kurzbefehle](https://docs.sty.re/kurzbefehle-und-api/): „Auf die Liste“ trägt ein, ohne die App zu öffnen.
- [Terminal und Assistenten](https://docs.sty.re/terminal-und-assistenten/): Styr mit dem Programm `styr` bedienen, oder über MCP mit einem Assistenten wie Claude.
- [Home Assistant](https://docs.sty.re/home-assistant/): Einkaufsliste als To-do-Liste, Essensplan als Kalender, Vorrat als Sensoren, Aktionen und Assist.
