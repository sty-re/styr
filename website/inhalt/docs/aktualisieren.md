---
titel: Aktualisieren
beschreibung: Eine neue Fassung von Styr einspielen, was dabei mit der Datenbank passiert und wie man zu einer älteren Fassung zurückgeht.
reihe: 6
---

# Aktualisieren

## Neue Fassung einspielen

Vorher eine [Sicherung](/sicherung/) anlegen. Dann im Ordner mit der `docker-compose.yml`:

```sh
docker compose pull
docker compose up -d
```

Beim Start spielt Styr die Migrationen der neuen Fassung in die Datenbank ein, danach startet der Server. Scheitert eine Migration, startet der Container nicht, und das Log sagt, woran es lag:

```sh
docker compose logs styr
```

Eine gekoppelte Scanstation lädt von selbst neu, sobald sie eine Minute nicht benutzt wurde.

## Eine feste Fassung verwenden

Ohne Angabe zieht Compose `ghcr.io/sty-re/styr:latest`, das ist die neueste veröffentlichte Fassung. Den Entwicklungsstand gibt es als `ghcr.io/sty-re/styr:main`. Wer selbst bestimmen will, wann es weitergeht, trägt ein Tag in die `.env` ein:

```env
STYR_IMAGE=ghcr.io/sty-re/styr:1.2
```

Zu jeder Version gibt es ein Tag mit der ganzen Nummer (`1.2.3`) und eins mit den ersten beiden Stellen (`1.2`), das die Fehlerbehebungen dieser Reihe mitnimmt. Alle Tags stehen auf der [Paketseite](https://github.com/sty-re/styr/pkgs/container/styr).

## Zurück zu einer älteren Fassung

Migrationen gehen nur vorwärts. Eine ältere Fassung kann mit einer Datenbank, die schon die neue Form hat, nicht umgehen. Zurück geht es deshalb nur zusammen mit der Sicherung von vorher:

1. `STYR_IMAGE` in der `.env` auf das alte Tag setzen.
2. Die Sicherung von vor dem Update einspielen, wie unter [Wiederherstellen](/sicherung/#wiederherstellen) beschrieben.
3. `docker compose up -d`.

Was nach dem Update eingetragen wurde, ist danach weg.
