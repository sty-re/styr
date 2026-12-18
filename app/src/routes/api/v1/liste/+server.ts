/**
 * /api/v1/liste – Einkaufsliste lesen und Einträge hinzufügen.
 *
 * GET  – offene (in Ladenreihenfolge) und abgehakte Posten mit stabilen IDs.
 *        Optional `?laden=<schluessel>` filtert offene Posten für einen Laden.
 * POST – trägt über `posten_eintragen_mit_id()` ein und meldet `liste_geaendert()`.
 */
import { json } from '@sveltejs/kit';
import { asc, desc, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel } from '#lib/server/db/schema';
import {
	json_objekt,
	listenposten_formatieren,
	listenposten_lesen,
	v1_zugang
} from '#lib/server/api_v1';
import { posten_eintragen_mit_id } from '#lib/server/liste';
import { liste_geaendert } from '#lib/server/live';
import { kategorie_rang } from '#lib/kategorien';
import { gilt_fuer, laeden, laden_von } from '#lib/laeden';

export const GET: RequestHandler = async ({ locals, url }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const wunsch = url.searchParams.get('laden');
	const laden = wunsch ? laden_von(wunsch) : undefined;
	if (wunsch && !laden) {
		const bekannt = laeden.map((l) => l.schluessel).join(', ');
		return json({ fehler: `Diesen Laden kennt Styr nicht. Bekannt: ${bekannt}.` }, { status: 400 });
	}

	const zeilen = await db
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
		.orderBy(asc(einkaufsposten.erledigt), desc(einkaufsposten.erledigtAm), desc(einkaufsposten.hinzugefuegtAm));

	const formatiert = zeilen.map(listenposten_formatieren);
	const offen = formatiert
		.filter((p) => !p.erledigt && gilt_fuer(p.laden, laden?.schluessel))
		.sort((a, b) => kategorie_rang(a.kategorie) - kategorie_rang(b.kategorie));
	const erledigt = formatiert
		.filter((p) => p.erledigt)
		.sort((a, b) => (b.erledigt_am ?? '').localeCompare(a.erledigt_am ?? ''));

	return json({ offen, erledigt });
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;

	let eingabe = typeof d.eingabe === 'string' ? d.eingabe.trim() : '';
	if (!eingabe && typeof d.name === 'string' && d.name.trim()) {
		const teile: string[] = [];
		if (typeof d.menge === 'number' && Number.isFinite(d.menge)) teile.push(String(d.menge));
		if (typeof d.einheit === 'string' && d.einheit.trim()) teile.push(d.einheit.trim());
		teile.push(d.name.trim());
		eingabe = teile.join(' ');
	}
	if (!eingabe) return json({ fehler: 'Bitte „eingabe“ oder „name“ angeben.' }, { status: 400 });
	if (eingabe.length > 200) return json({ fehler: 'Das ist zu lang.' }, { status: 400 });

	let notiz: string | null = null;
	if ('notiz' in d && d.notiz !== undefined && d.notiz !== null) {
		if (typeof d.notiz !== 'string') return json({ fehler: 'Ungültige Notiz.' }, { status: 400 });
		const sauber = d.notiz.trim() || null;
		if (sauber && sauber.length > 200) return json({ fehler: 'Die Notiz ist zu lang.' }, { status: 400 });
		notiz = sauber;
	}

	const doppelt = d.doppelt !== false;
	const r = await posten_eintragen_mit_id(eingabe, zugang.benutzerId, { doppelt });
	if (!r) return json({ fehler: 'Bitte etwas eintragen.' }, { status: 400 });

	if (notiz && !r.schon_drauf) {
		await db.update(einkaufsposten).set({ notiz }).where(eq(einkaufsposten.id, r.id));
	}

	if (!r.schon_drauf) liste_geaendert();
	const posten = await listenposten_lesen(r.id);
	return json({ posten, schon_drauf: r.schon_drauf }, { status: r.schon_drauf ? 200 : 201 });
};
