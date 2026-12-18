# iOS-App statt PWA? – Abwägung und Entscheidung

Abgewogen am 2026-11-17. Die Frage war, ob Styr als echte
iOS/iPadOS-App gebaut werden soll. Veröffentlichung im App Store war
nie das Ziel – Styr betreibt jeder Haushalt selbst.

**Entscheidung: zunächst nein.** Styr bleibt die PWA auf dem
Home-Screen. Die Entscheidung ist nicht grundsätzlich, sondern eine
Frage der Reihenfolge; die Auslöser für eine Neubewertung stehen unten.

## Warum die Frage überhaupt nicht trivial ist

Styr ist eine **serverseitige** SvelteKit-Anwendung mit Node-Adapter.
Es gibt kein statisches Bündel, das sich einpacken ließe. „Nativ"
bedeutet deshalb drei sehr verschiedene Dinge, und nur das dritte ist
interessant:

| | Was es ist | Aufwand | Gewinn |
|---|---|---|---|
| **A** Hülle | `WKWebView` auf die Adresse von Styr | ein Wochenende | fast null – dieselbe Oberfläche, dieselben Grenzen, dasselbe Netz |
| **B** Zweitfassung | SwiftUI gegen eine JSON-API, OIDC per `ASWebAuthenticationSession`, Token im Schlüsselbund, eigener Offline-Cache | so groß wie Styr bisher | jede Ansicht existiert danach zweimal, in Svelte und in Swift |
| **C** Hülle plus Erweiterungen | A, aber als Träger für Widget, Share-Extension und App-Intents | mittel | genau die Lücken, die eine Web-App auf iOS hat |

**C ist der einzige technisch zwingende Grund für eine App:** ein
Home-Screen-Widget braucht eine Host-App. Ohne Widget, Teilen-Ziel oder
Siri-Intent bleibt von „nativ" nur Kosmetik übrig.

## Verteilwege ohne App Store

Möglich ist es, und es ist nicht teuer. Es erzeugt aber einen
Wartungstakt, den Styr heute nicht hat.

| Weg | Kosten | Haken |
|---|---|---|
| **TestFlight, interne Tester** | 99 $/Jahr | Build **verfällt 90 Tage** nach dem Hochladen, danach startet die App nicht mehr. Bis 100 interne Tester, kein Review |
| **Ad-hoc-Verteilung** | 99 $/Jahr | UDID jedes Geräts vorab registrieren, 100 je Gerätetyp und Mitgliedsjahr; Neusignieren etwa jährlich. Installationslink über HTTPS, das Zertifikat hat Styr ohnehin |
| Freie Apple-ID-Signierung | 0 € | 7 Tage, dann muss das Gerät wieder an den Mac. Zum Ausprobieren, nicht für den Alltag |
| Enterprise-Programm | 299 $/Jahr | verlangt eine Organisation mit 100+ Beschäftigten – fällt weg |
| Web Distribution (EU, DMA) | – | verlangt eine Million Jahres-Erstinstallationen oder ein Finanzaudit – fällt weg |
| Alternative Marktplätze (AltStore PAL) | – | zum Einstellen ebenfalls Developer-Konto und Notarisierung nötig; Sideloading mit freier Apple-ID bleibt bei 7 Tagen |

Brauchbar sind nur die beiden oberen. **Für den Haushalt ist Ad-hoc der
sauberere Weg**, obwohl es nach mehr Handarbeit klingt: jährlich statt
vierteljährlich. Der 90-Tage-Ablauf von TestFlight trifft genau die
Sorge, die beim Betrieb ohnehin gilt: Ein Ausfall fiele als Erstes an
der Einkaufsliste im Supermarkt auf, und bei TestFlight käme er mit
Kalender statt mit Bagger.

## Was die PWA auf iOS wirklich nicht kann

| Fähigkeit | PWA | Für Styr relevant? |
|---|---|---|
| Push-Mitteilungen | ja, nur installiert | ja – Weg steht, Versand fehlt noch |
| Kamera für Barcodes | ja, `getUserMedia` | ja, aber Erkennung per WASM-Bibliothek, Safari hat keinen `BarcodeDetector` |
| **Home-Screen-Widget** | **nein** | **ja** – die Einkaufsliste als Widget ist der stärkste Grund für eine App |
| **Ziel im Teilen-Sheet** | nein (hinaus ja, herein nein) | ja, sobald Rezepte kommen |
| Siri und Kurzbefehle | nicht als App-Intent | teils – „Milch auf die Liste" geht auch per Kurzbefehl auf eine Styr-API, **ohne** App |
| Stiller Hintergrund-Abgleich | nein, Web Push zeigt immer etwas | nein, die HA-Spiegelung läuft serverseitig |
| Wischgesten, Haptik | nachbaubar | ja – aber das ist Svelte-Arbeit, keine Swift-Arbeit |

