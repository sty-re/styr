# Styr im Tailnet

Styr mit HTTPS, ohne Reverse-Proxy und ohne offenen Port: Ein
Tailscale-Container meldet sich als eigener Knoten im Tailnet an, holt
das Zertifikat und reicht die Anfragen an Styr weiter. Styr hängt an
seinem Netz-Namensraum (`network_mode: service:styr-ts`). Erreichbar ist
es dann für alle Geräte im Tailnet unter
`https://<TS_HOSTNAME>.<tailnet>.ts.net`, auch als App auf dem
Home-Bildschirm mit Mitteilungen.

| Container | Was |
|---|---|
| `styr-ts` | Tailscale-Sidecar mit `tailscale serve` auf Port 443 |
| `styr` | Die Anwendung, Port 3000 im Namensraum des Sidecars |
| `styr-db` | PostgreSQL 18, kein Port nach außen |

## Einrichten

Auf einem Linux-Host mit Docker Engine ab 24 und Compose ab 2.20, hier in
`/opt/styr`. In der Admin-Konsole von Tailscale müssen MagicDNS und
HTTPS-Zertifikate eingeschaltet sein (unter „DNS“).

```bash
git clone --depth 1 https://github.com/sty-re/styr.git styr-quelle
mkdir -p /opt/styr/ts-state
cp styr-quelle/docker/beispiele/tailscale/* /opt/styr/
cd /opt/styr
cp serve.json.example serve.json
cp env.example .env && chmod 600 .env   # TS_HOSTNAME und ORIGIN eintragen
```

Den Knoten einmal von Hand anmelden. So liegt kein Auth-Key im Klartext
auf der Platte:

```bash
docker run -d --name styr-ts-init \
  --device /dev/net/tun --cap-add NET_ADMIN --cap-add NET_RAW \
  -v /opt/styr/ts-state:/var/lib/tailscale \
  --entrypoint tailscaled tailscale/tailscale:latest \
  --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock
docker exec -d styr-ts-init tailscale up --hostname=styr --accept-dns=false
docker exec    styr-ts-init tailscale status   # zeigt die Anmelde-Adresse
```

Öffne die Adresse und melde den Knoten an. Fehlt sie noch, wiederhole den letzten
Befehl. Nach der Anmeldung nennt er statt der Adresse den Knoten. Entferne den
Init-Container erst dann, sonst war die Anmeldung umsonst:

```bash
docker rm -f styr-ts-init
```

`--hostname` muss zu `TS_HOSTNAME` passen. In der Admin-Konsole danach
„Disable key expiry“ für den Knoten, sonst fällt er nach 180 Tagen aus
dem Tailnet. Wer lieber einen Auth-Key nimmt, trägt `TS_AUTHKEY` in
`.env` ein und lässt den Init-Container weg.

Dann starten:

```bash
docker compose up -d
curl -s https://styr.tailnet-name.ts.net/gesundheit   # ok
```

Fehlt die Anmeldung noch, steht ein neuer Link in `docker compose logs styr-ts`.

Beim ersten Start legt der Datenbank-Dienst ein Passwort in
`./geheim/db_passwort`, Styr seine VAPID-Schlüssel in
`./geheim/vapid.json`. `./geheim` gehört danach uid 1001 und Gruppe 70,
`./postgres` uid 70. Kein `chown -R` über `/opt/styr`: Gehört
`./postgres` danach jemand anderem, nimmt Postgres keine neuen
Verbindungen mehr an.

Die Migrationen laufen bei jedem Start von Styr, vor dem Server.

## Mit den anderen Apps verbinden

Der Sidecar holt nur Anfragen herein. Nach draußen geht Styr über das
Docker-Netz und den DNS des Rechners und kennt die Namen aus dem Tailnet
deshalb meist nicht. Laufen Pleje oder Kvit nach demselben Beispiel auf diesem
Rechner, hilft ein gemeinsames Docker-Netz. Lege neben `docker-compose.yml`
eine `docker-compose.override.yml` an.

```yaml
services:
  styr-ts:
    networks: [default, bryggers]
networks:
  bryggers:
    external: true
```

In `.env` kommt der Name des Sidecars in diesem Netz dazu:

```env
EIGENE_ADRESSE=http://styr-ts:3000
```

Dann das Netz anlegen und neu starten:

```bash
docker network inspect bryggers >/dev/null 2>&1 || docker network create bryggers
docker compose up -d
```

Mach dasselbe in den anderen Ordnern mit `pleje-ts` und `kvit-ts`. In Styr stehen
die Apps danach unter **Gefunden**, etwa mit `pleje-ts:3000`.

Compose legt den Sidecar dabei neu an. Ist Styr danach nicht erreichbar, hilft ein
Neustart, siehe [Wenn der Sidecar neu startet](#wenn-der-sidecar-neu-startet).

## Neue Fassung

```bash
sudo bash backup_run.sh &&
docker compose pull styr && docker compose up -d styr
```

Wer selbst baut, legt die Quellen nach `./app`, schaltet `build: ./app`
in der Compose-Datei ein und nimmt `docker compose up -d --build styr`.

## Wenn der Sidecar neu startet

Startet `styr-ts` neu (Host-Neustart, Update), bleibt `styr` im alten
Namensraum hängen: Beide melden `Up`, Styr ist trotzdem nicht erreichbar.
`docker compose restart styr` behebt das. [sidecar_waechter.sh](sidecar_waechter.sh)
erledigt das per Cron alle fünf Minuten von selbst:

```
*/5 * * * * root /opt/styr/sidecar_waechter.sh
```

## Sicherung

[backup_run.sh](backup_run.sh) schreibt täglich einen geprüften
`pg_dump` nach `./backup` (oder `STYR_BACKUP_ZIEL`), dazu `./geheim`,
`.env` und die Compose-Dateien, und hält 30 Tage vor.
[push_backup_metrics.sh](push_backup_metrics.sh) meldet das Alter der
jüngsten Sicherung als `styr_backup_age_seconds` an eine
Prometheus-kompatible Adresse. Einstellungen stehen jeweils im Kopf der
Skripte.

```
10 3 * * * root bash /opt/styr/backup_run.sh
0  * * * * root STYR_BACKUP_METRIK_URL=http://victoriametrics:8428/api/v1/import/prometheus bash /opt/styr/push_backup_metrics.sh
```

Zurückspielen in einem leeren Ordner, neben den Compose-Dateien, `serve.json` und der
gesicherten `.env`. Läuft Styr auf diesem Rechner noch, hältst du es vorher in seinem
Ordner mit `docker compose down` an. Zum Ausprobieren taugt das nicht: Der neue Ordner
nimmt ihm die Container weg, und was jemand einträgt, landet dort. Kopier auch
`ts-state` mit, dann bleibt es derselbe Knoten. Gibt es den Ordner nicht mehr, löschst
du den alten Knoten in der Admin-Konsole, sonst heißt der neue `styr-1`, und öffnest
nach dem letzten Befehl den Link aus `docker compose logs styr-ts`. Steht in der
`docker-compose.override.yml` das Netz `bryggers`, legst du es vorher mit
`docker network create bryggers` an. Zuerst kommt `geheim`, dann nur die Datenbank, dann
der Rest:

```sh
sudo tar xzf geheim-….tar.gz &&
docker compose up -d --wait styr-db &&
gunzip -c styr-db-….sql.gz | docker compose exec -T styr-db psql -q -U styr -d styr &&
docker compose up -d
```
