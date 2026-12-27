/**
 * Kassenbon, Station, Liste und Zusammenführen in jeder Reihenfolge
 * (lib/server/bon_zeilen.ts): Der Vorrat stimmt danach immer, und
 * Zurücknehmen stellt her, was vorher war. Am Ende dasselbe gewürfelt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { dabei, je_einheit, type Fremd } from '#lib/kassenbon';
import { buchung_zuruecknehmen, zeile_loeschen, zeilen_wiederherstellen } from '#lib/server/bestand';
import { umfeld, type Umfeld } from '#lib/server/bon_zeilen';
import { chargen_laden, merkmale_setzen } from '#lib/server/chargen';
import { db } from '#lib/server/db';
import { bonDeckung, bonName, bonZeile, einkaufsposten, kauf, lebensmittel, vorrat, vorratBuchung, vorratCharge } from '#lib/server/db/schema';
import { einraeumen as liste_einraeumen, einraeumen_zuruecknehmen } from '#lib/server/einraeumen';
import { bon_abgleichen, bon_einraeumen, bon_merken, bon_vergessen, bon_zuruecknehmen } from '#lib/server/kassenbon';
import { posten_eintragen_mit_id, posten_umschalten } from '#lib/server/liste';
import { anzahl_aendern, buchen, zuruecknehmen } from '#lib/server/vorrat';
import { lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { leeren } from './hilfe';
import { auf_der_liste, bestand, bon, code, EINKAUF, im_vorrat, kurz, lokal, scannen, vorhin, wuerfel, z } from './kassenbon_hilfe';

beforeEach(leeren);
afterEach(() => void vi.useRealTimers());
/** Stellt die Uhr. Was die Datenbank selbst stempelt (Posten, Kauf), trägt trotzdem die echte Zeit. */
const uhr = (wann: string) => void (vi.isFakeTimers() ? vi.setSystemTime(new Date(wann)) : vi.useFakeTimers({ now: new Date(wann), toFake: ['Date'] }));
/** Jemand hakt ab, was seit `vor_stunden` auf der Liste steht, jetzt. */
const abhaken = async (was: string, vor_stunden: number) => {
	const p = await posten(was, vor_stunden);
	await posten_umschalten(p.id, null, true);
	await db.update(kauf).set({ gekauftAm: new Date() }).where(eq(kauf.postenId, p.id));
};

const milch = (nr: number, text: string, liter: number) => z(nr, text, { name: 'Milch', anzahl: liter, packung: { menge: 1, einheit: 'l' } });
const zeile_von = async (id: string) => (await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, id)))[0];
const id_von = (r: { art: string; buchung?: { id: string } }) => (expect(r.art).toBe('gebucht'), r.buchung!.id);
/** Auf die Liste, wie es am Abend vorher jemand tat. */
const posten = async (was: string, vor_stunden = 12) => {
	const p = (await posten_eintragen_mit_id(was, undefined))!;
	await db.update(einkaufsposten).set({ hinzugefuegtAm: new Date(Date.now() - vor_stunden * 3_600_000) }).where(eq(einkaufsposten.id, p.id));
	return p;
};

const vor = (stunden: number) => new Date(Date.now() - stunden * 3_600_000);
/** Jemand tippt in Styr auf + oder −. */
const von_hand = async (name: string, menge: number) => {
	const [v] = await db.select({ id: vorrat.id }).from(vorrat).innerJoin(lebensmittel, eq(lebensmittel.id, vorrat.lebensmittelId)).where(eq(lebensmittel.name, name));
	return buchen({ vorratId: v.id, menge, quelle: 'hand', zeitpunkt: new Date() });
};
/** Jemand nimmt etwas aus dem Schrank. */
const verbrauchen = async (id: string, menge: number) => buchen({ vorratId: (await zeile_von(id)).id, menge: -menge, quelle: 'station' });
const MIT_DATUM = { charge: { haltbarBis: '2027-03-31T00:00:00.000Z', datumArt: 'mhd', nurMonat: false, los: null, serie: null } } as const;
const daten = async () => (await db.select().from(vorratCharge).orderBy(asc(vorratCharge.menge))).map((c) => [c.menge, c.haltbarBis?.toISOString().slice(0, 10) ?? null]);

/** Was immer gelten muss, egal was davor geschah. `journal: false`, wenn etwas unter null gegangen wäre: Das hält der Bestand auf, das Journal nicht. */
async function stimmig({ journal = true } = {}) {
	const buchungen = await db.select().from(vorratBuchung).where(isNull(vorratBuchung.zurueckgenommenAm));
	const deckungen = await db.select().from(bonDeckung);
	for (const f of await db.select().from(bonZeile)) {
		if (f.menge === 0) continue;
		const eigene = buchungen.filter((b) => b.schluessel === `bon:${f.beleg}:${f.nr}`);
		expect(eigene.length, 'eine Zeile hat höchstens eine eigene Buchung').toBeLessThanOrEqual(1);
		const gedeckt = deckungen.filter((d) => d.beleg === f.beleg && d.nr === f.nr).reduce((s, d) => s + d.zaehlt, 0);
		expect((eigene[0]?.menge ?? 0) + gedeckt, `${f.beleg} Zeile ${f.nr} ist genau einmal da`).toBeCloseTo(f.menge, 2);
	}
	for (const b of buchungen) {
		const vergeben = deckungen.filter((d) => d.buchungId === b.id).reduce((s, d) => s + d.menge, 0);
		expect(vergeben, 'nichts zählt zweimal').toBeLessThanOrEqual(Math.max(0, b.menge) + 0.002);
	}
	const alle = await db.select({ id: lebensmittel.id }).from(lebensmittel);
	const u = await umfeld(db, alle.map((l) => l.id), [new Date()]);
	const zugeteilt = (f: Fremd, z?: Umfeld['zeilen'][number]) => u.deckungen.filter((d) => d.buchung === f.id && (!z || d.zeile.kasseAm.getTime() === z.kasseAm.getTime())).reduce((s, d) => s + d.menge, 0);
	/** Was von einer Buchung noch frei ist und zu diesem Einkauf gehört. */
	const frei = (f: Fremd, z: Umfeld['zeilen'][number]) => Math.min(f.menge - zugeteilt(f), dabei(f, z) - zugeteilt(f, z));
	for (const z of u.zeilen) {
		const selbst = buchungen.find((b) => b.schluessel === `bon:${z.beleg}:${z.nr}`);
		if (!selbst) continue;
		for (const f of u.fremde.filter((f) => !['hand', 'waage'].includes(f.quelle) && dabei(f, z) > 0 && je_einheit(z, f))) expect(frei(f, z), `${z.beleg} Zeile ${z.nr} bucht selbst, was ${f.quelle} schon eingeräumt hat`).toBeLessThan(0.01);
	}
	if (journal) for (const v of await db.select().from(vorrat)) {
		const soll = buchungen.filter((b) => b.vorratId === v.id).reduce((s, b) => s + b.menge, 0);
		expect(v.menge, 'Bestand und Journal sagen dasselbe').toBeCloseTo(soll, 2);
	}
}

describe('Station und Bon', () => {
	it('zwei Bons teilen sich eine Einräumrunde, auch wenn die Station in einem Zug gebucht hat', async () => {
		for (const einzeln of [true, false]) {
			await leeren();
			const { Milch } = await bestand({ Milch: [0, 'l'] });
			const v = await zeile_von(Milch);
			if (einzeln) for (let i = 0; i < 3; i++) await buchen({ vorratId: v.id, menge: 1, quelle: 'station' });
			else await buchen({ vorratId: v.id, menge: 3, quelle: 'station' });
			await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
			await bon_einraeumen(bon([milch(1, 'MILCH', 1)], { beleg: 'kvit:2' }));
			expect(await im_vorrat()).toEqual({ Milch: '3 l' });
			await stimmig();
		}
	});

	it('erst der Bon, dann die Station: Der Scan gilt, der Bestand bleibt', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_einraeumen(b);
		id_von(await scannen(gtin));
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Milch 1 l (schon 1)']);
		await scannen(gtin);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 eingeraeumt Milch 2 l (schon 2)']);
		// Der dritte steht nicht auf dem Bon, er kommt dazu.
		await scannen(gtin);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
		// Der Bon geht, was gescannt wurde, bleibt.
		await bon_zuruecknehmen('kvit:1');
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
	});

	it('nimmt jemand den Scan zurück oder stellt die Anzahl um, zieht der Bon nach', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		const b = bon([milch(1, 'MILCH', 3)]);
		await bon_einraeumen(b);
		const scan = id_von(await scannen(gtin));
		expect((await anzahl_aendern(scan, 3))?.nachher).toBe(3);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 eingeraeumt Milch 3 l (schon 3)']);
		expect((await anzahl_aendern(scan, 5))?.nachher).toBe(5);
		expect((await anzahl_aendern(scan, 2))?.nachher).toBe(3);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Milch 1 l (schon 2)']);
		await zuruecknehmen(scan);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Milch 3 l']);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
	});

	it('war die Station zuerst da und wird ein Scan zurückgenommen, bucht der Bon den Rest nach', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		const scan = id_von(await scannen(gtin));
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await stimmig();
	});

	it('im Ruhezustand entnimmt die Station nicht, was der Bon eben eingeräumt hat', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		expect((await scannen(gtin, { richtung: 'auto' })).art).toBe('schon_eingeraeumt');
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('zwei Packungen an der Station sind zwei Stück auf dem Bon, auch wenn der Vorrat Liter führt', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'Packung');
		const b = bon([milch(1, 'MILCH', 3)]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '3 l' });
		await scannen(gtin, { faktor: 2 });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit Milch 1 l (schon 2)']);
	});

	it('lässt es sich nicht vergleichen, soll es jemand ansehen: Von selbst geschieht nichts', async () => {
		const { Butter } = await bestand({ Butter: [0, 'Packung'] });
		const b = bon([z(1, 'BUTTER', { name: 'Butter' })]);
		await bon_merken(b, 1, { lebensmittel: 'Butter', menge: '1 Packung' });
		const [in_g] = await db.insert(vorrat).values({ lebensmittelId: Butter, menge: 0, einheit: 'g', geaendertAm: new Date(0) }).returning();
		await buchen({ vorratId: in_g.id, menge: 250, quelle: 'liste' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit? Butter 1 Packung']);
		expect((await bon_einraeumen(b, { nur_sichere: true })).gebucht).toBe(0);
	});

	it('gescannt lässt es sich immer vergleichen, davor und danach: Ein Scan ist ein Stück auf dem Bon', async () => {
		for (const zuerst of ['bon', 'station']) {
			await leeren();
			const { Butter } = await bestand({ Butter: [0, 'Packung'] });
			const gtin = await code(Butter, 250, 'g');
			const b = bon([z(1, 'BUTTER', { name: 'Butter', anzahl: 3 })]);
			if (zuerst === 'bon') await bon_einraeumen(b);
			await scannen(gtin, { faktor: 2 });
			await bon_einraeumen(b);
			expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Butter 1 Packung (schon 2)']);
			expect((await db.select().from(vorrat).orderBy(vorrat.einheit)).map((v) => `${v.menge} ${v.einheit}`)).toEqual(['1 Packung', '500 g']);
			await stimmig();
		}
	});

	it('Plus und gleich wieder Minus war ein Versehen und zählt nicht als eingeräumt', async () => {
		const { Milch } = await bestand({ Milch: [5, 'l'] });
		const v = await zeile_von(Milch);
		await buchen({ vorratId: v.id, menge: 2, quelle: 'hand' });
		await buchen({ vorratId: v.id, menge: -2, quelle: 'hand' });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		expect(await im_vorrat()).toEqual({ Milch: '7 l' });
	});

	it('ein Scan drei Tage später gehört zum nächsten Einkauf', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(new Date(Date.now() - 72 * 3_600_000))));
		await scannen(await code(Milch, 1, 'l'));
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
	});

	it('die Vorratszeile bleibt dieselbe, während die Buchung des Bons mitzieht: An ihr hängen Mindestmenge und Notiz', async () => {
		const b = bon([z(1, 'JOGHURT', { name: 'Joghurt', anzahl: 2 })]);
		await bon_merken(b, 1, { lebensmittel: 'Joghurt', menge: '2 Becher' });
		await bon_einraeumen(b);
		const [davor] = await db.select().from(vorrat);
		await db.update(vorrat).set({ mindestmenge: 2 });
		const scan = id_von(await scannen(await code(davor.lebensmittelId, 1, 'Becher')));
		await zuruecknehmen(scan);
		expect(await db.select().from(vorrat)).toMatchObject([{ id: davor.id, menge: 2, mindestmenge: 2 }]);
	});

	it('wer nach dem Bon auf + tippt, will mehr', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await buchen({ vorratId: (await zeile_von(Milch)).id, menge: 1, quelle: 'hand' });
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		// Auch wenn danach noch jemand scannt, was auf dem Bon steht.
		await scannen(await code(Milch, 1, 'l'));
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
	});

	it('die Kassenuhr geht vor, und ausgepackt ist schon: Es ist trotzdem dieser Einkauf', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await scannen(await code(Milch, 2, 'l'));
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(vor(-1))));
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});
});

