---
titel: Home Assistant
beschreibung: Styr als Home-Assistant-App mit Ingress oder über die Integration mit Einkaufsliste, Essensplan, Vorrat, Ereignissen und Assist verbinden.
reihe: 1
---

# Home Assistant

Installiere Styr nur einmal. Unter **Home Assistant OS** kannst du die App verwenden. Bei **Home Assistant Container** läuft Styr separat mit [Docker Compose](/installation/). Läuft Styr bereits in Docker, kannst du es auch unter Home Assistant OS direkt über die [Integration](/home-assistant/#integration-installieren) einbinden. Eine zusätzliche App würde einen zweiten Haushalt mit eigener Datenbank anlegen.

- **Home-Assistant-App:** Führt Styr samt eigener PostgreSQL-18-Datenbank direkt in Home Assistant OS oder Supervised aus, mit eigenem Eintrag in der Seitenleiste (Ingress), automatischen Hot-Backups und Supervisor-Erkennung.
- **Home-Assistant-Integration:** Bindet ein beliebiges Styr über `/api/v1/` mit Live-Ereignissen (SSE) ein, egal ob Styr als App in Home Assistant oder extern mit Docker Compose läuft.

Beide liegen im Repository `https://github.com/sty-re/styr-homeassistant`.

## App installieren

<div class="wege"><a class="knopf" href="https://my.home-assistant.io/redirect/supervisor_addon/?addon=caed59fb_styr&amp;repository_url=https%3A%2F%2Fgithub.com%2Fsty-re%2Fstyr-homeassistant">In Home Assistant hinzufügen</a></div>

Der Knopf öffnet Styr im App-Store deines Home Assistant und fügt das Repository dabei selbst hinzu. Dort auf **Installieren** tippen, **In Seitenleiste anzeigen** einschalten und die App starten.

Ohne den Knopf geht es so:

1. In Home Assistant unter Einstellungen › **Apps** › **App-Store** oben rechts das Menü (**⋮**) öffnen und **Repositories** wählen.
2. Das Repository hinzufügen:
   ```text
   https://github.com/sty-re/styr-homeassistant
   ```
3. **Styr** öffnen und wie oben installieren und starten.

Beim ersten Start richtet die App PostgreSQL 18 unter `/data/postgres` ein, erzeugt Datenbankpasswort und Web-Push-Schlüssel unter `/data/secrets/`, legt einen Systemschlüssel (`Home Assistant (App)`) für die Integration an, meldet sich beim Supervisor zur automatischen Erkennung und kopiert die mitgelieferte Integration nach `/config/custom_components/styr`.

Beim ersten Öffnen über die Seitenleiste meldet Ingress das aktive Home-Assistant-Konto automatisch als erstes Styr-Konto an.

### Optionen der App

Die meisten Optionen ohne Wert blendet Home Assistant aus, bis du **Nicht verwendete optionale Konfigurationsoptionen einblenden** einschaltest.

| Option | Standard | Bedeutung |
| --- | --- | --- |
| `ha_ingress_registration` | `invited` | `invited` legt nur das erste Konto beim ersten Öffnen an. Alle anderen brauchen ein eigenes Konto in Styr, das über einen Einladungslink an der direkten Adresse entsteht. `all` legt für jede Home-Assistant-Person automatisch ein Konto an. |
| `local_accounts` | `auto` | Anmeldung mit Benutzername und Passwort für den Direktzugriff (`auto`, `on`, `off`). Bei `auto` aktiv, solange kein OIDC konfiguriert ist. |
| `household_name` | *(leer)* | Optionaler Haushaltsname für `/api/v1/info` und die Anzeige in Home Assistant. |
| `origin` | *(leer)* | Adresse für den Direktzugriff (z. B. `https://styr.example.org`). Wird auch für teilbare Einladungslinks genutzt; Formulare über Ingress bleiben daneben nutzbar. |
| `vapid_subject` | *(leer)* | Kontaktadresse für Web Push (z. B. `mailto:admin@example.org`). Standard ist `https://sty.re`. |
| `open_food_facts` | `false` | Schlägt unbekannte Strichcodes bei Open Food Facts nach (siehe [Scanstation](/scanstation/)). |
| `open_food_facts_contact` | *(leer)* | Optionaler Kontakt für die `User-Agent`-Kennung bei Open Food Facts. |
| `scan_stations` | `false` | Schaltet [Scanstationen](/scanstation/) ein. Sie brauchen den Direktzugriff. |
| `kitchen_scales` | `false` | Schaltet [Küchenwaagen](/waage/) ein. Sie brauchen den Direktzugriff. |
| `ai_provider` | `off` | Wer [Rezepte liest](/rezepte-lesen-lassen/), von Fotos und aus Text: `claude`, `openai` oder `compatible` für einen eigenen Server. Fotos und Texte gehen dorthin. Dazu `ai_api_key`, bei `compatible` stattdessen `ai_url`, und freiwillig `ai_model`. |
| `speech_url` | *(leer)* | Server, der Gesprochenes aufschreibt: `https://api.openai.com/v1` oder ein eigener Whisper-Server. Dazu bei Bedarf `speech_api_key` und `speech_model`. |
| `oidc_*` | *(leer)* | OpenID Connect für den Direktzugriff (`oidc_issuer`, `oidc_client_id`, optional `oidc_client_secret`, `oidc_name`, `oidc_scopes`, `oidc_registration`, `oidc_groups`, `oidc_emails`). |
| `install_integration` | `true` | Kopiert `custom_components/styr` automatisch nach `/config/custom_components/styr`. Ausschalten, wenn die Integration über den Marketplace verwaltet wird. |
| `log_level` | `info` | Ausführlichkeit der App-Protokolle (`trace` bis `fatal`). |

`scan_stations`, `kitchen_scales`, `ai_*` und `speech_*` gibt es ab Fassung 0.2.0.1 der App. Das Mikrofon geht nur, wenn Home Assistant über HTTPS geöffnet ist.

### Wann der Direktzugriff nötig ist

Ohne freigegebenen Port ist Styr ausschließlich über Home Assistant Ingress erreichbar. Für den Browser am Computer und den schnellen Zugriff in der Home-Assistant-App reicht das aus.

Ein eigener Direktzugriff über HTTPS ist nötig für:

- **iPhone- und iPad-App vom Home-Bildschirm:** Safari installiert Styr nur von einer eigenen Adresse aus als Web-App, nicht aus dem Ingress-Rahmen.
- **Web-Push-Mitteilungen:** Morgenmitteilung und Kochtimer brauchen eine eigene HTTPS-Adresse (auf iOS als Home-Bildschirm-App).
- **Teilbare Einladungslinks:** Ingress-Adressen enthalten einen Sitzungstoken und lassen sich nicht weitergeben. Mit gesetztem `origin` baut Styr Einladungslinks für die Direktadresse.
- **Scanstation, Küchenwaage und Apple-Kurzbefehle:** `/station/koppeln`, `/waage/v1/` und `/api/liste` brauchen direkten Zugang außerhalb von Ingress.

So wird der Direktzugriff eingerichtet:

1. In der App unter **Konfiguration** › **Netzwerk** den Schalter **Deaktivierte Ports einblenden** einschalten und dem Port `3000/tcp` einen Host-Port zuweisen (etwa `3000`).
2. Einen HTTPS-Reverse-Proxy (z. B. Caddy, Nginx Proxy Manager, Traefik oder Tailscale Serve) vor `http://<home-assistant-ip>:3000` setzen und `X-Forwarded-Proto`, `X-Forwarded-Host` und `X-Forwarded-For` weiterreichen. An der letzten erkennt Styr, wer Passwörter rät. Ohne sie könnte ein Fremder alle aussperren.
3. Unter **Optionen** den Schalter **Nicht verwendete optionale Konfigurationsoptionen einblenden** einschalten, die Adresse aus dem Browser bei **Öffentliche Adresse (ORIGIN, optional)** (`origin`) eintragen und die App neu starten. Ingress und Direktzugriff laufen danach parallel.
4. Für die Anmeldung an der direkten Adresse in Styr unter Einstellungen › **Personen** dich selbst einladen und über den Link ein zweites Konto mit Passwort anlegen. Dein Konto aus der Seitenleiste hat kein Passwort. Auch über OIDC entsteht ein zweites Konto. Mitteilungen und persönliche Einstellungen gehören zu dem Konto, mit dem du angemeldet bist.

### Styr und Kvit verbinden

Ab Styr 0.3.4 und Kvit 0.8.6 finden sich die beiden Apps auf demselben Home Assistant.

1. Öffne [Kvit](https://github.com/bryggers/kvit-homeassistant) und melde dich mit deinem persönlichen Paperless-Konto mit Superuser-Rechten an. Das Dienstkonto von Kvit darf auf „Nur lesen“ bleiben.
2. Öffne Styr in der Seitenleiste. Tippe unter **Einstellungen › Verbindungen** bei **Kvit** auf **Verbinden**.
3. Vergleiche die Zahl in beiden Apps. Tippe in Kvit nur bei gleicher Zahl auf **Erlauben**.

Styr vergibt einen Schlüssel nur für Kassenbons. Du musst ihn weder anlegen noch kopieren. Der Styr-Port kann geschlossen bleiben. Die Home-Assistant-Integration brauchst du dafür nicht.

**Kvit in Home Assistant** öffnet die App-Seite für Home-Assistant-Administratoren. Wähle **Benutzeroberfläche öffnen** und dann **Kvit öffnen**. Du kannst Kvit auch direkt über seine Adresse öffnen, im Heimnetz normalerweise am Port 3400. Hat Kvit eine feste Adresse angegeben, führt **Kvit öffnen** in Styr direkt dorthin.

Für die Artikel auf einem Bon braucht Kvit eine KI, die Bilder lesen kann. In Kvit 0.8.6 für Home Assistant lässt sie sich noch nicht einrichten. Die Rezept-Einstellung von Styr gilt nur für Styr.

### Styr und Pleje als Apps in Home Assistant

Laufen beide als App in Home Assistant, findet Styr Pleje von selbst. Tippe in Styr unter Einstellungen › **Verbindungen** bei „Gefunden“ auf **Verbinden** und merke dir die Zahl. Öffne dann Pleje und tippe auf **Erlauben**, wenn dort dieselbe steht. Das geht ab Styr 0.3.1 und Pleje 0.5.0, einen Schlüssel brauchst du dafür nicht.

### Styr und Pleje auf verschiedenen Rechnern

Soll Pleje aus Docker auf die Styr-App zugreifen, braucht es den Host-Port aus Schritt 1. Im vertrauten Heimnetz kannst du dafür auch eine lokale Adresse wie `http://192.168.1.20:3000` unter `origin` eintragen und die App neu starten. Verwende die IP von Home Assistant und den gewählten Host-Port. Für Übertragungen außerhalb des Heimnetzes nutze HTTPS. Eine Portfreigabe am Internetrouter ist nicht nötig.

Läuft Styr in Docker und Pleje als App, gib entsprechend den Port der Pleje-App frei. Trage unter **Einstellungen › Verbindungen** in Styr die Direktadresse von Pleje und den Pleje-Schlüssel ein. Auch die [ORIGIN von Styr](/installation/#origin) muss aus Pleje erreichbar sein. `STYR_PORT` darf dafür nicht nur an `127.0.0.1` gebunden sein. Nach der gemeinsamen Anleitung eingerichtet, [bekommt Styr zusätzlich einen Port im Heimnetz](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#docker-dienste-im-heimnetz-freigeben). Eine Adresse aus der Home-Assistant-Seitenleiste gilt nur für die Browsersitzung. `localhost` führt aus einem Container zum Container selbst. Zeigt Styr „einseitig“, prüfe den Rückweg von Pleje zu Styr und wähle danach **Erneut verbinden**.

### Sicherung und Wiederherstellung

Bei jeder Home-Assistant-Sicherung der App zieht Styr im laufenden Betrieb ein konsistentes Datenbank-Abbild (`pg_dump` nach `/data/backup/styr.dump`, inklusive aller Rezept- und Produktfotos) und räumt die Zwischendatei nach dem Archivieren wieder weg. Beim Wiederherstellen spielt die App das Abbild in einer Transaktion zurück und führt fehlende Migrationen aus.

### Von der App nach Docker umziehen

Kommt später ein eigener Rechner für Docker dazu, nimmst du mit, was in Styr steht. Die Optionen der App trägst du neu in die `.env` ein ([Umgebungsvariablen](/umgebungsvariablen/)), und die Mitteilungen schaltet jede Person unter der neuen Adresse wieder ein. Umgekehrt geht es nicht.

1. In Home Assistant unter Einstellungen › System › **Backups** ein Backup anlegen, in dem die App **Styr** steckt, und herunterladen. Fragt Home Assistant dabei nach dem Verschlüsselungscode, gib ihn ein. Danach die App anhalten.
2. Auf dem neuen Rechner der [Installation](/installation/) folgen, bis vor `docker compose up -d`. Das Backup kommt als `Backup.tar` in denselben Ordner.
3. Dort die Daten einspielen und Styr starten:

   ```sh
   tar -xOf Backup.tar caed59fb_styr.tar.gz | tar -xzO data/backup/styr.dump > styr.dump &&
   docker compose up -d --wait db &&
   docker compose exec -T db pg_restore -U styr -d styr --exit-on-error --single-transaction --no-owner --no-acl < styr.dump &&
   docker compose up -d --wait
   ```

   Meldet er `already exists`, lief Styr hier schon einmal. Dann löschst du mit `docker compose down -v`, was dort schon steht, und führst den Block noch einmal aus.

4. Dein Konto aus der Seitenleiste hat kein Passwort. Hast du noch kein zweites, [lädst du dich auf dem Server selbst ein](/erstes-konto/#niemand-kommt-mehr-hinein).
5. In Home Assistant unter Einstellungen › **Geräte & Dienste** › **Styr** im Menü ⋮ **Neu konfigurieren** wählen und die neue Adresse und einen [neuen Schlüssel](/home-assistant/#manuell-mit-schluessel-einrichten) eintragen. Entitäten und Automationen bleiben. Danach die App deinstallieren. Nur angehalten startet sie mit dem nächsten Neustart wieder, und die Integration wechselt zu ihr zurück. Neue Fassungen der Integration holst du ab jetzt [im Marketplace](/home-assistant/#ueber-den-marketplace-externes-styr-oder-eigene-verwaltung).
6. Pleje kennt noch die alte Adresse. In Home Assistant verbindet die Integration von Pleje die beiden neu: unter **Konfigurieren** den Schalter **Pleje und Styr miteinander verbinden** einschalten. Sonst geht es in Styr unter Einstellungen › **Verbindungen**.
7. Läuft alles, löschst du `Backup.tar` und `styr.dump`, auch das Backup unter deinen Downloads. Darin stehen Schlüssel, und verschlüsselt ist es dort nicht mehr.

## Integration installieren

### Über die App (automatisch)

Mit `install_integration: true` (Standard) kopiert die App die Integration beim Start nach `/config/custom_components/styr`.

1. Home Assistant nach dem ersten Start der App **einmal neu starten**, damit die neue Integration geladen wird.
2. Unter Einstellungen › **Geräte & Dienste** erscheint **Styr** im Abschnitt **Entdeckt**.
3. Auf **Hinzufügen** tippen und bestätigen. Adresse und Systemschlüssel werden automatisch übernommen.

### Über den Marketplace (externes Styr oder eigene Verwaltung)

Läuft Styr außerhalb von Home Assistant (z. B. mit Docker Compose) oder soll der Marketplace Updates übernehmen, geht es ab Home Assistant 2026.11 so:

1. Bei Nutzung der App zuerst `install_integration` ausschalten.
2. [Styr im Marketplace öffnen](https://my.home-assistant.io/redirect/marketplace_repository/?owner=sty-re&repository=styr-homeassistant&category=integration). Ohne den Link: unter Einstellungen › **Marketplace** auf **Über Link hinzufügen** tippen und `https://github.com/sty-re/styr-homeassistant` eintragen. Ist GitHub noch nicht verbunden, fragt der Marketplace danach.
3. Installiere **Styr**. Falls die Einrichtung nicht von selbst startet, öffne **Einstellungen › Geräte & Dienste › Integration hinzufügen › Styr**.
4. Gib die Adresse ein, unter der Home Assistant Styr erreicht. Lass das Feld für den Schlüssel leer und öffne den Link neben der Zahl.
5. Vergleiche beide Zahlen. Stimmen sie überein, tippe in Styr auf **Erlauben** und bestätige in Home Assistant. Die Zahl gilt fünf Minuten.

In Styr findest du den Marketplace und die Eingabe der Zahl unter **Einstellungen › Verbindungen › Home Assistant › Integration einrichten**. Unter **Einstellungen › Kurzbefehle** kannst du den Zugang widerrufen. Mit älteren Versionen kannst du weiter einen [Schlüssel von Hand eintragen](/home-assistant/#manuell-mit-schluessel-einrichten).

In einem älteren Home Assistant, ab 2026.9, den Ordner `custom_components/styr` aus dem Repository nach `/config/custom_components/` kopieren und Home Assistant neu starten.

### Manuell mit Schlüssel einrichten

Falls du die Verbindung mit einem eigenen Schlüssel einrichten möchtest, gehe so vor.

1. In Styr unter Einstellungen › **Kurzbefehle** › **Für Home Assistant …** einen Schlüssel anlegen und den einmalig angezeigten `styr_…`-Schlüssel kopieren. Fehlt der Knopf, wähle **Neuer Schlüssel …** und den Bereich **Haushalt (API v1)**. „Nur Einkaufsliste“ reicht für die Integration nicht. Sperrt der Browser das Kopieren, etwa bei HTTP im Heimnetz, öffnet sich ein Feld. Tippe hinein und wähle „Kopieren“.
2. In Home Assistant unter Einstellungen › **Geräte & Dienste** › **Integration hinzufügen** › **Styr** wählen.
3. Die von Home Assistant erreichbare Basisadresse von Styr (z. B. `https://styr.example.org`, ohne `/api/liste`) und den Schlüssel eintragen.

Über **Konfigurieren** an der Integration lassen sich später der Ablauf-Horizont in Tagen (Standard `3`) sowie der Abrufintervall-Rückfall anpassen.

## Entitäten

Die Integration legt ein Gerät **Styr** mit diesen Entitäten an:

| Plattform | Entität | Funktion |
| --- | --- | --- |
| `todo` | Einkaufsliste | Zweiseitige Liste (hinzufügen, ändern, abhaken, löschen) mit Live-Abgleich über SSE. |
| `calendar` | Essensplan | Zeigt geplante Essen; unterstützt Anlegen, Verschieben/Ändern und Löschen. |
| `sensor` | Offene Posten auf der Liste | Anzahl offener Einträge auf der Einkaufsliste. |
| `sensor` | Braucht Nachschub | Anzahl Vorräte unter Mindestmenge oder knapp. |
| `sensor` | Läuft bald ab | Anzahl Vorräte innerhalb des eingestellten Ablauf-Fensters (`tage`). |
| `sensor` | Heutiges Essen | Titel des heutigen Essens (oder `unknown`, wenn nichts geplant ist). |
| `sensor` | Rezepte | Anzahl gespeicherter Rezepte. |
| `binary_sensor` | Läuft heute ab | `on`, wenn mindestens ein Vorrat heute oder bereits abgelaufen ist. |
| `image` | Heutiges Rezeptfoto | Foto des heutigen geplanten Rezepts. |
| `event` | Bestand unter Mindestmenge | Löst aus, wenn eine Buchung den Bestand unter die Mindestmenge drückt. |
| `event` | Stations-Scan | Löst bei jedem Scan an einer gekoppelten Scanstation aus. |
| `event` | Kochtimer abgelaufen | Löst aus, wenn ein Timer im Kochmodus abläuft. |
| `button` | Fehlende Zutaten für Essensplan auf die Liste | Überträgt fehlende Zutaten des laufenden Plans auf die Einkaufsliste. |

Die IDs auf dieser Seite, etwa `todo.styr_einkaufsliste`, gelten für ein deutsches Home Assistant ohne Haushaltsnamen. Hat dein Haushalt einen (`HAUSHALT_NAME`, in der App `household_name`), steht er mit darin: Bei „Musterhaus“ heißt die Liste `todo.styr_musterhaus_einkaufsliste`. Gib ihr dann unter **Sprachassistenten** den Alias „Styr Einkaufsliste“, sonst versteht Home Assistant „Füge Milch zur Styr Einkaufsliste hinzu“ falsch.

Zusätzlich gibt es standardmäßig deaktivierte Diagnose- und Detail-Entitäten, die sich bei Bedarf auf der Geräteseite aktivieren lassen: `binary_sensor` **Live-Verbindung** (Status des SSE-Streams) sowie die Sensoren **Fehlende Essensplan-Zutaten**, **Noch einzuräumen** und **Aktive Kochsitzungen**.

## Aktionen

Alle Aktionen sind unter dem Dienstbereich `styr` verfügbar. Abfrage-Aktionen liefern strukturierte Daten über `response_variable`.

Sind zwei Styr eingerichtet, etwa für ein Ferienhaus, braucht jede Aktion zusätzlich `entry_id`. Im Editor wählst du dafür unter **Styr-Instanz** den Haushalt. Damit die beiden verschieden heißen, gib ihnen vor dem Einrichten je einen Namen: `HAUSHALT_NAME` in der `.env`, in der App `household_name`.

- `styr.add_item` – Posten auf die Einkaufsliste setzen (`text` oder `name`, optional `amount`, `unit`, `note`, `allow_duplicate`).
- `styr.book_stock` – Vorrat einräumen oder entnehmen (`action`: `einraeumen`/`entnehmen`, `amount`, dazu `stock_id`, `food_id` oder `name`, optional `unit`, `location`, `best_before`, `idempotency_key`).
- `styr.undo_booking` – Eine Buchung rückgängig machen (`booking_id`).
- `styr.plan_meal` – Rezept (`recipe_id`) oder Freitext (`free_text`) für ein Datum (`date`) einplanen.
- `styr.add_missing_to_list` – Fehlende Zutaten für ein Rezept (`recipe_id`) oder einen Zeitraum (`start_date`, `end_date`) auf die Einkaufsliste setzen.
- `styr.get_today`, `styr.get_stock`, `styr.get_meal_plan`, `styr.get_recipes` – Aktuellen Stand abfragen (nur mit Antwortdaten).

### Beispiele in YAML

Einen Posten eintragen:

```yaml
action: styr.add_item
data:
  name: Hafermilch
  amount: 2
  unit: l
  note: ungesüßt
```

Eine Packung aus dem Vorrat entnehmen:

```yaml
action: styr.book_stock
data:
  action: entnehmen
  name: Reis
  amount: 1
  unit: Packung
```

Den Tagesüberblick in einem Skript abfragen und als Mitteilung senden:

```yaml
sequence:
  - action: styr.get_today
    response_variable: heute
  - action: notify.mobile_app_mein_telefon
    data:
      title: Styr heute
      message: >-
        {% if heute.essen_heute %}
          Heute gibt es {{ heute.essen_heute | map(attribute='name') | join(', ') }}.
        {%- else %}
          Für heute ist noch nichts geplant.
        {%- endif %}
        Auf der Liste: {{ heute.liste_offen_anzahl }}.
```

## Ereignisse

Echtzeit-Ereignisse aus `/api/v1/ereignisse` aktualisieren die jeweiligen `event`-Entitäten und werden zusätzlich auf dem Event-Bus von Home Assistant als `styr_event` veröffentlicht (`event_type`: `bestand_unter_minimum`, `station_scan` oder `kochtimer_abgelaufen`).

Beispiel einer Automation, die eine Mitteilung schickt, sobald ein Vorrat unter seine Mindestmenge fällt:

```yaml
alias: Styr – Bestand unter Mindestmenge melden
trigger:
  - trigger: event
    event_type: styr_event
    event_data:
      event_type: bestand_unter_minimum
action:
  - action: notify.mobile_app_mein_telefon
    data:
      title: Vorrat knapp
      message: >-
        {{ trigger.event.data.name }}: nur noch
        {{ trigger.event.data.menge }} {{ trigger.event.data.einheit }}
        (Mindestmenge {{ trigger.event.data.mindestmenge }}).
mode: queued
```

In der Automations-Oberfläche nimmst du dafür den Auslöser **Ereignis empfangen** mit der Entität `event.styr_bestand_unter_mindestmenge` und dem Ereignistyp „Unter Mindestmenge“. Der Zustands-Auslöser löst auch aus, wenn Styr eine Weile weg war oder die Integration neu geladen wird.

## Assist

Die Integration bringt deutsche und englische Sätze für den Essensplan mit:

- „Was gibt es heute zu essen?“ / „Was kochen wir heute?“ / „Was steht heute auf dem Essensplan?“
- Antwortet mit den für heute geplanten Gerichten und nennt fehlende Zutaten, falls noch etwas fehlt.

Einkäufe per Sprache nutzt Home Assistants eingebaute To-do-Steuerung:

- „Füge Milch zur Styr Einkaufsliste hinzu.“
- Soll der kürzere Satz „Füge Milch zur Einkaufsliste hinzu“ direkt in Styr landen, darf Home Assistants eigene Integration **Einkaufsliste** nicht parallel aktiv sein. Entferne sie unter Einstellungen › **Geräte & Dienste** (falls ungenutzt) und gib der Entität `todo.styr_einkaufsliste` unter **Sprachassistenten** den Alias „Einkaufsliste“.

## Fehlersuche

- **Integration erscheint nicht unter „Entdeckt“:** Home Assistant nach dem ersten Start der App einmal neu starten. Prüfen, ob `install_integration` aktiv ist und `/config/custom_components/styr` angelegt wurde.
- **Weitere Home-Assistant-Konten kommen nicht in Styr rein:** Standardmäßig steht `ha_ingress_registration` auf `invited` (nur das erste Konto wird automatisch angelegt). Auf `all` umstellen. Eine Einladung schaltet das Konto aus Home Assistant nicht frei, sie legt über die Direktadresse ein eigenes Styr-Konto an.
- **Kein Einladungslink über Ingress:** Ingress-Adressen sind an die eigene Sitzung gebunden. Für teilbare Einladungslinks `origin` auf die Direktadresse setzen. Oder `ha_ingress_registration` auf `all` stellen, dann öffnen weitere Personen Styr einfach über die Seitenleiste.
- **Kein Web Push und keine iPhone-Home-Screen-App:** Beides funktioniert nur über eine eigene HTTPS-Adresse außerhalb von Ingress (siehe „Direktzugriff“).
- **HTTP 403 beim manuellen Einrichten:** Der API-Schlüssel hat noch den Bereich `liste`. Unter Einstellungen › **Kurzbefehle** einen neuen Schlüssel mit Bereich **Haushalt (API v1)** anlegen.
- **Styr hat eine neue Adresse:** Unter Einstellungen › **Geräte & Dienste** › **Styr** im Menü ⋮ **Neu konfigurieren** wählen und die neue Adresse und den Schlüssel eintragen. Den alten Schlüssel zeigt Styr nicht noch einmal. Hast du ihn nicht mehr, lege unter **Kurzbefehle** einen neuen an.
- **Änderungen erscheinen verzögert:** Auf der Geräteseite die Diagnose-Entität **Live-Verbindung** aktivieren. Bei einem externen Styr hinter einem Reverse Proxy darf der Proxy `/api/v1/ereignisse` nicht puffern (`X-Accel-Buffering: no`). Ohne SSE fragt die Integration alle fünf Minuten nach, einstellbar unter **Konfigurieren**.
- **Schlüssel der App versehentlich widerrufen:** App einmal neu starten. Sie legt dann selbst einen neuen Systemschlüssel an und aktualisiert die Supervisor-Erkennung.

## Entfernen

1. Unter Einstellungen › **Geräte & Dienste** › **Styr** den Eintrag löschen.
2. Läuft Styr außerhalb von Home Assistant, dort unter Einstellungen › **Kurzbefehle** den Schlüssel widerrufen. Hat Home Assistant damit Pleje und Styr verbunden, verbindest du die beiden danach in Pleje neu.
3. Die Integration im Marketplace entfernen oder den Ordner `custom_components/styr` löschen und Home Assistant neu starten.

Die App deinstallierst du unter Einstellungen › **Apps** › **Styr**. Dabei gehen ihre Daten verloren, sie stecken danach nur noch in den Backups von Home Assistant.

## Einweg-Spiegelung (ohne Integration)

Falls Styr nur mit Docker Compose läuft und keine Custom Integration installiert werden soll, bleibt die ältere Einweg-Spiegelung über Umgebungsvariablen bestehen (`HA_BASIS`, `HA_TOKEN`, optional `HA_LISTE`; siehe [Umgebungsvariablen](/umgebungsvariablen/)). Sie spiegelt ausschließlich offene Einkaufsposten von Styr in eine bestehende Home-Assistant-To-do-Liste. Für zweiseitigen Abgleich, Essensplan, Vorrat, Ereignisse und Assist ist die Integration der bessere Weg.
