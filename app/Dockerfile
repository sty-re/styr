# syntax=docker/dockerfile:1
# Styr – Abbild für amd64 und arm64. Fertig gebaut unter
# ghcr.io/sty-re/styr, Start mit docker/docker-compose.yml.
FROM node:26-alpine AS bau

WORKDIR /bau
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# SvelteKit 3 prüft die Umgebung schon beim Bauen (src/env.ts). Beim Bau
# gibt es die echten Werte noch nicht, also steht hier ein Platzhalter.
# Weil alle Variablen `static: false` sind, landet davon nichts im Bundle:
# Die echten Werte liest der Server beim Start und prüft sie dann erneut.
ENV DATABASE_URL=postgres://bau@bau/bau

RUN npm run build && npm prune --omit=dev

FROM node:26-alpine

LABEL org.opencontainers.image.title="Styr" \
      org.opencontainers.image.description="Einkaufsliste, Vorrat, Rezepte und Essensplan für den Haushalt" \
      org.opencontainers.image.source="https://github.com/sty-re/styr" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"

WORKDIR /app

# "Heute" wechselt um Mitternacht in der eingestellten Zeitzone, nicht
# um Mitternacht UTC. Ändern über TZ beim Start.
ENV NODE_ENV=production \
    TZ=Europe/Berlin

# Nicht als root laufen. uid und gid 1001 sind fest, die Compose-Datei
# vergibt danach die Rechte am Volume mit den Geheimnissen.
RUN apk add --no-cache tzdata \
    && addgroup -g 1001 styr && adduser -D -u 1001 -G styr styr

COPY --from=bau --chown=styr:styr /bau/build ./build
COPY --from=bau --chown=styr:styr /bau/node_modules ./node_modules
COPY --from=bau --chown=styr:styr /bau/drizzle ./drizzle
COPY --from=bau --chown=styr:styr /bau/package.json ./
COPY --from=bau --chown=styr:styr /bau/src/lib/server/db/migrate.ts ./src/lib/server/db/migrate.ts
COPY --chown=styr:styr --chmod=755 start.sh ./

USER styr
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:3000/gesundheit || exit 1

CMD ["./start.sh"]
