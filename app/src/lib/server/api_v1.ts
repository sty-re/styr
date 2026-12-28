/**
 * Gemeinsame Helfer für die versionierte Schnittstelle `/api/v1/`.
 *
 * Prüft Berechtigungen defensiv (zusätzlich zu `hooks.server.ts`, damit
 * direkte Aufrufe in Tests dieselben Regeln durchsetzen), liest JSON-Körper
 * und formatiert Einkaufsposten einheitlich.
 */
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { bereich_reicht } from './api_schluessel';
import { db } from './db';
import { einkaufsposten, lebensmittel, type Benutzer } from './db/schema';
import { menge_zeigen } from '#lib/menge';

export type ApiV1Zugang =
	| { ok: true; benutzer: Benutzer | null; benutzerId: string | undefined; akteurName: string }
	| { ok: false; antwort: Response };

/**
 * Prüft Anmeldung und Schlüsselbereich für `/api/v1/`.
 * - Ohne Benutzer und ohne Systemschlüssel: 401
 * - Schlüssel mit Bereich `liste`: 403 mit klarer Meldung
 * - Sitzung (ohne `apiBereich`) oder Schlüssel ab Bereich `haushalt`: erlaubt
 * - Die beiden engen Schlüssel aus dem Verbund, vom Anklopfen (lib/server/klopfen.ts) und der von Kvit (lib/server/kvit.ts): nur, wo
 *   `verbund` steht. Für wen sie sind, prüft dort der Weg selbst.
 */
export function v1_zugang(locals: App.Locals, { verbund = false } = {}): ApiV1Zugang {
	if (!locals.benutzer && !locals.apiSystem) {
		return {
			ok: false,
			antwort: json(
				{ fehler: 'Bitte mit einem Schlüssel aus Styr › Einstellungen › Kurzbefehle.' },
				{ status: 401 }
			)
		};
	}
	const eng = locals.apiBereich === 'klopfen' || locals.apiBereich === 'kassenbon';
	if (locals.apiBereich && !(verbund && eng) && !bereich_reicht(locals.apiBereich, 'haushalt')) {
		return {
			ok: false,
			antwort: json(
				{
					fehler:
						'Dieser Schlüssel gilt nur für die Einkaufsliste. Für /api/v1/ wird ein Schlüssel mit Bereich „Haushalt“ benötigt.'
				},
				{ status: 403 }
			)
		};
	}
	return {
		ok: true,
		benutzer: locals.benutzer ?? null,
		benutzerId: locals.benutzer?.id,
		akteurName: locals.benutzer?.benutzername ?? locals.apiSystem?.name ?? 'System'
	};
}

/** Liest einen JSON-Körper als Objekt oder gibt eine 400-Antwort zurück. */
export async function json_objekt(
	request: Request,
	{ optional = false }: { optional?: boolean } = {}
): Promise<{ ok: true; daten: Record<string, unknown> } | { ok: false; antwort: Response }> {
	const text = await request.text();
	if (!text.trim()) {
		if (optional) return { ok: true, daten: {} };
		return { ok: false, antwort: json({ fehler: 'Bitte ein JSON-Objekt senden.' }, { status: 400 }) };
	}
	try {
		const parsed = JSON.parse(text);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return { ok: false, antwort: json({ fehler: 'Bitte ein JSON-Objekt senden.' }, { status: 400 }) };
		}
		return { ok: true, daten: parsed as Record<string, unknown> };
	} catch {
		return { ok: false, antwort: json({ fehler: 'Ungültiges JSON.' }, { status: 400 }) };
	}
}

export type ApiListenPosten = {
	id: string;
	lebensmittel_id: string | null;
	name: string;
	menge: number | null;
	einheit: string | null;
	menge_text: string | null;
	notiz: string | null;
	kategorie: string;
	laden: string | null;
	erledigt: boolean;
	erledigt_am: string | null;
	hinzugefuegt_am: string;
};

/** Lädt einen einzelnen Einkaufsposten im API-v1-Format. */
export async function listenposten_lesen(id: string): Promise<ApiListenPosten | null> {
	const [z] = await db
		.select({
			id: einkaufsposten.id,
			lebensmittelId: einkaufsposten.lebensmittelId,
			name: lebensmittel.name,
			freitext: einkaufsposten.freitext,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			notiz: einkaufsposten.notiz,
			kategorie: lebensmittel.kategorie,
			laden: lebensmittel.laden,
			erledigt: einkaufsposten.erledigt,
			erledigtAm: einkaufsposten.erledigtAm,
			hinzugefuegtAm: einkaufsposten.hinzugefuegtAm
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
		.where(eq(einkaufsposten.id, id))
		.limit(1);
	if (!z) return null;
	return listenposten_formatieren(z);
}

export function listenposten_formatieren(z: {
	id: string;
	lebensmittelId: string | null;
	name: string | null;
	freitext: string | null;
	menge: number | null;
	einheit: string | null;
	notiz: string | null;
	kategorie: string | null;
	laden: string | null;
	erledigt: boolean;
	erledigtAm: Date | null;
	hinzugefuegtAm: Date;
}): ApiListenPosten {
	return {
		id: z.id,
		lebensmittel_id: z.lebensmittelId,
		name: z.name ?? z.freitext ?? 'Ohne Namen',
		menge: z.menge,
		einheit: z.einheit,
		menge_text: z.menge === null ? null : menge_zeigen(z.menge, z.einheit),
		notiz: z.notiz,
		kategorie: z.kategorie ?? 'sonstiges',
		laden: z.laden,
		erledigt: z.erledigt,
		erledigt_am: z.erledigtAm ? z.erledigtAm.toISOString() : null,
		hinzugefuegt_am: z.hinzugefuegtAm.toISOString()
	};
}
