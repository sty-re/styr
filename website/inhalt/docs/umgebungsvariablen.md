---
titel: Umgebungsvariablen
beschreibung: Alle Umgebungsvariablen von Styr mit Pflicht, Standard und Bedeutung, erzeugt aus dem Quelltext.
reihe: 5
---

# Umgebungsvariablen

Styr prüft diese Variablen beim Start. Fehlt ein Pflichtwert oder passt ein Wert nicht, startet der Container nicht und nennt im Log die Variable. Die Liste entsteht beim Bauen dieser Seite aus `app/src/env.ts`.

## Compose-Datei und Container

Diese Werte liest die Compose-Datei oder das Startskript im Container, nicht Styr selbst:

| Variable | Bedeutung |
|---|---|
| `ORIGIN` | Adresse, unter der Styr im Browser aufgerufen wird. Standard `http://localhost:3000`. Siehe [Installation](/installation/#origin). |
| `STYR_PORT` | Port auf dem Host, Standard `3000`. `127.0.0.1:3000` öffnet ihn nur lokal. |
| `STYR_IMAGE` | Abbild, Standard `ghcr.io/sty-re/styr:latest`. Für eine feste Fassung ein Tag eintragen. |
| `SICHERUNGEN` | Ordner für die [nächtliche Sicherung](/sicherung/), Standard `./sicherungen`. |
| `TZ` | Zeitzone, Standard `Europe/Berlin`. „Heute“ wechselt um Mitternacht in dieser Zone. |
| `BODY_SIZE_LIMIT` | Größte Anfrage, in der Compose-Datei `10M` für Fotos. |
| `ADDRESS_HEADER` | Nur hinter einem Reverse-Proxy: `x-forwarded-for`. Dann zählt Styr falsche Passwörter je Gerät, nicht für alle zusammen. |
| `XFF_DEPTH` | Wie viele Proxys davor stehen, Standard `1`. |

Fehlt `DATABASE_URL`, baut das Startskript sie aus dem Passwort im Volume `geheim`. Fehlen die VAPID-Schlüssel, erzeugt es sie dort einmal. Fehlt `VAPID_SUBJECT`, nennt es `https://sty.re`.

{{umgebungsvariablen}}
