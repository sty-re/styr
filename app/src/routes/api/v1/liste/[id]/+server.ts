/**
 * /api/v1/liste/[id] – Einkaufsposten ändern (Name, Menge, Einheit, Notiz,
 * Abhaken) oder löschen.
 */
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten } from '#lib/server/db/schema';
import { json_objekt, listenposten_lesen, v1_zugang } from '#lib/server/api_v1';
import { posten_umschalten } from '#lib/server/liste';
import { lebensmittel_finden } from '#lib/server/lebensmittel';
import { liste_geaendert } from '#lib/server/live';
import { menge_zerlegen, name_aufraeumen } from '#lib/eingabe';
import { ist_uuid } from '#lib/uuid';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Posten-ID.' }, { status: 400 });

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;

	const [vorhanden] = await db
		.select({ id: einkaufsposten.id, einheit: einkaufsposten.einheit })
		.from(einkaufsposten)
		.where(eq(einkaufsposten.id, params.id))
		.limit(1);
	if (!vorhanden) return json({ fehler: 'Diesen Posten gibt es nicht.' }, { status: 404 });

	const aenderungen: Partial<typeof einkaufsposten.$inferInsert> = {};
	let hat_aenderung = false;

	if ('menge_text' in d) {
		if (typeof d.menge_text !== 'string' || d.menge_text.length > 40) {
			return json({ fehler: 'Ungültige Mengenangabe.' }, { status: 400 });
		}
		const { menge, einheit } = menge_zerlegen(d.menge_text);
		aenderungen.menge = menge;
		aenderungen.einheit = einheit;
		hat_aenderung = true;
	}
	if ('menge' in d) {
		if (d.menge !== null && (typeof d.menge !== 'number' || !Number.isFinite(d.menge) || d.menge < 0)) {
			return json({ fehler: 'Menge muss eine Zahl ≥ 0 oder null sein.' }, { status: 400 });
		}
		aenderungen.menge = d.menge as number | null;
		hat_aenderung = true;
	}
	if ('einheit' in d) {
		if (d.einheit !== null && (typeof d.einheit !== 'string' || d.einheit.trim().length > 30)) {
			return json({ fehler: 'Ungültige Einheit.' }, { status: 400 });
		}
		aenderungen.einheit = typeof d.einheit === 'string' ? d.einheit.trim() || null : null;
		hat_aenderung = true;
	}
	if ('notiz' in d) {
		if (d.notiz !== null && (typeof d.notiz !== 'string' || d.notiz.length > 200)) {
			return json({ fehler: 'Ungültige Notiz.' }, { status: 400 });
		}
		aenderungen.notiz = typeof d.notiz === 'string' ? d.notiz.trim() || null : null;
		hat_aenderung = true;
	}
	if ('name' in d) {
		if (typeof d.name !== 'string') return json({ fehler: 'Name muss Text sein.' }, { status: 400 });
		const sauber = name_aufraeumen(d.name.trim());
		if (!sauber || sauber.length > 120) return json({ fehler: 'Ungültiger Name.' }, { status: 400 });
		const lm = await lebensmittel_finden(sauber, aenderungen.einheit ?? vorhanden.einheit);
		aenderungen.lebensmittelId = lm.id;
		aenderungen.freitext = null;
		hat_aenderung = true;
	}

	if (hat_aenderung) {
		await db.update(einkaufsposten).set(aenderungen).where(eq(einkaufsposten.id, params.id));
	}

	let umgeschaltet = false;
	if ('erledigt' in d) {
		if (typeof d.erledigt !== 'boolean') {
			return json({ fehler: '„erledigt“ muss ein Wahrheitswert sein.' }, { status: 400 });
		}
		const r = await posten_umschalten(params.id, zugang.benutzerId, d.erledigt);
		umgeschaltet = Boolean(r?.geaendert);
	}

	if (!hat_aenderung && !('erledigt' in d)) {
		return json({ fehler: 'Keine gültigen Felder zum Ändern angegeben.' }, { status: 400 });
	}
	// `posten_umschalten` ruft bei Zustandswechsel bereits `liste_geaendert()`.
	if (hat_aenderung && !umgeschaltet) liste_geaendert();

	const posten = await listenposten_lesen(params.id);
	return json({ posten });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;
	if (!ist_uuid(params.id)) return json({ fehler: 'Ungültige Posten-ID.' }, { status: 400 });

	const geloescht = await db
		.delete(einkaufsposten)
		.where(eq(einkaufsposten.id, params.id))
		.returning({ id: einkaufsposten.id });
	if (geloescht.length === 0) return json({ fehler: 'Diesen Posten gibt es nicht.' }, { status: 404 });

	liste_geaendert();
	return json({ geloescht: true, id: params.id });
};
