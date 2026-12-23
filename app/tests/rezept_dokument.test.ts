/** Rezepte lesen, sichern und auf frühere Stände zurückgehen (lib/server/rezept_dokument.ts). */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, lebensmittel, rezept, rezeptFassung, rezeptSchritt, rezeptSchrittBild, rezeptZutat } from '#lib/server/db/schema';
import { DokumentFehler, neue_zutat, neuer_schritt, type Rezeptdokument } from '#lib/rezept_dokument';
import {
	dokument_lesen,
	dokument_sichern,
	fassung_zurueckholen,
	fassungen_lesen,
	rezept_anlegen,
	rezept_loeschen,
	variante_anlegen
} from '#lib/server/rezept_dokument';
import { schrittbild_speichern } from '#lib/server/schrittbilder';
import { kochbare_rezepte } from '#lib/server/kochbar';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { heute_als_text } from '#lib/termine';
import { aktion, leeren, titelbild_geben } from './hilfe';
import { POST as neu } from '../src/routes/rezepte/neu/+server';
import { PUT } from '../src/routes/rezepte/[id]/dokument/+server';
import { load as uebersicht } from '../src/routes/rezepte/+page.server';
import { actions as essen } from '../src/routes/essen/+page.server';

const MIN = 60_000;
let ben: string;
let anna: string;
beforeEach(async () => {
	await leeren();
	[ben, anna] = (
		await db
			.insert(benutzer)
			.values(['ben', 'anna'].map((n) => ({ oidcSub: n, benutzername: n, anzeigename: n })))
			.returning()
	).map((b) => b.id);
});

