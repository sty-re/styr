import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * Alle Umgebungsvariablen von Styr an einer Stelle, mit Prüfung beim
 * Start. Fährt der Server hoch, ohne dass etwas fehlt, stimmt die
 * Konfiguration – statt dass die erste Person in einen Fehler läuft.
 *
 * Jede Variable hat eine `description`; daraus entsteht die Doku.
 * Was von mehreren Variablen zusammen abhängt (OIDC halb eingerichtet,
 * gar keine Anmeldung möglich), prüft `anmeldung_konfig()` in
 * lib/server/anmeldung_konfig.ts beim Start.
 */

/** Pflichtwert: muss gesetzt und nicht leer sein. */
const pflicht = (name: string) => (wert: string | undefined) => {
	if (!wert) throw new Error(`${name} fehlt.`);
	return wert;
};

/** Darf fehlen – dann ist die zugehörige Funktion schlicht aus. */
const freiwillig = (wert: string | undefined) => wert?.trim() || undefined;

/** Ein Schlüssel, der in eine Kopfzeile geht. Ein Zeilenumbruch darin fiele sonst erst beim Verbinden auf, mit dem Schlüssel in der Meldung. */
const kopfwert = (name: string) => (wert: string | undefined) => {
	const w = freiwillig(wert);
	if (w && !/^[\x21-\x7e]+$/.test(w)) throw new Error(`${name} enthält ein Leerzeichen, einen Umbruch oder ein Sonderzeichen. Bitte neu kopieren.`);
	return w;
};

/** Eine http(s)-Adresse. Zugangsdaten darin landeten sonst im Log. */
const adresse = (name: string) => (wert: string | undefined) => {
	const w = freiwillig(wert);
	if (!w) return undefined;
	const url = URL.canParse(w) ? new URL(w) : null;
	if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`${name} ist keine http(s)-Adresse. Beispiel: http://ollama:11434/v1`);
	if (url.username || url.password || url.search || url.hash) throw new Error(`${name} darf keine Zugangsdaten und keine Parameter enthalten. Der Schlüssel hat eine eigene Variable.`);
	return w;
};

/** Kommaliste, leer = keine Einträge. */
const liste = (wert: string | undefined) =>
	(wert ?? '')
		.split(',')
		.map((t) => t.trim())
		.filter(Boolean);

