<p align="center">
  <img src="docs/bilder/symbol-rund.svg" width="88" alt="Styr-Symbol">
</p>

<h1 align="center">Styr</h1>

<p align="center"><b>Der Haushalt im Griff.</b><br>
Einkaufsliste, Vorrat, Essensplan und Rezepte für alle im Haushalt,<br>
selbst gehostet, als App auf iPhone und iPad.</p>

<p align="center">
  <a href="https://sty.re">sty.re</a> ·
  <a href="https://docs.sty.re">Doku</a> ·
  <a href="https://docs.sty.re/installation/">Installation</a> ·
  <a href="https://github.com/sty-re">Alle Teile</a>
</p>

<table align="center">
  <tr>
    <td align="center" width="20%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="website/bilder/heute-dunkel.png">
        <img src="website/bilder/heute-hell.png" width="150" alt="Heute: das Essen des Tages und was dafür fehlt">
      </picture><br><b>Heute</b>
    </td>
    <td align="center" width="20%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="website/bilder/liste-dunkel.png">
        <img src="website/bilder/liste-hell.png" width="150" alt="Einkaufsliste nach Abteilungen des Ladens">
      </picture><br><b>Einkaufsliste</b>
    </td>
    <td align="center" width="20%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="website/bilder/vorrat-dunkel.png">
        <img src="website/bilder/vorrat-hell.png" width="150" alt="Vorrat nach Orten mit Mindestmengen">
      </picture><br><b>Vorrat</b>
    </td>
    <td align="center" width="20%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="website/bilder/essen-dunkel.png">
        <img src="website/bilder/essen-hell.png" width="150" alt="Essensplan der Woche mit dem, was noch fehlt">
      </picture><br><b>Essensplan</b>
    </td>
    <td align="center" width="20%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="website/bilder/kochen-dunkel.png">
        <img src="website/bilder/kochen-hell.png" width="150" alt="Kochmodus mit einem Schritt, seinen Zutaten und einem Timer">
      </picture><br><b>Kochmodus</b>
    </td>
  </tr>
</table>

## Was Styr kann