describe('Zwischendurch verbraucht', () => {
	it('Bon, fünf von sechs Dosen gegessen, dann eine gescannt: Eine ist noch da', async () => {
		const { Mais } = await bestand({ Mais: [0, 'Dose'] });
		await bon_einraeumen(bon([z(1, 'MAIS', { name: 'Mais', anzahl: 6 })]));
		await verbrauchen(Mais, 5);
		const gtin = await code(Mais, 1, 'Dose');
		await scannen(gtin);
		expect(await im_vorrat()).toEqual({ Mais: '1 Dose' });
		await scannen(gtin, { faktor: 6 });
		// Sechs auf dem Bon, sieben gescannt: Eine kommt dazu.
		expect(await im_vorrat()).toEqual({ Mais: '2 Dose' });
		await stimmig();
	});

	it('das Datum vom Scan bleibt an der Packung, ein von Hand gesetztes am Rest', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await verbrauchen(Milch, 1);
		await scannen(gtin, MIT_DATUM);
		expect([await im_vorrat(), await daten()]).toEqual([{ Milch: '1 l' }, [[1, '2027-03-31']]]);

		await bon_einraeumen(bon([milch(1, 'MILCH', 4)], { beleg: 'kvit:2', ...lokal(vor(40)) }));
		const zeile = await zeile_von(Milch);
		const [ohne] = (await chargen_laden(db, zeile.id)).filter((c) => !c.haltbarBis);
		await merkmale_setzen(db, zeile.id, ohne.id, { haltbarBis: new Date('2027-05-01'), datumArt: 'mhd', nurMonat: false });
		await scannen(gtin, { ...MIT_DATUM, zeit: vor(39) });
		expect(await daten()).toEqual([[2, '2027-03-31'], [3, '2027-05-01']]);
		await stimmig();
	});

	it('„Rückgängig“ ohne Angabe trifft den Scan, nicht den Bon', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await scannen(await code(Milch, 1, 'l'));
		await buchung_zuruecknehmen(null);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		expect((await db.select().from(vorratBuchung).where(isNull(vorratBuchung.zurueckgenommenAm))).map((b) => [b.quelle, b.menge])).toEqual([['bon', 2]]);
	});

	it('auch dann, wenn der Bon erst nach dem Scan etwas selbst buchen musste', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)], lokal(vor(2))));
		await db.update(bonZeile).set({ am: vor(1) });
		await db.delete(vorratBuchung);
		await db.update(vorrat).set({ menge: 0 });
		const scan = id_von(await scannen(gtin, { faktor: 3 }));
		await anzahl_aendern(scan, 1);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await buchung_zuruecknehmen(null);
		expect((await db.select().from(vorratBuchung).where(isNull(vorratBuchung.zurueckgenommenAm))).map((b) => [b.quelle, b.menge])).toEqual([['bon', 3]]);
	});

	it('war in der einen Einheit nichts mehr da, nimmt der Bon später auch nicht mehr zurück, als er noch bucht', async () => {
		const { Butter } = await bestand({ Butter: [0, 'Packung'] });
		await bon_einraeumen(bon([z(1, 'BUTTER', { name: 'Butter', anzahl: 3 })]));
		const zeile = (await zeile_von(Butter)).id;
		await buchen({ vorratId: zeile, menge: -3, quelle: 'station' });
		// Gescannt landet sie in einer Zeile in g. Vom Bon bleibt eine Packung, und aus der leeren Zeile ist nichts zu holen.
		await scannen(await code(Butter, 250, 'g'), { faktor: 2 });
		await buchen({ vorratId: zeile, menge: 5, quelle: 'hand' });
		await bon_zuruecknehmen('kvit:1');
		expect((await db.select().from(vorrat).where(eq(vorrat.id, zeile)))[0].menge).toBe(4);
	});

	it('getrunken bleibt getrunken, wenn ein Scan zurückgenommen oder kleiner wird', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		const scan = id_von(await scannen(gtin, { faktor: 2, ...MIT_DATUM }));
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await verbrauchen(Milch, 1);
		expect((await anzahl_aendern(scan, 1))?.nachher).toBe(1);
		await stimmig();
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({ Milch: '1 l' });
		await stimmig();
	});

	it('gegessen bleibt gegessen, wenn jemand die Menge berichtigt', async () => {
		const { Eier } = await bestand({ Eier: [0, 'Stück'] });
		const b = bon([z(1, 'EIER', { name: 'Eier', packung: { menge: 6, einheit: 'Stück' } })]);
		await bon_einraeumen(b);
		await verbrauchen(Eier, 2);
		expect(kurz(await bon_merken(b, 1, { lebensmittel: 'Eier', menge: '10 Stück' }))).toEqual(['1 gebucht Eier 10 Stück']);
		expect(await im_vorrat()).toEqual({ Eier: '8 Stück' });
		await bon_merken(b, 1, { lebensmittel: 'Eier', menge: '6 Stück' });
		expect(await im_vorrat()).toEqual({ Eier: '4 Stück' });
		await stimmig();
	});
});

describe('Was frei wird, deckt andere', () => {
	it('zwei Scans, der erste geht zurück oder wird kleiner: Der zweite springt ein', async () => {
		for (const wie of ['zurueck', 'kleiner']) {
			await leeren();
			const { Milch } = await bestand({ Milch: [0, 'l'] });
			const gtin = await code(Milch, 1, 'l');
			await bon_einraeumen(bon([milch(1, 'MILCH', 3)]));
			const erster = id_von(await scannen(gtin, { faktor: 3 }));
			await scannen(gtin, { faktor: 2 });
			if (wie === 'zurueck') await zuruecknehmen(erster);
			else await anzahl_aendern(erster, 1);
			expect(await im_vorrat()).toEqual({ Milch: '3 l' });
			await stimmig();
		}
	});

	it('derselbe Bon unter zwei Kennungen, und die gedeckte wird zurückgenommen', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await scannen(await code(Milch, 2, 'l'));
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { beleg: 'kvit:2' }));
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
		await bon_zuruecknehmen('kvit:1');
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await stimmig();
	});

	it('war die erste Zeile doch Sahne, gehört der Scan zur zweiten', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'], Sahne: [0, 'l'] });
		const b = bon([milch(1, 'MILCH 1,5%', 1), milch(2, 'MILCH 3,5%', 1)]);
		await bon_einraeumen(b);
		await scannen(await code(Milch, 1, 'l'));
		await bon_merken(b, 1, { lebensmittel: 'Sahne', menge: '1 l' });
		expect(await im_vorrat()).toEqual({ Milch: '1 l', Sahne: '1 l' });
		await stimmig();
	});

	it('drei Packungen sind ein Kilo, und nach drei Scans bleibt kein Krümel', async () => {
		const { Reis } = await bestand({ Reis: [0, 'g'] });
		const gtin = await code(Reis, 1, 'Packung');
		const b = bon([z(1, 'REIS', { name: 'Reis', anzahl: 3 })]);
		await bon_merken(b, 1, { lebensmittel: 'Reis', menge: '1000 g' });
		await bon_einraeumen(b);
		for (let i = 0; i < 3; i++) await scannen(gtin);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 eingeraeumt Reis 1000 g (schon 1000)']);
		expect((await zeile_von(Reis)).menge).toBe(0);
	});
});

