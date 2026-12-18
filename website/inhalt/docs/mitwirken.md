---
titel: Mitwirken
beschreibung: Styr lokal entwickeln ohne Postgres und ohne Anmeldedienst, Prüfungen vor einem Pull Request und die Regeln für Sprache und Lizenz.
reihe: 13
---

# Mitwirken

Der Quellcode liegt auf [GitHub](https://github.com/sty-re/styr). Fehler und Wünsche gehen als Issue dorthin, Änderungen als Pull Request.

## Lokal entwickeln

Styr ist eine SvelteKit-App mit PostgreSQL. Für die Entwicklung braucht es weder einen Postgres-Server noch einen Anmeldedienst: Eine eingebaute PGlite-Datenbank ersetzt Postgres, und eine Schein-Anmeldung meldet dich ohne Passwort an. Das Abbild und die Prüfungen laufen mit Node 26.

```sh
git clone https://github.com/sty-re/styr.git
cd styr/app
npm ci
cp .env.lokal.example .env
mkdir -p .lokal
npm run dev:db
```

`npm run dev:db` startet PGlite als Server auf `127.0.0.1:54329` und läuft weiter. In einem zweiten Terminal:

```sh
npm run db:migrate
npm run db:testdaten
npm run dev
```

Styr läuft dann unter `http://127.0.0.1:5176`, angemeldet als der Benutzer aus `SCHEIN_BENUTZER` in der `.env`. Das gilt nur in `npm run dev`, im gebauten Server hat `SCHEIN_BENUTZER` keine Wirkung.

PGlite nimmt nur eine Verbindung an. `db:migrate` und `db:testdaten` gehen deshalb nur, solange `npm run dev` nicht läuft.

## Vor einem Pull Request

```sh
npm run check
npm run build
npm test
```

Alle drei müssen ohne Fehler durchlaufen. Wer an der Oberfläche arbeitet, lässt dazu die Oberflächentests laufen (`npm run test:e2e`, mit Playwright auf iPhone-, iPad- und Mac-Größe). Die Prüfungen laufen bei jedem Pull Request auch auf GitHub.

## Sprache

- Die Oberfläche ist Deutsch. Neue Texte auch.
- Bezeichner im Code sind ebenfalls deutsch, wie im übrigen Code: `posten_eintragen()`, nicht `addItem()`.
- Kommentare erklären, warum etwas so gebaut ist.

## Lizenz

Styr steht unter der [GNU Affero General Public License 3.0](https://github.com/sty-re/styr/blob/main/LICENSE) oder einer späteren Fassung. Wer beiträgt, stellt seinen Beitrag unter dieselbe Lizenz. Wer eine geänderte Fassung von Styr für andere über das Netz betreibt, muss ihnen den Quellcode dieser Fassung anbieten.
