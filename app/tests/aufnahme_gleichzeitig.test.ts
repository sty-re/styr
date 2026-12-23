/**
 * Aufnehmen, während noch jemand am Werk ist (docs/aufnehmen.md › Zu
 * mehreren): der Editor am selben Entwurf, Rückgängig von zwei Geräten,
 * Fertig und Verwerfen mitten in einer anderen Änderung, Nachzügler nach
 * dem Ende, zusammengeführte Lebensmittel.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { aufnahme, benutzer, lebensmittel, rezept } from '#lib/server/db/schema';
import { aufnahme_beginnen, aufnahme_fertig, aufnahme_lesen, aufnahme_vergessen, vorschlaege } from '#lib/server/aufnahme';
import { aufnahme_holen, aufnahme_nachricht } from '#lib/server/aufnahme_weg';
import { alles_vergessen } from '#lib/server/kochen';
import { dokument_lesen, dokument_sichern, fassung_behalten, fassung_lesen, fassungen_lesen, leeren_entwurf_loeschen, rezept_anlegen } from '#lib/server/rezept_dokument';
import { lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { meldung, stand, waage_verbinden, waage_vergessen } from '#lib/server/waage';
import { waage_anlegen, waagen_setzen } from '#lib/server/waage_geraet';
import { neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import { POST as kochen } from '../src/routes/rezepte/[id]/kochen/+server';
import { leeren } from './hilfe';

const MIN = 60_000;
let anna: string;
let ben: string;
const uuid = () => crypto.randomUUID();
beforeEach(async () => {
	await leeren();
	aufnahme_vergessen();
	waage_vergessen();
	alles_vergessen();
	waagen_setzen(true);
	const zwei = await db
		.insert(benutzer)
		.values(['anna', 'ben'].map((n) => ({ oidcSub: n, benutzername: n, anzeigename: n })))
		.returning();
	[anna, ben] = zwei.map((b) => b.id);
});
afterEach(() => waage_vergessen());

const neu = (rezept?: string, wer = anna) => aufnahme_beginnen({ id: uuid(), rezept }, wer);
async function tun(id: string, n: Record<string, unknown>, jetzt = Date.now(), wer = anna) {
	return (await aufnahme_nachricht(id, { id: uuid(), ...n }, wer, jetzt)) as any;
}
/** Nimmt, was gerade gezeigt wird, ganz oder nur die genannten Zeilen. */
async function uebernehmen(id: string, nur?: string[], sicht?: any) {
	sicht ??= ((await aufnahme_holen(id)) as any).sicht;
	const zeilen = sicht.abweichungen.filter((x: any) => !nur || nur.includes(x.name));
	return tun(id, { art: 'uebernehmen', mit: zeilen.map((x: any) => x.id), stand: sicht.abweichungen_stand });
}
const lesen = async (id: string) => (await dokument_lesen(id))!;
/** Jemand sichert im Editor. */
async function editor(id: string, wie: (d: Rezeptdokument) => void, wer = ben) {
	const s = await lesen(id);
	wie(s.dokument);
	return dokument_sichern(id, s.dokument, s.version, wer, 'bearbeitet');
}
const texte = async (id: string) => (await lesen(id)).dokument.schritte.map((s) => s.text);

