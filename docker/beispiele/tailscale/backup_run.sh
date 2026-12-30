#!/bin/bash
# Täglicher logischer Dump der Styr-Datenbank, per Cron zum Beispiel
# um 03:10:
#
#   10 3 * * * root bash /opt/styr/backup_run.sh
#
# Ein pg_dump lässt sich einzeln zurückspielen, auch nur eine Tabelle,
# und ist beim Verdacht auf Datenfehler das bessere Mittel als eine
# Sicherung des ganzen Hosts im laufenden Betrieb. Läuft eine solche
# Sicherung auch, den Dump davor legen, damit er in derselben Nacht
# mitkommt.
#
# Mitgesichert werden ./geheim (Datenbank-Passwort, VAPID-Schlüssel),
# .env und die Compose-Dateien. Ohne die VAPID-Schlüssel müssten nach einer
# Wiederherstellung alle Geräte die Mitteilungen neu erlauben.
#
# Einstellbar über die Umgebung:
#   STYR_DIR            Ordner mit docker-compose.yml (Standard: der dieses Skripts)
#   STYR_BACKUP_ZIEL    Ablage (Standard: $STYR_DIR/backup), gern ein Netzlaufwerk
#   STYR_BACKUP_LOG     Log (Standard: /var/log/styr-backup.log)
#   STYR_DB_CONTAINER   Datenbank-Container (Standard: styr-db)
#   STYR_VORHALTETAGE   wie lange Dumps bleiben (Standard: 30)
#
# Probelauf ohne die echte Ablage:
#   STYR_BACKUP_ZIEL=/tmp/probe STYR_BACKUP_LOG=/tmp/probe.log ./backup_run.sh
set -uo pipefail

# Dumps und .env enthalten Sitzungs-Tokens und Schlüssel: nur für root.
umask 077

STYR_DIR=${STYR_DIR:-$(cd "$(dirname "$0")" && pwd)}
ZIEL=${STYR_BACKUP_ZIEL:-$STYR_DIR/backup}
LOG=${STYR_BACKUP_LOG:-/var/log/styr-backup.log}
DB=${STYR_DB_CONTAINER:-styr-db}
VORHALTETAGE=${STYR_VORHALTETAGE:-30}

ts() { date '+%Y-%m-%d %H:%M:%S'; }

mkdir -p "$ZIEL"

# Liegt das Ziel auf einem Netzlaufwerk oder lokal? Geprüft mit findmnt
# statt mountpoint: Bei x-systemd.automount meldet mountpoint auch den
# leeren Platzhalter als eingehängt.
if findmnt -t cifs,nfs,nfs4 "$ZIEL" > /dev/null 2>&1; then
  ORT="Netzlaufwerk"
  if ! timeout 15 stat "$ZIEL" > /dev/null 2>&1; then
    echo "$(ts) FEHLER: $ZIEL ist eingehängt, antwortet aber nicht - abgebrochen" >> "$LOG"
    exit 1
  fi
else
  ORT="lokal"
fi

STEMPEL=$(date '+%Y%m%d-%H%M%S')
DUMP="$ZIEL/styr-db-$STEMPEL.sql.gz"
# Erst unter anderem Namen schreiben: Eine halbe Datei soll nie wie ein
# Dump aussehen, auch nicht für push_backup_metrics.sh.
TEIL="$ZIEL/.styr-db-$STEMPEL.sql.gz.teil"
trap 'rm -f "$TEIL"' EXIT

# pipefail: Ohne prüfte das `if` nur den Status von gzip, und ein
# abgebrochener pg_dump galt als Erfolg.
if ! docker exec "$DB" sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' 2>> "$LOG" | gzip > "$TEIL"; then
  echo "$(ts) FEHLER: pg_dump fehlgeschlagen" >> "$LOG"
  exit 1
fi

# pg_dump schreibt die Schlusszeile erst, wenn alle Daten draußen sind.
# Fehlt sie, ist der Dump abgeschnitten, auch wenn alle Exit-Codes 0
# sind. Kein `grep -q` in diesen Pipes: Es hört beim ersten Treffer auf
# zu lesen, der Schreiber davor bekommt SIGPIPE, und mit pipefail gilt
# die ganze Pipe als gescheitert. `grep -c` liest bis zum Ende.
if ! gzip -dc "$TEIL" | tail -n 8 | grep -c '^-- PostgreSQL database dump complete$' > /dev/null; then
  echo "$(ts) FEHLER: Dump ohne Schlusszeile - abgeschnitten" >> "$LOG"
  exit 1
fi
mv "$TEIL" "$DUMP"

if [ ! -s "$DUMP" ]; then
  echo "$(ts) FEHLER: Dump leer - ungueltig" >> "$LOG"
  rm -f "$DUMP"
  exit 1
fi

# Ein Dump ohne CREATE TABLE wäre formal gültig und trotzdem wertlos.
if ! gzip -dc "$DUMP" | grep -c 'CREATE TABLE' > /dev/null; then
  echo "$(ts) FEHLER: Dump enthaelt keine Tabellen - ungueltig" >> "$LOG"
  rm -f "$DUMP"
  exit 1
fi

[ -f "$STYR_DIR/.env" ] && cp "$STYR_DIR/.env" "$ZIEL/env-$STEMPEL.bak"
[ -d "$STYR_DIR/geheim" ] && tar czf "$ZIEL/geheim-$STEMPEL.tar.gz" -C "$STYR_DIR" geheim
cp "$STYR_DIR/docker-compose.yml" "$ZIEL/docker-compose-$STEMPEL.yml.bak"
[ -f "$STYR_DIR/docker-compose.override.yml" ] && cp "$STYR_DIR/docker-compose.override.yml" "$ZIEL/docker-compose-$STEMPEL.override.yml.bak"

find "$ZIEL" -maxdepth 1 -name 'styr-db-*.sql.gz'         -mtime +"$VORHALTETAGE" -delete
find "$ZIEL" -maxdepth 1 -name 'env-*.bak'                -mtime +"$VORHALTETAGE" -delete
find "$ZIEL" -maxdepth 1 -name 'geheim-*.tar.gz'          -mtime +"$VORHALTETAGE" -delete
find "$ZIEL" -maxdepth 1 -name 'docker-compose-*.yml.bak' -mtime +"$VORHALTETAGE" -delete

echo "$(ts) OK ($ORT): $DUMP ($(du -h "$DUMP" | cut -f1))" >> "$LOG"
