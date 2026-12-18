#!/usr/bin/env sh
# OIDC-Integrationstest gegen Keycloak im Container (tests/keycloak.test.ts).
#
#   werkzeuge/keycloak-test.sh            startet Keycloak, testet, räumt auf
#   KEYCLOAK_PORT=8099 werkzeuge/keycloak-test.sh
#
# Braucht Docker. Der Realm kommt aus tests/keycloak/realm.json: Realm
# "styr", vertraulicher Client "styr", Testperson "anna".
set -eu

BILD=quay.io/keycloak/keycloak:26.4.7
NAME=styr-keycloak-test
PORT="${KEYCLOAK_PORT:-8099}"
APP="$(cd "$(dirname "$0")/.." && pwd)"
REALM="$APP/tests/keycloak"

# Git Bash unter Windows: Docker braucht einen Windows-Pfad und keine Umschreibung.
if command -v cygpath >/dev/null 2>&1; then
	REALM="$(cygpath -w "$REALM")"
	export MSYS_NO_PATHCONV=1
fi

aufraeumen() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap aufraeumen EXIT INT TERM
aufraeumen

docker run -d --name "$NAME" -p "127.0.0.1:$PORT:8080" \
	-v "$REALM:/opt/keycloak/data/import:ro" \
	"$BILD" start-dev --import-realm >/dev/null

echo "Keycloak startet auf Port $PORT …"
i=0
until curl -fsS "http://127.0.0.1:$PORT/realms/styr/.well-known/openid-configuration" >/dev/null 2>&1; do
	i=$((i + 1))
	if [ "$i" -gt 120 ]; then
		echo "Keycloak antwortet nach zwei Minuten nicht. Log:" >&2
		docker logs --tail 40 "$NAME" >&2
		exit 1
	fi
	sleep 1
done

cd "$APP"
STYR_KEYCLOAK_URL="http://127.0.0.1:$PORT" npx vitest run tests/keycloak.test.ts