describe('Rückgängig', () => {
	it('lässt stehen, was dazwischen im Editor geschrieben wurde, über mehrere Handgriffe', async () => {
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Schneiden' });
		await tun(id, { art: 'schritt_fertig' });
		await tun(id, { art: 'verb', verb: 'Anbraten' });
		await editor(id, (d) => void ((d.schritte[0].text = 'Ganz fein schneiden.'), (d.titel = 'Ragù')));
		await tun(id, { art: 'zutat_dazu', name: 'Öl', menge: 2, einheit: 'EL' });
		await tun(id, { art: 'zurueck' });
		expect(await texte(id)).toEqual(['Ganz fein schneiden.', 'Alles anbraten.']);
		const { sicht } = await tun(id, { art: 'zurueck' });
		expect(await texte(id)).toEqual(['Ganz fein schneiden.']);
		expect((await lesen(id)).dokument.titel).toBe('Ragù');
		// Am ersten Schritt hat Ben geschrieben: Was davor geschah, nimmt hier niemand mehr zurück.
		expect(sicht.zurueck).toBeNull();
		await tun(id, { art: 'zurueck' });
		await tun(id, { art: 'zurueck' });
		expect(await texte(id)).toEqual(['Ganz fein schneiden.']);
	});

	it('meint den Handgriff, der auf dem Schirm stand, nicht den, der gerade dazukam', async () => {
		const id = await neu();
		const { sicht } = await tun(id, { art: 'zutat_dazu', name: 'Mehl', menge: 500, einheit: 'g' });
		await tun(id, { art: 'zutat_dazu', name: 'Salz', menge: 10, einheit: 'g' }, undefined, ben);
		const a = await tun(id, { art: 'zurueck', ziel: sicht.zurueck.id });
		expect(a.was).toBeNull();
		expect((await lesen(id)).dokument.schritte[0].zutaten).toHaveLength(2);
	});

	it('kommt mit einem Schritt zurecht, den der Editor inzwischen gelöscht hat', async () => {
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Köcheln' });
		await tun(id, { art: 'verb', verb: 'Schneiden' });
		await tun(id, { art: 'schritt_fertig' });
		await editor(id, (d) => void d.schritte.splice(1, 1));
		await tun(id, { art: 'zurueck' });
		expect(await texte(id)).toEqual(['Alles köcheln lassen.']);
		expect((await aufnahme_lesen(id))!.lage.jetzt).toBeNull();
	});
});

describe('Der Editor am selben Entwurf', () => {
	it('beides bleibt: Handgriffe und Geschriebenes, auch genau zugleich', async () => {
		for (let n = 0; n < 8; n++) {
			const id = await neu(undefined, n % 2 ? anna : ben);
			await tun(id, { art: 'verb', verb: 'Schneiden' });
			await tun(id, { art: 'verb', verb: 'Anbraten' });
			const schreiben = (async () => {
				for (let i = 0; i < n; i++) await db.execute('select 1');
				for (;;) if ((await editor(id, (d) => void (d.schritte[0].text = 'Fein schneiden.'))).art === 'gesichert') return;
			})();
			await Promise.all([schreiben, tun(id, { art: 'zutat_dazu', name: 'Öl', menge: 2, einheit: 'EL' })]);
			expect(await texte(id)).toEqual(['Fein schneiden.', 'Öl anbraten.']);
			await tun(id, { art: 'verwerfen' });
		}
	});

	it('eine im Editor berichtigte Menge oder Zeit rundet niemand weg', async () => {
		const id = await neu();
		const t = Date.now();
		await tun(id, { art: 'wiegen', g: 503, name: 'Mehl' }, t);
		await tun(id, { art: 'wiegen', g: 152, name: 'Zucker' }, t);
		await tun(id, { art: 'verb', verb: 'Kneten' }, t);
		await tun(id, { art: 'schritt_fertig' }, t + 8.2 * MIN);
		await editor(id, (d) => void ((d.schritte[0].zutaten[0].menge = 460), (d.schritte[0].dauer_s = 600)));
		await tun(id, { art: 'beenden' });
		await tun(id, { art: 'runden', runden: false });
		expect((await lesen(id)).dokument.schritte[0]).toMatchObject({ dauer_s: 600, zutaten: [{ menge: 460 }, { menge: 152 }] });
	});

	it('kommt auf der Waage an', async () => {
		const w = await waage_anlegen('Küche', null);
		const gesendet: string[] = [];
		const ab = waage_verbinden(w, (t) => void gesendet.push(t));
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Schneiden' });
		await stand();
		await editor(id, (d) => void (d.schritte[0].text = 'Hauchdünn schneiden.'));
		await expect.poll(() => gesendet.at(-1)).toContain('Hauchdünn');
		ab();
	});

	it('macht einen Entwurf, der gerade aufgenommen wird, nicht fertig und räumt ihn nicht weg', async () => {
		const id = await neu();
		await leeren_entwurf_loeschen(id);
		expect(await aufnahme_lesen(id)).not.toBeNull();
		await tun(id, { art: 'verb', verb: 'Schneiden' });
		const s = await lesen(id);
		await expect(dokument_sichern(id, { ...s.dokument, titel: 'Ragù' }, s.version, ben, 'bearbeitet', { fertig: true })).rejects.toThrow('gerade aufgenommen');
		expect((await lesen(id)).entwurf).toBe(true);
	});

	it('ein nicht übernommener Stand liegt auch nach „Fertig“ noch unter Fassungen', async () => {
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Schneiden' });
		await fassung_behalten(id, uuid(), { ...neues_dokument('Bens Stand'), schritte: [neuer_schritt({ text: 'Von Ben.' })] }, ben, 'Nicht übernommen');
		await tun(id, { art: 'fertig', titel: 'Ragù' });
		expect((await fassungen_lesen(id)).map((f) => f.name)).toEqual(['Nicht übernommen']);
	});
});