Die Liste ist kürzer als erwartet. Von den echten Lücken sind zwei für
Styr interessant, und eine davon lässt sich ohne jede App schließen.

**Was in keinem Fall besser wird: die Erreichbarkeit.** Ist Styr nur in
einem privaten Netz (etwa über Tailscale) erreichbar, gilt das auch für
eine native App. Die Mitteilung kommt über Apples Push-Dienst an, das
Antippen führt ohne den Weg zu Styr ins Leere – wie in
[architektur.md](architektur.md) beschrieben. Nativ gewinnt hier nichts.

## Die drei Gründe für „zunächst nein"

1. **Styr ist noch auf keinem Gerät gelaufen.** Ob die Weboberfläche
   sich falsch anfühlt, ist nicht entscheidbar, solange niemand sie auf
   einem iPhone in der Hand gehalten hat. Alle Nativ-Argumente sind
   derzeit gerechnet, nicht gemessen – dieselbe Lage wie bei den
   Kontrastwerten.
2. **Die billigen Verbesserungen liegen alle in der PWA.**
   Wischgesten, Kategorie an der Zeile ändern, Push zum Laufen bringen,
   Offline-Cache für die Liste im Supermarkt mit schlechtem Netz. Das
   verändert den Alltag, und keines davon braucht Xcode.
3. **Eine App fügt ein zweites Auslieferungsgleis hinzu.** Heute ist es
   ein neues Container-Abbild und ein Neustart. Danach zusätzlich
   Zertifikate, Profile, Signierschlüssel, ein Takt von 90 Tagen oder
   einem Jahr, und das Ganze an einem Mac hängend. Bei einem einzigen
   Betreiber ist das die teuerste Zeile der Rechnung – teurer als die
   99 $.

## Wann neu bewerten

Wenn im Alltag einer dieser Sätze fällt:

- „Ich will die Liste als Widget auf dem Sperrbildschirm."
- „Ich will Rezept-Links aus Safari nach Styr teilen."

Dann ist **Weg C** richtig. Der günstigste erste Schritt dorthin ist
nicht Swift, sondern eine **schmale JSON-API in Styr** – die wird für
die Spiegelung nach Home Assistant und für Kurzbefehle sowieso
gebraucht. Ein Widget darauf ist
danach überschaubar, und eine Fehlentscheidung kostet nur die Hülle,
nicht die App.

**Ein Zwischenschritt, der nichts kostet:** Mit der freien Apple-ID
eine `WKWebView`-Hülle in einer Stunde aufs eigene iPhone bringen und
sieben Tage prüfen, ob sich das überhaupt anders anfühlt als die
Home-Screen-Fassung. Vermutung: kaum. Aber dann wäre es gemessen.

## Belege

Zu den Fristen und Schwellen oben, abgerufen am 2026-11-17. Die
TestFlight- und Ad-hoc-Zahlen stammen aus Drittanbieter-Darstellungen;
vor dem Kauf einer Mitgliedschaft gehören Preis und Fristen bei Apple
selbst nachgesehen.

- TestFlight, 90-Tage-Ablauf: <https://newly.app/guides/testflight-build-expiry>
- TestFlight, Tester-Grenzen: <https://uptika.app/en/guides/testflight-guide>
- Verteilwege im Überblick: <https://foresightmobile.com/blog/ios-app-distribution-guide-2026>
- Enterprise-Programm, 100+ Beschäftigte: <https://appsign.me/blog/apple-developer-enterprise-program>
- Web Distribution in der EU, Schwellen (Apple): <https://developer.apple.com/support/web-distribution-eu>
- Grenzen von iOS-PWAs: <https://tappwa.com/blog/ios-pwa-limitations-2026>
- Fähigkeitstabelle Home-Screen-Web-Apps: <https://progressivewebapps.com/platforms/ios-safari>
