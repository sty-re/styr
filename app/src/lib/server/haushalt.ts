/**
 * Haushalt-Metadaten (Tabelle `haushalt`, genau eine Zeile id = 1):
 * stabile Instanz-ID (UUID, einmalig erzeugt und gespeichert) sowie
 * optionaler Haushaltsname und Zustand der freiwilligen Dienste für
 * `/api/v1/info`.
 */
import { eq } from 'drizzle-orm';
import { db } from './db';
import { haushalt } from './db/schema';
import { HAUSHALT_NAME, HA_BASIS, HA_TOKEN, METRIK_URL } from '$app/env/private';
import { push_bereit } from './push';
import { off_an } from './open_food_facts';
import { ki_konfig } from './ki_konfig';
import { anmeldung_konfig } from './anmeldung_konfig';
import { direkte_origin_lesen, ha_seitenpfad } from './ingress';
import paket from '../../../package.json' with { type: 'json' };

export const STYR_VERSION = paket.version ?? '0.1.0';

/**
 * Liefert die stabile Instanz-ID und den gespeicherten Haushaltsnamen.
 * Legt die Zeile `haushalt (id = 1)` beim ersten Aufruf konfliktfrei an.
 */
export async function haushalt_lesen(): Promise<{ instanzId: string; name: string | null }> {
	await db.insert(haushalt).values({ id: 1 }).onConflictDoNothing();
	const [zeile] = await db
		.select({ instanzId: haushalt.instanzId, name: haushalt.name })
		.from(haushalt)
		.where(eq(haushalt.id, 1))
		.limit(1);
	return {
		instanzId: zeile.instanzId,
		name: zeile.name ?? HAUSHALT_NAME ?? null
	};
}

/** Informationen über diese Styr-Instanz für `/api/v1/info`. */
export async function instanz_info() {
	const { instanzId, name } = await haushalt_lesen();
	let oidc = false;
	try {
		oidc = anmeldung_konfig().oidc !== null;
	} catch {
		oidc = false;
	}
	return {
		app: 'styr' as const,
		version: STYR_VERSION,
		instanz_id: instanzId,
		haushalt_name: name,
		/** Adresse für Browser (ORIGIN), leer ohne eigene Adresse. */
		link: direkte_origin_lesen(),
		/** Seite in Home Assistant, wenn Styr dort als App läuft. */
		ha_pfad: ha_seitenpfad(),
		funktionen: {
			web_push: push_bereit(),
			ha_spiegelung: Boolean(HA_BASIS && HA_TOKEN),
			metriken: Boolean(METRIK_URL),
			open_food_facts: off_an(),
			/** Rezepte von Fotos und aus Text lesen, Sätze glätten (docs/ki.md). */
			rezepte_lesen: ki_konfig().lesen !== null,
			/** Gesprochenes aufschreiben. */
			sprache: ki_konfig().sprache !== null,
			/** Kassenbons einräumen (docs/kassenbon.md). Immer an; ältere Fassungen kennen es nicht. */
			kassenbons: true,
			oidc
		}
	};
}