const teig = (): Rezeptdokument => ({
	...neues_dokument('Teig'),
	schritte: [
		neuer_schritt({ text: 'Mehl kneten.', dauer_s: 600, zutaten: [neue_zutat({ name: 'Mehl', menge: 500, einheit: 'g' })] }),
		neuer_schritt({ text: 'Teig ruhen lassen.' }),
		neuer_schritt({ text: 'Teig backen.', grad: 220 })
	]
});

describe('Nachkochen', () => {
	it('dreht nichts zurück, was inzwischen jemand am Rezept geändert hat', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		const id = await neu(original);
		await tun(id, { art: 'wiegen', g: 620, name: 'Mehl' });
		await editor(original, (d) => void ((d.schritte[1].text = 'Teig über Nacht ruhen lassen.'), (d.portionen = 4), (d.schritte[2].grad = 230)));
		const { sicht } = await tun(id, { art: 'beenden' });
		expect(sicht.abweichungen.map((x: any) => x.name)).toEqual(['Mehl']);
		await uebernehmen(id);
		expect((await lesen(original)).dokument.schritte).toMatchObject([
			{ zutaten: [{ menge: 620 }] },
			{ text: 'Teig über Nacht ruhen lassen.' },
			{ grad: 230 }
		]);
	});

	it('zeigt auch, was am Entwurf im Editor geändert wurde, und nimmt nur, was gewählt ist', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		const id = await neu(original);
		await tun(id, { art: 'wiegen', g: 500, name: 'Mehl' });
		await tun(id, { art: 'beenden' });
		await editor(id, (d) => {
			d.titel = 'Fladenteig';
			d.schritte[2].grad = 250;
			d.schritte[0].zutaten[0].menge = 550;
			d.schritte.splice(1, 0, ...d.schritte.splice(2, 1));
		});
		const a = (await aufnahme_holen(id)) as any;
		expect(a.sicht.abweichungen.map((x: any) => [x.name, x.alt, x.neu])).toEqual([
			['Name', 'Teig', 'Fladenteig'],
			['Reihenfolge der Schritte', 'alte', 'neue'],
			['Mehl', '500 g', '550 g'],
			['Hitze', '220 °C', '250 °C']
		]);
		await uebernehmen(id, ['Reihenfolge der Schritte', 'Mehl', 'Hitze']);
		const d = (await lesen(original)).dokument;
		expect([d.titel, d.schritte.map((s) => [s.text, s.grad])]).toEqual(['Teig', [['Mehl kneten.', null], ['Teig backen.', 250], ['Teig ruhen lassen.', null]]]);
		expect(d.schritte[0].zutaten[0].menge).toBe(550);
	});

	it('vergleicht mit dem, womit gekocht wurde, auch wenn am Rezept inzwischen eine andere Einheit steht', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		const id = await neu(original);
		await tun(id, { art: 'wiegen', g: 700, name: 'Mehl' });
		await editor(original, (d) => void Object.assign(d.schritte[0].zutaten[0], { menge: 3, einheit: 'EL' }));
		const { sicht } = await tun(id, { art: 'beenden' });
		expect(sicht.abweichungen.map((x: any) => [x.name, x.alt, x.neu])).toEqual([['Mehl', '3 EL', '700 g']]);
		await uebernehmen(id);
		expect((await lesen(original)).dokument.schritte[0].zutaten[0]).toMatchObject({ menge: 700, einheit: 'g' });
	});

	it('rechnet auch ein Rezept im Rezept auf die Portionen um, und zurück', async () => {
		const teil = await rezept_anlegen(teig(), { wer: anna });
		const original = await rezept_anlegen({ ...neues_dokument('Pizza'), schritte: [neuer_schritt({ unterrezept: { id: teil, faktor: 1 } }), neuer_schritt({ text: '200 g Käse streuen.' })] }, { wer: anna });
		const id = await aufnahme_beginnen({ id: uuid(), rezept: original, portionen: 8 }, anna);
		expect((await lesen(id)).dokument.schritte).toMatchObject([{ unterrezept: { faktor: 2 } }, { text: '400 g Käse streuen.' }]);
		expect((await tun(id, { art: 'beenden' })).sicht.abweichungen).toEqual([]);
		await editor(id, (d) => void (d.schritte[0].unterrezept = { id: teil, faktor: 3 }));
		await uebernehmen(id);
		expect((await lesen(original)).dokument.schritte[0].unterrezept).toEqual({ id: teil, faktor: 1.5 });
	});

	it('übernimmt nur, was jemand so gesehen hat', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		const id = await neu(original);
		await tun(id, { art: 'wiegen', g: 700, name: 'Mehl' });
		await expect(uebernehmen(id)).rejects.toThrow('Unverständlich');
		await expect(tun(id, { art: 'uebernehmen', mit: [], stand: '1' })).rejects.toMatchObject({ status: 409 });
		let { sicht } = await tun(id, { art: 'beenden' });
		await editor(original, (d) => void (d.schritte[1].text = 'Teig über Nacht ruhen lassen.'));
		await expect(uebernehmen(id, undefined, sicht)).rejects.toMatchObject({ status: 409, message: 'Inzwischen hat sich etwas geändert. Bitte noch einmal ansehen.' });
		({ sicht } = (await aufnahme_holen(id)) as any);
		await editor(id, (d) => void (d.schritte[2].grad = 250));
		await expect(uebernehmen(id, undefined, sicht)).rejects.toMatchObject({ status: 409 });
		expect((await lesen(original)).dokument.schritte.map((s) => [s.zutaten[0]?.menge, s.grad])).toEqual([[500, null], [undefined, null], [undefined, 220]]);
		await uebernehmen(id);
		expect((await lesen(original)).dokument.schritte.map((s) => [s.zutaten[0]?.menge, s.grad])).toEqual([[700, null], [undefined, null], [undefined, 250]]);
	});

	it('„Fertig“ ohne Abweichung sieht selbst noch einmal nach', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		const id = await neu(original);
		// So sah es am Telefon aus, bevor die Antwort auf „Beenden“ da war.
		await tun(id, { art: 'wiegen', g: 700, name: 'Mehl' });
		expect((await tun(id, { art: 'verwerfen', nur_gleich: true })).sicht.lage.phase).toBe('laeuft');
		await tun(id, { art: 'beenden' });
		expect((await tun(id, { art: 'verwerfen', nur_gleich: true })).sicht.abweichungen).toHaveLength(1);
		await editor(id, (d) => void (d.schritte[0].zutaten[0].gemessen = 500));
		expect(await tun(id, { art: 'verwerfen', nur_gleich: true })).toEqual({ ende: original });
		expect(await dokument_lesen(id)).toBeNull();
		// Und nur der Titel anders, ist auch anders.
		const zwei = await neu(original);
		await editor(zwei, (d) => void (d.titel = 'Fladenteig'));
		await tun(zwei, { art: 'beenden' });
		expect((await tun(zwei, { art: 'verwerfen', nur_gleich: true })).sicht.abweichungen).toMatchObject([{ name: 'Name', neu: 'Fladenteig' }]);
		await tun(zwei, { art: 'fertig' });
		expect((await lesen(zwei)).dokument.titel).toBe('Fladenteig');
	});

	it('jedes Übernehmen hält den Stand davor fest, auch zweimal in einer halben Stunde', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		for (const g of [700, 900]) {
			const id = await neu(original);
			await tun(id, { art: 'wiegen', g, name: 'Mehl' });
			await tun(id, { art: 'beenden' });
			await uebernehmen(id);
		}
		const mengen = await Promise.all((await fassungen_lesen(original)).map(async (f) => (await fassung_lesen(original, f.id))!.schritte[0].zutaten[0].menge));
		expect(mengen).toEqual([700, 500]);
	});

	it('eine eingetragene Zeit gilt, auch wenn die Uhr noch läuft', async () => {
		const original = await rezept_anlegen(teig(), { wer: anna });
		const id = await neu(original);
		const [erster] = (await lesen(id)).dokument.schritte;
		await tun(id, { art: 'zeit', schritt: erster.id, sekunden: 900 });
		const { sicht } = await tun(id, { art: 'beenden' });
		expect(sicht.abweichungen.map((x: any) => [x.name, x.alt, x.neu])).toEqual([['Zeit', '10 Min.', '15 Min.']]);
		await tun(id, { art: 'fertig' });
		expect((await lesen(id)).dokument.schritte[0].dauer_s).toBe(900);
	});
});

