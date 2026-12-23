#!/bin/sh
# Server für die Oberflächentests (tests-e2e/, `npm run test:e2e`).
#
# Eigene Datenbank im Speicher auf Port 54339 und eigener Dev-Server auf
# Port 5177 – die Daten von `npm run dev` (Port 5176, .lokal/) bleiben
# unberührt, beide können gleichzeitig laufen. Bei jedem Start frisch:
# Migrationen, dann die Testdaten ohne Fotos (kein Netz nötig).
#
# Playwright startet das über `webServer` in playwright.config.ts und
# beendet es danach; pglite-server räumt den Dev-Server mit ab.
#
# Andere Ports, etwa neben einem zweiten Lauf: E2E_PORT, E2E_DB_PORT und
# E2E_KI_PORT.
set -e
cd "$(dirname "$0")/.."

export E2E_PORT="${E2E_PORT:-5177}" E2E_DB_PORT="${E2E_DB_PORT:-54339}"
export DATABASE_URL="postgres://postgres:postgres@127.0.0.1:$E2E_DB_PORT/postgres"
export DB_VERBINDUNGEN=1
export OIDC_ISSUER=https://auth.invalid/
export OIDC_CLIENT_ID=e2e
export OIDC_CLIENT_SECRET=e2e
export SCHEIN_BENUTZER=ben
export VITE_ZWISCHENABLAGE=".lokal/vite-$E2E_PORT"
export ORIGIN="http://127.0.0.1:$E2E_PORT"
export TESTDATEN_FOTOS=aus
export STATIONEN=an
export WAAGEN=an
# Rezepte lesen und Sprechen, gegen einen nachgebauten Anbieter (werkzeuge/ki-spielen.mjs).
export E2E_KI_PORT="${E2E_KI_PORT:-11577}"
export KI_ANBIETER=kompatibel KI_ADRESSE="http://127.0.0.1:$E2E_KI_PORT/v1" KI_SPRACHE_ADRESSE="http://127.0.0.1:$E2E_KI_PORT/v1"
# Dieselbe Zone wie timezoneId in playwright.config.ts und TZ in der
# Compose-Datei. In UTC ist nach Mitternacht am Server noch gestern.
export TZ=Europe/Berlin
# Nichts nach außen: kein Push, keine Spiegelung nach HA, keine Metriken.
export VAPID_PUBLIC_KEY= VAPID_PRIVATE_KEY= HA_TOKEN= METRIK_URL=

# Zweiter Aufruf, von pglite-server aus: Der zerlegt --run selbst an
# Leerzeichen und kennt kein &&, deshalb steht der Ablauf hier.
if [ "$1" = "innen" ]; then
	npm run db:migrate
	npm run db:testdaten
	node werkzeuge/ki-spielen.mjs "$E2E_KI_PORT" &
	exec npx vite dev --port "$E2E_PORT" --strictPort
fi

exec npx pglite-server --db=memory:// --port="$E2E_DB_PORT" --host=127.0.0.1 \
	--run="sh werkzeuge/e2e-server.sh innen"