/** Einer aus einer festen Auswahl, sonst Fehler mit den erlaubten Werten. */
const auswahl =
	<T extends string>(name: string, werte: readonly T[], standard?: T) =>
	(wert: string | undefined): T | undefined => {
		const w = wert?.trim().toLowerCase();
		if (!w) return standard;
		if (!(werte as readonly string[]).includes(w)) {
			throw new Error(`${name} kennt nur ${werte.map((x) => `"${x}"`).join(' oder ')}, nicht "${wert}".`);
		}
		return w as T;
	};

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Postgres-Verbindung, z. B. postgres://styr:passwort@db:5432/styr',
		schema: pflicht('DATABASE_URL')
	},
	DB_VERBINDUNGEN: {
		description: 'Höchstzahl gleichzeitiger Datenbankverbindungen. Standard 10; mit PGlite in der Entwicklung 1.',
		schema: (wert) => Number(wert) || 10
	},
	SCHEIN_BENUTZER: {
		description:
			'Nur in `npm run dev`: ohne Anmeldung als dieser Benutzername angemeldet. Im gebauten Server ohne Wirkung.',
		schema: freiwillig
	},

	/* --- Anmeldung über OpenID Connect (freiwillig) ------------------- */
	OIDC_ISSUER: {
		description:
			'Adresse des OpenID-Connect-Anbieters (Issuer), unter der /.well-known/openid-configuration liegt, z. B. https://sso.example.org/realms/haushalt. Leer = keine Anmeldung über OIDC. Braucht OIDC_CLIENT_ID.',
		schema: (wert) => {
			const w = freiwillig(wert);
			if (!w) return undefined;
			try {
				const url = new URL(w);
				if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
			} catch {
				throw new Error(`OIDC_ISSUER ist keine http(s)-Adresse: "${w}".`);
			}
			return w;
		}
	},
	OIDC_CLIENT_ID: {
		description: 'Client-ID von Styr beim Anbieter. Braucht OIDC_ISSUER.',
		schema: freiwillig
	},
	OIDC_CLIENT_SECRET: {
		description:
			'Client-Secret. Leer = öffentlicher Client: Styr meldet sich dann nur mit PKCE an, ohne Secret.',
		schema: freiwillig
	},
	OIDC_NAME: {
		description: 'Beschriftung des Knopfs „Mit … anmelden“. Standard: SSO.',
		schema: (wert) => wert?.trim() || 'SSO'
	},
	OIDC_SCOPES: {
		description:
			'Scopes, durch Leerzeichen getrennt. Leer = "openid profile email", dazu offline_access und bei OIDC_GRUPPEN groups, wenn der Anbieter es anbietet. Ohne Refresh-Token gleicht Styr Name und Bild nur bei der Anmeldung ab, nicht täglich.',
		schema: (wert) => {
			const teile = (wert ?? '').split(/[\s,]+/).filter(Boolean);
			if (teile.length === 0) return undefined;
			if (!teile.includes('openid')) throw new Error('OIDC_SCOPES muss "openid" enthalten.');
			return teile;
		}
	},
	OIDC_ANMELDUNG: {
		description:
			'Wer sich über OIDC ein neues Konto anlegen darf. "eingeladen" (Standard): nur mit einer Einladung aus Einstellungen › Personen oder wer zu OIDC_GRUPPEN oder OIDC_EMAILS passt. "alle": jede Person, die der Anbieter durchlässt (sind OIDC_GRUPPEN oder OIDC_EMAILS gesetzt, nur wer dazu passt). Wer sich schon einmal darüber angemeldet hat, darf immer; die erste Anmeldung in einem leeren Styr legt das erste Konto an.',
		schema: auswahl('OIDC_ANMELDUNG', ['eingeladen', 'alle'] as const, 'eingeladen')
	},
	OIDC_GRUPPEN: {
		description: 'Kommaliste von Gruppen aus dem Anspruch `groups`. Wer in einer davon ist, darf ein Konto anlegen.',
		schema: liste
	},
	OIDC_EMAILS: {
		description:
			'Kommaliste von E-Mail-Adressen oder Domains ("@example.org"). Wer dazu passt (und deren Adresse der Anbieter nicht als unbestätigt meldet), darf ein Konto anlegen.',
		schema: (wert) => liste(wert).map((e) => e.toLowerCase())
	},

	/* --- Lokale Konten ------------------------------------------------ */
	LOKALE_KONTEN: {
		description:
			'"an" oder "aus": Anmeldung mit Benutzername und Passwort. Standard: an, wenn OIDC nicht eingerichtet ist, sonst aus.',
		schema: (wert) => {
			const w = auswahl('LOKALE_KONTEN', ['an', 'aus'] as const)(wert);
			return w === undefined ? undefined : w === 'an';
		}
	},

	/* --- Web Push. Fehlen die Schlüssel, läuft Styr ohne Mitteilungen. - */
	VAPID_PUBLIC_KEY: {
		description: 'Öffentlicher VAPID-Schlüssel für Web Push. Erzeugen mit `npx web-push generate-vapid-keys`.',
		public: true,
		schema: freiwillig
	},
	VAPID_PRIVATE_KEY: { description: 'Privater VAPID-Schlüssel. Leer = keine Mitteilungen.', schema: freiwillig },
	VAPID_SUBJECT: {
		description:
			'Kontakt für den Push-Dienst, eine E-Mail-Adresse oder eine https-Adresse, z. B. mailto:admin@example.org. Fehlt er oder taugt er nicht, nimmt das Abbild https://sty.re. Ohne Docker gibt es ohne ihn keine Mitteilungen.',
		schema: freiwillig
	},

	/* --- Spiegelung der Einkaufsliste nach Home Assistant (Einbahnstraße) */
	HA_BASIS: { description: 'Adresse von Home Assistant, z. B. http://homeassistant.local:8123', schema: freiwillig },
	HA_TOKEN: {
		description: 'Langlebiges Zugriffstoken für Home Assistant. Leer = keine Spiegelung.',
		schema: kopfwert('HA_TOKEN')
	},
	/* Wurzelzertifikat der CA des Waagen-Tors als PEM (docs/waage.md).
	   Styr liefert es unter /waage/v1/ca aus und zeigt den Fingerabdruck
	   beim Koppeln. Leer = ohne eigene CA, der Weg sagt 404. */
	WAAGE_CA_DATEI: {
		description: 'z. B. /run/waage-ca/root.crt, schreibgeschützt aus dem Datenordner von Caddy',
		schema: freiwillig
	},
	HA_LISTE: {
		description: 'Entity der gespiegelten Liste in Home Assistant. Standard: todo.einkaufsliste',
		schema: (wert) => wert || 'todo.einkaufsliste'
	},
	METRIK_URL: {
		description:
			'Zahlen jede Minute im Prometheus-Textformat dorthin schicken, z. B. http://victoriametrics:8428/api/v1/import/prometheus. Leer = aus. Dieselben Zahlen holt sich Prometheus unter /metrics.',
		schema: freiwillig
	},
	WAAGEN: {
		description:
			'"an" oder "aus": Küchenwaagen, die über WLAN mit Styr sprechen (Einstellungen › Waagen, „Mit der Waage wiegen“ im Vorrat, Gewicht im Kochmodus, die Wege unter /waage/v1/). Standard: aus; dann antworten diese Wege 404.',
		schema: auswahl('WAAGEN', ['an', 'aus'] as const, 'aus')
	},
	OPEN_FOOD_FACTS: {
		description:
			'"an" oder "aus": unbekannte Strichcodes bei Open Food Facts nachschlagen (Name, Marke, Packung, Foto). Hinaus gehen dabei der Code und die Adresse des Servers. Standard: aus; dann fragt Styr nirgends an, und ein unbekannter Code bekommt seinen Namen von Hand.',
		schema: auswahl('OPEN_FOOD_FACTS', ['an', 'aus'] as const, 'aus')
	},
	STATIONEN: {
		description:
			'"an" oder "aus": Scanstationen, also ein festes Gerät mit Handscanner am Vorrat, das ohne eigene Anmeldung bucht (Einstellungen › Scanstationen, /vorrat/station, Befehlskarte). Standard: aus. Scannen mit der Kamera im Vorrat geht in beiden Fällen.',
		schema: auswahl('STATIONEN', ['an', 'aus'] as const, 'aus')
	},
	OFF_KONTAKT: {
		description:
			'Kontakt in der Kennung bei Open Food Facts, wie es deren Regeln verlangen. Leer = allgemeine Kennung. Wirkt nur mit OPEN_FOOD_FACTS=an.',
		schema: freiwillig
	},

	/* --- Rezepte von Fotos und aus Sprache lesen lassen (freiwillig, docs/ki.md) */
	KI_ANBIETER: {
		description:
			'Wer Rezepte von Fotos und aus Text liest und Sätze glättet: "claude", "openai" oder "kompatibel" (ein Server mit der Schnittstelle von OpenAI, etwa Ollama im eigenen Netz). Hinaus gehen dabei die Fotos oder der Text, die jemand lesen lässt. Standard: aus; dann ist davon nirgends etwas zu sehen.',
		schema: auswahl('KI_ANBIETER', ['aus', 'claude', 'openai', 'kompatibel'] as const)
	},
	KI_SCHLUESSEL: {
		description: 'Eigener Schlüssel beim Anbieter. Pflicht bei "claude" und "openai", bei "kompatibel" nur, wenn der Server einen verlangt.',
		schema: kopfwert('KI_SCHLUESSEL')
	},
	KI_MODELL: {
		description: 'Welches Modell liest. Standard: claude-opus-5-6, gpt-6.1-terra oder qwen3-vl:8b, je nach Anbieter. Es muss Bilder verstehen.',
		schema: freiwillig
	},
	KI_ADRESSE: {
		description: 'Nur mit KI_ANBIETER=kompatibel: Adresse des Servers, z. B. http://ollama:11434/v1',
		schema: adresse('KI_ADRESSE')
	},
	KI_SPRACHE_ADRESSE: {
		description:
			'Server, der Gesprochenes aufschreibt, mit der Schnittstelle von OpenAI: https://api.openai.com/v1 oder ein eigener Whisper-Server, z. B. http://whisper:8000/v1. Leer = kein Mikrofon im Rezepteditor.',
		schema: adresse('KI_SPRACHE_ADRESSE')
	},
	KI_SPRACHE_MODELL: {
		description: 'Modell dort. Standard: gpt-transcribe bei OpenAI, sonst whisper-1.',
		schema: freiwillig
	},
	KI_SPRACHE_SCHLUESSEL: {
		description: 'Schlüssel dort. Leer = keiner; bei OpenAI gilt dann der aus KI_SCHLUESSEL, wenn KI_ANBIETER=openai ist.',
		schema: kopfwert('KI_SPRACHE_SCHLUESSEL')
	},
	HAUSHALT_NAME: {
		description:
			'Optionaler Name des Haushalts (z. B. für die Anzeige in Home Assistant über /api/v1/info). Leer = kein Name hinterlegt.',
		schema: freiwillig
	},

	EIGENE_ADRESSE: {
		description:
			'Unter dieser Adresse erreichen andere Server Styr (Pleje), wenn es eine andere ist als ORIGIN, z. B. http://styr:3000. Leer = ORIGIN.',
		schema: freiwillig
	},

	/* --- Home Assistant Ingress (freiwillig) --------------------------- */
	HA_APP_SLUG: {
		description: 'Kennung der App in Home Assistant, für Links von anderen Apps dorthin. Setzt die Home-Assistant-App selbst.',
		schema: freiwillig
	},
	HA_INGRESS: {
		description:
			'"an" oder "aus": Betrieb hinter Home Assistant Ingress. Wertet den Laufzeit-Basis-Pfad (`X-Ingress-Path`) und die Anmeldeköpfe (`X-Remote-User-*`) ausschließlich von `HA_INGRESS_VERTRAUT` aus. Standard: aus; dann bleiben alle Köpfe unbeachtet.',
		schema: auswahl('HA_INGRESS', ['an', 'aus'] as const, 'aus')
	},
	HA_INGRESS_VERTRAUT: {
		description:
			'Kommaliste vertrauenswürdiger Proxy-IP-Adressen für Home Assistant Ingress. Nur Anfragen von dort dürfen `X-Ingress-Path` und `X-Remote-User-*` setzen. Standard: 172.30.32.2 (Home Assistant Supervisor).',
		schema: (wert) => {
			const eintraege = liste(wert);
			return eintraege.length > 0 ? eintraege : ['172.30.32.2'];
		}
	},
	HA_INGRESS_ANMELDUNG: {
		description:
			'Wer über Home Assistant Ingress ohne bestehendes Konto neu angelegt werden darf. "eingeladen" (Standard): nur das erste Konto in einem leeren Styr. Ein Einladungslink an der direkten Adresse legt ein eigenes Konto an und schaltet das aus Home Assistant nicht frei; bestehende verknüpfte Konten dürfen immer. "alle": jede von Home Assistant angemeldete Person erhält automatisch ein Konto.',
		schema: auswahl('HA_INGRESS_ANMELDUNG', ['eingeladen', 'alle'] as const, 'eingeladen')
	}
});