describe('Ein anderer Einkauf', () => {
	it('heute aufgeschrieben und gekauft, danach kommt der Bon von gestern: Beides ist da', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('1 l Milch', 1)).id, null, true);
		const gestern = bon([milch(1, 'MILCH', 2)], lokal(vor(20)));
		await bon_merken(gestern, 1, { lebensmittel: 'Milch', menge: '2 l' });
		await bon_einraeumen(gestern, { nur_sichere: true });
		expect(await auf_der_liste()).toEqual(['✓Milch']);
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
	});

	it('gestern der Bon, heute noch einmal gekauft: über die Liste, an der Station mit und ohne Liste', async () => {
		for (const wie of ['liste', 'station', 'nur_station']) {
			await leeren();
			uhr('2026-11-02T18:00:00');
			const { Milch } = await bestand({ Milch: [0, 'l'] });
			const b = bon([milch(1, 'MILCH', 2)], { tag: '2026-11-02', uhrzeit: '17:30' });
			await bon_einraeumen(b);
			uhr('2026-11-03T17:15:00');
			if (wie !== 'nur_station') await abhaken('1 l Milch', 9);
			if (wie === 'liste') await liste_einraeumen(undefined);
			else await scannen(await code(Milch, 1, 'l'));
			expect([wie, await im_vorrat()]).toEqual([wie, { Milch: '3 l' }]);
			// Auch andersherum: Der Bon kommt erst danach.
			await bon_zuruecknehmen('kvit:1');
			await bon_einraeumen(b);
			expect([wie, await im_vorrat()]).toEqual([wie, { Milch: '3 l' }]);
			await stimmig();
		}
	});

	it('in einem Zug eingeräumt, was von gestern und von heute im Wagen lag: Für den Bon zählt nur das von gestern', async () => {
		await bestand({ Milch: [0, 'l'] });
		const alt = await posten('2 l Milch', 30);
		await posten_umschalten(alt.id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(20) });
		await posten_umschalten((await posten('1 l Milch', 1)).id, null, true);
		await liste_einraeumen(undefined);
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)], lokal(vor(20))));
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
	});

	it('und das für alle Zeilen des Bons zusammen, auch wenn danach noch jemand rechnet', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('2 l Milch', 30)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(20) });
		await posten_umschalten((await posten('1 l Milch', 1)).id, null, true);
		await liste_einraeumen(undefined);
		await bon_einraeumen(bon([milch(1, 'MILCH 1,5%', 2), milch(2, 'MILCH 3,5%', 1)], lokal(vor(20))));
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
		const scan = id_von(await scannen(await code(Milch, 1, 'l')));
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
		await stimmig();
	});

	it('liegt noch ein alter Posten im Wagen, zählt für den Bon von heute trotzdem, was heute dazukam', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('1 l Milch', 200)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(168) });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]), { liste: false });
		await posten_umschalten((await posten('2 l Milch', 12)).id, null, true);
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
	});

	it('ein Bon vom Samstag ohne Uhrzeit schluckt nicht, was am Montag früh gekauft wird', async () => {
		uhr('2026-12-21T09:00:00');
		await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-12-19', uhrzeit: null }), { liste: false });
		await abhaken('1 l Milch', 49);
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
	});

	it('stand es schon lange auf der Liste und ist erst heute gekauft, nimmt es ein Bon von vor vier Tagen nicht mit', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('1 l Milch', 150)).id, null, true);
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(vor(96))));
		expect(await auf_der_liste()).toEqual(['✓Milch']);
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
	});

	it('zweimal über die Liste eingeräumt, gestern und heute: Jede Runde zählt nur für ihren Einkauf', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('2 l Milch', 30)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(20) });
		await liste_einraeumen(undefined);
		await posten_umschalten((await posten('1 l Milch', 1)).id, null, true);
		await liste_einraeumen(undefined);
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)], lokal(vor(20))));
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
		await stimmig();
	});

	it('weiß niemand mehr, zu welchem Kauf eine Buchung gehörte, zieht ein alter Bon trotzdem nach', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('2 l Milch', 260)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(240) });
		const r = await liste_einraeumen(undefined);
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(vor(240))));
		await db.delete(kauf);
		await zuruecknehmen(r.buchungen[0].buchungId);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('und was damals sonst noch gescannt wurde, zählt dabei weiter', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await scannen(await code(Milch, 1, 'l'), { zeit: vor(120) });
		await posten_umschalten((await posten('2 l Milch', 140)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(121) });
		const r = await liste_einraeumen(undefined);
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)], lokal(vor(121))));
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await db.delete(kauf);
		await zuruecknehmen(r.buchungen[0].buchungId);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
	});

	it.each([3, 9])('erst %i Tage später über die Liste eingeräumt, zurückgenommen und noch einmal: Es zählt jedes Mal', async (tage) => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('2 l Milch', tage * 24 + 8)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(tage * 24) });
		const r = await liste_einraeumen(undefined);
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(vor(tage * 24))));
		await einraeumen_zuruecknehmen(r.buchungen.map((x) => x.buchungId), r.geloescht as never);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await stimmig();
	});

	it('ohne Uhrzeit auf dem Bon von heute entnimmt die Station trotzdem nicht, was gerade ausgepackt wird', async () => {
		uhr('2026-12-28T20:15:00');
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-12-28', uhrzeit: null }));
		const gtin = await code(Milch, 1, 'l');
		expect((await scannen(gtin, { richtung: 'auto' })).art).toBe('schon_eingeraeumt');
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		// Vom Bon von gestern dagegen trinkt vielleicht gerade jemand.
		await bon_zuruecknehmen('kvit:1');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-12-27', uhrzeit: null }));
		expect(await scannen(gtin, { richtung: 'auto' })).toMatchObject({ art: 'gebucht', buchung: { richtung: 'aus' } });
	});
});

