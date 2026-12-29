---
titel: Sicherung und Wiederherstellung
nav: Sicherung
beschreibung: Styr sichern mit pg_dump und dem Volume geheim, und eine Sicherung Schritt für Schritt wieder einspielen.
reihe: 7
---

# Sicherung und Wiederherstellung

Alles, was in Styr steht, liegt in der Datenbank, auch die Fotos von Rezepten, Produkten und Personen. Dazu kommt das Volume `geheim` mit dem Datenbank-Passwort und den Schlüsseln für Mitteilungen. Ohne diese Schlüssel müssten nach einer Wiederherstellung alle Geräte die Mitteilungen neu einschalten.

Die Befehle gehen von der Compose-Datei aus der [Installation](/installation/) aus und laufen im Ordner mit der `docker-compose.yml`. Compose nennt die Volumes dort `styr_postgres` und `styr_geheim`.

## Nächtliche Sicherung

Mit der Standarddatei läuft ein dritter Dienst. Er sichert zwischen 3 und 4 Uhr
die mitgelieferte Datenbank und das Volume `geheim`. Er prüft den Dump und
löscht erst nach einer erfolgreichen Sicherung Stände ab 30 Tagen.
Pro Tag gibt es einen Stand. Vorzeitig sichern geht mit
`docker compose run --rm sicherung jetzt`. Die Meldungen stehen in
`docker compose logs sicherung`.

Kopiere `sicherungen/`, deine `.env` und die Compose-Dateien, auch eine
`docker-compose.override.yml`, regelmäßig verschlüsselt auf einen anderen
Rechner. Die Dateien enthalten Schlüssel.
Für eine externe Datenbank brauchst du eine eigene Sicherung.

Auf einem leeren Rechner vor dem ersten Start die Dateien zurückkopieren.
Steht in der `docker-compose.override.yml` ein gemeinsames Netz, legst du es
zuerst an, etwa mit `docker network create bryggers`.
Das Datum aus `sicherungen/styr-JJJJ-MM-TT` einsetzen.

```sh
docker compose run --rm sicherung zurueck 2026-12-28 &&
docker compose up -d
```

Der erste Befehl startet die Datenbank, prüft die Prüfsummen und spielt den
Stand in einer Transaktion ein. Die Datenbank behält ihr neues Passwort.
Die Schlüssel für Mitteilungen kommen aus der Sicherung. Bei vorhandenen
Tabellen bricht der Befehl ab.

## Alternative mit eigener Sicherung

Die Datenbank, im laufenden Betrieb. `umask 077` sorgt dafür, dass nur du die Dateien lesen kannst:

```sh
umask 077
docker compose exec -T db pg_dump -U styr styr | gzip > styr-$(date +%Y%m%d).sql.gz
```

Ein vollständiger Dump enthält kurz vor dem Ende die Zeile `-- PostgreSQL database dump complete`. Dieser Befehl gibt sie aus, bei einem abgebrochenen Dump nichts:

```sh
gzip -dc styr-$(date +%Y%m%d).sql.gz | tail -n 8 | grep 'dump complete'
```

Das Volume `geheim`, ebenfalls mit `umask 077` aus dem Schritt davor:

```sh
docker run --rm -v styr_geheim:/geheim:ro alpine \
  tar czf - -C /geheim . > geheim-$(date +%Y%m%d).tar.gz
```

Dazu die `docker-compose.yml` und, falls vorhanden, die `.env`. Dump, `.env` und das Archiv enthalten Schlüssel und Sitzungen: nicht für andere lesbar ablegen und nicht auf demselben Rechner allein aufbewahren.

Für tägliche Sicherungen per Cron liegt im Repo ein Skript, das den Dump prüft und alte Sicherungen nach 30 Tagen löscht: [backup_run.sh](https://github.com/sty-re/styr/blob/main/docker/beispiele/tailscale/backup_run.sh). Es ist für den Aufbau mit Tailscale geschrieben, die Einstellungen stehen im Kopf.

## Wiederherstellen

Auf einem frischen Server oder nach einem Verlust der Volumes:

1. `docker-compose.yml` und, falls vorhanden, `.env` in einen leeren Ordner legen. Sind von vorher noch Reste da, erst `docker compose down -v`.
2. Die Volumes anlegen, ohne etwas zu starten, und `geheim` zurückspielen, bevor die Datenbank zum ersten Mal startet:

   ```sh
   docker compose create
   docker run --rm -i -v styr_geheim:/geheim alpine \
     tar xzf - -C /geheim < geheim-JJJJMMTT.tar.gz
   ```

3. Nur die Datenbank starten. Sie richtet sich mit dem zurückgespielten Passwort leer ein. `--wait` wartet, bis sie Verbindungen annimmt; sonst scheitert der nächste Schritt:

   ```sh
   docker compose up -d --wait db
   ```

4. Den Dump einspielen:

   ```sh
   gunzip -c styr-JJJJMMTT.sql.gz | docker compose exec -T db psql -U styr -d styr
   ```

5. Styr starten. Ist das Abbild neuer als die Sicherung, spielt es die fehlenden Migrationen ein.

   ```sh
   docker compose up -d
   ```

### Über einen bestehenden Stand

Soll eine Sicherung einen laufenden Stand ersetzen, erst Styr anhalten und die Datenbank leeren, dann mit Schritt 4 weitermachen:

```sh
docker compose stop styr
docker compose exec -T db psql -U styr -d postgres -c 'DROP DATABASE styr' -c 'CREATE DATABASE styr'
```

Was seit der Sicherung eingetragen wurde, ist danach weg.
