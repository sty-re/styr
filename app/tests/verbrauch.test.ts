/** Nach dem Kochen abbuchen (lib/server/verbrauch.ts, 2026-12-14). */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, einkaufsposten, gekocht, lebensmittel, rezept, rezeptZutat, vorrat, vorratBuchung } from '#lib/server/db/schema';
import { alles_vergessen } from '#lib/server/kochen';
import { bedarf_fuer } from '#lib/server/essensplan';
import { heute_als_text } from '#lib/termine';
import { danach_text, verteilen, type Verbrauch } from '#lib/verbrauch';
import { gekocht_merken, offene_fragen, verbrauch_abbuchen, verbrauch_oeffnen, verbrauch_zurueck } from '#lib/server/verbrauch';
import { leeren } from './hilfe';
import { POST as kochen } from '../src/routes/rezepte/[id]/kochen/+server';
import { POST as verbrauch } from '../src/routes/rezepte/[id]/verbrauch/+server';
import { actions as essen } from '../src/routes/essen/+page.server';
import { load } from '../src/routes/heute/+page.server';
import { aktion } from './hilfe';

const STD = 3_600_000;
let R = '';
let ben: any;
let anna: any;
const lm: Record<string, string> = {};

/** Legt ein Lebensmittel mit Vorratszeilen an: [Menge, Einheit, Ort]. */
async function im_vorrat(name: string, ...zeilen: [number, string, string][]) {
	const [l] = await db.insert(lebensmittel).values({ name }).returning();
	lm[name] = l.id;
	for (const [menge, einheit, ort] of zeilen) await db.insert(vorrat).values({ lebensmittelId: l.id, menge, einheit, ort });
}
const zutat = (name: string, menge: number | null, einheit: string | null, position = 0) =>
	db.insert(rezeptZutat).values({ rezeptId: R, lebensmittelId: lm[name], menge, einheit, position });
const stand = async (name: string) =>
	Object.fromEntries(
		(await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, lm[name]))).map((v) => [v.ort, v.menge])
	);
const oeffnen = async () => ((await verbrauch_oeffnen(R, ben.id, true)) as { verbrauch: Verbrauch }).verbrauch;
const wie_im_rezept = (v: Verbrauch) =>
	v.posten.map((p) => ({ lebensmittelId: p.lebensmittelId, einheit: p.einheit, menge: p.rezept }));

beforeEach(async () => {
	await leeren();
	alles_vergessen();
	[ben, anna] = await db
		.insert(benutzer)
		.values([
			{ oidcSub: 'j', benutzername: 'ben', anzeigename: 'Ben' },
			{ oidcSub: 'c', benutzername: 'anna', anzeigename: 'Anna' }
		])
		.returning();
	[{ id: R }] = await db.insert(rezept).values({ titel: 'Lasagne' }).returning();
	await im_vorrat('Hackfleisch', [500, 'g', 'tiefkuehler']);
	await im_vorrat('Milch', [3, 'l', 'hwr'], [0.5, 'l', 'kueche']);
	await im_vorrat('Knoblauch', [1, 'Knolle', 'kueche']);
	await im_vorrat('Salz', [1, 'Packung', 'kueche']);
	await im_vorrat('Safran');
	await zutat('Hackfleisch', 400, 'g', 1);
	await zutat('Milch', 0.75, 'l', 2);
	await zutat('Knoblauch', 2, 'Zehen', 3);
	await zutat('Salz', null, null, 4);
	await zutat('Safran', 1, 'g', 5);
	await db.insert(rezeptZutat).values({ rezeptId: R, freitext: 'etwas Liebe', position: 6 });
});

describe('Vorschlag', () => {
	it('nimmt, was passt; andere Einheit und ohne Menge kommen unter „leer?“, der Rest fehlt', async () => {
		const v = await oeffnen();
		expect(v.posten).toEqual([
			{ lebensmittelId: lm.Hackfleisch, name: 'Hackfleisch', einheit: 'g', rezept: 400, lager: [{ ort: 'tiefkuehler', menge: 500 }] },
			{
				lebensmittelId: lm.Milch,
				name: 'Milch',
				einheit: 'l',
				rezept: 0.75,
				lager: [
					{ ort: 'kueche', menge: 0.5 },
					{ ort: 'hwr', menge: 3 }
				]
			}
		]);
		expect(v.unklar.map((u) => u.name)).toEqual(['Knoblauch', 'Salz']);
	});

	it('fasst dieselbe Zutat zusammen, auch wenn sie einmal ohne Menge dasteht', async () => {
		await zutat('Hackfleisch', 50, 'g', 7);
		await zutat('Hackfleisch', null, null, 8);
		const v = await oeffnen();
		expect(v.posten[0]).toMatchObject({ name: 'Hackfleisch', rezept: 450 });
		expect(v.unklar.map((u) => u.name)).toEqual(['Knoblauch', 'Salz']);
	});
});