describe('Was gescannt ist, gehört zum richtigen Einkauf', () => {
	it('vorgestern abgehakt und nie eingeräumt: Der Scan von heute hängt daran, zählt aber für den Bon von heute', async () => {
		for (const zuerst of ['bon', 'station']) {
			for (const einzeln of [false, true]) {
				await leeren();
				const { Milch } = await bestand({ Milch: [0, 'l'] });
				await posten_umschalten((await posten('Milch', 60)).id, null, true);
				await db.update(kauf).set({ gekauftAm: vor(48) });
				const gtin = await code(Milch, 1, 'l');
				const b = bon([milch(1, 'MILCH', 2)]);
				if (zuerst === 'bon') await bon_einraeumen(b);
				if (einzeln) for (let i = 0; i < 2; i++) await scannen(gtin);
				else await scannen(gtin, { faktor: 2 });
				await bon_einraeumen(b);
				expect([zuerst, einzeln, await im_vorrat()]).toEqual([zuerst, einzeln, { Milch: '2 l' }]);
				await stimmig();
			}
		}
	});

	it('über Nacht im Auto, am Vormittag gescannt: Es ist einmal da, egal was auf der Liste stand, was abends schon gescannt war und wann der Bon kam', async () => {
		for (const liste of ['nichts', 'offen', 'abgehakt']) {
			for (const bon_kam of ['abends', 'danach']) {
				for (const abends of [0, 2]) {
					// Liegt noch etwas von vorgestern im Wagen, hängt die Station den ersten Scan daran.
					for (const alter_posten of [false, true]) {
						const fall = [liste, bon_kam, abends, alter_posten];
						const einmal = async (menge = 6) => expect([...fall, await im_vorrat()]).toEqual([...fall, { Wasser: `${menge} l` }]);
						await leeren();
						uhr('2026-11-01T10:00:00');
						const { Wasser } = await bestand({ Wasser: [0, 'l'] });
						if (alter_posten) await abhaken('Wasser', 5);
						uhr('2026-11-02T18:10:00');
						if (liste === 'offen') await posten('6 l Wasser', 9);
						if (liste === 'abgehakt') await abhaken('6 l Wasser', 9);
						const b = bon([z(1, 'WASSER', { name: 'Wasser', anzahl: 6, packung: { menge: 1, einheit: 'l' } })], { tag: '2026-11-02', uhrzeit: '18:15' });
						const gtin = await code(Wasser, 1, 'l');
						uhr('2026-11-02T18:50:00');
						if (bon_kam === 'abends') await bon_einraeumen(b);
						uhr('2026-11-02T19:00:00');
						for (let i = 0; i < abends; i++) await scannen(gtin);
						uhr('2026-11-03T11:30:00');
						let scan = '';
						for (let i = abends; i < 6; i++) scan = id_von(await scannen(gtin));
						if (bon_kam === 'danach') await bon_einraeumen(b);
						await einmal();
						await stimmig();
						// Zurückgenommen und noch einmal gescannt gilt dasselbe, und der Bon noch einmal auch.
						await zuruecknehmen(scan);
						await einmal();
						await scannen(gtin);
						await bon_zuruecknehmen('kvit:1');
						await bon_einraeumen(b);
						await einmal();
						// Nach dem Mittag ist es ein neuer Einkauf.
						uhr('2026-11-03T12:30:00');
						await scannen(gtin);
						await einmal(7);
					}
				}
			}
		}
	});

	it.each([
		['wer jeden Morgen einkauft, scannt am nächsten etwas Neues', '08:30', '09:00', 3],
		['ohne Uhrzeit auf dem Bon zählt der Vormittag danach noch dazu', null, '11:30', 2],
		['der Nachmittag nicht mehr', null, '12:30', 3]
	])('%s', async (_, uhrzeit, gescannt, da) => {
		uhr('2026-11-02T18:00:00');
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-11-02', uhrzeit }));
		uhr(`2026-11-03T${gescannt}:00`);
		await scannen(await code(Milch, 1, 'l'));
		expect(await im_vorrat()).toEqual({ Milch: `${da} l` });
	});

	it('erst am Nachmittag danach einzeln gescannt: Der abgehakte Posten gilt für die ganze Runde, bis seine Menge beisammen ist', async () => {
		for (const [was, neu] of [['6 l Wasser', 1], ['Wasser', 0]] as const) {
			await leeren();
			uhr('2026-11-02T18:10:00');
			const { Wasser } = await bestand({ Wasser: [0, 'l'] });
			await abhaken(was, 9);
			const gtin = await code(Wasser, 1, 'l');
			for (let i = 0; i < 7; i++) {
				uhr(`2026-11-03T15:0${i}:00`);
				await scannen(gtin);
			}
			await bon_einraeumen(bon([z(1, 'WASSER', { name: 'Wasser', anzahl: 7, packung: { menge: 1, einheit: 'l' } })], { tag: '2026-11-02', uhrzeit: '18:15' }));
			expect([was, await im_vorrat()]).toEqual([was, { Wasser: `${7 + neu} l` }]);
			await stimmig();
		}
	});

	it('abgehakt, am Abend der Bon, am Nachmittag darauf gescannt: einmal da, auch andersherum, und am Tag danach ist es ein neuer Einkauf', async () => {
		for (const zuerst of ['bon', 'station']) {
			for (const einzeln of [false, true]) {
				await leeren();
				uhr('2026-11-02T18:10:00');
				const { Wasser } = await bestand({ Wasser: [0, 'l'] });
				await abhaken('6 l Wasser', 9);
				const b = bon([z(1, 'WASSER', { name: 'Wasser', anzahl: 6, packung: { menge: 1, einheit: 'l' } })], { tag: '2026-11-02', uhrzeit: '18:15' });
				const gtin = await code(Wasser, 1, 'l');
				if (zuerst === 'bon') await bon_einraeumen(b);
				uhr('2026-11-03T14:00:00');
				for (let i = 0; i < (einzeln ? 6 : 1); i++) await scannen(gtin, { faktor: einzeln ? 1 : 6 });
				await bon_einraeumen(b);
				expect([zuerst, einzeln, await im_vorrat()]).toEqual([zuerst, einzeln, { Wasser: '6 l' }]);
				await stimmig();
				uhr('2026-11-03T19:00:00');
				await scannen(gtin);
				expect([zuerst, einzeln, await im_vorrat()]).toEqual([zuerst, einzeln, { Wasser: '7 l' }]);
			}
		}
	});

	it('am Vormittag der Rest von gestern, mittags neu gekauft und von Hand eingetragen: Beide Bons kommen später und finden ihres', async () => {
		uhr('2026-11-02T19:00:00');
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		uhr('2026-11-03T10:50:00');
		await scannen(await code(Milch, 1, 'l'), { faktor: 2 });
		uhr('2026-11-03T15:00:00');
		await von_hand('Milch', 1);
		await bon_einraeumen(bon([milch(1, 'MILCH', 1)], { beleg: 'kvit:2', tag: '2026-11-03', uhrzeit: '12:04' }));
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-11-02', uhrzeit: '18:40' }));
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
	});

	it('eine Runde dauert keine Stunde: Was danach gescannt wird, gehört nicht mehr zum Posten von eben', async () => {
		uhr('2026-11-02T10:30:00');
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-11-02', uhrzeit: '10:00' }));
		uhr('2026-11-02T16:00:00');
		await abhaken('Milch', 3);
		await scannen(gtin);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		// Eine Stunde später fällt jemandem ein, dass die zwei vom Vormittag noch im Flur stehen.
		uhr('2026-11-02T17:00:00');
		await scannen(gtin, { faktor: 2 });
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
	});

	it('morgens gescannt, was von gestern abgehakt war, und danach dasselbe noch einmal gekauft: Der neue Bon nimmt den Scan nicht mit', async () => {
		uhr('2026-11-02T18:00:00');
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await abhaken('4 l Milch', 9);
		uhr('2026-11-03T07:10:00');
		const gtin = await code(Milch, 1, 'l');
		for (let i = 0; i < 4; i++) await scannen(gtin);
		uhr('2026-11-03T09:00:00');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-11-03', uhrzeit: '08:24' }));
		expect(await im_vorrat()).toEqual({ Milch: '6 l' });
		await stimmig();
	});

	it('vormittags mit dem Bon, nachmittags neu notiert, gekauft und einzeln gescannt, ohne Bon: Beides ist da', async () => {
		for (const was of ['3 l Milch', 'Milch']) {
			await leeren();
			uhr('2026-11-02T10:30:00');
			const { Milch } = await bestand({ Milch: [0, 'l'] });
			await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-11-02', uhrzeit: '10:00' }));
			uhr('2026-11-02T16:00:00');
			await abhaken(was, 3);
			const gtin = await code(Milch, 1, 'l');
			for (let i = 0; i < 3; i++) await scannen(gtin);
			expect([was, await im_vorrat()]).toEqual([was, { Milch: '5 l' }]);
			await stimmig();
		}
	});

	it('am Morgen neu gekauft und auf der Liste abgehakt, ist es ein anderer Einkauf, auch einzeln gescannt', async () => {
		uhr('2026-11-02T18:00:00');
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await abhaken('2 l Milch', 9);
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { tag: '2026-11-02', uhrzeit: '18:00' }));
		uhr('2026-11-03T10:00:00');
		await abhaken('3 l Milch', 2);
		const gtin = await code(Milch, 1, 'l');
		for (let i = 0; i < 3; i++) await scannen(gtin);
		expect(await im_vorrat()).toEqual({ Milch: '5 l' });
		// Der zweite Bon kommt später und ändert daran nichts mehr.
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)], { beleg: 'kvit:2', tag: '2026-11-03', uhrzeit: '09:40' }));
		expect(await im_vorrat()).toEqual({ Milch: '5 l' });
		await stimmig();
	});

	it('vorgestern mit Liste und Bon gekauft, heute ohne Liste gescannt: Das ist ein neuer Einkauf', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await scannen(gtin, { zeit: vor(50) });
		await posten_umschalten((await posten('2 l Milch', 40)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(30) });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(vor(30))));
		await scannen(gtin);
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
	});

	it('vormittags gekauft, nachmittags eins nachgeholt, abends alles in einem Zug gescannt', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], lokal(vor(8))));
		await posten_umschalten((await posten('1 l Milch', 3)).id, null, true);
		const gtin = await code(Milch, 1, 'l');
		for (let i = 0; i < 3; i++) await scannen(gtin);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await stimmig();
	});

	it('zwei Posten, zweimal gescannt, der Bon geht: Beide sind eingeräumt', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		for (const was of ['1 l Milch', '1 l Milch']) {
			const p = await posten(was);
			await posten_umschalten(p.id, null, true);
		}
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		const gtin = await code(Milch, 1, 'l');
		const scans = [id_von(await scannen(gtin)), id_von(await scannen(gtin))];
		await bon_zuruecknehmen('kvit:1');
		expect((await liste_einraeumen(undefined)).eingeraeumt).toBe(0);
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([[], { Milch: '2 l' }]);
		for (const s of scans) await zuruecknehmen(s);
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([['✓Milch', '✓Milch'], { Milch: '0 l' }]);
	});

	it('geht der Bon wieder, bleibt eingeräumt, was die Station danach gescannt hat, und nichts liegt wieder im Wagen', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('2 l Milch')).id, null, true);
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		const scan = id_von(await scannen(await code(Milch, 2, 'l')));
		await bon_zuruecknehmen('kvit:1');
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([[], { Milch: '2 l' }]);
		expect((await liste_einraeumen(undefined)).eingeraeumt).toBe(0);
		// Nimmt jemand auch den Scan zurück, ist alles wie davor.
		await zuruecknehmen(scan);
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([['✓Milch'], { Milch: '0 l' }]);
		expect(await db.select().from(kauf)).toMatchObject([{ eingeraeumtAm: null, eingeraeumtDurch: null, beleg: null }]);
	});

	it.each(['station', 'liste'])('hat der Bon in die Küche gebucht, landet auch dort, was danach kommt, nicht im Keller: %s', async (weg) => {
		const { Reis } = await bestand({ Reis: [0, 'Packung'] });
		const kueche = (await zeile_von(Reis)).id;
		const [keller] = await db.insert(vorrat).values({ lebensmittelId: Reis, menge: 4, einheit: 'Packung', ort: 'keller', geaendertAm: new Date(0) }).returning();
		const p = await posten('2 Packungen Reis');
		await bon_einraeumen(bon([z(1, 'REIS', { name: 'Reis', anzahl: 2 })]), { liste: false });
		await buchen({ vorratId: kueche, menge: -2, quelle: 'kochen' });
		await buchen({ vorratId: keller.id, menge: -1, quelle: 'station' });
		if (weg === 'station') await scannen(await code(Reis, 1, 'Packung'), { faktor: 2 });
		else {
			await posten_umschalten(p.id, null, true);
			await liste_einraeumen(undefined);
		}
		expect((await db.select().from(vorrat)).reduce((s, v) => s + v.menge, 0)).toBe(3);
		await stimmig({ journal: false });
	});
});

