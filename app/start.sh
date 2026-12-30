#!/bin/sh
# Start im Container: Geheimnisse aufnehmen, Migrationen, Server.
#
# Mit der Compose-Datei aus docker/ liegt unter /geheim ein Volume, das
# der Datenbank-Dienst beim ersten Start mit einem Passwort füllt. Fehlt
# DATABASE_URL, wird sie daraus gebaut; fehlen die VAPID-Schlüssel für
# Web Push, werden sie einmal erzeugt und dort abgelegt. Wer alles selbst
# über die Umgebung setzt (eigene .env, kein /geheim), merkt davon nichts.
#
# Bricht eine Migration ab, startet der Container gar nicht erst mit
# halbem Schema.
set -e

GEHEIM=${STYR_GEHEIM:-/geheim}

if [ -z "${DATABASE_URL:-}" ] && [ -r "$GEHEIM/db_passwort" ]; then
	# Das Passwort ist URL-kodiert, falls jemand eins mit Sonderzeichen
	# hineinlegt; das erzeugte besteht nur aus Buchstaben und Ziffern.
	kodiert=$(node -e 'process.stdout.write(encodeURIComponent(require("fs").readFileSync(process.argv[1], "utf8").trim()))' "$GEHEIM/db_passwort")
	export DATABASE_URL="postgres://styr:${kodiert}@${STYR_DB_HOST:-db}:5432/styr"
	echo "Styr: Datenbank-Passwort aus $GEHEIM/db_passwort."
fi

if [ -z "${VAPID_PUBLIC_KEY:-}" ] || [ -z "${VAPID_PRIVATE_KEY:-}" ]; then
	if [ ! -s "$GEHEIM/vapid.json" ] && [ -d "$GEHEIM" ] && [ -w "$GEHEIM" ]; then
		echo "Styr: Erzeuge VAPID-Schlüssel für Web Push in $GEHEIM/vapid.json."
		(
			umask 077
			node -e 'process.stdout.write(JSON.stringify(require("web-push").generateVAPIDKeys()))' > "$GEHEIM/vapid.json.neu"
			mv "$GEHEIM/vapid.json.neu" "$GEHEIM/vapid.json"
		)
	fi
	if [ -r "$GEHEIM/vapid.json" ]; then
		VAPID_PUBLIC_KEY=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).publicKey)' "$GEHEIM/vapid.json")
		VAPID_PRIVATE_KEY=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).privateKey)' "$GEHEIM/vapid.json")
		export VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY
	fi
fi

# Der Push-Dienst verlangt eine Kontaktadresse. Ohne eigene nennt Styr die
# Projektseite. Mit ORIGIN nähme Apple keine Mitteilung an, wenn es den Namen
# nur zu Hause gibt (haus.lan, nas.local), und es verriete, wo Styr läuft.
if [ -n "${VAPID_PUBLIC_KEY:-}" ] && [ -z "${VAPID_SUBJECT:-}" ]; then
	export VAPID_SUBJECT=https://sty.re
fi

echo "Styr: Migrationen einspielen …"
node --experimental-strip-types src/lib/server/db/migrate.ts
echo "Styr: Server startet auf Port ${PORT:-3000}."
exec node build/index.js
