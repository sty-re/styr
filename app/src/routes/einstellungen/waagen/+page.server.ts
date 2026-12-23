import { fail, redirect } from '@sveltejs/kit';
import { WAAGE_CA_DATEI } from '$app/env/private';
import type { Actions, PageServerLoad } from './$types';
import { ist_uuid } from '#lib/uuid';
import { koppelcode_zeigen } from '#lib/server/station_geraet';
import {
	firmware_alle,
	firmware_loeschen,
	firmware_speichern,
	PLATINEN,
	platine_bekannt,
	waage_anlegen,
	waage_entfernen,
	waage_koppelcode,
	waagen_an,
	waagen_lesen,
	WaagenFehler
} from '#lib/server/waage_geraet';
import { firmware_geaendert, verbundene_waagen } from '#lib/server/waage';
import { ca_lesen } from '#lib/server/waage_ca';

/**
 * Küchenwaagen (2026-12-18, docs/waage.md): anlegen, koppeln, entfernen,
 * Firmware hochladen (lib/server/waage_geraet.ts). Jede angemeldete
 * Person darf das, wie bei den Scanstationen.
 */
export const load: PageServerLoad = async () => {
	if (!waagen_an()) redirect(303, '/einstellungen');
	const jetzt = Date.now();
	const da = verbundene_waagen();
	return {
		waagen: (await waagen_lesen()).map((w) => ({
			id: w.id,
			name: w.name,
			gekoppelt: w.schluesselHash !== null,
			verbunden: da.has(w.id),
			zuletztGesehen: w.zuletztGesehen?.toISOString() ?? null,
			akku: w.akku,
			laedt: w.laedt,
			fassung: w.fassung,
			platine: w.platine ? (PLATINEN[w.platine] ?? w.platine) : null,
			codeOffen: w.koppelBis !== null && w.koppelBis.getTime() > jetzt
		})),
		/* Derselbe Fingerabdruck, den die Waage beim Einrichten zeigt. */
		fingerabdruck: (await ca_lesen(WAAGE_CA_DATEI))?.fingerabdruck ?? null,
		firmware: (await firmware_alle()).map((f) => ({
			platine: f.platine,
			name: PLATINEN[f.platine] ?? f.platine,
			fassung: f.fassung,
			groesse: f.groesse,
			hochgeladenAm: f.hochgeladenAm.toISOString()
		}))
	};
};

const AUS = { fehler: 'Küchenwaagen sind ausgeschaltet (WAAGEN).' };

export const actions: Actions = {
	anlegen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		if (!waagen_an()) return fail(404, AUS);
		const d = await request.formData();
		try {
			await waage_anlegen(String(d.get('name') ?? ''), locals.benutzer.id);
		} catch (f) {
			if (f instanceof WaagenFehler) return fail(400, { fehler: f.message });
			throw f;
		}
		return { angelegt: true };
	},

	/** Der Code kommt genau einmal zurück, gespeichert ist nur sein Hash. */
	koppeln: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		if (!waagen_an()) return fail(404, AUS);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			const { code, bis } = await waage_koppelcode(id);
			return { koppeln: { id, code: koppelcode_zeigen(code), bis: bis.toISOString() } };
		} catch (f) {
			if (f instanceof WaagenFehler) return fail(404, { fehler: f.message });
			throw f;
		}
	},

	entfernen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		if (!waagen_an()) return fail(404, AUS);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id) || !(await waage_entfernen(id))) return fail(404);
		return { entfernt: true };
	},

	/**
	 * Ein neues Abbild ersetzt das alte derselben Platine. Platine und
	 * Fassung liest Styr aus dem Abbild, den SHA-256 rechnet es selbst.
	 */
	firmware: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		if (!waagen_an()) return fail(404, AUS);
		const datei = (await request.formData()).get('datei');
		if (!(datei instanceof File) || datei.size === 0) return fail(400, { firmware_fehler: 'Bitte eine .bin-Datei wählen.' });
		try {
			const f = await firmware_speichern(new Uint8Array(await datei.arrayBuffer()), locals.benutzer.id);
			await firmware_geaendert();
			return { firmware: { platine: PLATINEN[f.platine], fassung: f.fassung } };
		} catch (f) {
			if (f instanceof WaagenFehler) return fail(400, { firmware_fehler: f.message });
			throw f;
		}
	},

	/** Zieht die Fassung einer Platine zurück; die Waagen sehen danach keine neue mehr. */
	zurueckziehen: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		if (!waagen_an()) return fail(404, AUS);
		const platine = (await request.formData()).get('platine');
		if (!platine_bekannt(platine) || !(await firmware_loeschen(platine))) return fail(404);
		await firmware_geaendert();
		return { zurueckgezogen: true };
	}
};