describe('Abbuchen', () => {
	it('bucht Küche zuerst und den Rest vom nächsten Ort, „leer“ auf null, nichts auf die Liste', async () => {
		await db.update(vorrat).set({ mindestmenge: 400 }).where(eq(vorrat.lebensmittelId, lm.Hackfleisch));
		const v = await oeffnen();
		expect(await verbrauch_abbuchen(R, v.id, ben.id, wie_im_rezept(v), [lm.Knoblauch])).toEqual({ art: 'gebucht', sachen: 3 });
		expect(await stand('Hackfleisch')).toEqual({ tiefkuehler: 100 });
		expect(await stand('Milch')).toEqual({ kueche: 0, hwr: 2.75 });
		expect(await stand('Knoblauch')).toEqual({ kueche: 0 });
		expect(await stand('Salz')).toEqual({ kueche: 1 });
		const b = await db.select().from(vorratBuchung);
		expect(b).toHaveLength(4);
		expect(b.every((x) => x.quelle === 'kochen' && x.gekochtId === v.id && x.benutzerId === ben.id)).toBe(true);
		expect(await db.select().from(einkaufsposten)).toEqual([]);
	});

	it('nie unter null, und Fremdes wird übergangen', async () => {
		await im_vorrat('Butter', [250, 'g', 'kueche']);
		const v = await oeffnen();
		const posten = [
			{ lebensmittelId: lm.Hackfleisch, einheit: 'g', menge: 9999 },
			{ lebensmittelId: lm.Milch, einheit: 'l', menge: -1 },
			{ lebensmittelId: lm.Butter, einheit: 'g', menge: 100 }
		];
		expect(await verbrauch_abbuchen(R, v.id, ben.id, posten, [lm.Butter, lm.Hackfleisch])).toEqual({ art: 'gebucht', sachen: 1 });
		expect(await stand('Hackfleisch')).toEqual({ tiefkuehler: 0 });
		expect(await stand('Milch')).toEqual({ kueche: 0.5, hwr: 3 });
		expect(await stand('Butter')).toEqual({ kueche: 250 });
	});

	it('geht genau einmal, das zweite Gerät erfährt, wer es war', async () => {
		const v = await oeffnen();
		await verbrauch_abbuchen(R, v.id, anna.id, wie_im_rezept(v), []);
		expect(await verbrauch_abbuchen(R, v.id, ben.id, wie_im_rezept(v), [])).toEqual({ art: 'schon', name: 'Anna' });
		expect(await verbrauch_oeffnen(R, ben.id, true)).toEqual({ art: 'schon', name: 'Anna' });
		expect(await verbrauch_oeffnen(R, ben.id, false)).toEqual({ art: 'schon', name: 'Anna' });
		expect(await stand('Hackfleisch')).toEqual({ tiefkuehler: 100 });
	});

	it('Rückgängig nimmt alles zurück und fragt wieder', async () => {
		const v = await oeffnen();
		await verbrauch_abbuchen(R, v.id, ben.id, wie_im_rezept(v), [lm.Knoblauch]);
		expect(await offene_fragen()).toEqual([]);
		expect(await verbrauch_zurueck(R, v.id)).toBe(true);
		expect(await verbrauch_zurueck(R, v.id)).toBe(true);
		expect(await stand('Hackfleisch')).toEqual({ tiefkuehler: 500 });
		expect(await stand('Milch')).toEqual({ kueche: 0.5, hwr: 3 });
		expect(await stand('Knoblauch')).toEqual({ kueche: 1 });
		expect(await offene_fragen()).toHaveLength(1);
	});

	it('„Nichts abbuchen“ bucht nichts und beendet die Frage', async () => {
		const v = await oeffnen();
		expect(await verbrauch_abbuchen(R, v.id, ben.id, [], [])).toEqual({ art: 'gebucht', sachen: 0 });
		expect(await db.select().from(vorratBuchung)).toEqual([]);
		expect(await offene_fragen()).toEqual([]);
	});
});

describe('Für andere Portionen gekocht', () => {
	it('schlägt vor und fragt, was dafür verbraucht ist', async () => {
		// Im Rezept stehen vier Portionen und 400 g.
		await gekocht_merken(R, ben.id, Date.now(), 2);
		expect((await oeffnen()).posten[0]).toMatchObject({ name: 'Hackfleisch', rezept: 200 });
	});
});

describe('Die Frage unter Heute', () => {
	it('bleibt zwei Tage, steht je Rezept einmal da und nur, wenn etwas im Vorrat ist', async () => {
		const jetzt = Date.now();
		await gekocht_merken(R, ben.id, jetzt - 47 * STD);
		expect(await offene_fragen(jetzt)).toHaveLength(1);
		expect(await offene_fragen(jetzt + 2 * STD)).toEqual([]);
		await gekocht_merken(R, anna.id, jetzt);
		expect(await db.select().from(gekocht)).toHaveLength(1);
		expect(await offene_fragen(jetzt + 2 * STD)).toHaveLength(1);
		await db.update(vorrat).set({ menge: 0 });
		expect(await offene_fragen(jetzt)).toEqual([]);
		expect(await verbrauch_oeffnen(R, ben.id, false, jetzt)).toEqual({ art: 'nichts' });
	});

	it('ohne Kochen öffnet der Verweis nichts', async () => {
		expect(await verbrauch_oeffnen(R, ben.id, false)).toEqual({ art: 'nichts' });
		expect(await db.select().from(gekocht)).toEqual([]);
	});
});