describe('Ende und eine andere Änderung zugleich', () => {
	it('Fertig: Was gesichert wurde, steht im Rezept', async () => {
		for (let n = 0; n < 10; n++) {
			const id = await neu();
			await tun(id, { art: 'verb', verb: 'Schneiden' });
			const fertig = aufnahme_fertig(id, { titel: 'Ragù' });
			for (let i = 0; i < n; i++) await db.execute('select 1');
			const e = await editor(id, (d) => void (d.schritte[0].text = 'Von Ben.')).catch(() => null);
			await fertig;
			const s = await lesen(id);
			expect(s.entwurf).toBe(false);
			if (e?.art === 'gesichert') expect(s.dokument.schritte[0].text).toBe('Von Ben.');
			expect(await db.select().from(aufnahme).where(eq(aufnahme.rezeptId, id))).toEqual([]);
		}
	});

	it('Übernehmen: ganz oder gar nicht, und nichts Gesichertes geht mit dem Entwurf unter', async () => {
		for (let n = 0; n < 14; n++) {
			const original = await rezept_anlegen(teig(), { wer: anna });
			const id = await neu(original);
			await tun(id, { art: 'wiegen', g: 620, name: 'Mehl' });
			const { sicht } = await tun(id, { art: 'beenden' });
			const lauf = uebernehmen(id, undefined, sicht).then(() => true, () => false);
			for (let i = 0; i < n; i++) await db.execute('select 1');
			const e = await editor(id, (d) => void (d.schritte[1].text = 'Von Ben.')).catch(() => null);
			// Bens Satz hatte niemand gesehen: Dann ist nichts übernommen, und er steht noch im Entwurf.
			if (await lauf) expect([await dokument_lesen(id), e?.art], `nach ${n}`).not.toEqual([null, 'gesichert']);
			else await uebernehmen(id);
			const d = (await lesen(original)).dokument;
			expect(d.schritte[0].zutaten[0].menge).toBe(620);
			if (e?.art === 'gesichert') expect(d.schritte[1].text, `nach ${n}`).toBe('Von Ben.');
		}
	});

	it('Abbrechen einer leeren Aufnahme löscht nicht, was gerade dazukam', async () => {
		const id = await neu();
		await tun(id, { art: 'wiegen', g: 500, name: 'Mehl' }, undefined, ben);
		// Annas Seite wusste davon noch nichts.
		const a = await tun(id, { art: 'verwerfen', nur_leer: true });
		expect(a.sicht.dokument.schritte).toHaveLength(1);
		expect(await dokument_lesen(id)).not.toBeNull();
	});
});

