---
titel: Erstes Konto und weitere Personen
nav: Erstes Konto
beschreibung: Das erste Konto in einem frischen Styr anlegen, weitere Personen mit einem Einladungslink dazuholen, Passwort ändern und ein eigenes Bild wählen.
reihe: 3
---

# Erstes Konto und weitere Personen

## Das erste Konto

Solange es in Styr noch kein Konto gibt, führt jede Seite zu **Styr einrichten**. Dort trägst du Name, Benutzername und Passwort ein und tippst auf **Konto anlegen**.

- Der Name ist das, was die anderen sehen, etwa an Einträgen auf der Einkaufsliste.
- Der Benutzername hat 2 bis 40 Zeichen: Buchstaben, Ziffern, Punkt, Binde- oder Unterstrich.
- Das Passwort hat mindestens 10 Zeichen.

Ist [OIDC](/anmeldung-oidc/) eingerichtet und sind lokale Konten aus, steht dort nur der Knopf zum Anbieter. Die erste Anmeldung über den Anbieter legt dann das erste Konto an.

Läuft Styr als [App in Home Assistant](/home-assistant/), gibt es hier nichts auszufüllen: Das erste Konto entsteht beim ersten Öffnen in der Seitenleiste.

Sonst ist die Seite offen, bis das erste Konto steht. Lege es deshalb gleich nach dem Start an, bevor Styr von außen erreichbar ist.

![Die Seite Styr einrichten mit Name, Benutzername und Passwort](bild:einrichten)

## Weitere Personen einladen

Neue Personen kommen über einen Einladungslink dazu:

1. Die Einstellungen öffnen (am iPhone mit einem Tipp auf dein Bild) und **Personen** wählen.
2. **Person einladen …** antippen. Styr zeigt einen Link mit **Teilen …** und **Kopieren**.
3. Den Link der Person schicken. Sie öffnet ihn und legt ihr Konto an, mit Passwort oder über den OIDC-Anbieter.

Ein Link gilt sieben Tage und nur einmal. Er erscheint nur direkt nach dem Anlegen, Styr speichert ihn nicht. Unter **Offene Einladungen** lässt sich eine Einladung zurückziehen, solange sie niemand benutzt hat. Jede angemeldete Person darf einladen.

![Einstellungen › Personen mit einer neuen Einladung](bild:personen)

Mit OIDC gibt es weitere Wege ohne Einladung, etwa über eine Gruppe beim Anbieter. Das steht unter [Wer ein Konto anlegen darf](/anmeldung-oidc/#wer-ein-konto-anlegen-darf).

## Passwort ändern

Unter Einstellungen › **Profil** › **Passwort**: bisheriges und neues Passwort eintragen, dann **Passwort ändern**. Alle anderen Geräte werden dabei abgemeldet, das aktuelle bleibt angemeldet.

Wer sich über OIDC anmeldet, ändert Name, E-Mail und Passwort beim Anbieter. Styr übernimmt Name und Bild von dort.

Passwort vergessen? Jede andere Person im Haushalt kann unter Einstellungen › **Personen** auf deinen Namen tippen und **Link zum neuen Passwort …** wählen. Der Link gilt einmal und 24 Stunden.

## Eigenes Bild

Unter Einstellungen › **Profil** › **Bild** wählst du mit **Foto wählen …** ein Bild. Es steht an deinen Einträgen und in der Kopfzeile. **Foto entfernen** nimmt es wieder weg. Ohne eigenes Foto zeigt Styr das Bild vom OIDC-Anbieter, wenn es dort eins gibt, sonst deine Initiale.

## Abmelden

Ganz unten in den Einstellungen steht **Abmelden**. Das beendet die Sitzung auf diesem Gerät und trägt es für Mitteilungen aus. Sonst bleibt eine Anmeldung 90 Tage gültig und verlängert sich bei jeder Benutzung.
