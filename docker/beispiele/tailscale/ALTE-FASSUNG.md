# Tailscale mit `styr-ts`, der alte Aufbau

Für Installationen nach der früheren Fassung dieses Beispiels: mit der
`docker-compose.yml` aus diesem Ordner und den Containern `styr-ts`, `styr` und
`styr-db`. Neu richtest du Styr [anders](LIESMICH.md) ein.

## Wenn Styr nicht mehr antwortet

Styr hängt hier am Netz des Tailscale-Containers. Startet der allein neu, bleibt
Styr im alten Netz zurück. Nach einem Stromausfall startet Docker bis Fassung 28
Styr manchmal gar nicht erst. Beides behebt im Ordner mit der `docker-compose.yml`:

```sh
docker compose up -d && docker compose restart styr
```

[sidecar_waechter.sh](sidecar_waechter.sh) macht das per Cron alle fünf Minuten von
selbst, nach 0.3.2 auch nach einem Stromausfall. Läuft er bei dir schon, ersetz ihn
durch die neue Fassung.

```
*/5 * * * * root /opt/styr/sidecar_waechter.sh
```

## Umsteigen

Im [neuen Aufbau](LIESMICH.md) kommt Styr nach jedem Neustart von selbst wieder, und es
sichert sich nachts selbst. Adresse, Konten, Anmeldungen und Einträge bleiben. Rechne
mit ein paar Minuten, in denen Styr aus ist.

Zuerst im alten Ordner, während Styr noch läuft. `neu` ist der neue Ordner, den es noch
nicht gibt:

```bash
umask 077
alt=$PWD neu=~/bryggers/styr
stand=$neu/sicherungen/styr-$(date +%F)
mkdir -p "$stand/geheim"
docker compose exec -T styr-db pg_dump -U styr -Fc styr > "$stand/daten.dump" &&
sudo cat geheim/db_passwort > "$stand/geheim/db_passwort" &&
sudo cat geheim/vapid.json > "$stand/geheim/vapid.json" &&
(cd "$stand" && sha256sum daten.dump geheim/* > SHA256SUMS) &&
grep -v -E '^(TS_|EIGENE_ADRESSE=)' .env > "$neu/.env" &&
docker compose down && cd "$neu" && ls "$stand"
```

Stehen am Ende `SHA256SUMS`, `daten.dump` und `geheim` da, führst du in derselben Bash den
ersten Block aus der [neuen Anleitung](LIESMICH.md#einrichten) aus. Statt den Container
neu anzumelden, übernimmst du das Gerät und spielst dann den Stand ein:

```bash
docker compose run --rm --entrypoint sh -v "$alt/ts-state:/alt:ro" tailscale -c 'cp -a /alt/. $TS_STATE_DIR/' &&
docker compose run --rm sicherung zurueck "$(basename "$stand")" &&
docker compose up -d
```

Heißt das Gerät bei dir nicht `styr`, trag den Namen vorher in `tailscale.yml` bei
`TS_HOSTNAME` und in der `.env` bei `ORIGIN` ein. Hattest du die `docker-compose.yml` oder
die `docker-compose.override.yml` geändert, etwa für ein weiteres Docker-Netz, übernimm
das in die neue `docker-compose.override.yml`. Es gehört jetzt an `styr`, nicht an
`styr-ts`. Bei Pleje im Netz `bryggers` meldet sich Styr unter seinem neuen Namen von
selbst wieder an. Kvit erfährt ihn nicht: Trenne dort die Verbindung zu Styr und
verbinde beide neu, sonst kommen keine Kassenbons mehr an.

Läuft alles, nimmst du die alten Einträge aus dem Cron und löschst irgendwann den alten
Ordner. Bis dahin kommst du zurück, indem du im neuen Ordner `docker compose down` und
im alten `docker compose up -d` ausführst.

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
Neustart, siehe [oben](#wenn-styr-nicht-mehr-antwortet).

## Neue Fassung

```bash
sudo bash backup_run.sh &&
docker compose pull styr && docker compose up -d styr
```

Wer selbst baut, legt die Quellen nach `./app`, schaltet `build: ./app`
in der Compose-Datei ein und nimmt `docker compose up -d --build styr`.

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
S=20261230-031000   # die Zeit aus dem Dateinamen
sudo sh -c "cp /pfad/zum/alten/ordner/backup/*$S* ." && sudo chown "$USER" *$S* &&
mv env-$S.bak .env && mv docker-compose-$S.yml.bak docker-compose.yml
test ! -e docker-compose-$S.override.yml.bak || mv docker-compose-$S.override.yml.bak docker-compose.override.yml
gzip -t geheim-$S.tar.gz styr-db-$S.sql.gz &&
sudo tar xzf geheim-$S.tar.gz &&
docker compose up -d --wait styr-db &&
gunzip -c styr-db-$S.sql.gz | docker compose exec -T styr-db psql -q -o /dev/null -v ON_ERROR_STOP=1 -U styr -d styr &&
docker compose up -d
```

### Zurück auf die vorige Fassung

Das geht im selben Ordner mit der Sicherung von vorher. Trag die alte Nummer in `.env` ein,
etwa `STYR_IMAGE=ghcr.io/sty-re/styr:…`, dann:

```sh
S=20261230-031000   # die Zeit aus dem Dateinamen
sudo gzip -t backup/styr-db-$S.sql.gz &&
docker compose down && sudo mv postgres postgres.vorher &&
docker compose up -d --wait styr-db &&
sudo gunzip -c backup/styr-db-$S.sql.gz | docker compose exec -T styr-db psql -q -o /dev/null -v ON_ERROR_STOP=1 -U styr -d styr &&
docker compose up -d
```