describe('Nachzügler', () => {
	it('zwei beenden zugleich, und was danach noch ankommt, gehört dazu', async () => {
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Kneten' });
		await tun(id, { art: 'beenden' });
		await tun(id, { art: 'beenden' });
		await tun(id, { art: 'wiegen', g: 503, name: 'Mehl', her_ms: 5000 });
		await tun(id, { art: 'schritt_fertig' });
		expect((await lesen(id)).dokument.schritte).toMatchObject([{ text: 'Mehl kneten.', zutaten: [{ gemessen: 503, menge: 500 }] }]);
	});

	it('nach „Fertig“ liegen sie als Fassung am Rezept, einmal, auch nach einem Neustart', async () => {
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Kneten' });
		await tun(id, { art: 'fertig', titel: 'Teig' });
		aufnahme_vergessen();
		// Einzeln sagt der Server nur, dass es vorbei ist. Danach kommt alles zusammen.
		const mehl = uuid();
		expect(await aufnahme_nachricht(id, { id: mehl, art: 'wiegen', g: 500, name: 'Mehl' }, ben)).toEqual({ ende: id });
		expect(await fassungen_lesen(id)).toEqual([]);
		const basis = (await lesen(id)).dokument;
		const mit = (...namen: string[]) => ({ ...basis, schritte: [{ ...basis.schritte[0], zutaten: namen.map((name) => neue_zutat({ name })) }] });
		const nachtrag = { art: 'nachtrag', basis, fassung: mehl };
		for (let i = 0; i < 2; i++) expect(await tun(id, { ...nachtrag, dokument: mit('Mehl'), ids: [mehl] }, undefined, ben)).toEqual({ ende: id, spaet: true });
		expect(await tun(id, { ...nachtrag, dokument: mit('Mehl', 'Salz'), ids: [mehl, uuid()] }, undefined, ben)).toEqual({ ende: id, spaet: true });
		expect((await lesen(id)).dokument.schritte[0].zutaten).toEqual([]);
		const fassungen = await fassungen_lesen(id);
		expect(fassungen.map((f) => f.name)).toEqual(['Nicht übernommen']);
		expect((await fassung_lesen(id, fassungen[0].id))!.schritte[0].zutaten.map((z) => z.name)).toEqual(['Mehl', 'Salz']);
	});

	it('eine Handlung, die vor „Fertig“ schon ankam, ist kein Nachzügler', async () => {
		const id = await neu();
		const mehl = { id: uuid(), art: 'wiegen', g: 500, name: 'Mehl', von: uuid() };
		await aufnahme_nachricht(id, mehl, anna);
		await tun(id, { art: 'fertig', titel: 'Teig' });
		expect(await aufnahme_nachricht(id, mehl, anna)).toEqual({ ende: id });
		expect(await fassungen_lesen(id)).toEqual([]);
	});
});