describe('Von Hand', () => {
	it('springt der Bon für einen zurückgenommenen Scan ein, dann dort, wo die Ware lag', async () => {
		const { Reis } = await bestand({ Reis: [0, 'Packung'] });
		const keller = (await zeile_von(Reis)).id;
		const scan = id_von(await scannen(await code(Reis, 3, 'Packung')));
		await bon_einraeumen(bon([z(1, 'REIS', { name: 'Reis', anzahl: 3 })]));
		await buchen({ vorratId: keller, menge: -3, quelle: 'kochen' });
		await db.insert(vorrat).values({ lebensmittelId: Reis, menge: 1, einheit: 'Packung', ort: 'kueche', geaendertAm: new Date(Date.now() + 60_000) });
		await zuruecknehmen(scan);
		expect((await db.select().from(vorrat).orderBy(asc(vorrat.menge))).map((v) => v.menge)).toEqual([0, 1]);
	});

	it('vor dem Einkauf berichtigt, zählt nicht zum Einkauf', async () => {
		await bestand({ Milch: [0, 'l'] });
		const [v] = await db.select().from(vorrat);
		await buchen({ vorratId: v.id, menge: 2, quelle: 'hand', zeitpunkt: vor(1.5) });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
	});

	it('neue Eier eingetragen und die alten weggeworfen, war kein Versehen', async () => {
		await bestand({ Eier: [0, 'Stück'] });
		const [v] = await db.select().from(vorrat);
		await buchen({ vorratId: v.id, menge: 4, quelle: 'station', zeitpunkt: vor(100), charge: { haltbarBis: new Date('2026-12-20'), datumArt: 'mhd', nurMonat: false, los: null, serie: null } });
		await buchen({ vorratId: v.id, menge: 6, quelle: 'hand' });
		await buchen({ vorratId: v.id, menge: -4, quelle: 'hand' });
		await bon_einraeumen(bon([z(1, 'EIER', { name: 'Eier', packung: { menge: 6, einheit: 'Stück' } })]));
		expect(await im_vorrat()).toEqual({ Eier: '6 Stück' });
	});

	it('ohne Uhrzeit auf dem Bon ist nicht zu sagen, ob es dieser Einkauf war: Von selbst geschieht nichts', async () => {
		await bestand({ Milch: [0, 'l'] });
		const b = bon([milch(1, 'MILCH', 2)], { ...lokal(new Date()), uhrzeit: null });
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '2 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit Milch 2 l']);
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: 2, quelle: 'hand' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit? Milch 2 l']);
		await bon_einraeumen(b, { nur_sichere: true });
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('nach dem Bon auf + getippt, den Bon zurück und noch einmal: Das Plus bleibt eins', async () => {
		await bestand({ Milch: [0, 'l'] });
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_einraeumen(b);
		await von_hand('Milch', 1);
		for (let i = 0; i < 2; i++) {
			await bon_zuruecknehmen('kvit:1');
			await bon_einraeumen(b);
			expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		}
	});

	it('hat dazwischen jemand etwas herausgenommen, ändert das daran nichts', async () => {
		uhr('2026-11-02T13:00:00');
		await bestand({ Milch: [0, 'l'] });
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_einraeumen(b);
		uhr('2026-11-02T13:30:00');
		await von_hand('Milch', 1);
		uhr('2026-11-02T14:00:00');
		await bon_zuruecknehmen('kvit:1');
		await von_hand('Milch', -1);
		uhr('2026-11-02T14:30:00');
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('der Bon hat zu wenig gebucht, jemand berichtigt es in Styr und danach am Bon: Es ist einmal da', async () => {
		await bestand({ Eier: [0, 'Stück'] });
		const b = bon([z(1, 'EIER BODENH', { name: 'Eier' })]);
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Eier: '1 Stück' });
		await von_hand('Eier', 9);
		await bon_merken(b, 1, { lebensmittel: 'Eier', menge: '10 Stück' });
		expect(await im_vorrat()).toEqual({ Eier: '10 Stück' });
		await stimmig();
	});

	it('waren es weniger, bleibt, was danach von Hand dazukam', async () => {
		await bestand({ Eier: [0, 'Stück'] });
		const b = bon([z(1, 'EIER', { name: 'Eier', packung: { menge: 10, einheit: 'Stück' } })]);
		await bon_einraeumen(b);
		await von_hand('Eier', 1);
		await bon_merken(b, 1, { lebensmittel: 'Eier', menge: '6 Stück' });
		expect(await im_vorrat()).toEqual({ Eier: '7 Stück' });
		await stimmig();
	});

	it('den Bon zurück, von Hand eingetragen, den Bon noch einmal: Es ist einmal da, und dabei bleibt es', async () => {
		await bestand({ Milch: [0, 'l'] });
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_einraeumen(b);
		await bon_zuruecknehmen('kvit:1');
		await von_hand('Milch', 2);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 eingeraeumt Milch 2 l (schon 2)']);
		for (let i = 0; i < 2; i++) {
			await bon_einraeumen(b);
			expect(await im_vorrat()).toEqual({ Milch: '2 l' });
			await bon_zuruecknehmen('kvit:1');
		}
	});

	it('das Bestätigte kam von selbst, den Rest trug jemand von Hand ein, dann bestätigt es jemand am Beleg', async () => {
		const { Joghurt, Bananen } = await bestand({ Milch: [0, 'l'], Joghurt: [0, 'Becher'], Bananen: [0, 'Stück'], Butter: [0, 'Packung'], Margarine: [0, 'Packung'] });
		const b = bon([milch(1, 'MILCH', 2), z(2, 'JOGHURT', { name: 'Joghurt', anzahl: 5 }), z(3, 'BANANEN', { name: 'Bananen', gewicht: 1.2 }), z(4, 'BUTTER', { name: 'Margarine' }), milch(5, 'MILCH FRISCH', 1)]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '2 l' });
		await bon_zuruecknehmen('kvit:1');
		await bon_einraeumen(b, { nur_sichere: true });
		expect(await im_vorrat()).toMatchObject({ Milch: '2 l', Joghurt: '0 Becher' });
		await von_hand('Joghurt', 5);
		await von_hand('Bananen', 6);
		await von_hand('Butter', 1);
		await von_hand('Milch', 1);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Milch 2 l', '2 eingeraeumt? Joghurt 5 Becher (schon 5)', '3 menge_fehlt? Bananen – Stück', '4 bereit? Margarine 1 Packung', '5 eingeraeumt? Milch 1 l (schon 1)']);
		await bon_merken(b, 3, { lebensmittel: 'Bananen', menge: '6 Stück' });
		// Erst falsch eingeräumt, dann berichtigt.
		await bon_einraeumen(b);
		await bon_merken(b, 4, { lebensmittel: 'Butter', menge: '1 Packung' });
		expect(await im_vorrat()).toEqual({ Milch: '3 l', Joghurt: '5 Becher', Bananen: '6 Stück', Butter: '1 Packung', Margarine: '0 Packung' });
		await stimmig();
		expect([Joghurt, Bananen].every(Boolean)).toBe(true);
	});
});

describe('Liste und Bon', () => {
	it('was erst nach dem Einkauf auf die Liste kam, bleibt für den nächsten', async () => {
		await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'] });
		await posten('Milch', 12);
		await posten('Spaghetti', 0);
		const vor_drei = new Date(Date.now() - 3 * 3_600_000);
		await bon_einraeumen(bon(EINKAUF, lokal(vor_drei)));
		expect(await auf_der_liste()).toEqual(['Spaghetti']);
	});

	it('zwei abgehakte Posten Milch, eine Zeile auf dem Bon: Beide sind eingeräumt', async () => {
		await bestand({ Milch: [0, 'l'] });
		for (const was of ['2 l Milch', '1 l Milch']) await posten_umschalten((await posten(was)).id, null, true);
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)]));
		expect(await auf_der_liste()).toEqual([]);
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		await bon_zuruecknehmen('kvit:1');
		expect(await auf_der_liste()).toEqual(['✓Milch', '✓Milch']);
	});

	it('abgehakt wird im Laden, eine Weile vor der Kasse', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_umschalten((await posten('2 l Milch')).id, null, true);
		await db.update(kauf).set({ gekauftAm: new Date(Date.now() - 3 * 3_600_000) });
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		expect(await auf_der_liste()).toEqual([]);
		expect(await db.select().from(kauf)).toMatchObject([{ eingeraeumtDurch: 'bon', belegAngelegt: false }]);
	});

	it('über die Liste erst zwei Tage später eingeräumt, zählt es trotzdem mit', async () => {
		await bestand({ Milch: [0, 'l'] });
		const p = await posten('2 l Milch', 60);
		await posten_umschalten(p.id, null, true);
		const vor_zwei_tagen = new Date(Date.now() - 48 * 3_600_000);
		await db.update(kauf).set({ gekauftAm: vor_zwei_tagen });
		await liste_einraeumen(undefined);
		const b = bon([milch(1, 'MILCH', 2)], lokal(vor_zwei_tagen));
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 eingeraeumt Milch 2 l (schon 2)']);
	});

	it('erst der Bon, dann hakt jemand ab und räumt über die Liste ein, und nimmt es zurück', async () => {
		await bestand({ Milch: [0, 'l'] });
		const p = await posten('2 l Milch');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]), { liste: false });
		await posten_umschalten(p.id, null, true);
		const r = await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await einraeumen_zuruecknehmen(r.buchungen.map((x) => x.buchungId), r.geloescht as never);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await stimmig();
	});

	it('Brot führt der Vorrat nicht, von der Liste geht es trotzdem, und kommt beim Zurücknehmen wieder', async () => {
		await bestand({ Milch: [0, 'l'], Brot: null });
		await posten('Brot');
		const b = bon([milch(1, 'MILCH', 2), z(2, 'KRUSTENBROT', { name: 'Brot' })]);
		expect((await bon_einraeumen(b, { nur_sichere: true })).zeilen).toEqual([]);
		expect(await auf_der_liste()).toEqual(['Brot']);
		expect(await bon_einraeumen(b)).toMatchObject({ gebucht: 1, zeilen: [1, 2] });
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([[], { Milch: '2 l' }]);
		expect(kurz(await bon_abgleichen(b))[1]).toBe('2 neu? Brot 1 Stück');
		await bon_zuruecknehmen('kvit:1');
		expect([await auf_der_liste(), await db.select().from(kauf)]).toEqual([['Brot'], []]);
	});

	it('Brot geht nur von der Liste: Die Station räumt es danach trotzdem ein, und dann bleibt es gekauft', async () => {
		const { Brot } = await bestand({ Brot: null });
		await posten('Brot');
		await bon_einraeumen(bon([z(1, 'KRUSTENBROT', { name: 'Brot' })]));
		expect(await db.select().from(kauf)).toMatchObject([{ beleg: 'kvit:1', eingeraeumtAm: null }]);
		const scan = id_von(await scannen(await code(Brot, 1, 'Stück'), { richtung: 'auto' }));
		expect(await im_vorrat()).toEqual({ Brot: '1 Stück' });
		await bon_zuruecknehmen('kvit:1');
		expect([await auf_der_liste(), await db.select().from(kauf)]).toMatchObject([[], [{ eingeraeumtDurch: 'station', beleg: null }]]);
		await zuruecknehmen(scan);
		expect(await db.select().from(kauf)).toMatchObject([{ eingeraeumtAm: null, eingeraeumtDurch: null }]);
	});

	it('Brot erst nur von der Liste, dann doch in den Vorrat aufgenommen: Der Kauf ist eingeräumt', async () => {
		await bestand({ Brot: null });
		await posten('Brot');
		const b = bon([z(1, 'KRUSTENBROT', { name: 'Brot' })]);
		await bon_einraeumen(b);
		await bon_merken(b, 1, { lebensmittel: 'Brot', menge: '1 Stück' });
		expect(await im_vorrat()).toEqual({ Brot: '1 Stück' });
		expect(await db.select().from(kauf)).toMatchObject([{ beleg: 'kvit:1', eingeraeumtDurch: 'bon' }]);
		await bon_zuruecknehmen('kvit:1');
		expect([await im_vorrat(), await auf_der_liste(), await db.select().from(kauf)]).toEqual([{}, ['Brot'], []]);
	});

	it('oder jemand legt Brot selbst im Vorrat an und räumt den Bon noch einmal ein', async () => {
		const { Brot } = await bestand({ Brot: null });
		await posten('Brot');
		const b = bon([z(1, 'KRUSTENBROT', { name: 'Brot' })]);
		await bon_einraeumen(b);
		await db.insert(vorrat).values({ lebensmittelId: Brot, menge: 0, einheit: 'Stück' });
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Brot: '1 Stück' });
		expect(await db.select().from(kauf)).toMatchObject([{ beleg: 'kvit:1', eingeraeumtDurch: 'bon' }]);
	});

	it('Brot auf zwei Bons: Sind beide zurück, steht es wieder auf der Liste', async () => {
		await bestand({ Brot: null });
		await posten_umschalten((await posten('Brot')).id, null, true);
		const zwei = ['kvit:1', 'kvit:2'].map((beleg) => bon([z(1, 'KRUSTENBROT', { name: 'Brot' })], { beleg }));
		for (const b of zwei) await bon_einraeumen(b);
		expect(await auf_der_liste()).toEqual([]);
		for (const b of zwei) await bon_zuruecknehmen(b.beleg);
		expect(await auf_der_liste()).toEqual(['✓Brot']);
	});

	it('zwei offene Posten Milch kommen beide wieder', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await posten('1 l Milch');
		await db.insert(einkaufsposten).values({ lebensmittelId: Milch, menge: 2, einheit: 'l', hinzugefuegtAm: vor(10) });
		await bon_einraeumen(bon([milch(1, 'MILCH', 3)]));
		expect(await auf_der_liste()).toEqual([]);
		await bon_zuruecknehmen('kvit:1');
		expect((await db.select().from(einkaufsposten)).map((p) => p.menge).sort()).toEqual([1, 2]);
		expect(await db.select().from(kauf)).toEqual([]);
	});

	it('auch wenn es nie in den Vorrat soll', async () => {
		await bestand({ Brot: null });
		const b = bon([z(1, 'KRUSTENBROT', { name: 'Brot' })]);
		await bon_merken(b, 1, { lebensmittel: null });
		await posten('Brot');
		// Dass es Brot ist, sagt nur der Name. Das reicht nicht, wenn niemand hinsieht.
		await bon_einraeumen(b, { nur_sichere: true });
		expect(await auf_der_liste()).toEqual(['Brot']);
		await bon_einraeumen(b);
		expect(await auf_der_liste()).toEqual([]);
	});
});

