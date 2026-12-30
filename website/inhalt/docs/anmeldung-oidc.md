---
titel: Anmeldung über OpenID Connect
nav: Anmeldung über OIDC
beschreibung: Styr an Authentik, Keycloak, Pocket ID oder einen anderen OIDC-Anbieter anbinden. Redirect-URI, Variablen, wer ein Konto anlegen darf und was bei Fehlern zu tun ist.
reihe: 4
---

# Anmeldung über OpenID Connect

Styr meldet Personen selbst über OpenID Connect an, ohne vorgeschalteten Proxy. Es nutzt den Authorization Code Flow mit PKCE. Eingeschaltet ist das, sobald `OIDC_ISSUER` und `OIDC_CLIENT_ID` gesetzt sind.

Mit OIDC sind die lokalen Konten mit Passwort aus, es sei denn, `LOKALE_KONTEN=an` ist gesetzt. Gibt es nur OIDC, führt die Anmeldeseite gleich zum Anbieter. Gibt es beides, steht unter dem Formular „Mit … anmelden“.

**Gibt es schon Konten mit Passwort,** ordnet Styr sie dem Anbieter nicht zu. Wer sich darüber anmeldet, bekommt ein neues Konto. So steigt ihr um:

1. Setze neben den Werten für OIDC auch `LOKALE_KONTEN=an`. Sonst kommt niemand mehr hinein.
2. Lade unter **Einstellungen › Personen** jede Person noch einmal ein, auch dich selbst.
3. Jede meldet sich ab, öffnet ihren Link und tippt unter dem Formular auf **Mit … annehmen**. Das Formular selbst legt wieder ein Konto mit Passwort an. Danach schaltet jede auf ihren Geräten die Mitteilungen wieder ein.
4. Sind alle drin, entfernst du die alten Konten und nimmst `LOKALE_KONTEN=an` wieder heraus. Hatte ein altes Konto Pleje oder Kvit verbunden, verbindest du danach neu.

## Beim Anbieter

- **Redirect-URI:** die Adresse von Styr mit `/anmelden/rueckruf`, also `<ORIGIN>/anmelden/rueckruf`. Zum Beispiel `https://styr.example.org/anmelden/rueckruf`.
- **Client:** vertraulich mit Client-Secret oder öffentlich ohne Secret. Ein öffentlicher Client meldet sich nur mit PKCE an.
- **Scopes:** Styr fragt `openid profile email` an, dazu `offline_access`, wenn der Anbieter es anbietet. Mit `offline_access` bekommt Styr ein Refresh-Token und gleicht Name, E-Mail und Bild einmal am Tag ab. Ohne bleibt es beim Stand der letzten Anmeldung.

Styr liest diese Ansprüche aus dem ID-Token oder der Userinfo:

| Anspruch | Wofür |
|---|---|
| `sub` | ordnet die Person ihrem Konto zu |
| `preferred_username` | Benutzername, sonst `email` |
| `name` | Anzeigename |
| `email`, `email_verified` | für `OIDC_EMAILS` |
| `groups` | für `OIDC_GRUPPEN` |
| `picture` | Bild der Person |

## In Styr

In die `.env` neben der `docker-compose.yml`:

```env
OIDC_ISSUER=https://auth.example.org/application/o/styr/
OIDC_CLIENT_ID=styr
OIDC_CLIENT_SECRET=…
OIDC_NAME=Authentik
```

Stehen sie bei dir noch in der Compose-Datei, übertrage sie in die `.env`, bevor du eine neue Compose-Datei lädst. Sonst sind sie danach weg, und niemand kommt mehr über den Anbieter hinein.

Enthält ein Wert `$` oder ein Leerzeichen mit `#`, setzt du ihn in einfache Anführungszeichen. Nach `docker compose up -d` prüft Styr die Werte beim Start. Ist nur eine der beiden Pflichtangaben gesetzt, startet der Container nicht und sagt im Log, was fehlt.

