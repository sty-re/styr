import type { Benutzer, Station, Waage } from '#lib/server/db/schema';

declare global {
	namespace App {
		interface Locals {
			benutzer?: Benutzer;
			/** Geltungsbereich bei Anmeldung per API-Schlüssel. */
			haFreigaben?: import('#lib/ha_freigaben').Freigaben;
			apiBereich?: import('#lib/server/api_schluessel').SchluesselBereich;
			/** Der Schlüssel selbst und woran er hängt, ob von einer Person oder vom Haushalt (Verbund). */
			apiSchluessel?: import('#lib/server/api_schluessel').SchluesselHerkunft;
			/** System-/Integrationsschlüssel ohne zugeordnete Person (z. B. Home Assistant App). */
			apiSystem?: { id: string; name: string };
			/** Gekoppelte Scanstation ohne Person (styr-intern #74, lib/server/station_geraet.ts). */
			station?: Station;
			/** Laufzeit-Basis-Pfad aus `X-Ingress-Path` (nur bei HA_INGRESS=an vom vertrauten Proxy). */
			ingressPfad?: string;
			/** Gekoppelte Küchenwaage, nur unter /waage/v1/ (lib/server/waage_geraet.ts). */
			waage?: Waage;
		}
		interface Error {
			message: string;
			/** Gescheitert an der Verbindung, nicht am Server (hooks.client.ts). */
			netz?: boolean;
		}
		/** Flaches Routing: das Einstellungsblatt (lib/einstellungen.ts). */
		interface PageState {
			einstellungen?: import('#lib/einstellungen').EinstellungenDaten;
			/** Verlaufsschritte des Blatts samt Untermenüs (1 = nur das Blatt). */
			einstellungen_tiefe?: number;
			/** Offenes Untermenü im Blatt, etwa "/einstellungen/mitteilungen". */
			einstellungen_unter?: string;
			/** Beschriftung des Zurück-Knopfs im Untermenü. */
			einstellungen_zurueck?: string;
		}
		interface PageData {
			/** Laufzeit-Basis-Pfad hinter Home Assistant Ingress (sonst leer). */
			basis?: string;
			benutzer?: {
				id: string;
				anzeigename: string;
				benutzername: string;
				bildUrl: string | null;
				farbe: string;
				akzent: import('#lib/akzente').Akzent;
				/** Zubereitung zum Abhaken (Einstellungen, 2026-12-06). */
				schritteAbhaken: boolean;
			};
		}
	}
}

export {};