const voll = (titel = 'Brot'): Rezeptdokument => {
	const kneten = neuer_schritt({ text: 'Kneten.', zutaten: [neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' })] });
	const vorheizen = neuer_schritt({ text: 'Vorheizen.', nach: [], platz: 'ofen', grad: 230 });
	const backen = neuer_schritt({ text: 'Backen.', nach: [kneten.id, vorheizen.id], dauer_s: 2400, laeuft_allein: true });
	return {
		titel,
		beschreibung: 'Von Oma',
		portionen: 4,
		dauer_minuten: null,
		quelle: 'Heft',
		bildId: null,
		schritte: [kneten, vorheizen, backen],
		zutaten: [neue_zutat({ name: 'Salz, Pfeffer', skaliert: false }), neue_zutat({ name: 'Hefe', menge: 1, einheit: 'Packungen', ersatz: 'Sauerteig' })]
	};
};
const anlegen = (d: unknown = voll()) => rezept_anlegen(d, { wer: ben });
const lesen = async (id: string) => (await dokument_lesen(id))!;
/** Sichert den jetzigen Stand mit einer Änderung. */
async function aendern(id: string, wie: (d: Rezeptdokument) => void, wer = ben, jetzt?: number, anlass: 'bearbeitet' | 'aufnahme' = 'bearbeitet') {
	const s = await lesen(id);
	wie(s.dokument);
	return dokument_sichern(id, s.dokument, s.version, wer, anlass, { jetzt });
}

describe('Sichern', () => {
	it('was hineingeht, kommt heraus, mit denselben Ids', async () => {
		const d = voll();
		const s = await lesen(await anlegen(d));
		expect(s.version).toBe(1);
		const mehl = s.dokument.schritte[0].zutaten[0];
		expect(mehl.lebensmittelId).not.toBeNull();
		expect(s.dokument).toEqual({
			...d,
			fraglich: [],
			schritte: d.schritte.map((x, i) => (i === 0 ? { ...x, zutaten: [{ ...x.zutaten[0], lebensmittelId: mehl.lebensmittelId }] } : x)),
			// „Salz, Pfeffer“ ist kein Lebensmittel, „Packungen“ steht in der Einzahl.
			zutaten: [d.zutaten[0], { ...d.zutaten[1], einheit: 'Packung', lebensmittelId: s.dokument.zutaten[1].lebensmittelId }]
		});
		expect((await db.select().from(lebensmittel)).map((l) => l.name).sort()).toEqual(['Hefe', 'Mehl']);
	});

	it('umordnen, verschieben und löschen; Übriges behält seine Id', async () => {
		const id = await anlegen();
		const vorher = (await lesen(id)).dokument;
		const e = await aendern(id, (d) => {
			const [kneten, vorheizen, backen] = d.schritte;
			backen.zutaten = [...kneten.zutaten];
			backen.nach = null;
			d.schritte = [vorheizen, backen];
			d.zutaten.pop();
		});
		expect(e).toMatchObject({ art: 'gesichert', stand: { version: 2 } });
		const d = (await lesen(id)).dokument;
		expect(d.schritte.map((s) => s.id)).toEqual([vorher.schritte[1].id, vorher.schritte[2].id]);
		expect(d.schritte[1].zutaten[0].id).toBe(vorher.schritte[0].zutaten[0].id);
		expect(await db.select().from(rezeptZutat)).toHaveLength(2);
	});

	it('ohne Änderung bleibt die Version; eine alte Version ändert nichts', async () => {
		const id = await anlegen();
		expect(await aendern(id, () => {})).toMatchObject({ art: 'gesichert', stand: { version: 1 } });
		const alt = await lesen(id);
		await aendern(id, (d) => void (d.titel = 'Landbrot'), anna);
		const e = await dokument_sichern(id, { ...alt.dokument, titel: 'Toast' }, alt.version, ben, 'bearbeitet');
		expect(e).toMatchObject({ art: 'veraltet', stand: { version: 2, dokument: { titel: 'Landbrot' } } });
		expect((await lesen(id)).dokument.titel).toBe('Landbrot');
	});

	it('zwei zugleich: genau einer gewinnt', async () => {
		const id = await anlegen();
		const { dokument } = await lesen(id);
		const beide = await Promise.all(['A', 'B'].map((titel) => dokument_sichern(id, { ...dokument, titel }, 1, ben, 'bearbeitet')));
		expect(beide.map((e) => e.art).sort()).toEqual(['gesichert', 'veraltet']);
	});

	it('nimmt nie einen Schritt, eine Zutat oder ein Foto eines anderen Rezepts', async () => {
		const fremd = await anlegen(voll('Fremdes'));
		const foto = (await schrittbild_speichern(fremd, new Uint8Array([1]), 'image/jpeg'))!;
		await aendern(fremd, (d) => void (d.schritte[0].bildId = foto));
		const vorher = (await lesen(fremd)).dokument;
		const id = await anlegen(voll('Eigenes'));

		await expect(aendern(id, (d) => void (d.schritte[0].id = vorher.schritte[0].id))).rejects.toThrow(DokumentFehler);
		await expect(aendern(id, (d) => void (d.schritte[0].zutaten[0].id = vorher.schritte[0].zutaten[0].id))).rejects.toThrow(DokumentFehler);
		await expect(aendern(id, (d) => void (d.zutaten[0].id = vorher.zutaten[1].id))).rejects.toThrow(DokumentFehler);
		await expect(anlegen({ titel: 'Neu', schritte: [vorher.schritte[0]] })).rejects.toThrow(DokumentFehler);
		await aendern(id, (d) => void (d.schritte[0].bildId = foto));
		expect((await lesen(id)).dokument.schritte[0].bildId).toBeNull();

		expect((await lesen(fremd)).dokument).toEqual(vorher);
		expect((await db.select().from(rezeptSchrittBild))[0].rezeptId).toBe(fremd);
	});
});

describe('Fassungen', () => {
	it('eine je Bearbeitung: nach 30 Minuten, von jemand anderem oder bei anderem Anlass', async () => {
		const id = await anlegen();
		const t0 = (await lesen(id)).geaendertAm.getTime();
		const zahl = async () => (await fassungen_lesen(id)).length;
		await aendern(id, (d) => void (d.titel = 'B'), ben, t0 + 10 * MIN);
		await aendern(id, (d) => void (d.titel = 'C'), ben, t0 + 35 * MIN);
		expect(await zahl()).toBe(0);
		await aendern(id, (d) => void (d.titel = 'D'), ben, t0 + 66 * MIN);
		expect(await zahl()).toBe(1);
		await aendern(id, (d) => void (d.titel = 'E'), anna, t0 + 67 * MIN);
		await aendern(id, (d) => void (d.titel = 'F'), anna, t0 + 68 * MIN, 'aufnahme');
		expect((await fassungen_lesen(id)).map((f) => [f.nr, f.von, f.anlass])).toEqual([
			[3, 'anna', 'bearbeitet'],
			[2, 'ben', 'bearbeitet'],
			[1, 'ben', 'bearbeitet']
		]);
	});

	it('zurückholen bringt alles wieder, und der Stand davor bleibt', async () => {
		const id = await anlegen();
		const erster = (await lesen(id)).dokument;
		await aendern(id, (d) => {
			d.schritte = [];
			d.zutaten = [neue_zutat({ name: 'Wasser' })];
		}, anna);
		const [f] = await fassungen_lesen(id);
		expect(await fassung_zurueckholen(id, f.id, 2, anna)).toMatchObject({ art: 'gesichert' });
		expect((await lesen(id)).dokument).toEqual(erster);
		expect(await fassungen_lesen(id)).toHaveLength(2);
		expect(await fassung_zurueckholen(id, f.id, 2, anna)).toMatchObject({ art: 'veraltet' });
		expect(await fassung_zurueckholen(await anlegen(), f.id, 1, anna)).toEqual({ art: 'fehlt' });
	});

	it('eine Fassung von früher ohne Vermerke bekommt nicht die von heute', async () => {
		const id = await anlegen();
		const { dokument, version } = (await dokument_lesen(id))!;
		const { fraglich: _, ...frueher } = dokument;
		await db.insert(rezeptFassung).values({ rezeptId: id, nr: 99, anlass: 'bearbeitet', inhalt: frueher as never });
		await dokument_sichern(id, { ...dokument, titel: 'Neuer Name', fraglich: [dokument.schritte[0].id] }, version, anna);
		const [f] = (await fassungen_lesen(id)).filter((x) => x.nr === 99);
		const e = await fassung_zurueckholen(id, f.id, version + 1, anna);
		expect(e).toMatchObject({ art: 'gesichert', stand: { dokument: { fraglich: [] } } });
	});

	it('eine Variante hat eigene Ids und Fotos', async () => {
		const id = await anlegen();
		const foto = (await schrittbild_speichern(id, new Uint8Array([7]), 'image/jpeg'))!;
		await titelbild_geben(id);
		await aendern(id, (d) => void (d.schritte[2].bildId = foto));
		const vorher = (await lesen(id)).dokument;

		const v = (await variante_anlegen(id, anna))!;
		const kopie = await lesen(v);
		expect(kopie).toMatchObject({ varianteVon: id, dokument: { titel: 'Brot (Variante)' } });
		expect(kopie.dokument.schritte[2].nach).toEqual([kopie.dokument.schritte[0].id, kopie.dokument.schritte[1].id]);
		expect(kopie.dokument.schritte[2].bildId).not.toBe(foto);
		expect(kopie.dokument.bildId).toEqual(expect.any(String));
		expect(kopie.dokument.bildId).not.toBe(vorher.bildId);
		expect(await db.select().from(rezeptSchrittBild)).toHaveLength(4);
		await rezept_loeschen(v);
		expect((await lesen(id)).dokument).toEqual(vorher);
	});
});

describe('Rezept im Rezept', () => {
	const mit = (titel: string, ...ids: string[]) =>
		anlegen({ titel, schritte: ids.map((x) => neuer_schritt({ unterrezept: { id: x, faktor: 1 } })) });
	const nimm = (id: string, unter: string) => aendern(id, (d) => void d.schritte.push(neuer_schritt({ unterrezept: { id: unter, faktor: 1 } })));

	it('lehnt Kreise, zu tiefe und unbekannte ab', async () => {
		const a = await anlegen();
		await expect(nimm(a, a)).rejects.toThrow('in sich selbst');
		const b = await mit('B', a);
		const c = await mit('C', b);
		await expect(nimm(a, c)).rejects.toThrow('in sich selbst');
		await expect(nimm(a, crypto.randomUUID())).rejects.toThrow('gibt es nicht mehr');
		let oben = c;
		for (const t of ['D', 'E', 'F']) oben = await mit(t, oben);
		await expect(mit('G', oben)).rejects.toThrow('5 Ebenen');
		// Auch von unten her wird es nicht tiefer.
		await expect(nimm(a, await anlegen())).rejects.toThrow('5 Ebenen');
	});

	it('wird das innere gelöscht, bleibt außen sein Name, und offene Editoren merken es', async () => {
		const a = await anlegen(voll('Béchamel'));
		const b = await mit('Lasagne', a);
		await rezept_loeschen(a);
		const s = await lesen(b);
		expect(s.version).toBe(2);
		expect(s.dokument.schritte[0]).toMatchObject({ text: 'Béchamel', unterrezept: null });
		expect(await db.select().from(rezeptSchritt)).toHaveLength(1);
	});
});

describe('Entwürfe', () => {
	const locals = () => ({ benutzer: { id: ben } });
	const ruf = (wohin: any, methode: string, koerper: object, params = {}, wer: object = locals(), typ = 'application/json') =>
		wohin({ params, locals: wer, request: new Request('http://styr.test/', { method: methode, headers: { 'content-type': typ }, body: JSON.stringify(koerper) }) });

	it('stehen nur unter Entwürfe, bis sie fertig sind', async () => {
		const antwort = await ruf(neu, 'POST', {});
		expect(antwort.status).toBe(201);
		const { id } = await antwort.json();
		await aendern(id, (d) => void (d.schritte = voll().schritte));

		const sichtbar = async () => {
			const u = (await (uebersicht as any)({ cookies: { get: () => undefined } })) as { rezepte: unknown[]; entwuerfe: unknown[] };
			return [u.rezepte.length, u.entwuerfe.length, (await kochbare_rezepte()).length, (await rezepte_mit_gedaechtnis(heute_als_text())).length];
		};
		expect(await sichtbar()).toEqual([0, 1, 0, 0]);
		expect(await aktion(essen, 'planen', { datum: heute_als_text(), rezept_id: id })).toMatchObject({ status: 404 });

		const s = await lesen(id);
		const ohne_namen = await ruf(PUT, 'PUT', { version: s.version, dokument: s.dokument, fertig: true }, { id });
		expect(ohne_namen.status).toBe(400);
		const fertig = await ruf(PUT, 'PUT', { version: s.version, dokument: { ...s.dokument, titel: 'Brot' }, fertig: true }, { id });
		expect(await fertig.json()).toMatchObject({ entwurf: false, version: s.version + 1 });
		expect(await sichtbar()).toEqual([1, 0, 1, 1]);
	});

	it('nur angemeldet und nur JSON', async () => {
		await expect(ruf(neu, 'POST', {}, {}, {})).rejects.toMatchObject({ status: 401 });
		await expect(ruf(neu, 'POST', {}, {}, locals(), 'text/plain')).rejects.toMatchObject({ status: 415 });
		const id = await anlegen();
		await expect(ruf(PUT, 'PUT', { version: 1 }, { id }, {})).rejects.toMatchObject({ status: 401 });
		await expect(ruf(PUT, 'PUT', { version: 1 }, { id }, locals(), 'text/plain')).rejects.toMatchObject({ status: 415 });
		expect((await db.select().from(rezept).where(eq(rezept.id, id)))[0].version).toBe(1);
	});
});