describe('Zusammengeführte Lebensmittel', () => {
	it('kommen weder durch Rückgängig noch durch einen Vorschlag zurück', async () => {
		const id = await neu();
		await tun(id, { art: 'wiegen', g: 200, name: 'Karotten' });
		const zutat = (await lesen(id)).dokument.schritte[0].zutaten[0];
		await tun(id, { art: 'zutat_weg', zutat: zutat.id });
		await vorschlaege((await aufnahme_lesen(id))!, null);
		const [moehren] = await db.insert(lebensmittel).values({ name: 'Möhren', standardEinheit: 'g' }).returning();
		await db.insert(lebensmittel).values({ name: 'Zucker', standardEinheit: 'g' });
		await rezept_anlegen({ ...neues_dokument('Kuchen'), zutaten: [neue_zutat({ name: 'Karotten', menge: 200, einheit: 'g' })] }, { wer: anna });
		expect(await vorschlaege((await aufnahme_lesen(id))!, 200, Date.now() + 5 * MIN)).toContain('Karotten');
		await lebensmittel_zusammenfuehren(zutat.lebensmittelId!, moehren.id, anna);
		await tun(id, { art: 'zurueck' });
		expect((await lesen(id)).dokument.schritte[0].zutaten[0]).toMatchObject({ lebensmittelId: moehren.id, name: 'Möhren' });
		expect(await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Karotten'))).toEqual([]);
		expect(await vorschlaege((await aufnahme_lesen(id))!, 200, Date.now() + 5 * MIN)).not.toContain('Karotten');
	});

	it('gelten beim Nachkochen nicht als anders', async () => {
		const original = await rezept_anlegen({ ...neues_dokument('Eintopf'), schritte: [neuer_schritt({ text: 'Kochen.', zutaten: [neue_zutat({ name: 'Karotten', menge: 200, einheit: 'g' })] })] }, { wer: anna });
		const id = await neu(original);
		const alt = (await lesen(original)).dokument.schritte[0].zutaten[0].lebensmittelId!;
		const [moehren] = await db.insert(lebensmittel).values({ name: 'Möhren', standardEinheit: 'g' }).returning();
		await lebensmittel_zusammenfuehren(alt, moehren.id, anna);
		const { sicht } = await tun(id, { art: 'beenden' });
		expect(sicht.abweichungen).toEqual([]);
	});
});

describe('Entwürfe', () => {
	it('einer Aufnahme lassen sich nicht kochen und nicht einsetzen, auch nicht über die Waage', async () => {
		const id = await neu();
		await tun(id, { art: 'verb', verb: 'Kochen' });
		const anfrage = { params: { id }, locals: { benutzer: { id: anna, anzeigename: 'Anna' } }, request: new Request('http://styr.test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"art":"stand"}' }) };
		await expect(kochen(anfrage as never)).rejects.toMatchObject({ status: 404 });
		const w = await waage_anlegen('Küche', null);
		expect((await meldung(w, { art: 'kochen', id: '0123456789abcdef', rezept: id })).status).toBe(404);
		await expect(rezept_anlegen({ ...neues_dokument('Ganz'), schritte: [neuer_schritt({ unterrezept: { id, faktor: 1 } })] }, { wer: anna })).rejects.toThrow('noch ein Entwurf');
	});

	it('nimmt einer, der schon da ist, die Aufnahme auf: Was darin steht, bleibt und gilt als getan', async () => {
		const id = await rezept_anlegen({ ...neues_dokument(), schritte: [neuer_schritt({ text: 'Ofen vorheizen.' })] }, { wer: anna, entwurf: true });
		expect(await neu(id)).toBe(id);
		expect(await neu(id, ben)).toBe(id);
		await tun(id, { art: 'verb', verb: 'Backen' });
		expect((await lesen(id)).dokument.schritte.map((s) => [s.text, s.nach])).toEqual([['Ofen vorheizen.', null], ['Alles backen.', null]]);
		// Eine neue Aufnahme ist eine andere, obwohl an dieser noch niemand etwas getan hat.
		const zweiter = await rezept_anlegen({ ...neues_dokument('Halb'), schritte: [neuer_schritt({ text: 'A.' })] }, { wer: anna, entwurf: true });
		await neu(zweiter);
		expect(await neu()).not.toBe(zweiter);
		expect(await db.select().from(rezept)).toHaveLength(3);
	});
});