describe('Einzelne Zeilen zurück', () => {
	it('nur, was ein Tipp eingeräumt hat, nicht was schon da war', async () => {
		await bestand({ Milch: [1, 'l'], Spaghetti: [0, 'g'] });
		await bon_merken(bon(EINKAUF), 1, { lebensmittel: 'Milch', menge: '2 l' });
		await posten('Spaghetti');
		expect(await bon_einraeumen(bon(EINKAUF), { nur_sichere: true })).toMatchObject({ gebucht: 1, zeilen: [1] });
		const { zeilen } = await bon_einraeumen(bon(EINKAUF));
		expect(zeilen).toEqual([2]);
		await bon_zuruecknehmen('kvit:1', zeilen);
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Milch: '3 l', Spaghetti: '0 g' }, ['Spaghetti']]);
		expect(await bon_zuruecknehmen('kvit:1', [])).toEqual({ zurueckgenommen: 0 });
	});

	it('eine von zwei Milchzeilen berichtigt: Der Kauf gehört noch der anderen', async () => {
		await bestand({ Milch: [0, 'l'], Sahne: [0, 'l'] });
		await posten('Milch');
		const b = bon([milch(1, 'MILCH 1,5%', 1), milch(2, 'MILCH 3,5%', 2)]);
		await bon_einraeumen(b);
		await bon_merken(b, 1, { lebensmittel: 'Sahne', menge: '1 l' });
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Milch: '2 l', Sahne: '1 l' }, []]);
		await bon_zuruecknehmen('kvit:1');
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Milch: '0 l', Sahne: '0 l' }, ['Milch']]);
	});
});

describe('Neu aufgenommen', () => {
	const joghurt = bon([z(1, 'JOGHURT NATUR', { name: 'Joghurt', anzahl: 2 }), z(2, 'JOGHURT KIRSCH', { name: 'Joghurt', anzahl: 3 })]);

	it('zwei Sorten ergeben eine Vorratszeile, und danach geht alles noch einmal', async () => {
		for (const nr of [1, 2]) await bon_merken(joghurt, nr, { lebensmittel: 'Joghurt', menge: `${nr + 1} Becher` });
		for (let i = 0; i < 2; i++) {
			await bon_einraeumen(joghurt);
			expect(await im_vorrat()).toEqual({ Joghurt: '5 Becher' });
			expect(await db.select().from(vorrat)).toHaveLength(1);
			await bon_zuruecknehmen('kvit:1');
			expect(await db.select().from(vorrat)).toEqual([]);
		}
	});

	it('in zwei Schritten aufgenommen, bleibt danach auch keine leere Zeile', async () => {
		for (const nr of [1, 2]) {
			await bon_merken(joghurt, nr, { lebensmittel: 'Joghurt', menge: `${nr + 1} Becher` });
			await bon_einraeumen(joghurt);
		}
		expect(await im_vorrat()).toEqual({ Joghurt: '5 Becher' });
		await bon_zuruecknehmen('kvit:1');
		expect(await db.select().from(vorrat)).toEqual([]);
	});

	it('nacheinander aufgenommen, alles zurück, noch einmal: Beide Sorten sind wieder dabei', async () => {
		for (const nr of [1, 2]) {
			await bon_merken(joghurt, nr, { lebensmittel: 'Joghurt', menge: `${nr + 1} Becher` });
			await bon_einraeumen(joghurt);
		}
		await bon_zuruecknehmen('kvit:1');
		expect(kurz(await bon_abgleichen(joghurt))).toEqual(['1 bereit Joghurt 2 Becher', '2 bereit Joghurt 3 Becher']);
	});

	it('hat jemand eine Mindestmenge daran geschrieben, bleibt die Zeile', async () => {
		await bon_merken(joghurt, 1, { lebensmittel: 'Joghurt', menge: '2 Becher' });
		await bon_einraeumen(joghurt);
		await db.update(vorrat).set({ mindestmenge: 2 });
		await bon_zuruecknehmen('kvit:1');
		expect(await im_vorrat()).toEqual({ Joghurt: '0 Becher' });
	});

	it('entstand die Zeile beim Scan, geht sie mit dem Letzten von beiden', async () => {
		const { Joghurt } = await bestand({ Joghurt: null });
		const scan = id_von(await scannen(await code(Joghurt, 2, 'Becher')));
		await bon_einraeumen(joghurt);
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({ Joghurt: '5 Becher' });
		await bon_zuruecknehmen('kvit:1');
		expect(await db.select().from(vorrat)).toEqual([]);
	});

	it('ist alles gegessen und der Scan zurückgenommen, führt der Vorrat es trotzdem weiter: Der Bon steht noch dafür', async () => {
		const { Joghurt } = await bestand({ Joghurt: null });
		const scan = id_von(await scannen(await code(Joghurt, 5, 'Becher')));
		await bon_einraeumen(joghurt);
		await verbrauchen(Joghurt, 5);
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({ Joghurt: '0 Becher' });
		expect(kurz(await bon_abgleichen({ ...joghurt, beleg: 'kvit:2' }))).toEqual(['1 bereit Joghurt 2 Becher', '2 bereit Joghurt 3 Becher']);
	});

	it('einzeln in umgekehrter Reihenfolge zurück: auch dann nicht', async () => {
		for (const nr of [1, 2]) await bon_merken(joghurt, nr, { lebensmittel: 'Joghurt', menge: `${nr + 1} Becher` });
		await bon_einraeumen(joghurt);
		await bon_zuruecknehmen('kvit:1', [1]);
		expect(await im_vorrat()).toEqual({ Joghurt: '3 Becher' });
		await bon_zuruecknehmen('kvit:1', [2]);
		expect(await db.select().from(vorrat)).toEqual([]);
	});

	it('berichtigt, während es schon eingeräumt ist: Es bleibt im Vorrat', async () => {
		const b = bon([EINKAUF[3]]);
		await bon_merken(b, 4, { lebensmittel: 'Brot', menge: '1 Stück' });
		await bon_einraeumen(b);
		expect(kurz(await bon_merken(b, 4, { lebensmittel: 'Brot', menge: '2 Stück' }))).toEqual(['4 gebucht Brot 2 Stück']);
		expect(await im_vorrat()).toEqual({ Brot: '2 Stück' });
	});

	it('hat inzwischen jemand davon genommen, bleibt die Zeile', async () => {
		const b = bon([EINKAUF[3]]);
		await bon_merken(b, 4, { lebensmittel: 'Brot', menge: '2 Stück' });
		await bon_einraeumen(b);
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: -1, quelle: 'hand' });
		await bon_zuruecknehmen('kvit:1');
		expect((await db.select().from(vorrat))[0].menge).toBe(0);
	});
});

describe('Merken und vergessen', () => {
	it('„1 kg“ landet in der Zeile, die Mehl in g führt', async () => {
		await bestand({ Mehl: [500, 'g'] });
		const b = bon([z(1, 'WEIZENMEHL', { name: 'Mehl' })]);
		expect(kurz(await bon_merken(b, 1, { lebensmittel: 'Mehl', menge: '1 kg' }))).toEqual(['1 bereit Mehl 1000 g']);
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Mehl: '1500 g' });
	});

	it('ohne Einheit fragt es nach, statt Packungen anzunehmen', async () => {
		await bestand({ Bananen: [0, 'Stück'] });
		await expect(bon_merken(bon(EINKAUF), 3, { lebensmittel: 'Bananen', menge: '6' })).rejects.toThrow('Bitte Menge und Einheit angeben');
	});

	it('ein geratenes Stück ohne lesbares Gewicht sagt über 1,2 kg nichts', async () => {
		await bestand({ Bananen: [0, 'Stück'] });
		await bon_einraeumen(bon([z(1, 'BANANEN', { name: 'Bananen' })]));
		expect(kurz(await bon_abgleichen(bon([z(1, 'BANANEN', { name: 'Bananen', gewicht: 1.2 })], { beleg: 'kvit:2' })))).toEqual(['1 menge_fehlt Bananen – Stück']);
	});

	it('vergessen stellt her, was davor gemerkt war, und löscht kein altes Lebensmittel', async () => {
		await bestand({ Milch: [0, 'l'], Brot: null });
		const b = bon(EINKAUF);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '3 l' });
		await bon_merken(b, 1, { lebensmittel: null });
		expect(kurz(await bon_vergessen(b, 1))[0]).toBe('1 bereit Milch 3 l');
		await bon_merken(b, 4, { lebensmittel: 'Brot', menge: '1 Stück' });
		await bon_vergessen(b, 4);
		expect((await db.select().from(lebensmittel)).map((l) => l.name).sort()).toEqual(['Brot', 'Milch']);
		expect(await db.select().from(bonName)).toHaveLength(1);
	});
});