describe('Über die Seiten', () => {
	const rufen = (wohin: any, wer: any, koerper: object, typ = 'application/json') =>
		wohin({
			params: { id: R },
			locals: { benutzer: wer },
			request: new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': typ }, body: JSON.stringify(koerper) })
		});
	const los = (geraet: string, wer: any) =>
		rufen(kochen, wer, { art: 'abgleichen', geraet, sitzung: null, version: null, seite: 0, haken: [], timer: [] }).then((a: Response) => a.json());

	it('„Fertig“ legt die Frage an, „Gehen“ nicht, und zwei Geräte nur eine', async () => {
		const { stand: s } = await los('a', ben);
		await los('b', anna);
		await rufen(kochen, ben, { art: 'gehen', geraet: 'a', sitzung: s.sitzung });
		expect((await (load as any)({})).gekocht).toEqual([]);
		await rufen(kochen, anna, { art: 'beenden', geraet: 'b', sitzung: s.sitzung });
		await rufen(kochen, ben, { art: 'beenden', geraet: 'a', sitzung: s.sitzung });
		expect((await (load as any)({})).gekocht).toMatchObject([{ rezeptId: R, titel: 'Lasagne', hatBild: false }]);
		expect(await db.select().from(gekocht)).toHaveLength(1);
	});

	it('ist alles von heute gekocht, steht es nicht noch einmal als geplant da', async () => {
		const seite = () => (load as any)({}).then((d: any) => d.essen_gekocht);
		expect(await seite()).toBe(false);
		await aktion(essen, 'planen', { datum: heute_als_text(), rezept_id: R });
		await gekocht_merken(R, ben.id);
		expect(await seite()).toBe(true);
		await aktion(essen, 'planen', { datum: heute_als_text(), freitext: 'Salat' });
		expect(await seite()).toBe(false);
	});

	it('der Endpunkt prüft Anmeldung, Art und Inhalt', async () => {
		await expect(rufen(verbrauch, null, { art: 'oeffnen' })).rejects.toMatchObject({ status: 401 });
		await expect(rufen(verbrauch, ben, { art: 'oeffnen' }, 'text/plain')).rejects.toMatchObject({ status: 415 });
		await expect(rufen(verbrauch, ben, { art: 'abbuchen', id: 'x' })).rejects.toMatchObject({ status: 400 });
		const v = (await (await rufen(verbrauch, ben, { art: 'oeffnen', neu: true })).json()).verbrauch;
		const krumm = { art: 'abbuchen', id: v.id, posten: [null, { lebensmittelId: lm.Milch, einheit: 'l', menge: 'viel' }], leer: 'alles' };
		expect(await (await rufen(verbrauch, ben, krumm)).json()).toEqual({ art: 'gebucht', sachen: 0 });
	});

	it('was heute gekocht und abgebucht ist, fehlt heute nicht mehr', async () => {
		const heute = heute_als_text();
		await aktion(essen, 'planen', { datum: heute, rezept_id: R });
		const fehlt = async () => (await bedarf_fuer([heute])).map((b) => b.name);
		if ((await fehlt()).length === 0) throw new Error('Das Rezept steht nicht auf dem Plan.');
		const v = await oeffnen();
		await verbrauch_abbuchen(R, v.id, ben.id, wie_im_rezept(v), []);
		expect(await fehlt()).toEqual([]);
		await verbrauch_zurueck(R, v.id);
		expect(await fehlt()).toContain('Milch');
	});
});

describe('Texte im Blatt', () => {
	const p = (rezept: number, ...lager: [string, number][]) => ({
		lebensmittelId: 'x', name: 'x', einheit: 'g', rezept, lager: lager.map(([ort, menge]) => ({ ort, wo: { kueche: 'Küche', hwr: 'HWR' }[ort], menge }))
	});
	it.each([
		[p(250, ['kueche', 500]), 250, 'danach 250 g'],
		[p(250, ['kueche', 500]), null, 'bleibt bei 500 g'],
		[p(250, ['kueche', 500]), 100, 'danach 400 g · im Rezept 250 g'],
		[p(750, ['kueche', 500]), 750, 'danach leer'],
		[p(250, ['kueche', 500], ['hwr', 1000]), 250, 'Küche, danach 250 g'],
		[p(750, ['kueche', 500], ['hwr', 1000]), 750, 'Küche und HWR, danach 750 g']
	])('%#', (posten, menge, text) => expect(danach_text(posten, menge)).toBe(text));

	it('verteilt ohne Rundungsreste', () => {
		expect(verteilen([{ menge: 0.1 }, { menge: 0.2 }], 0.3).map((t) => t.menge)).toEqual([0.1, 0.2]);
	});
});