| Variable | Bedeutung |
|---|---|
| `OIDC_ISSUER` | Adresse des Anbieters, unter der `/.well-known/openid-configuration` liegt |
| `OIDC_CLIENT_ID` | Client-ID beim Anbieter |
| `OIDC_CLIENT_SECRET` | Client-Secret, leer bei einem öffentlichen Client |
| `OIDC_NAME` | Beschriftung des Knopfs „Mit … anmelden“, Standard „SSO“ |
| `OIDC_SCOPES` | feste Scopes statt der Auswahl oben, muss `openid` enthalten |
| `OIDC_ANMELDUNG` | `eingeladen` (Standard) oder `alle`, siehe unten |
| `OIDC_GRUPPEN` | Gruppen, deren Mitglieder ein Konto anlegen dürfen |
| `OIDC_EMAILS` | Adressen oder Domains (`@example.org`), die ein Konto anlegen dürfen |
| `LOKALE_KONTEN` | `an` hält die Anmeldung mit Passwort neben OIDC offen |

Genaue Beschreibungen stehen unter [Umgebungsvariablen](/umgebungsvariablen/).

## Wer ein Konto anlegen darf

Wer sich schon einmal über den Anbieter angemeldet hat, darf das immer wieder. Die erste Anmeldung in einem leeren Styr legt das erste Konto an. In der [App für Home Assistant](/home-assistant/) entsteht es stattdessen beim ersten Öffnen in der Seitenleiste. Für alle anderen gilt:

- `OIDC_ANMELDUNG=eingeladen` (Standard): ein neues Konto nur mit einer [Einladung](/erstes-konto/#weitere-personen-einladen) oder wenn die Person zu `OIDC_GRUPPEN` oder `OIDC_EMAILS` passt.
- `OIDC_ANMELDUNG=alle`: jede Person, die der Anbieter durchlässt. Sind `OIDC_GRUPPEN` oder `OIDC_EMAILS` gesetzt, nur wer dazu passt.

`OIDC_EMAILS` greift nur, wenn der Anbieter die Adresse nicht als unbestätigt meldet (`email_verified`).

Regelt schon der Anbieter, wer sich bei Styr anmelden darf, passt `OIDC_ANMELDUNG=alle`.

## Authentik

1. In der Admin-Oberfläche **Applications** › **Applications** › **New Application**.
2. Name `Styr`, Slug `styr`. Weiter.
3. Als Provider **OAuth2/OpenID Connect** wählen.
4. Client type **Confidential**. **Client ID** und **Client Secret** notieren.
5. Unter **Redirect URIs** einen Eintrag vom Typ **Strict** mit `https://styr.example.org/anmelden/rueckruf`.
6. Einen **Signing Key** wählen.
7. Für den täglichen Abgleich unter **Advanced protocol settings** bei den Scopes die Zuordnung für `offline_access` hinzufügen. Ohne sie gibt Authentik kein Refresh-Token heraus.
8. Speichern.

```env
OIDC_ISSUER=https://auth.example.org/application/o/styr/
OIDC_CLIENT_ID=<Client ID>
OIDC_CLIENT_SECRET=<Client Secret>
OIDC_NAME=Authentik
```

Der Issuer enthält den Slug der Anwendung. Authentik liefert die Gruppen mit dem Scope `profile` im Anspruch `groups`, `OIDC_GRUPPEN` funktioniert also ohne weitere Einstellung.

## Keycloak

1. Den Realm wählen, dann **Clients** › **Create client**.
2. Client type **OpenID Connect**, Client ID `styr`. Weiter.
3. **Client authentication** einschalten, bei den Abläufen **Standard flow** anlassen. Weiter.
4. Unter **Valid redirect URIs** `https://styr.example.org/anmelden/rueckruf` eintragen und speichern.
5. Das Secret steht im Reiter **Credentials**.

```env
OIDC_ISSUER=https://sso.example.org/realms/<realm>
OIDC_CLIENT_ID=styr
OIDC_CLIENT_SECRET=<Secret>
OIDC_NAME=Keycloak
```

`offline_access` ist in Keycloak ein optionaler Scope, den Styr von selbst anfragt.

Für `OIDC_GRUPPEN` braucht Keycloak einen Mapper: Im Client unter **Client scopes** den Eintrag `styr-dedicated` öffnen, **Add mapper** › **By configuration** › **Group Membership**. Token Claim Name `groups`, **Full group path** aus. Sonst kommen die Gruppen als Pfad mit `/` vorn an und passen nicht.

## Pocket ID

1. **Administration** › **Clients** › **Add client**.
2. Name `Styr`, Client type **Confidential**, Callback URL `https://styr.example.org/anmelden/rueckruf`. **Create client**.
3. Auf dem Reiter **General** das Client-Secret kopieren, es erscheint nur einmal. Die Client-ID steht unter **Connection details**.
4. Im Reiter **Access** festlegen, wer sich anmelden darf (**Selected groups** oder **All users**), und speichern. Ein neuer Client lässt sonst niemanden herein.

```env
OIDC_ISSUER=https://id.example.org
OIDC_CLIENT_ID=<Client ID>
OIDC_CLIENT_SECRET=<Client Secret>
OIDC_NAME=Pocket ID
OIDC_ANMELDUNG=alle
```

Der Issuer ist die Adresse von Pocket ID selbst. Weil Pocket ID im Reiter **Access** schon regelt, wer hineinkommt, passt `OIDC_ANMELDUNG=alle`. Den Anspruch `groups` gibt Pocket ID nur mit dem Scope `groups` heraus. Wer `OIDC_GRUPPEN` nutzen will, setzt zusätzlich `OIDC_SCOPES=openid profile email groups offline_access`.

## Andere Anbieter

Jeder Anbieter mit OpenID Connect Discovery geht. Er braucht die Redirect-URI von oben und sollte `preferred_username` und `name` liefern. Fehlen sie im ID-Token, holt Styr sie aus der Userinfo.

## Fehlerbehebung

Scheitert die Anmeldung, zeigt Styr eine Seite mit dem Grund. Die Einzelheiten stehen im Log:

```sh
docker compose logs styr | grep anmeldung
```

| Styr zeigt | Ursache und Abhilfe |
|---|---|
| „… ist nicht erreichbar“ | Styr erreicht `OIDC_ISSUER` nicht. Vom Server aus muss `<OIDC_ISSUER>/.well-known/openid-configuration` antworten. DNS, Netz zwischen den Containern und Zertifikat prüfen. |
| „Rücksprungadresse abgelehnt“ | Die Redirect-URI beim Anbieter passt nicht. Sie muss genau `<ORIGIN>/anmelden/rueckruf` lauten, mit demselben Schema und ohne Schrägstrich am Ende. Stimmt `ORIGIN` nicht, stimmt auch die Adresse nicht. Keycloak und Pocket ID melden das auf ihrer eigenen Seite („Invalid parameter: redirect_uri“ bzw. „is not registered for this client“). |
| „… kennt Styr nicht“ | Der Anbieter lehnt Client-ID oder Secret ab (`invalid_client`). Werte vergleichen. Ein vertraulicher Client braucht das Secret, ein öffentlicher keins. |
| „Die Uhr geht falsch“ | Die Zeit im Token passt nicht zur Uhr des Servers. Auf beiden Rechnern NTP prüfen. |
| „Kein Zugang“ | Für die Person gibt es noch kein Konto, und sie hat weder Einladung noch passende Gruppe oder Adresse. Einladen oder `OIDC_ANMELDUNG`, `OIDC_GRUPPEN`, `OIDC_EMAILS` anpassen. |
| „Anmeldung abgebrochen“ | Die Anmeldung wurde beim Anbieter abgebrochen oder abgelehnt. |
| „Anmeldung abgelaufen“ | Der Anmeldeversuch war älter als zehn Minuten oder lief in einem anderen Fenster. Noch einmal anmelden. |
| „Einladung gilt nicht mehr“ | Die Einladung ist abgelaufen, benutzt oder zurückgezogen. Eine neue anlegen. |

Wird der Name oder das Bild nicht täglich nachgezogen, fehlt meist `offline_access`: Ohne Refresh-Token gleicht Styr nur bei der Anmeldung ab.