describe('Wie viel es diesmal ist', () => {
	it('gilt für diesen Bon, gemerkt wird, was ein Stück ist', async () => {
		await bestand({ Joghurt: [0, 'Becher'], Milch: [0, 'l'] });
		const zeilen = [z(1, 'JOGHURT', { name: 'Joghurt', anzahl: 6 }), milch(2, 'MILCH', 2)];
		const b = bon(zeilen);
		await bon_merken(b, 1, { lebensmittel: 'Joghurt', menge: '5 Becher' });
		await bon_merken(b, 2, { lebensmittel: 'Milch', menge: '3 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit Joghurt 5 Becher', '2 bereit Milch 3 l']);
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Joghurt: '5 Becher', Milch: '3 l' });
		// Zurückgenommen und noch einmal: Es bleibt dabei. Beim nächsten Bon zählt wieder jeder Becher.
		await bon_zuruecknehmen('kvit:1');
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit Joghurt 5 Becher', '2 bereit Milch 3 l']);
		expect(kurz(await bon_abgleichen({ ...b, beleg: 'kvit:2' }))).toEqual(['1 bereit Joghurt 6 Becher', '2 bereit Milch 2 l']);
	});

	it('neu gelesen, und die Nummer meint jetzt eine andere Zeile: Dafür gilt es nicht', async () => {
		await bestand({ Milch: [0, 'l'] });
		const b = bon([milch(1, 'MILCH 1,5%', 2), milch(2, 'MILCH 3,5%', 1)]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '5 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit Milch 5 l', '2 bereit? Milch 1 l']);
		expect(kurz(await bon_abgleichen(bon([milch(1, 'MILCH 3,5%', 1), milch(2, 'MILCH 1,5%', 2)])))).toEqual(['1 bereit? Milch 1 l', '2 bereit Milch 2 l']);
	});

	it('drei Packungen statt zwei: Zwei Scans decken zwei davon', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '3 l' });
		await scannen(await code(Milch, 1, 'Packung'), { faktor: 2 });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit Milch 1 l (schon 2)']);
		// Eingeräumt genauso, und auch, wenn es doch vier waren.
		expect(kurz((await bon_einraeumen(b)).posten)).toEqual(['1 gebucht Milch 1 l (schon 2)']);
		expect(kurz(await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '4 l' }))).toEqual(['1 gebucht Milch 2 l (schon 2)']);
	});

	it('zweimal dasselbe gesagt oder vergessen ändert nichts mehr', async () => {
		await bestand({ Milch: [0, 'l'], Sahne: [0, 'l'] });
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '3 l' });
		for (let i = 0; i < 2; i++) await bon_merken(b, 1, { lebensmittel: 'Sahne', menge: '2 l' });
		for (let i = 0; i < 2; i++) expect(kurz(await bon_vergessen(b, 1))).toEqual(['1 bereit Milch 3 l']);
	});
});

describe('Vorratszeile gelöscht', () => {
	it('und wiederhergestellt: Das Journal gehört wieder dazu', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		const weg = JSON.parse(JSON.stringify(await zeile_loeschen((await zeile_von(Milch)).id)));
		expect(await im_vorrat()).toEqual({});
		expect(await zeilen_wiederherstellen(weg)).toBe(1);
		await scannen(gtin, { faktor: 2 });
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await stimmig();
		await bon_zuruecknehmen('kvit:1');
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('was dazwischen gescannt oder zurückgenommen wurde, gilt danach auch', async () => {
		for (const was of ['scan', 'zurueck']) {
			await leeren();
			const { Milch } = await bestand({ Milch: [0, 'l'] });
			const gtin = await code(Milch, 1, 'l');
			await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
			const erster = id_von(await scannen(gtin));
			const weg = JSON.parse(JSON.stringify(await zeile_loeschen((await zeile_von(Milch)).id)));
			if (was === 'scan') await scannen(gtin);
			else await zuruecknehmen(erster);
			await zeilen_wiederherstellen(weg);
			expect([was, (await db.select().from(vorrat)).reduce((s, v) => s + v.menge, 0)]).toEqual([was, 2]);
		}
	});

	it('und danach kommt der Bon: Was mit der Zeile weg ist, deckt ihn nicht', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await scannen(gtin, { faktor: 2 });
		await zeile_loeschen((await zeile_von(Milch)).id);
		const b = bon([milch(1, 'MILCH', 2)]);
		await bon_merken(b, 1, { lebensmittel: 'Milch', menge: '2 l' });
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('war sie vom Bon gedeckt, und jemand scannt neu, ist sie genau einmal da', async () => {
		for (const zuerst of ['bon', 'station']) {
			await leeren();
			const { Milch } = await bestand({ Milch: [0, 'l'] });
			const gtin = await code(Milch, 1, 'l');
			const b = bon([milch(1, 'MILCH', 1)]);
			if (zuerst === 'bon') await bon_einraeumen(b);
			const scan = id_von(await scannen(gtin));
			await bon_einraeumen(b);
			await zeile_loeschen((await zeile_von(Milch)).id);
			await zuruecknehmen(scan);
			await scannen(gtin);
			expect([zuerst, await im_vorrat()]).toEqual([zuerst, { Milch: '1 l' }]);
		}
	});

	it('bleibt gelöscht, auch wenn ein Scan von vorher zurückgenommen wird', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const scan = id_von(await scannen(await code(Milch, 2, 'l')));
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)]));
		await zeile_loeschen((await zeile_von(Milch)).id);
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({});
	});
});