- **Heute:** Styr öffnet mit dem Essen des Tages, dem, was dafür fehlt, und dem, was im Vorrat zur Neige geht.
- **Einkaufsliste:** eine Liste für alle, nach Abteilungen des Ladens geordnet. Wer abhakt, hakt es für alle ab, ohne Neuladen.
- **Vorrat:** Bestände nach Orten, mit Mindestmengen und Haltbarkeit. Was zur Neige geht, kommt mit einem Tipp auf die Liste. Strichcodes liest die Kamera oder eine [Scanstation](https://docs.sty.re/scanstation/) am Regal, Kassenbons liest [Kvit](#rund-um-styr).
- **Essensplan:** rechnet die Woche gegen den Vorrat und sagt, was noch zu besorgen ist.
- **Rezepte:** zeigen, was sich mit dem Vorrat kochen lässt. Schritt für Schritt schreiben, von Rezeptseiten holen oder beim Kochen [aufnehmen](https://docs.sty.re/rezepte-aufnehmen/), mit Fotos, Portionen und Zeitplan. Kochmodus mit Timern auf mehreren Geräten zugleich.
- **Mitteilungen:** morgens, was es zu essen gibt, was fehlt und was bald abläuft, und wenn beim Kochen ein Timer um ist.
- **Für alle im Haushalt:** eigene Konten mit Passwort oder Anmeldung über [OpenID Connect](https://docs.sty.re/anmeldung-oidc/), weitere Personen per Einladungslink.
- **Anbindungen:** [Home Assistant](https://docs.sty.re/home-assistant/), [Siri und Kurzbefehle](https://docs.sty.re/kurzbefehle-und-api/), [Terminal und Assistenten](https://docs.sty.re/terminal-und-assistenten/) und eine offene API.

Styr läuft im Browser und als App auf dem Home-Bildschirm von iPhone und
iPad, ohne App Store. Die Oberfläche ist deutsch.

## Installieren

**In Home Assistant OS** läuft Styr als App mit eigener Datenbank. Schalte
nach dem Installieren **In Seitenleiste anzeigen** ein, starte die App und
öffne Styr einmal dort. Für die Integration starte Home Assistant
anschließend neu und bestätige unter **Einstellungen › Geräte & Dienste**
den entdeckten Eintrag **Styr**.

[![Styr in Home Assistant hinzufügen](https://my.home-assistant.io/badges/supervisor_addon.svg)](https://my.home-assistant.io/redirect/supervisor_addon/?addon=caed59fb_styr&repository_url=https%3A%2F%2Fgithub.com%2Fsty-re%2Fstyr-homeassistant)

Läuft [Kvit](https://github.com/bryggers/kvit-homeassistant) auf demselben
Home Assistant, kannst du [beide Apps unter Einstellungen › Verbindungen
koppeln](docs/kassenbon.md#mit-kvit-verbinden). Der Styr-Port bleibt geschlossen.

Mehr dazu in [styr-homeassistant](https://github.com/sty-re/styr-homeassistant)
und unter [docs.sty.re/home-assistant](https://docs.sty.re/home-assistant/).

**Mit Docker Compose** auf einem eigenen Server, Docker ab 24 und Compose ab 2.20:

```sh
mkdir -p styr/sicherungen && cd styr
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/sty-re/styr/main/docker/docker-compose.yml
touch .env && chmod 600 .env
```

**Nur bei Zugriff von einem anderen Gerät** die Browseradresse vor dem Start
in `.env` eintragen. Ersetze die Beispiel-IP durch die Adresse deines Servers.

```sh
echo 'ORIGIN=http://192.168.1.20:3000' >> .env
```

Starte Styr anschließend mit Docker Compose.

```sh
docker compose up -d --wait --wait-timeout 420
```

Öffne genau die Adresse aus `ORIGIN` und lege gleich das erste Konto an.
Öffnest du Styr direkt auf dem Server, verwende `http://localhost:3000`. Bei einem anderen `STYR_PORT` nimmt
Compose ohne `ORIGIN` den gewählten Port auf localhost.
Datenbank-Passwort und Schlüssel für Mitteilungen entstehen beim ersten
Start von selbst. Das Abbild `ghcr.io/sty-re/styr` gibt es für amd64 und
arm64.

Für die App auf dem Home-Bildschirm und für Mitteilungen braucht Styr
HTTPS. Wie das mit einem Proxy oder mit Tailscale geht, steht in der
[Anleitung zur Installation](https://docs.sty.re/installation/#https).

## Betrieb

| Thema | Doku |
|---|---|
| Erstes Konto und Einladungen | [docs.sty.re/erstes-konto](https://docs.sty.re/erstes-konto/) |
| Anmeldung mit Authentik, Keycloak oder Pocket ID | [docs.sty.re/anmeldung-oidc](https://docs.sty.re/anmeldung-oidc/) |
| Alle Einstellungen | [docs.sty.re/umgebungsvariablen](https://docs.sty.re/umgebungsvariablen/) |
| Sicherung und Wiederherstellung | [docs.sty.re/sicherung](https://docs.sty.re/sicherung/) |
| Aktualisieren | [docs.sty.re/aktualisieren](https://docs.sty.re/aktualisieren/) |
| Sicherheit | [docs.sty.re/sicherheit](https://docs.sty.re/sicherheit/) |

Freiwillige Teile wie Home Assistant, Open Food Facts, Scanstationen und
[Rezepte lesen lassen](https://docs.sty.re/rezepte-lesen-lassen/) sind aus, bis sie eingerichtet sind. Die Oberfläche zeigt nur, was
eingeschaltet ist.

## Entwickeln

Styr ist eine SvelteKit-App mit PostgreSQL und Drizzle. Zum Entwickeln
braucht es weder einen Postgres-Server noch einen Anmeldedienst: PGlite
ersetzt die Datenbank, und eine Schein-Anmeldung meldet ohne Passwort an.

```sh
cd app
npm ci
cp .env.lokal.example .env
mkdir -p .lokal
npm run dev:db          # läuft weiter, zweites Terminal für den Rest
npm run db:migrate
npm run db:testdaten
npm run dev             # http://127.0.0.1:5176
```

Vor einem Pull Request müssen `npm run check`, `npm run build` und
`npm test` durchlaufen. Alles Weitere, auch zu Sprache und
Oberflächentests, steht unter [Mitwirken](https://docs.sty.re/mitwirken/).

| Ordner | Inhalt |
|---|---|
| [app/](app/) | Die App: SvelteKit, Datenbankschema, Migrationen, Tests, Dockerfile |
| [docker/](docker/) | Compose-Datei, Beispiel mit Tailscale |
| [docs/](docs/) | Entwicklerdoku: Architektur, API, Gestaltung |
| [website/](website/) | Quellen von [sty.re](https://sty.re) und [docs.sty.re](https://docs.sty.re) |

## Rund um Styr

- [styr-homeassistant](https://github.com/sty-re/styr-homeassistant): App und Integration für Home Assistant
- [styr-waage](https://github.com/sty-re/styr-waage): eine Küchenwaage, die mit Styr spricht (Entwurf)
- [Kvit](https://github.com/bryggers/kvit): App für Post und Rechnungen aus Paperless-ngx, räumt auch [Kassenbons](docs/kassenbon.md) in den Vorrat

## Lizenz

AGPL-3.0-or-later, siehe [LICENSE](LICENSE). Die Lizenzen der
Abhängigkeiten, Symbole und Fotos stehen in [docs/lizenzen.md](docs/lizenzen.md).
