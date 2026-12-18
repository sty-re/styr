/**
 * POST /api/v1/vorrat/buchen – Einräumen oder Entnehmen über `buchen()`
 * (schreibt das Journal `vorrat_buchung` und meldet `vorrat_geaendert()`).
 */
import { json } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { lebensmittel, vorrat } from '#lib/server/db/schema';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { BuchungsFehler, buchen, vorrat_geaendert, zeile_waehlen } from '#lib/server/vorrat';
import { lebensmittel_finden } from '#lib/server/lebensmittel';
import { name_aufraeumen } from '#lib/eingabe';
import { einheit_grundform } from '#lib/menge';
import { ort_vorauswahl } from '#lib/orte';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { tag_gueltig } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';
import { OHNE_MERKMALE } from '#lib/server/chargen';

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request);
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;

	if (typeof d.menge !== 'number' || !Number.isFinite(d.menge) || d.menge === 0) {
		return json({ fehler: 'Bitte eine Zahl ungleich 0 in „menge“ angeben.' }, { status: 400 });
	}
	let menge = d.menge;
	if ('aktion' in d && d.aktion !== undefined) {
		if (d.aktion === 'einraeumen') menge = Math.abs(menge);
		else if (d.aktion === 'entnehmen') menge = -Math.abs(menge);
		else return json({ fehler: '„aktion“ muss „einraeumen“ oder „entnehmen“ sein.' }, { status: 400 });
	}

	const schluessel = typeof d.schluessel === 'string' && d.schluessel.trim() ? d.schluessel.trim().slice(0, 120) : null;

	let charge = null;
	if (typeof d.haltbar_bis === 'string' && d.haltbar_bis.trim()) {
		const datum = d.haltbar_bis.trim();
		if (!tag_gueltig(datum)) return json({ fehler: '„haltbar_bis“ ist kein gültiges Datum (JJJJ-MM-TT).' }, { status: 400 });
		charge = { ...OHNE_MERKMALE, haltbarBis: new Date(`${datum}T00:00:00.000Z`) };
	}

	let vorratId: string | undefined;
	let neu: { lebensmittelId: string; einheit: string; ort: string | null } | undefined;

	if ('vorrat_id' in d && d.vorrat_id !== undefined && d.vorrat_id !== null) {
		if (typeof d.vorrat_id !== 'string' || !ist_uuid(d.vorrat_id.trim())) {
			return json({ fehler: 'Ungültige vorrat_id.' }, { status: 400 });
		}
		const [da] = await db.select({ id: vorrat.id }).from(vorrat).where(eq(vorrat.id, d.vorrat_id.trim())).limit(1);
		if (!da) return json({ fehler: 'Diese Vorratszeile gibt es nicht.' }, { status: 404 });
		vorratId = da.id;
	} else {
		let lm: { id: string; standardEinheit: string } | undefined;
		if ('lebensmittel_id' in d && d.lebensmittel_id !== undefined && d.lebensmittel_id !== null) {
			if (typeof d.lebensmittel_id !== 'string' || !ist_uuid(d.lebensmittel_id.trim())) {
				return json({ fehler: 'Ungültige lebensmittel_id.' }, { status: 400 });
			}
			const [gefunden] = await db
				.select({ id: lebensmittel.id, standardEinheit: lebensmittel.standardEinheit })
				.from(lebensmittel)
				.where(eq(lebensmittel.id, d.lebensmittel_id.trim()))
				.limit(1);
			if (!gefunden) return json({ fehler: 'Dieses Lebensmittel gibt es nicht.' }, { status: 404 });
			lm = gefunden;
		} else if (typeof d.name === 'string' && d.name.trim()) {
			const sauber = name_aufraeumen(d.name.trim());
			if (!sauber || sauber.length > 120) return json({ fehler: 'Ungültiger Name.' }, { status: 400 });
			const einheit_wunsch = typeof d.einheit === 'string' && d.einheit.trim() ? d.einheit.trim() : null;
			lm = await lebensmittel_finden(sauber, einheit_wunsch);
		} else {
			return json({ fehler: 'Bitte „vorrat_id“, „lebensmittel_id“ oder „name“ angeben.' }, { status: 400 });
		}

		const einheit = einheit_grundform(
			typeof d.einheit === 'string' && d.einheit.trim() ? d.einheit.trim() : lm.standardEinheit || 'Stück'
		);
		const ort_roh = typeof d.ort === 'string' ? d.ort.trim() : '';
		const orte = await lagerorte_lesen();
		if (ort_roh && !orte.some((o) => o.schluessel === ort_roh)) {
			return json({ fehler: 'Unbekannter Lagerort.' }, { status: 400 });
		}
		const ort = ort_roh || ort_vorauswahl(orte);

		if (menge > 0) {
			const [vorhanden] = await db
				.select({ id: vorrat.id })
				.from(vorrat)
				.where(sql`${vorrat.lebensmittelId} = ${lm.id} and ${vorrat.ort} = ${ort} and ${vorrat.einheit} = ${einheit}`)
				.limit(1);
			vorratId = vorhanden?.id;
			neu = { lebensmittelId: lm.id, einheit, ort };
		} else {
			const gewaehlt = await zeile_waehlen(lm.id, einheit, 'aus', ort_roh || null, db, charge);
			if (!gewaehlt) {
				return json({ ergebnis: 'leer', fehler: 'Laut Styr ist davon nichts im Vorrat.' }, { status: 409 });
			}
			vorratId = gewaehlt;
		}
	}

	try {
		const r = await buchen({
			vorratId,
			neu,
			menge,
			quelle: 'hand',
			benutzerId: zugang.benutzerId ?? null,
			schluessel,
			charge
		});
		if (r.art === 'leer') {
			return json({ ergebnis: 'leer', vorher: r.vorher, fehler: 'Laut Styr ist nichts mehr da.' }, { status: 409 });
		}
		if (r.art === 'schon_da') {
			return json(
				{ ergebnis: 'schon_da', vorher: r.vorher, fehler: 'Diese Packung liegt schon im Vorrat.' },
				{ status: 409 }
			);
		}
		if (!r.doppelt) vorrat_geaendert();
		return json({
			ergebnis: 'gebucht',
			buchung_id: r.buchung.id,
			vorrat_id: r.buchung.vorratId,
			lebensmittel_id: r.buchung.lebensmittelId,
			menge_gebucht: r.buchung.menge,
			vorher: r.vorher,
			nachher: r.nachher,
			einheit: r.buchung.einheit,
			doppelt: r.doppelt
		});
	} catch (f) {
		if (f instanceof BuchungsFehler) return json({ fehler: f.message }, { status: 400 });
		throw f;
	}
};