describe('Lebensmittel zusammengeführt', () => {
	it('dieselbe Ware lässt sich danach nicht zweimal zurücknehmen', async () => {
		const { Milch, 'H-Milch': h } = await bestand({ Milch: [5, 'l'], 'H-Milch': [0, 'l'] });
		const scan = id_von(await scannen(await code(h, 2, 'l')));
		await lebensmittel_zusammenfuehren(h, Milch, null);
		expect(await im_vorrat()).toEqual({ Milch: '7 l' });
		await buchung_zuruecknehmen(null);
		await zuruecknehmen(scan);
		expect(await im_vorrat()).toEqual({ Milch: '5 l' });
	});

	it('eben als H-Milch vom Bon und als Milch gescannt: Danach ist sie einmal da, und dabei bleibt es', async () => {
		const { Milch, 'H-Milch': h } = await bestand({ Milch: [0, 'l'], 'H-Milch': [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await bon_einraeumen(bon([z(1, 'H-MILCH', { name: 'H-Milch', anzahl: 2, packung: { menge: 1, einheit: 'l' } })]));
		await scannen(gtin, { faktor: 2 });
		await lebensmittel_zusammenfuehren(h, Milch, null);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await stimmig();
		await zuruecknehmen(id_von(await scannen(gtin)));
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('nimmt mit, was davor gemerkt war, und beim Zurücknehmen bleibt die Packung mit Datum', async () => {
		const { Milch, 'H-Milch': h, Sahne } = await bestand({ Milch: [0, 'l'], 'H-Milch': [0, 'l'], Sahne: [0, 'l'] });
		await scannen(await code(Milch, 1, 'l'), { ...MIT_DATUM, zeit: vor(60) });
		const b = bon([z(1, 'H-MILCH', { name: 'H-Milch', anzahl: 2, packung: { menge: 1, einheit: 'l' } })]);
		await bon_einraeumen(b);
		await bon_merken({ ...b, beleg: 'kvit:9' }, 1, { lebensmittel: 'Sahne', menge: '2 l' });
		await lebensmittel_zusammenfuehren(h, Milch, null);
		expect(kurz(await bon_vergessen({ ...b, beleg: 'kvit:9' }, 1))).toEqual(['1 bereit Milch 2 l']);
		await bon_zuruecknehmen('kvit:1');
		expect([(await zeile_von(Milch)).menge, (await zeile_von(Sahne)).menge, await daten()]).toEqual([1, 0, [[1, '2027-03-31']]]);
	});

	it('Zurücknehmen und neue Ware stimmen danach noch, auch die Liste', async () => {
		const { Milch, 'H-Milch': h } = await bestand({ Milch: [1, 'l'], 'H-Milch': [0, 'l'] });
		await posten('H-Milch');
		const b = bon([z(1, 'H-MILCH', { name: 'H-Milch', anzahl: 2, packung: { menge: 1, einheit: 'l' } })]);
		await bon_einraeumen(b);
		await lebensmittel_zusammenfuehren(h, Milch, null);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Milch 2 l']);
		// Das Umhängen ist kein Einräumen: Der nächste Einkauf zählt ganz.
		await bon_einraeumen(bon([milch(1, 'MILCH', 2)], { beleg: 'kvit:2' }));
		expect(await im_vorrat()).toEqual({ Milch: '5 l' });
		await bon_zuruecknehmen('kvit:1');
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Milch: '3 l' }, ['Milch']]);
	});

	it('auch ein Scan von vorher lässt sich noch zurücknehmen', async () => {
		const { Milch, 'H-Milch': h } = await bestand({ Milch: [1, 'l'], 'H-Milch': [0, 'l'] });
		const scan = id_von(await scannen(await code(h, 2, 'l')));
		await lebensmittel_zusammenfuehren(h, Milch, null);
		expect((await zuruecknehmen(scan)).art).toBe('zurueck');
		expect(await im_vorrat()).toEqual({ Milch: '1 l' });
	});
});

describe('Gewürfelt', () => {
	it.each([1, 2, 3, 4, 5, 6])('Folge %i: Nach jedem Schritt stimmt die Rechnung, und am Ende steht alles wie zu Beginn', async (same) => {
		const w = wuerfel(same * 7919);
		const aus = <T>(l: T[]): T => l[Math.floor(w() * l.length)];
		const ids = await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'], Tomaten: [0, 'Dose'] });
		const codes = [await code(ids.Milch, 1, 'l', '04000000000011'), await code(ids.Spaghetti, 500, 'g', '04000000000028'), await code(ids.Tomaten, 1, 'Dose', '04000000000035')];
		await posten('Milch');
		await posten('Tomaten');
		const bons = [0, 1, 2].map((n) =>
			bon([milch(1, 'MILCH', 1 + n), z(2, 'SPAGHETTI', { name: 'Spaghetti', anzahl: 2, packung: { menge: 500, einheit: 'g' } }), z(3, 'TOMATEN', { name: 'Tomaten', anzahl: 1 + n }), z(4, 'BROT', { name: 'Brot' })], { beleg: `kvit:${n}` })
		);
		const scans: string[] = [];
		const schritte: string[] = [];
		for (let i = 0; i < 30; i++) {
			const b = aus(bons);
			const was = Math.floor(w() * 9);
			schritte.push(`${was}:${b.beleg}`);
			if (was <= 2) await bon_einraeumen(b, { liste: w() < 0.5 });
			else if (was === 3) await bon_zuruecknehmen(b.beleg, w() < 0.5 ? undefined : [1 + Math.floor(w() * 4)]);
			else if (was <= 5) scans.push(id_von((await scannen(aus(codes), { faktor: 1 + Math.floor(w() * 3) })) as never));
			else if (was === 6 && scans.length) await zuruecknehmen(aus(scans));
			else if (was === 7 && scans.length) await anzahl_aendern(aus(scans), 1 + Math.floor(w() * 4));
			else if (was === 8) await bon_merken(b, 4, w() < 0.3 ? { lebensmittel: null } : { lebensmittel: 'Brot', menge: `${1 + Math.floor(w() * 3)} Stück`, ort: 'kueche' });
			await stimmig().catch((f) => {
				throw new Error(`Schritt ${i} (${schritte.join(' ')}): ${(f as Error).message}`);
			});
		}
		for (const b of bons) await bon_zuruecknehmen(b.beleg);
		for (const s of scans) await zuruecknehmen(s);
		await stimmig();
		expect((await im_vorrat()).Brot).toBeUndefined();
		expect(await im_vorrat()).toEqual({ Milch: '0 l', Spaghetti: '0 g', Tomaten: '0 Dose' });
		expect(await auf_der_liste()).toEqual(['Milch', 'Tomaten']);
		expect(await db.select().from(kauf)).toEqual([]);
		expect(await db.$count(vorratBuchung, and(isNull(vorratBuchung.zurueckgenommenAm)))).toBe(0);
	});

	/**
	 * Dasselbe mit Verbrauch dazwischen, gegen ein Modell, das nichts von
	 * Buchungen weiß. Alle Bons sind von derselben Stunde, also gehört jeder
	 * Scan zu jedem: Da sein muss, was auf den Bons steht oder gescannt ist, je
	 * nachdem, was mehr ist. Jeder Schritt bewegt den Bestand um den Unterschied,
	 * nie unter null.
	 */
	it.each(Array.from({ length: Number(process.env.WUERFE ?? 8) }, (_, i) => i + 1 + Number(process.env.WURF_AB ?? 0)))('Folge %i mit Verbrauch: Der Bestand ist genau, was noch da sein kann', async (same) => {
		const w = wuerfel(same * 104729);
		const zahl = (n: number) => 1 + Math.floor(w() * n);
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		const an_der_kasse = lokal(vorhin());
		const bons = [0, 1, 2].map((n) => ({ b: bon([milch(1, 'MILCH A', 1 + n), milch(2, 'MILCH B', 1)], { beleg: `kvit:${n}`, ...an_der_kasse }), menge: [1 + n, 1], drin: [false, false] }));
		const scans: { id: string; menge: number }[] = [];
		const listen: { r: Awaited<ReturnType<typeof liste_einraeumen>>; menge: number }[] = [];
		const soll = () => {
			const auf_bons = bons.reduce((s, x) => s + x.menge.reduce((t, m, i) => t + (x.drin[i] ? m : 0), 0), 0);
			return Math.max(auf_bons, [...scans, ...listen].reduce((s, x) => s + x.menge, 0));
		};
		let da = 0;
		const schritte: string[] = [];
		for (let i = 0; i < 40; i++) {
			const x = bons[Math.floor(w() * 3)];
			const nr = zahl(2);
			const n = zahl(4);
			const vorher = soll();
			const was = Math.floor(w() * 10);
			if (was <= 1) {
				schritte.push(`${x.b.beleg} einräumen`);
				await bon_einraeumen(x.b);
				x.drin = [true, true];
			} else if (was === 2) {
				schritte.push(`${x.b.beleg}/${nr} zurück`);
				await bon_zuruecknehmen(x.b.beleg, [nr]);
				x.drin[nr - 1] = false;
			} else if (was === 3) {
				schritte.push(`${x.b.beleg}/${nr} sind ${n} l`);
				await bon_merken(x.b, nr, { lebensmittel: 'Milch', menge: `${n} l` });
				x.menge[nr - 1] = n;
			} else if (was <= 5) {
				schritte.push(`Scan ${n}`);
				scans.push({ id: id_von(await scannen(gtin, { faktor: n, ...(w() < 0.5 ? MIT_DATUM : {}) })), menge: n });
			} else if (was === 6 && scans.length) {
				const [s] = scans.splice(Math.floor(w() * scans.length), 1);
				schritte.push(`Scan ${s.menge} zurück`);
				await zuruecknehmen(s.id);
			} else if (was === 7 && scans.length) {
				const s = scans[Math.floor(w() * scans.length)];
				// Ist nicht mehr so viel da, wie wegfällt, bleibt im Journal, was wirklich gebucht war. Das kennt das Modell nicht.
				if (da < s.menge - n) continue;
				schritte.push(`Scan ${s.menge} sind ${n}`);
				await anzahl_aendern(s.id, n);
				s.menge = n;
			} else if (was === 8 && w() < 0.5) {
				if (listen.length) {
					const [l] = listen.splice(0, 1);
					schritte.push(`Liste ${l.menge} zurück`);
					await einraeumen_zuruecknehmen(l.r.buchungen.map((y) => y.buchungId), []);
				} else {
					schritte.push(`Liste ${n}`);
					await posten_umschalten((await posten(`${n} l Milch`)).id, null, true);
					listen.push({ r: await liste_einraeumen(undefined), menge: n });
				}
			} else if (da > 0) {
				const weg = Math.min(da, n);
				schritte.push(`${weg} verbraucht`);
				await verbrauchen(Milch, weg);
				da -= weg;
			}
			da = Math.max(0, da + soll() - vorher);
			expect((await zeile_von(Milch)).menge, schritte.join(', ')).toBe(da);
			await stimmig({ journal: false }).catch((f) => {
				throw new Error(`${schritte.join(', ')}: ${(f as Error).message}`);
			});
		}
	});

	/**
	 * Zwei Einkaufstage, dazu ein Posten, den vor drei Tagen jemand abgehakt und
	 * nie eingeräumt hat: An den hängt die Station den nächsten Scan. Jeder Scan
	 * gehört trotzdem nur zu seinem Tag.
	 */
	it.each(Array.from({ length: Number(process.env.WUERFE ?? 6) }, (_, i) => i + 1 + Number(process.env.WURF_AB ?? 0)))('Folge %i an zwei Tagen: Jeder Scan zählt für seinen Einkauf', async (same) => {
		const w = wuerfel(same * 15485863);
		const zahl = (n: number) => 1 + Math.floor(w() * n);
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		const gtin = await code(Milch, 1, 'l');
		await posten_umschalten((await posten('Milch', 71)).id, null, true);
		await db.update(kauf).set({ gekauftAm: vor(70) });
		const tage = [30, 1].map((her, t) => ({ her, b: bon([milch(1, 'MILCH A', 2), milch(2, 'MILCH B', 1)], { beleg: `kvit:${t}`, ...lokal(vor(her)) }), menge: [2, 1], drin: [false, false], scans: [] as { id: string; menge: number }[] }));
		const soll = () => tage.reduce((s, x) => s + Math.max(x.menge.reduce((t, m, i) => t + (x.drin[i] ? m : 0), 0), x.scans.reduce((t, y) => t + y.menge, 0)), 0);
		let da = 0;
		const schritte: string[] = [];
		for (let i = 0; i < 35; i++) {
			const x = tage[Math.floor(w() * 2)];
			const [nr, n, vorher, was] = [zahl(2), zahl(4), soll(), Math.floor(w() * 9)];
			if (was <= 1) {
				schritte.push(`${x.b.beleg} einräumen`);
				await bon_einraeumen(x.b);
				x.drin = [true, true];
			} else if (was === 2) {
				schritte.push(`${x.b.beleg}/${nr} zurück`);
				await bon_zuruecknehmen(x.b.beleg, [nr]);
				x.drin[nr - 1] = false;
			} else if (was === 3) {
				schritte.push(`${x.b.beleg}/${nr} sind ${n} l`);
				await bon_merken(x.b, nr, { lebensmittel: 'Milch', menge: `${n} l` });
				x.menge[nr - 1] = n;
			} else if (was <= 5) {
				schritte.push(`Scan ${n} zu ${x.b.beleg}`);
				x.scans.push({ id: id_von(await scannen(gtin, { faktor: n, zeit: new Date(vor(x.her - 1).getTime() + i * 1000) })), menge: n });
			} else if (was === 6 && x.scans.length) {
				const [s] = x.scans.splice(Math.floor(w() * x.scans.length), 1);
				schritte.push(`Scan ${s.menge} von ${x.b.beleg} zurück`);
				await zuruecknehmen(s.id);
			} else if (da > 0) {
				const weg = Math.min(da, n);
				schritte.push(`${weg} verbraucht`);
				await verbrauchen(Milch, weg);
				da -= weg;
			}
			da = Math.max(0, da + soll() - vorher);
			expect((await zeile_von(Milch)).menge, schritte.join(', ')).toBe(da);
			await stimmig({ journal: false }).catch((f) => {
				throw new Error(`${schritte.join(', ')}: ${(f as Error).message}`);
			});
		}
	});
});
