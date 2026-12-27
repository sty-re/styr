/**
 * Bekannte Codes bearbeiten – einmal für Vorratsseite und `/vorrat/codes`
 * (2026-12-06). Bis dahin standen die Aktionen nur in der Vorratsseite
 * und waren nur für Lebensmittel mit Vorratszeile erreichbar.
 *
 * Die Seiten nehmen die Aktionen mit `...code_aktionen` in ihre
 * `actions` auf. Die Formulare schicken an `?/code_aendern` usw.
 */
import { fail, type Action } from '@sveltejs/kit';
import { and, asc, desc, eq, inArray, isNull, like, sql } from 'drizzle-orm';
import { db } from './db';
import { lebensmittel, produkt, vorrat } from './db/schema';
import { einheit_lesen, menge_zerlegen, name_aufraeumen } from '#lib/eingabe';
import { einheit_grundform, gleiche_einheit } from '#lib/menge';
import { gtin_anzeigen, hauscode, ist_hauscode } from '#lib/scan';
import { ist_uuid } from '#lib/uuid';
import { als_fail, Fachfehler } from './fehler';
import { lebensmittel_finden } from './lebensmittel';
import { fotos_von } from './produktbild';
import { zeilen_anlegen, zeilen_lesen } from './rueckgaengig';
import { je_scan_lesen } from './station';
import { vorrat_geaendert } from './vorrat';
import { waise_entfernen } from './zusammenfuehren';

const JE_SCAN_FEHLT = 'Bitte Menge und Einheit angeben, etwa „1 Dose“ oder „500 g“.';

/** Menge je Scan und „Gehört zu“ ändern. Bleibt das alte Lebensmittel ohne Bezug zurück, geht es weg. */
export async function code_bearbeiten(id: string, a: { je_scan: string; name?: string }): Promise<void> {
	const { menge, einheit } = je_scan_lesen(a.je_scan);
	if (!(menge > 0) || !einheit || einheit.length > 30) throw new Fachfehler(JE_SCAN_FEHLT);
	const [vorher] = await db.select({ lebensmittelId: produkt.lebensmittelId }).from(produkt).where(eq(produkt.id, id));
	if (!vorher) throw new Fachfehler('Diesen Code gibt es nicht mehr.', 404);
	const name = (a.name ?? '').trim();
	const set: Partial<typeof produkt.$inferInsert> = { menge, einheit };
	if (name) {
		if (name.length > 80) throw new Fachfehler('Der Name ist zu lang.');
		set.lebensmittelId = (await lebensmittel_finden(name_aufraeumen(name), einheit)).id;
	}
	await db.update(produkt).set(set).where(eq(produkt.id, id));
	if (set.lebensmittelId && set.lebensmittelId !== vorher.lebensmittelId) await waise_entfernen(vorher.lebensmittelId);
	vorrat_geaendert();
}

/**
 * Code löschen: Danach gilt er an der Station wieder als unbekannt. Das
 * Lebensmittel bleibt, auch als Waise – sonst ginge „Rückgängig“ nicht.
 *
 * Von einem Hauscode bleibt die Nummer: Das Etikett klebt vielleicht noch,
 * und neu vergeben buchte es etwas ganz anderes (2026-12-27).
 */
export async function code_entfernen(id: string) {
	const [p] = await db.select().from(produkt).where(eq(produkt.id, id));
	const geloescht = !p ? [] : ist_hauscode(p.code) ? (await db.update(produkt).set({ lebensmittelId: null }).where(eq(produkt.id, id)).returning({ id: produkt.id })).map(() => p) : await db.delete(produkt).where(eq(produkt.id, id)).returning();
	vorrat_geaendert();
	return geloescht;
}

/** Legt gelöschte Codes wieder an. Nur die Zeilen der Tabelle, kein Eingang hinterher. Hat ihn inzwischen jemand neu zugeordnet, bleibt es dabei. */
export async function codes_zuruecklegen(zeilen: Record<string, unknown>[]): Promise<number> {
	const n = await zeilen_anlegen(produkt, zeilen);
	if (n === 0) return 0;
	for (const { id, ...z } of zeilen) await db.update(produkt).set(z).where(and(eq(produkt.id, String(id)), isNull(produkt.lebensmittelId)));
	vorrat_geaendert();
	return db.$count(produkt, and(inArray(produkt.id, zeilen.map((z) => String(z.id))), inArray(produkt.lebensmittelId, zeilen.flatMap((z) => (z.lebensmittelId ? [String(z.lebensmittelId)] : [])))));
}

const code_aendern: Action = async ({ request }) => {
	const d = await request.formData();
	const id = String(d.get('id') ?? '');
	if (!ist_uuid(id)) return fail(400);
	try {
		await code_bearbeiten(id, { je_scan: String(d.get('je_scan') ?? ''), name: String(d.get('name') ?? '') });
	} catch (f) {
		return als_fail(f);
	}
	return { erfolg: true };
};

const code_loeschen: Action = async ({ request }) => {
	const id = String((await request.formData()).get('id') ?? '');
	if (!ist_uuid(id)) return fail(400);
	return { erfolg: true, geloescht: await code_entfernen(id) };
};

const code_wiederherstellen: Action = async ({ request }) =>
	(await codes_zuruecklegen(zeilen_lesen(produkt, await request.formData()))) === 0 ? fail(400) : { erfolg: true };

