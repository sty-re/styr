# Scanstation auf einem Raspberry Pi (styr-intern #60)

Eine feste Scanstation aus einem Raspberry Pi, einem USB-Scanner und
später einem Display. Was die Station kann und wie das Koppeln
funktioniert: [scanstation.md](scanstation.md).

## Teile

| Teil | Hinweis |
|---|---|
| Raspberry Pi 3B oder neuer | 1 GB RAM reicht für die eine Seite |
| SD-Karte, Netzteil | beim Pi 3B 5 V / 2,5 A Micro-USB |
| Netzwerkkabel | WLAN geht auch, Kabel ist verlässlicher |
| Scanner (USB, meldet sich als Tastatur) | Belegung US, Enter am Ende |
| Display | geht auch später, der Pi läuft erst einmal ohne |

Strom lässt sich über einen PoE-Splitter (802.3af auf Micro-USB) von
einem PoE-Switch holen; dann hängt die Station an derselben USV wie
das Netz. Der Pi 3B hat selbst kein PoE.

## Aufbau

```
Scanner ─USB─▶ Raspberry Pi ─Kabel─▶ Netz ─▶ https://<styr-adresse>
```

- **Raspberry Pi OS Lite (64-bit)**, kein Desktop.
- **Kiosk:** `cage` (Wayland-Kiosk, ein Fenster, sonst nichts) mit
  Chromium im Vollbild, Startseite `/station/koppeln`. Ein gekoppeltes
  Gerät geht von dort gleich zur Station, ein entferntes landet dort
  wieder.
- **Anmeldung:** keine. Das Gerät wird gekoppelt (styr-intern #74) und trägt danach
  das Cookie `styr_station`; es kommt nur an die Station.
- **Netz:** Der Pi muss Styr über HTTPS erreichen. Läuft Styr nur in
  einem Tailscale-Netz, bekommt der Pi einen eigenen Node, am besten
  mit einem Tag wie `tag:station`, dessen Rechte die Richtlinie auf
  Styr beschränkt.

## Einrichten

### 1. SD-Karte

Raspberry Pi OS Lite (64-bit) mit dem Raspberry Pi Imager schreiben.
Beim Pi 3 übernimmt der Imager seine Anpassungen bei Lite-Abbildern
nicht immer; verlässlicher sind eigene cloud-init-Dateien in der
Boot-Partition:

- `user-data`: Hostname, ein Benutzer nur mit SSH-Schlüssel, kein
  Passwort-Login, SSH an, Zeitzone, Tastatur **us**.
- `network-config`: `eth0` per DHCP.
- Kein Geheimnis auf der Karte.

Wer eigene cloud-init-Dateien nimmt, beantwortet die Frage des Imagers
nach Anpassungen mit **Nein**, sonst überschreibt er sie.

### 2. Erster Zugang

- Adresse über die DHCP-Leases des Routers finden, cloud-init abwarten
  (`cloud-init status --wait`).
- Per SSH anmelden, Updates einspielen, `unattended-upgrades` an.
- Bei Bedarf Tailscale aus der signierten Paketquelle
  `pkgs.tailscale.com` und `tailscale up --ssh --hostname=<name>
  --advertise-tags=tag:station`. Getaggte Nodes laufen ohne
  Key-Ablauf.

### 3. Kiosk

- Pakete: `cage`, `chromium`, `grim` (Bildschirmfoto), `fonts-noto`.
- Eigener Benutzer **`station`** ohne sudo, nur für den Browser.
- Dienst `styr-station.service` auf tty1: `cage -s -- chromium --kiosk …`
  mit
  - `--noerrdialogs --no-first-run --disable-infobars`
  - `--autoplay-policy=no-user-gesture-required` (Töne der Station)
  - `--password-store=basic` (kein Schlüsselbund-Dialog)
  - **kein** `--incognito`: Das Cookie muss den Neustart überleben.
  - Umgebung `XKB_DEFAULT_LAYOUT=us`, passend zum Scanner
    (US-Belegung, siehe „Scanner einstellen“ in scanstation.md).
    Mit deutscher Belegung vertauschen sich Y und Z, und Zeichen wie
    `-` oder `/` kommen falsch an.
  - `Restart=always`, nach dem Booten von selbst.
- **Ohne Display testen:** einmal mit `WLR_BACKENDS=headless`
  starten und mit `grim` ein Bild ziehen. Damit ist zu sehen, ob
  Chromium die Koppelseite zeigt.

### 4. Koppeln

1. In Styr › Einstellungen › Scanstationen › „Neue Station …“ einen
   Namen vergeben, dann **Koppeln**.
2. Den angezeigten Strichcode mit dem Scanner am Pi lesen. Die
   Koppelseite hat den Fokus, der Scanner tippt den Code und Enter.
3. In den Einstellungen steht die Station danach mit „gerade eben
   gesehen“.

Ohne funktionierenden Scanner geht es über die Adresse
`…/station/koppeln?code=…`. Den Code nicht in eine
SSH-Befehlszeile schreiben, wenn der SSH-Dienst Befehle protokolliert
(Tailscale-SSH tut das). Die Adresse per stdin in eine Datei legen und
den Kiosk einmal mit ihr starten.

### 5. Probe

- Ein bekanntes Produkt scannen: Die Buchung erscheint im Vorrat mit
  dem Namen der Station.
- Netzwerkkabel ziehen, scannen, wieder stecken: Die Warteschlange ohne
  Netz schickt nach.
- Pi neu starten: Der Kiosk kommt von selbst, die Station ohne neues
  Koppeln.
- Styr neu einspielen: Die Station lädt nach höchstens anderthalb
  Minuten Ruhe von selbst die neue Fassung (styr-intern #75).
- Mit `METRIK_URL`: `styr_station_sekunden_seit_lebenszeichen` liegt
  unter 90 s.

## Fernwartung

Zum Ansehen ohne Display taugt `wayvnc` am `cage` des Kiosks, als
eigener Dienst des Benutzers `station`, der mit dem Kiosk startet und
stoppt. Nur an eine Adresse binden, die nicht im offenen LAN liegt
(etwa die Tailscale-Adresse), und den Paket-Dienst `wayvnc.service`
von Pi OS abschalten: Er lauscht auf allen Schnittstellen.

## Fallstricke

- **Kein Overlay-Dateisystem** (`raspi-config` › Performance ›
  Overlay FS) einschalten, ohne das Chromium-Profil auszulagern: Das
  Cookie wäre nach jedem Neustart weg und die Station müsste neu
  gekoppelt werden.
- **1 GB RAM:** Chromium auf dem Pi 3B ist langsam beim Start, für die
  eine Seite aber ausreichend. Wenn nicht: `cog` (WPE WebKit) ist der
  leichtere Kiosk-Browser.
- **Zugriff aufs Gerät = Zugriff auf die Station.** Wer den Pi oder die
  SD-Karte hat, hat das Cookie. Mehr als die Station öffnet es nicht.
  Verloren oder getauscht: in den Einstellungen entfernen oder neu
  koppeln.
- **Display später:** Drehung mit `wlr-randr --transform 90` vor dem
  Browserstart, Bildschirm nicht abschalten lassen.
