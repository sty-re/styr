---
titel: Terminal und Assistenten (MCP)
nav: Terminal und MCP
beschreibung: Styr mit dem Programm styr im Terminal bedienen und Assistenten wie Claude über MCP verbinden. Anmelden, Befehle, Rechte und Beispiele.
reihe: 10.5
---

# Terminal und Assistenten (MCP)

Alles, was Styr im Browser kann, geht auch im Terminal mit `styr` und über MCP mit Assistenten wie Claude: Liste, Vorrat, Essensplan, Rezepte samt Fotos, Kochen und die Einstellungen.

## Einrichten

`styr` braucht Node ab Version 22. Auf npm gibt es das Programm noch nicht, es liegt im Repo von Styr:

```sh
git clone https://github.com/sty-re/styr
npm install -g ./styr/cli
styr anmelden https://styr.example.org
```

`styr anmelden` zeigt einen Code und öffnet Styr im Browser. Steht dort derselbe Code, auf **Als … verbinden** tippen. Das Terminal bekommt einen eigenen Schlüssel. Läuft dein Styr ohne Verschlüsselung, muss `http://` ausgeschrieben dastehen. Er steht danach unter Einstellungen › **Kurzbefehle** und lässt sich dort widerrufen. `styr abmelden` erledigt das vom Terminal aus.

## Im Terminal

```sh
styr liste
styr liste eintragen 2 l Milch
styr liste abhaken Milch
styr vorrat --nur-nachschub
styr essensplan planen 2027-01-05 --rezept Lasagne --fehlendes-auf-die-liste
styr rezepte zeigen Lasagne --portionen 6
styr rezepte zeitplan Lasagne 18:30
```

`styr hilfe` zeigt alle Bereiche, `styr hilfe liste eintragen` einen einzelnen Befehl. Namen reichen statt IDs, solange sie eindeutig sind. Gibt es etwas zweimal, zeigt `--ids` die IDs dazu. Lange Texte und Bilder kommen aus Dateien:

```sh
styr rezepte anlegen Lasagne --anleitung-datei lasagne.txt
styr rezepte bild-setzen Lasagne foto.jpg
```

Einzelne Schritte und Zutaten ändern sich mit einem Satz. Die Nummer ist die aus `styr rezepte zeigen`:

```sh
styr rezepte schritt-hinzufuegen Lasagne 800 g Tomaten dazugeben, 45 Minuten köcheln
styr rezepte schritt-aendern Lasagne 3 --dauer-minuten 10
styr rezepte zutat-aendern Lasagne Käse --menge 200
```

Vor jeder Bearbeitung hält Styr den alten Stand fest. `styr rezepte fassungen Lasagne` zeigt ihn, `styr rezepte fassung-zurueckholen Lasagne 1` holt ihn zurück.

Passwörter nimmt `styr` nicht als Argument, sondern fragt verdeckt danach: `styr profil passwort-aendern`.

Für Skripte gibt es `--json` und Exit-Codes: 0 geklappt, 1 abgelehnt, 2 falsch aufgerufen, 3 nicht angemeldet oder nicht erlaubt, 4 gibt es nicht, 5 keine Verbindung.

## Mit einem Assistenten

Nach `styr anmelden` genügt für Claude Code eine Zeile:

```sh
claude mcp add styr -- styr mcp
```

Erzähl dem Assistenten ein Rezept, so wie du es jemandem in der Küche sagen würdest. Er legt es mit Schritten, Mengen und Zeiten an, und du änderst es danach mit ihm oder in Styr.

An Dateien auf deinem Rechner kommt ein Assistent so nicht. Soll er Fotos zu Rezepten hinzufügen, gib einen Ordner frei: `styr mcp --dateien ~/Bilder/Rezepte`. Mehr als Bilder aus diesem Ordner schickt `styr` nicht.

Andere Programme starten `styr` mit dem Argument `mcp`:

```json
{ "mcpServers": { "styr": { "command": "styr", "args": ["mcp"] } } }
```

Clients, die nur MCP über HTTP sprechen, nehmen `https://<styr>/api/mcp` und im Kopf `Authorization` einen Schlüssel mit dem Bereich **Alles, was ich darf**. Er steht dann in deren Konfiguration, über `styr mcp` nicht.

Ein Assistent liest die Beschreibung jedes Werkzeugs mit. Braucht er nur einen Teil, `styr mcp --bereiche liste,rezepte` angeben, über HTTP `/api/mcp?bereiche=liste,rezepte`.

## Was ein Schlüssel darf

- **Nur Einkaufsliste**: sehen, was noch einzukaufen ist, und eintragen.
- **Haushalt (API v1)**: dazu Vorrat, Essensplan und Rezepte wie die [Schnittstelle](/kurzbefehle-und-api/) für Home Assistant.
- **Alles, was ich darf**: alles, was du in Styr darfst, auch Personen einladen und entfernen. Diesen Schlüssel nur Programmen geben, denen du dein Konto anvertrauen würdest.

Wird ein Schlüssel widerrufen, enden auch die Schlüssel, Einladungen und Passwort-Links, die über ihn entstanden sind. Wird eine Person aus dem Haushalt entfernt, enden ihre Schlüssel sofort.
