---
titel: Sicherheitslücken melden
nav: Sicherheitslücken
beschreibung: Wie man eine Sicherheitslücke in Styr vertraulich meldet und was in die Meldung gehört.
reihe: 12
---

# Sicherheitslücken melden

Eine Sicherheitslücke bitte nicht als öffentliches Issue melden, sondern vertraulich über GitHub:

1. Im Repo [sty-re/styr](https://github.com/sty-re/styr) den Reiter **Security** öffnen.
2. **Report a vulnerability** wählen und das Formular ausfüllen.

Die Meldung sehen nur die Betreuer des Projekts. Dort wird sie besprochen und behoben, und mit der Fehlerbehebung wird sie veröffentlicht.

## Was in die Meldung gehört

- Welche Fassung betroffen ist: das Tag des Abbilds oder der Commit.
- Was ein Angreifer erreichen kann und was er dafür braucht, etwa ein Konto, einen Schlüssel für die API, eine gekoppelte Station oder gar nichts.
- Die Schritte, um es nachzustellen, mit Anfragen oder einem kleinen Skript.
- Welche Einstellungen nötig sind, etwa OIDC oder lokale Konten.

Bitte keine echten Daten fremder Haushalte in die Meldung legen und nicht gegen Installationen testen, die dir nicht gehören.
