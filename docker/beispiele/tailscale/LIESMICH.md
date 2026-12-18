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

Auf einem Linux-Host mit Docker, hier in `/opt/styr`:

```bash
mkdir -p /opt/styr/ts-state && cd /opt/styr
# docker-compose.yml, serve.json.example, env.example und die Skripte hierher kopieren
cp serve.json.example serve.json
cp env.example .env && chmod 600 .env   # TS_HOSTNAME und ORIGIN eintragen
```

Den Knoten einmal von Hand anmelden. So liegt kein Auth-Key im Klartext
auf der Platte; die Anmelde-Adresse bleibt gültig, bis jemand sie
öffnet:

```bash
docker run -d --name styr-ts-init \
  --device /dev/net/tun --cap-add NET_ADMIN --cap-add NET_RAW \
  -v /opt/styr/ts-state:/var/lib/tailscale \
  --entrypoint tailscaled tailscale/tailscale:latest \
  --state=/var/lib/tailscale/tailscaled.state --socket=/var/run/tailscale/tailscaled.sock
docker exec -d styr-ts-init tailscale up --hostname=styr --accept-dns=false
docker exec    styr-ts-init tailscale status   # zeigt die Anmelde-Adresse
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

Beim ersten Start legt der Datenbank-Dienst ein Passwort in
`./geheim/db_passwort`, Styr seine VAPID-Schlüssel in
`./geheim/vapid.json`. `./geheim` gehört danach uid 1001 und Gruppe 70,
`./postgres` uid 70. Kein `chown -R` über `/opt/styr`: Gehört
`./postgres` danach jemand anderem, nimmt Postgres keine neuen
Verbindungen mehr an.

Die Migrationen laufen bei jedem Start von Styr, vor dem Server.

## Neue Fassung

```bash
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
`.env` und die Compose-Datei, und hält 30 Tage vor.
[push_backup_metrics.sh](push_backup_metrics.sh) meldet das Alter der
jüngsten Sicherung als `styr_backup_age_seconds` an eine
Prometheus-kompatible Adresse. Einstellungen stehen jeweils im Kopf der
Skripte.

```
10 3 * * * root /opt/styr/backup_run.sh
0  * * * * root STYR_BACKUP_METRIK_URL=http://victoriametrics:8428/api/v1/import/prometheus /opt/styr/push_backup_metrics.sh
```

Zurückspielen in eine leere Datenbank:

```bash
gunzip -c backup/styr-db-JJJJMMTT-HHMMSS.sql.gz | docker exec -i styr-db psql -U styr -d styr
```
