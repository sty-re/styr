---
titel: Installation mit Docker Compose
nav: Installation mit Docker
beschreibung: Styr mit Docker Compose starten, was beim ersten Start passiert, die Adresse in ORIGIN und HTTPS über einen Reverse-Proxy oder Tailscale.
reihe: 2
---

# Installation mit Docker Compose

Mit Home Assistant OS geht es einfacher: Styr läuft dann als App in Home Assistant, siehe [Home Assistant](/home-assistant/). Diese Seite ist für einen eigenen Server mit Docker.

Styr besteht aus drei Containern für App, PostgreSQL und Sicherung. Alle drei stehen in einer Compose-Datei, das fertige Abbild liegt unter `ghcr.io/sty-re/styr` für amd64 und arm64.

## Voraussetzungen

- Ein Linux-Server mit 64 Bit, Docker Engine ab 24 und dem Compose-Plugin ab 2.20. `docker version` und `docker compose version` zeigen beide. Fehlt ein Befehl oder ist eine Fassung zu alt, nimm Docker aus dem [Paketverzeichnis von Docker](https://docs.docker.com/engine/install/). Das Snap-Paket, das Ubuntu beim Installieren anbietet, findet die Dateien nur im eigenen Home-Ordner. Woanders heißt es „no configuration file provided: not found“. Statt der Befehlszeile gehen auch [Portainer oder Dockge](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#mit-portainer-oder-dockge).
- Eine Adresse, unter der Styr erreichbar ist. Für die App auf dem Home-Bildschirm, Mitteilungen und die Kamera braucht es HTTPS, siehe [unten](#https).

## Starten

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

Öffne genau die Adresse aus [ORIGIN](#origin). Läuft der Browser auf dem Server selbst, öffne `http://localhost:3000`. Die erste Person, die die Seite öffnet, legt das erste Konto an ([Erstes Konto](/erstes-konto/)). Öffne die Seite deshalb gleich nach dem Start selbst.

Ob alles läuft, zeigt das Log:

```sh
docker compose logs -f styr
```

## Was beim ersten Start passiert

1. Der Datenbank-Dienst legt ein zufälliges Passwort in das Volume `geheim` (`/geheim/db_passwort`) und richtet Postgres damit ein.
2. Styr baut daraus die Verbindung zur Datenbank und erzeugt die Schlüssel für Web Push (`/geheim/vapid.json`).
3. Styr spielt die Migrationen ein. Bricht eine ab, startet der Container nicht.
4. Der Server startet auf Port 3000.

Geht dabei der Rechner aus und Styr kommt danach nicht hoch, führst du `docker compose up -d` noch einmal aus. Hilft das nicht, startest du den Rechner neu und versuchst es wieder. Bringt auch das nichts, fängst du mit `docker compose down -v` von vorn an. Das löscht alles, was schon in Styr steht.

Für das Erzeugen der Passwörter und Schlüssel darf die `.env` leer bleiben. Die Daten liegen in den Volumes `postgres` und `geheim`. Das Volume `geheim` gehört in jede [Sicherung](/sicherung/): Ohne die VAPID-Schlüssel müssen nach einer Wiederherstellung alle Geräte die Mitteilungen neu einschalten.

## Einstellungen in der .env

Werte setzt du in einer Datei `.env` neben der `docker-compose.yml`. Danach mit `docker compose up -d` neu starten.

```env
# Die Adresse, unter der Styr im Browser aufgerufen wird
ORIGIN=https://styr.example.org
# Port auf dem Host (Standard 3000)
STYR_PORT=3000
# Zeitzone: „Heute“ wechselt um Mitternacht in dieser Zone
TZ=Europe/Berlin
```

Die App bekommt alle Werte aus dieser Datei, auch für OIDC und Home Assistant. Schütze sie mit `chmod 600 .env`. Alle Variablen stehen unter [Umgebungsvariablen](/umgebungsvariablen/).

### ORIGIN

`ORIGIN` ist die Adresse, unter der Styr im Browser aufgerufen wird, ohne Schrägstrich am Ende. Styr nimmt Formulare nur von dieser Adresse an. Ohne Angabe verwendet Compose `http://localhost` mit dem gewählten Host-Port, standardmäßig `http://localhost:3000`. Bei `STYR_PORT=127.0.0.1:13000` ist das `http://localhost:13000`. Mit dieser Bindung ist der Port nur auf dem Server selbst erreichbar. Rufst du Styr unter einer anderen Adresse auf, etwa `http://192.168.1.20:3000`, scheitert schon das Anlegen des ersten Kontos, bis `ORIGIN` darauf gesetzt ist. Die Anmeldeseite sagt das und nennt die Zeile, die fehlt. Im Ordner mit der `docker-compose.yml`:

```sh
echo 'ORIGIN=http://192.168.1.20:3000' >> .env
docker compose up -d
```

### Eigene Datenbank

Wer ein vorhandenes Postgres nutzt, setzt `DATABASE_URL` in der `.env` und entfernt `db`, `sicherung` und die Abhängigkeit `depends_on` der App.

```env
DATABASE_URL=postgres://styr:passwort@db.example.org:5432/styr
```

## HTTPS

Über `http://` läuft Styr im Browser, aber drei Dinge gehen nur mit HTTPS:

- die App auf dem Home-Bildschirm von iPhone und iPad mit Mitteilungen,
- das Scannen mit der Kamera,
- die Offline-Ansicht der Einkaufsliste.

Dafür stellst du Styr hinter einen Reverse-Proxy, der das Zertifikat hält, und setzt `ORIGIN` auf die öffentliche Adresse.

Mit Caddy, das sich selbst um das Zertifikat kümmert:

```caddy
styr.example.org {
	reverse_proxy 127.0.0.1:3000
}
```

Mit nginx (Zertifikat zum Beispiel über certbot):

```nginx
server {
    listen 443 ssl;
    server_name styr.example.org;
    # ssl_certificate und ssl_certificate_key wie gewohnt

    # Fotos von Rezepten und Produkten, wie BODY_SIZE_LIMIT in der Compose-Datei
    client_max_body_size 10m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        # /live hält die Verbindung offen und schickt Ereignisse sofort
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

In der `.env`:

```env
ORIGIN=https://styr.example.org
# Port 3000 nur für den Proxy auf demselben Host öffnen
STYR_PORT=127.0.0.1:3000
ADDRESS_HEADER=x-forwarded-for
```

`ADDRESS_HEADER` sagt Styr, in welcher Kopfzeile der Proxy die Adresse des Geräts nennt. Sonst sieht Styr nur den Proxy, und wer sich zu oft vertippt, sperrt alle anderen mit aus. Ohne Proxy weglassen, dann könnte jeder eine Adresse erfinden.

**Proxy in einem Container:** Er leitet an `http://styr:3000` weiter und braucht dafür Styrs Docker-Netz. Das kommt in seine Compose-Datei, bei Caddy so:

```yaml
services:
  caddy:
    networks: [default, styr_default]
networks:
  styr_default:
    external: true
```

Die Zeile mit `STYR_PORT` bleibt auch dann stehen, sonst ist der Port im ganzen Heimnetz offen.

**Nur im Heimnetz:** Zeigt der Name auf eine Adresse wie `192.168.1.20`, bekommt Caddy das Zertifikat nur über die [DNS-Challenge](https://caddyserver.com/docs/automatic-https#dns-challenge), denn von außen ist der Rechner nicht zu erreichen. Eine FRITZ!Box verwirft solche Namen ab Werk, und im WLAN findet kein Gerät Styr. Trag den ganzen Namen dort unter **Heimnetz › Netzwerk › Netzwerkeinstellungen** beim DNS-Rebind-Schutz als Ausnahme ein. Je nach FRITZ!OS steckt der hinter „weitere Einstellungen“ oder „Erweiterte Netzwerkeinstellungen ändern“.

### Ohne offenen Port: Tailscale

Neben Styr läuft dabei ein kleiner Container mit Tailscale: [Styr mit eigenem Namen im Tailnet](https://github.com/sty-re/styr/blob/main/docker/beispiele/tailscale/LIESMICH.md). Er meldet sich als eigenes Gerät an, holt das Zertifikat selbst und reicht die Anfragen an Styr weiter. Styr ist dann für alle Geräte im Tailnet unter `https://<name>.<tailnet>.ts.net` erreichbar, ohne Reverse-Proxy und ohne Port nach außen. Auf dem iPhone muss Tailscale dafür an sein.

Das geht auch, wenn Styr schon läuft. Deine Daten bleiben, wo sie sind.

## Weiter

- [Erstes Konto anlegen](/erstes-konto/)
- [Anmeldung über OIDC](/anmeldung-oidc/), wenn es schon einen Anbieter für Single Sign-on gibt
- [Mitteilungen auf dem iPhone](/mitteilungen/)