/**
 * Neuer Hauscode für ein Lebensmittel (2026-12-07): die nächste freie
 * Nummer nach dem höchsten `STRH…`.
 * Open Food Facts wird nie gefragt (`nachschlag: 'unbekannt'`, kein Foto).
 */
export async function hauscode_anlegen(z: {
	lebensmittelId: string;
	menge: number;
	einheit: string;
	ort?: string | null;
}): Promise<typeof produkt.$inferSelect> {
	return db.transaction(async (tx) => {
		// Einer nach dem anderen, sonst nähmen zwei dieselbe Nummer.
		await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('styr:hauscode', 0))`);
		const [l] = await tx.select({ name: lebensmittel.name }).from(lebensmittel).where(eq(lebensmittel.id, z.lebensmittelId));
		if (!l) throw new Fachfehler('Das Lebensmittel gibt es nicht mehr.');
		const [hoechster] = await tx.select({ code: produkt.code }).from(produkt).where(like(produkt.code, 'STRH%')).orderBy(desc(produkt.code)).limit(1);
		const nummer = (hoechster && ist_hauscode(hoechster.code) ? Number(hoechster.code.slice(4)) : 0) + 1;
		if (nummer > 9999) throw new Fachfehler('Es ist keine Nummer für einen Hauscode mehr frei.');
		const [neu] = await tx
			.insert(produkt)
			.values({
				code: hauscode(nummer),
				lebensmittelId: z.lebensmittelId,
				bezeichnung: l.name,
				menge: z.menge,
				einheit: z.einheit,
				ort: z.ort ?? null,
				nachschlag: 'unbekannt',
				bildNachschlag: 'keins'
			})
			.returning();
		return neu;
	});
}

/**
 * In welcher Einheit ein Scan zählt. „1 Brot“ meint ein Stück: „Brot“ ist keine
 * Einheit, und ein Scan fände nie, was als „2 Stück“ im Vorrat steht. Eine
 * eigene gilt, wenn die Ware schon so geführt wird; ohne Angabe gilt deren.
 */
async function einheit_der_ware(lebensmittelId: string, einheit: string | null): Promise<string> {
	const [l] = await db.select({ einheit: lebensmittel.standardEinheit }).from(lebensmittel).where(eq(lebensmittel.id, lebensmittelId));
	const im_vorrat = await db.select({ einheit: vorrat.einheit }).from(vorrat).where(eq(vorrat.lebensmittelId, lebensmittelId)).orderBy(desc(vorrat.geaendertAm));
	const gefuehrt = [...im_vorrat.map((v) => v.einheit), l?.einheit ?? 'Stück'];
	if (!einheit) return gefuehrt[0];
	return einheit_lesen(einheit) || gefuehrt.some((e) => gleiche_einheit(e, einheit)) ? einheit : 'Stück';
}

/** „1 Stück“, „6 Eier“ → neuer Hauscode für dieses Lebensmittel. */
export async function hauscode_erzeugen(lebensmittelId: string, je_scan: string, ort: string | null): Promise<string> {
	const gelesen = menge_zerlegen(je_scan);
	const menge = gelesen.menge ?? NaN;
	if (!(menge > 0) || menge > 100000 || (gelesen.einheit?.length ?? 0) > 30) {
		throw new Fachfehler('Bitte Menge und Einheit angeben, etwa „1 Stück“ oder „500 g“.');
	}
	const einheit = einheit_grundform(await einheit_der_ware(lebensmittelId, gelesen.einheit?.trim() || null));
	const p = await hauscode_anlegen({ lebensmittelId, menge, einheit, ort });
	vorrat_geaendert();
	return p.code;
}

/** Formular „Hauscode anlegen“: `lebensmittel` (id), `je_scan` („1 Stück“), `ort`. */
const hauscode_neu: Action = async ({ request }) => {
	const d = await request.formData();
	const lebensmittelId = String(d.get('lebensmittel') ?? '');
	if (!ist_uuid(lebensmittelId)) return fail(400, { fehler: 'Unbekanntes Lebensmittel.' });
	try {
		const hauscode = await hauscode_erzeugen(lebensmittelId, String(d.get('je_scan') ?? ''), String(d.get('ort') ?? '') || null);
		return { erfolg: true, hauscode };
	} catch (f) {
		return als_fail(f);
	}
};

export const code_aktionen = { code_aendern, code_loeschen, code_wiederherstellen, hauscode_neu };

/** Alle zugeordneten Codes mit Lebensmittel, Foto und ob etwas davon im Vorrat ist. */
export async function codes_lesen() {
	const zeilen = await db
		.select({
			id: produkt.id,
			code: produkt.code,
			lebensmittelId: produkt.lebensmittelId,
			name: lebensmittel.name,
			bezeichnung: produkt.bezeichnung,
			marke: produkt.marke,
			menge: produkt.menge,
			einheit: produkt.einheit,
			imVorrat: sql<boolean>`exists (select 1 from ${vorrat} where ${vorrat.lebensmittelId} = ${produkt.lebensmittelId} and ${vorrat.menge} > 0)`
		})
		.from(produkt)
		.innerJoin(lebensmittel, eq(produkt.lebensmittelId, lebensmittel.id))
		.orderBy(asc(lebensmittel.name), asc(produkt.code));
	const fotos = await fotos_von(zeilen.map((z) => z.id));
	return zeilen.map((z) => ({
		...z,
		imVorrat: Boolean(z.imVorrat),
		haus: ist_hauscode(z.code),
		code: gtin_anzeigen(z.code),
		foto: fotos.get(z.id) ?? null
	}));
}
