# Styr

Styr hält Einkaufsliste, Vorrat, Rezepte und Essensplan eines Haushalts
an einem Ort zusammen. Was zur Neige geht oder für die geplante Woche
fehlt, kommt mit einem Tipp auf die Liste. Styr läuft auf dem eigenen
Server und als App auf dem Home-Bildschirm von iPhone und iPad.

![Styr auf dem iPhone](website/bilder/liste-hell.png)

## Installation

```bash
curl -O https://raw.githubusercontent.com/sty-re/styr/main/docker/docker-compose.yml
docker compose up -d
```

Dann http://localhost:3000 öffnen.

Anleitung und Einstellungen: https://docs.sty.re

## Lizenz

AGPL-3.0, siehe [LICENSE](LICENSE). Die Lizenzen der Abhängigkeiten,
Symbole und Fotos stehen in [docs/lizenzen.md](docs/lizenzen.md).
