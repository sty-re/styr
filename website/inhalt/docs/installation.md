---
titel: Installation mit Docker Compose
nav: Installation mit Docker
beschreibung: Styr mit Docker Compose starten, was beim ersten Start passiert, die Adresse in ORIGIN und HTTPS über einen Reverse-Proxy oder Tailscale.
reihe: 2
---

# Installation mit Docker Compose

Mit Home Assistant OS geht es einfacher: Styr läuft dann als App in Home Assistant, siehe [Home Assistant](/home-assistant/). Diese Seite ist für einen eigenen Server mit Docker.

Styr besteht aus zwei Containern: der App und einer PostgreSQL-Datenbank. Beides beschreibt eine Compose-Datei, das fertige Abbild liegt unter `ghcr.io/sty-re/styr` für amd64 und arm64.

## Voraussetzungen

- Ein Linux-Server mit Docker und dem Compose-Plugin (`docker compose`).
- Eine Adresse, unter der Styr erreichbar ist. Für die App auf dem Home-Bildschirm, Mitteilungen und die Kamera braucht es HTTPS, siehe [unten](#https).

## Starten

```sh
mkdir styr && cd styr
curl -O https://raw.githubusercontent.com/sty-re/styr/main/docker/docker-compose.yml
docker compose up -d
```

Styr läuft danach unter `http://localhost:3000`. Öffnest du es von einem anderen Gerät über die Adresse des Servers, etwa `http://192.168.1.20:3000`, leg diese Adresse vor dem ersten Konto als [ORIGIN](#origin) fest. Die erste Person, die die Seite öffnet, legt das erste Konto an ([Erstes Konto](/erstes-konto/)). Öffne die Seite deshalb gleich nach dem Start selbst.

Ob alles läuft, zeigt das Log:

```sh
docker compose logs -f styr
```

## Was beim ersten Start passiert

1. Der Datenbank-Dienst legt ein zufälliges Passwort in das Volume `geheim` (`/geheim/db_passwort`) und richtet Postgres damit ein.
2. Styr baut daraus die Verbindung zur Datenbank und erzeugt die Schlüssel für Web Push (`/geheim/vapid.json`).
3. Styr spielt die Migrationen ein. Bricht eine ab, startet der Container nicht.
4. Der Server startet auf Port 3000.

Eine `.env` braucht es dafür nicht. Die Daten liegen in den Volumes `postgres` und `geheim`. Das Volume `geheim` gehört in jede [Sicherung](/sicherung/): Ohne die VAPID-Schlüssel müssen nach einer Wiederherstellung alle Geräte die Mitteilungen neu einschalten.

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

Aus der `.env` liest Docker Compose nur die Werte, die in der Compose-Datei als `${NAME}` vorkommen. Für alles Weitere (OIDC, Home Assistant, …) stehen im Abschnitt `environment` von `styr` auskommentierte Zeilen. Einschalten und den Wert dort eintragen, oder als `OIDC_ISSUER: ${OIDC_ISSUER}` schreiben und den Wert in die `.env` legen. Alle Variablen stehen unter [Umgebungsvariablen](/umgebungsvariablen/).

### ORIGIN

`ORIGIN` ist die Adresse, unter der Styr im Browser aufgerufen wird, ohne Schrägstrich am Ende. Styr nimmt Formulare nur von dieser Adresse an. Ohne Angabe gilt `http://localhost:3000`. Rufst du Styr unter einer anderen Adresse auf, etwa `http://192.168.1.20:3000`, scheitert schon das Anlegen des ersten Kontos, bis `ORIGIN` darauf gesetzt ist. Die Anmeldeseite sagt das und nennt die Zeile, die fehlt. Im Ordner mit der `docker-compose.yml`:

```sh
echo 'ORIGIN=http://192.168.1.20:3000' >> .env
docker compose up -d
```

### Eigene Datenbank

Wer ein vorhandenes Postgres nutzt, setzt `DATABASE_URL` im Abschnitt `environment` von `styr` und lässt den Dienst `db` weg:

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
```

### Ohne offenen Port: Tailscale

Im Repo liegt unter [docker/beispiele/tailscale](https://github.com/sty-re/styr/tree/main/docker/beispiele/tailscale) ein Aufbau mit einem Tailscale-Container daneben. Er meldet sich als eigenes Gerät im Tailnet an, holt das Zertifikat selbst und reicht die Anfragen an Styr weiter. Styr ist dann für alle Geräte im Tailnet unter `https://<name>.<tailnet>.ts.net` erreichbar, ohne Reverse-Proxy und ohne Port nach außen. Auf dem iPhone muss Tailscale dafür an sein.

Die Anleitung dort beschreibt die Anmeldung des Knotens, den Start und ein Skript für tägliche Sicherungen.

## Weiter

- [Erstes Konto anlegen](/erstes-konto/)
- [Anmeldung über OIDC](/anmeldung-oidc/), wenn es schon einen Anbieter für Single Sign-on gibt
- [Mitteilungen auf dem iPhone](/mitteilungen/)
