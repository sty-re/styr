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

Hast du mit 0.3.1 oder früher angefangen, gilt dieser Abschnitt erst, wenn du die
[Compose-Datei erneuert](/aktualisieren/#die-compose-datei-erneuern) hast.

Mit der Standarddatei läuft ein dritter Dienst. Er sichert jede Nacht nach 3 Uhr
die mitgelieferte Datenbank und das Volume `geheim` in den Ordner `sicherungen`.
War der Rechner da aus, holt er es kurz nach dem Einschalten nach. Er prüft jede
Sicherung und löscht danach, was 30 Tage alt ist. Die sieben jüngsten bleiben immer.
Von Hand, etwa vor einem Update, geht es mit
`docker compose run --rm sicherung jetzt`. Die Meldungen stehen in
`docker compose logs sicherung`. Ist die Platte voll, steht auch dort nichts.
Sieh deshalb ab und zu mit `ls sicherungen` nach, ob es einen Stand von heute gibt.

Ein anderer, eigener Ordner, etwa auf einer zweiten Platte, steht in der `.env`:
`SICHERUNGEN=/mnt/platte/styr`. Leg ihn vorher selbst an, sonst gehört er root. Er ist
dann überall gemeint, wo hier `sicherungen` steht. Die Platte muss eingehängt sein,
bevor Docker startet, sonst landet alles ohne Meldung auf der Systemplatte.
`findmnt -T /mnt/platte/styr` zeigt, wo es wirklich liegt. Auf einer Freigabe mit Samba geht es genauso, mit NFS nur, wenn root dort schreiben darf (`no_root_squash`). Probier es gleich mit `docker compose run --rm sicherung jetzt`.

Fällt mitten im Sichern der Strom aus, bleibt ein Ordner `.teil-…` liegen, den nur
`ls -A sicherungen` zeigt. Läuft gerade keine Sicherung, löscht ihn
`rm -rf sicherungen/.teil-*`.

Fotos stecken in jedem Stand. 100 Rezeptfotos sind etwa 40 MB, in 30 Ständen gut
1 GB.

Kopiere `sicherungen/`, deine `.env` und die Compose-Dateien, auch eine
`docker-compose.override.yml`, regelmäßig verschlüsselt auf einen anderen
Rechner. Auf eine zweite Platte geht es im Ordner der App mit
`cp -rf sicherungen .env docker-compose*.yml /mnt/kopie/styr/`, auch jedes weitere Mal. Den
Zielordner legst du vorher an.

Die Dateien enthalten Schlüssel. Lesen darf sie nur, wem der Ordner
`sicherungen` gehört. Hat Docker ihn angelegt, ist das root. Dann führst du hier
einmal `sudo chown -R "$USER" sicherungen` aus, das gilt auch für die nächsten.
Auf FAT, exFAT, NTFS und Netzfreigaben hilft das nicht: Dort liest sie, wer die Platte
oder Freigabe öffnen darf.
Für eine externe Datenbank brauchst du eine eigene Sicherung.

### Eine Sicherung zurückspielen

`ls sicherungen` zeigt, was es gibt. Hinter `zurueck` kommt, was hinter `styr-`
steht. Die zweite Sicherung eines Tages, etwa die vor einem Update, trägt auch die
Uhrzeit. Auf **demselben Rechner**:

```sh
docker compose run --rm sicherung zurueck 2026-12-28-0915 ersetzen &&
docker compose up -d --force-recreate
```

Mit `ersetzen` sichert der erste Befehl zuerst, was jetzt da steht. Der alte Stand
kommt erst an dessen Stelle, wenn er ganz eingespielt ist. Was jemand in diesen Sekunden
einträgt, geht verloren. Personen, Passwörter, Anmeldungen und Schlüssel sind danach wieder
die von damals: Wen du seitdem entfernt hast, den entfernst du noch einmal. Es braucht Platz für eine weitere Sicherung und für die
Datenbank ein zweites Mal. Fällt dabei der Strom aus, führst du beide Befehle noch
einmal aus.

Passt alles, sicherst du gleich noch einmal mit `docker compose run --rm sicherung jetzt`.
Sonst ist der jüngste Stand bis zur Nacht der, den du gerade verworfen hast.

**Startet die Datenbank nicht mehr, oder scheitert schon das Sichern,** gib ihr nach einem
Stromausfall zuerst ein paar Minuten, und sieh mit `df -h` nach, ob die Platte voll ist.
Dann machst du Platz, etwa mit `docker image prune -f`, und versuchst es noch einmal.
Hilft beides nicht, prüfst du die Sicherung, die du haben willst:

```sh
(cd sicherungen/styr-2026-12-28-0915 && sha256sum -c SHA256SUMS)
```

Steht hinter jeder Datei `OK`, löschst du die Datenbank mit `docker compose down -v` und
führst die beiden Befehle noch einmal aus. Alles, was seit dieser Sicherung dazukam, ist
dann weg. Der Ordner `sicherungen` bleibt liegen.

### Eine Sicherung prüfen

Ohne `ersetzen` liest `docker compose run --rm sicherung zurueck 2026-12-28-0915` den ganzen Stand und meldet, ob er in Ordnung oder beschädigt ist. Solange hier Daten stehen, ändert der Befehl nichts.

**Probier sie nicht in einem zweiten Ordner auf demselben Rechner aus.** Der Name `styr` steht fest in der Compose-Datei, deshalb gehört auch der zweite Ordner zu deinem laufenden Styr: `docker compose up -d` übernimmt dort die echte Datenbank, `docker compose down -v` löscht sie. Ein zweites, eigenes Styr braucht vor dem ersten Start in seiner `.env` `COMPOSE_PROJECT_NAME=styr-zwei`, einen anderen Port, etwa `STYR_PORT=3099`, und das passende `ORIGIN`. Steht dort `SICHERUNGEN`, nimmt es einen anderen Ordner, sonst sichert nachts nur eins von beiden. Steht in einer mitkopierten `docker-compose.override.yml` das Netz `bryggers`, nimmst du es dort heraus. Sonst heißen für die anderen Apps beide `styr`.

### Auf einen neuen Rechner umziehen

Läuft der alte noch, führst du dort zuerst
`docker compose run --rm sicherung jetzt && docker compose down` aus. Sonst fehlt, was seit
der Nacht dazukam, und beide schicken Mitteilungen.

Dann kopierst du die Dateien vor dem ersten Start auf den neuen. Steht in der
`docker-compose.override.yml` ein gemeinsames Netz, legst du es zuerst an, etwa mit
`docker network create bryggers`. Heißt der Rechner jetzt anders, änderst du `ORIGIN` in
der `.env`, ebenso einen Pfad in `SICHERUNGEN`. Dann spielst du den jüngsten Stand ein:

```sh
docker compose run --rm sicherung zurueck 2026-12-28-0915 &&
docker compose up -d --force-recreate
```

**Hast du nur den Ordner `sicherungen`,** folgst du der
[Installation](/installation/) bis vor `docker compose up -d` und legst ihn dann
in den Ordner der App. Was sonst in der `.env` stand, trägst du neu ein.
Dann kommen die beiden Befehle darüber.

Die Geräte behalten ihre Mitteilungen, die Schlüssel dafür stecken in der Sicherung.
Bei einer neuen Adresse legst du Styr auf jedem Telefon neu auf den Home-Bildschirm und
schaltest die Mitteilungen dort wieder ein. In Home Assistant trägst du die neue Adresse über
**Neu konfigurieren** ein.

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

Dazu die `docker-compose.yml` und die `.env`. Dump, `.env` und das Archiv enthalten Schlüssel und Sitzungen: nicht für andere lesbar ablegen und nicht auf demselben Rechner allein aufbewahren.

Für tägliche Sicherungen per Cron liegt im Repo ein Skript, das den Dump prüft und alte Sicherungen nach 30 Tagen löscht: [backup_run.sh](https://github.com/sty-re/styr/blob/main/docker/beispiele/tailscale/backup_run.sh). Es ist für den [alten Aufbau mit `styr-ts`](https://github.com/sty-re/styr/blob/main/docker/beispiele/tailscale/ALTE-FASSUNG.md) geschrieben, die Einstellungen stehen im Kopf.

### Einen eigenen Dump zurückspielen

Das gilt nur für Dumps, die du selbst angelegt hast. Auf einem frischen Server oder nach einem Verlust der Volumes:

1. `docker-compose.yml` und `.env` in einen leeren Ordner legen. Hattest du keine, legt `touch .env` eine leere an. **Läuft Styr auf diesem Rechner schon,** folgst du stattdessen [Über einen bestehenden Stand](#ueber-einen-bestehenden-stand): Auch der leere Ordner gehört zu ihm, und `docker compose down -v` löscht es. Sind auf dem neuen Rechner von einem früheren Versuch noch Reste da, erst `docker compose down -v`.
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

#### Über einen bestehenden Stand

Soll ein eigener Dump einen laufenden Stand ersetzen, erst Styr anhalten und die Datenbank leeren, dann mit Schritt 4 weitermachen. Was seit der Sicherung eingetragen wurde, ist danach weg:

```sh
gunzip -t styr-JJJJMMTT.sql.gz &&
docker compose stop styr &&
docker compose exec -T db psql -U styr -d postgres -c 'DROP DATABASE styr' -c 'CREATE DATABASE styr'
```
