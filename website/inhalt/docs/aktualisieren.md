---
titel: Aktualisieren
beschreibung: Eine neue Fassung von Styr einspielen, was dabei mit der Datenbank passiert und wie man zu einer älteren Fassung zurückgeht.
reihe: 6
---

# Aktualisieren

## Neue Fassung einspielen

Hast du mit 0.3.1 oder früher angefangen, erneuerst du zuerst einmal die [Compose-Datei](#die-compose-datei-erneuern). Danach jedes Mal, im Ordner mit der `docker-compose.yml`:

```sh
docker compose run --rm sicherung jetzt &&
docker compose pull && docker compose up -d
```

Scheitert die Sicherung, bleibt es bei der alten Fassung. Mit eigener Datenbank
sicherst du dort und lässt die erste Zeile weg.

Beim Start spielt Styr die Migrationen der neuen Fassung in die Datenbank ein, danach startet der Server. Scheitert eine Migration, startet der Container nicht, und das Log sagt, woran es lag:

```sh
docker compose logs styr
```

Eine gekoppelte Scanstation lädt von selbst neu, sobald sie eine Minute nicht benutzt wurde.

Das alte Abbild bleibt liegen, etwa 75 MB. `docker image prune -f` löscht es, zusammen mit solchen Resten anderer Dienste auf dem Rechner. Mit einer festen Nummer in der `.env` löschst du das alte mit `docker image rm ghcr.io/sty-re/styr:0.3.1`.

## Die Compose-Datei erneuern

In ihr steckt die nächtliche Sicherung, und das Aktualisieren ändert sie nicht. Eigene Änderungen daran kommen vorher in die `.env` oder in eine `docker-compose.override.yml`. Dazu gehören die Werte für OIDC, die unsere Anleitung bis 0.3.1 dort eintragen ließ ([so sehen sie in der `.env` aus](/anmeldung-oidc/#in-styr)).

**Nur für die Standarddatei.** Läuft Styr im [alten Aufbau mit `styr-ts`](https://github.com/sty-re/styr/blob/main/docker/beispiele/tailscale/ALTE-FASSUNG.md), bleibst du bei dessen Datei und aktualisierst, wie es dort steht. Sonst im Ordner mit der `docker-compose.yml`:

```sh
{ test -e docker-compose.yml.vorher || cp docker-compose.yml docker-compose.yml.vorher; } &&
mkdir -p sicherungen && touch .env &&
curl -fsSLO https://raw.githubusercontent.com/sty-re/styr/main/docker/docker-compose.yml &&
docker compose up -d
sudo chown -R "$USER" sicherungen && chmod -R u+w sicherungen
```

Die alte Datei liegt danach als `docker-compose.yml.vorher` daneben. Fehlt dir etwas
Eigenes, steht es dort.

## Eine feste Fassung verwenden

Ohne Angabe zieht Compose `ghcr.io/sty-re/styr:latest`, das ist die neueste veröffentlichte Fassung. Den Entwicklungsstand gibt es als `ghcr.io/sty-re/styr:main`. Wer selbst bestimmen will, wann es weitergeht, trägt ein Tag in die `.env` ein:

```env
STYR_IMAGE=ghcr.io/sty-re/styr:0.3
```

Zu jeder Version gibt es ein Tag mit der ganzen Nummer (`0.3.1`) und eins mit den ersten beiden Stellen (`0.3`), das die Fehlerbehebungen dieser Reihe mitnimmt. Alle Tags stehen auf der [Paketseite](https://github.com/sty-re/styr/pkgs/container/styr).

## Zurück zu einer älteren Fassung

Migrationen gehen nur vorwärts. Eine ältere Fassung kann mit einer Datenbank, die schon die neue Form hat, nicht umgehen. Zurück geht es deshalb nur zusammen mit der Sicherung von vorher:

1. `STYR_IMAGE` in der `.env` auf das alte Tag setzen.
2. Die Sicherung von vor dem Update [zurückspielen](/sicherung/#eine-sicherung-zurueckspielen). Sie trägt meist auch die Uhrzeit, etwa `2026-12-28-0915`.

Was nach dem Update eingetragen wurde, ist danach weg. Solange die Zeile dasteht, bleibt es bei dieser Fassung, auch beim Aktualisieren. Willst du
wieder die neueste, nimmst du sie vorher heraus.
