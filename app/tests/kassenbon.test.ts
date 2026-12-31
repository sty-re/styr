/**
 * Kassenbon → Vorrat (lib/kassenbon.ts, lib/server/kassenbon.ts) und die
 * Verbindung mit Kvit (lib/server/kvit.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, bonDeckung, bonName, kauf, lebensmittel, verbindung, vorrat, vorratBuchung } from '#lib/server/db/schema';
import { bon_kennung, laden_kennung, menge_deuten, menge_merken, menge_vorschlagen, type BonZeile } from '#lib/kassenbon';
import { schluessel_anlegen, schluessel_aufloesen, schluessel_widerrufen, system_schluessel_anlegen } from '#lib/server/api_schluessel';
import { bremse_leeren } from '#lib/server/befehle';
import { zeile_loeschen } from '#lib/server/bestand';
import { einraeumen as liste_einraeumen } from '#lib/server/einraeumen';
import { bon_abgleichen, bon_einraeumen, bon_merken, bon_vergessen, bon_zuruecknehmen, person_nach_namen, type Bon } from '#lib/server/kassenbon';
import { kvit_lesen } from '#lib/server/kvit';
import { lagerort_anlegen, lagerort_entfernen } from '#lib/server/lagerorte';
import { posten_eintragen_mit_id, posten_umschalten } from '#lib/server/liste';
import { buchen, zuruecknehmen } from '#lib/server/vorrat';
import { lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { actions as einstellungen, load as verbindungen_laden } from '../src/routes/einstellungen/verbindungen/+page.server';
import { DELETE as verbund_delete } from '../src/routes/api/v1/verbund/[app]/+server';
import { GET as verbund_get, POST as verbund_post } from '../src/routes/api/v1/verbund/+server';
import { befehl, geht, gezeigt, person } from './befehle_weg';
import { aktion, leeren } from './hilfe';
import { auf_der_liste, bestand, bon, EINKAUF, im_vorrat, kurz, lokal, z } from './kassenbon_hilfe';

beforeEach(async () => {
	bremse_leeren();
	await leeren();
});

/* ------------------------------------------------------------------ */
/* Regeln                                                              */
/* ------------------------------------------------------------------ */

describe('Regeln', () => {
	it('erkennt denselben Namen trotz anderer Schreibweise, aber keine andere Sorte', () => {
		expect(bon_kennung('JA! H-Milch 3,5 %')).toBe(bon_kennung('JA!H-MILCH 3,5%'));
		expect(bon_kennung('Möhren')).toBe('MOEHREN');
		expect(bon_kennung('MILCH 1,5%')).not.toBe(bon_kennung('MILCH 3,5%'));
		// Im Urlaub: Von „ÆG“ bliebe sonst nur ein G.
		expect(['ÆG', 'RØDKÅL', 'Crème fraîche'].map(bon_kennung)).toEqual(['AEG', 'ROEDKAAL', 'CREMEFRAICHE']);
	});

	it('fasst eine Kette zusammen', () => {
		expect(['EDEKA', 'Edeka Meyer', 'E center Musterstadt', 'E-neukauf', 'nah & gut', 'Marktkauf'].map(laden_kennung)).toEqual(Array(6).fill('EDEKA'));
		expect(laden_kennung('ALDI Nord')).toBe('ALDI');
		// „dm“ mitten in einem Wort ist nicht der Drogeriemarkt.
		expect(laden_kennung('Stadmarkt Müller')).toBe('STADMARKTMUELLER');
		expect(laden_kennung(null)).toBe('');
	});

	it.each<[string, Partial<BonZeile>, string, Parameters<typeof menge_deuten>[2], number | null]>([
		['zwei Packungen', { anzahl: 2 }, 'Packung', null, 2],
		['500-g-Packungen in g', { anzahl: 2, packung: { menge: 500, einheit: 'g' } }, 'g', null, 1000],
		['1 kg in g', { packung: { menge: 1, einheit: 'kg' } }, 'g', null, 1000],
		['Zehnerpack Eier in Stück', { packung: { menge: 10, einheit: 'Stück' } }, 'Stück', null, 10],
		['Zehnerpack Eier, geführt als Packung', { packung: { menge: 10, einheit: 'Stück' } }, 'Packung', null, 1],
		['keine Größe auf dem Bon, geführt in g', { anzahl: 2 }, 'g', null, null],
		['gemerkt: ein Stück sind 500 g', { anzahl: 3 }, 'g', { menge: 500, jeKilo: false }, 1500],
		['gewogen in g', { gewicht: 0.534 }, 'g', null, 534],
		['gewogen in kg', { gewicht: 0.534 }, 'kg', null, 0.534],
		['gewogene Bananen in Stück', { gewicht: 1.034 }, 'Stück', null, null],
		['gewogene Bananen, gemerkt je Kilo', { gewicht: 0.8 }, 'Stück', { menge: 5.8, jeKilo: true }, 5],
		['eine kleine Banane bleibt eine', { gewicht: 0.05 }, 'Stück', { menge: 5.8, jeKilo: true }, 1],
		['Bananen, gemerkt je Kilo, ohne Gewicht auf dem Bon', { anzahl: 1 }, 'Stück', { menge: 5.8, jeKilo: true }, null],
		['gewogenes Hack ist eine Packung', { gewicht: 0.534 }, 'Packung', null, 1]
	])('%s', (_was, zeile, einheit, gemerkt, soll) => {
		expect(menge_deuten({ anzahl: 1, gewicht: null, packung: null, ...zeile }, einheit, gemerkt)).toBe(soll);
	});

	it('1 kg Zwiebeln ist nicht eine Zwiebel, ein Joghurt mit 150 g schon einer', () => {
		const netz = { anzahl: 1, gewicht: null, packung: { menge: 1, einheit: 'kg' } };
		expect(menge_deuten(netz, 'Stück', null, true)).toBeNull();
		expect(menge_deuten(netz, 'Netz', null, true)).toBe(1);
		expect(menge_deuten(netz, 'Stück', { menge: 8, jeKilo: false }, true)).toBe(8);
		expect(menge_deuten({ ...netz, packung: { menge: 150, einheit: 'g' } }, 'Stück')).toBe(1);
	});

	it('merkt sich je Stück, je Kilo oder gar nichts', () => {
		expect(menge_merken({ anzahl: 2, gewicht: null, packung: null }, 1000, 'g')).toEqual({ menge: 500, jeKilo: false });
		expect(menge_merken({ anzahl: 1, gewicht: 1.2, packung: null }, 6, 'Stück')).toEqual({ menge: expect.closeTo(5), jeKilo: true });
		expect(menge_merken({ anzahl: 1, gewicht: 0.534, packung: null }, 1, 'Packung')).toEqual({ menge: 1, jeKilo: false });
		expect(menge_merken({ anzahl: 1, gewicht: 0.534, packung: null }, 534, 'g')).toEqual({ menge: null, jeKilo: false });
	});

	it.each<[string, number, number, string, number | null, [number, string] | null, number]>([
		// was, Stück auf dem Bon, zusammen, Einheit, bisher gemerkt, gedruckter Inhalt, gemerkt
		['zwei Packungen zu 1 l auf 3 l berichtigt: Es waren drei', 2, 3, 'l', null, [1, 'l'], 1],
		['auf 4 l: Was gedruckt ist, gilt', 2, 4, 'l', null, [1, 'l'], 1],
		['auf 1 l: Eine ist schon weg', 2, 1, 'l', null, [1, 'l'], 1],
		['auf 2,4 l: Das ist eine andere Größe', 2, 2.4, 'l', null, [1, 'l'], 1.2],
		['sechs Becher, einer schon gegessen', 6, 5, 'Becher', null, null, 1],
		['ein Karton sind zehn Eier', 1, 10, 'Stück', null, null, 10],
		['zwei Kartons sind zwanzig', 2, 20, 'Stück', null, null, 10],
		['Spaghetti zu 500 g, eine von zweien ist schon weg', 2, 500, 'g', 500, null, 500],
		['Spaghetti, und die Packung war doch größer', 1, 1000, 'g', 500, null, 1000],
		['der gedruckte Inhalt sagt nichts über Gläser', 2, 6, 'Glas', null, [1, 'l'], 3]
	])('merkt sich, was ein Stück ist: %s', (_was, anzahl, menge, einheit, bisher, inhalt, soll) => {
		expect(menge_merken({ anzahl, gewicht: null, packung: inhalt && { menge: inhalt[0], einheit: inhalt[1] } }, menge, einheit, bisher)).toEqual({ menge: soll, jeKilo: false });
	});

	it('schlägt für Neues vor, was auf dem Bon steht, Mehl in g wie im Rezept', () => {
		const v = (mehr: Partial<BonZeile>, einheit: string | null = null) => menge_vorschlagen({ anzahl: 1, gewicht: null, packung: null, ...mehr }, einheit);
		expect(v({ anzahl: 2 })).toEqual({ menge: 2, einheit: 'Packung' });
		expect(v({ packung: { menge: 1, einheit: 'kg' } })).toEqual({ menge: 1000, einheit: 'g' });
		expect(v({ anzahl: 6, packung: { menge: 1.5, einheit: 'l' } })).toEqual({ menge: 9, einheit: 'l' });
		expect(v({ gewicht: 1.034 })).toEqual({ menge: 1034, einheit: 'g' });
		expect(v({ anzahl: 2 }, 'Dose')).toEqual({ menge: 2, einheit: 'Dose' });
		expect(v({ gewicht: 1.034 }, 'Stück')).toEqual({ menge: 1034, einheit: 'g' });
	});
});

/* ------------------------------------------------------------------ */
/* Abgleichen und Einräumen                                            */
/* ------------------------------------------------------------------ */

describe('Abgleichen', () => {
	it('sagt, was geschähe, und ändert nichts', async () => {
		await bestand({ Milch: [1, 'l'], Spaghetti: [250, 'g'], Bananen: [0, 'Stück'], Brot: null });
		expect(kurz(await bon_abgleichen(bon(EINKAUF)))).toEqual([
			'1 bereit? Milch 2 l',
			'2 bereit? Spaghetti 1000 g',
			// Wie viele Bananen 1,2 kg sind, weiß noch niemand.
			'3 menge_fehlt? Bananen – Stück',
			// Brot kennt Styr von der Liste, im Vorrat steht es nicht.
			'4 neu? Brot 1 Stück',
			'5 neu? – 1 Packung'
		]);
		expect(await im_vorrat()).toEqual({ Bananen: '0 Stück', Milch: '1 l', Spaghetti: '250 g' });
		expect(await db.select().from(bonName)).toEqual([]);
		expect(await db.select().from(lebensmittel)).toHaveLength(4);
	});

	it('nimmt von mehreren Zeilen die, für die der Bon die Menge hergibt', async () => {
		const { Mehl } = await bestand({ Mehl: [1, 'Packung'] });
		await db.insert(vorrat).values({ lebensmittelId: Mehl, menge: 200, einheit: 'g', geaendertAm: new Date(Date.now() + 1000) });
		// Zuletzt bearbeitet ist die in g, aber wie schwer eine Packung ist, steht nicht da.
		expect(kurz(await bon_abgleichen(bon([z(1, 'WEIZENMEHL', { name: 'Mehl' })])))).toEqual(['1 bereit? Mehl 1 Packung']);
		expect(kurz(await bon_abgleichen(bon([z(1, 'WEIZENMEHL 1KG', { name: 'Mehl', packung: { menge: 1, einheit: 'kg' } })])))).toEqual(['1 bereit? Mehl 1000 g']);
	});

	it('ein leerer Bon und unlesbare Namen stören nicht', async () => {
		await bestand({ '☕': [1, 'Packung'] });
		expect(await bon_abgleichen(bon([]))).toEqual([]);
		expect(kurz(await bon_abgleichen(bon([z(1, '***', { name: '–' })])))).toEqual(['1 neu? – 1 Packung']);
	});
});

describe('Einräumen', () => {
	it('bucht, was der Vorrat führt, und weiß es beim nächsten Bon', async () => {
		await bestand({ Milch: [1, 'l'], Spaghetti: [250, 'g'], Bananen: [0, 'Stück'], Brot: null });
		const r = await bon_einraeumen(bon(EINKAUF));
		expect(r.gebucht).toBe(2);
		expect(kurz(r.posten).slice(0, 2)).toEqual(['1 gebucht Milch 2 l', '2 gebucht Spaghetti 1000 g']);
		expect(await im_vorrat()).toEqual({ Bananen: '0 Stück', Milch: '3 l', Spaghetti: '1250 g' });

		// Nächste Woche, andere Menge, ohne Vorschlag und anders gelesen.
		const naechster = bon([z(1, 'JA!H-Milch 3,5 %', { anzahl: 6 }), z(2, 'G & G SPAGHETTI', { anzahl: 1 })], { beleg: 'kvit:2', laden: 'E center' });
		expect(kurz(await bon_abgleichen(naechster))).toEqual(['1 bereit Milch 6 l', '2 bereit Spaghetti 500 g']);
		// Woanders heißt es genauso: vermutet, nicht sicher.
		expect(kurz(await bon_abgleichen({ ...naechster, laden: 'REWE' }))).toEqual(['1 bereit? Milch 6 l', '2 bereit? Spaghetti 500 g']);
	});

	it('derselbe Bon bucht nur einmal, auch wenn zwei zugleich tippen', async () => {
		await bestand({ Milch: [0, 'l'] });
		const b = bon([EINKAUF[0]]);
		const beide = await Promise.all([bon_einraeumen(b), bon_einraeumen(b)]);
		expect(beide.map((r) => r.gebucht).sort()).toEqual([0, 1]);
		expect((await bon_einraeumen(b)).gebucht).toBe(0);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});

	it('von selbst nur, was ein Mensch bestätigt hat', async () => {
		await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'] });
		await bon_merken(bon(EINKAUF), 1, { lebensmittel: 'Milch', menge: '2 l' });
		const r = await bon_einraeumen(bon(EINKAUF), { nur_sichere: true });
		expect(r.gebucht).toBe(1);
		expect(kurz(r.posten).slice(0, 2)).toEqual(['1 gebucht Milch 2 l', '2 bereit? Spaghetti 1000 g']);
		expect(await im_vorrat()).toEqual({ Milch: '2 l', Spaghetti: '0 g' });
	});

	it('nimmt mit, was auf der Liste steht, und lernt den Kauf', async () => {
		const ids = await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'], Butter: [1, 'Packung'] });
		const milch = (await posten_eintragen_mit_id('2 l Milch', undefined))!;
		await posten_umschalten(milch.id, null, true);
		await posten_eintragen_mit_id('Spaghetti', undefined);
		await posten_eintragen_mit_id('Butter', undefined);
		await bon_einraeumen(bon(EINKAUF));
		// Butter steht nicht auf dem Bon und bleibt.
		expect(await auf_der_liste()).toEqual(['Butter']);
		const kaeufe = await db.select().from(kauf);
		expect(kaeufe.map((k) => [k.lebensmittelId, k.eingeraeumtDurch]).sort()).toEqual([[ids.Milch, 'bon'], [ids.Spaghetti, 'bon']].sort());
		// „Einräumen“ auf der Liste hat danach nichts mehr davon.
		expect((await liste_einraeumen(undefined)).eingeraeumt).toBe(0);
		expect(await im_vorrat()).toMatchObject({ Milch: '2 l', Spaghetti: '1000 g' });
	});

	it('mit liste: false bleibt Offenes stehen, Abgehaktes geht trotzdem', async () => {
		await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'] });
		const milch = (await posten_eintragen_mit_id('Milch', undefined))!;
		await posten_umschalten(milch.id, null, true);
		await posten_eintragen_mit_id('Spaghetti', undefined);
		await bon_einraeumen(bon(EINKAUF), { liste: false });
		expect(await auf_der_liste()).toEqual(['Spaghetti']);
	});
});

describe('Nichts doppelt', () => {
	it('über die Liste eingeräumt: Der Bon bringt nur den Rest', async () => {
		await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'] });
		const milch = (await posten_eintragen_mit_id('1 l Milch', undefined))!;
		const nudeln = (await posten_eintragen_mit_id('1000 g Spaghetti', undefined))!;
		await posten_umschalten(milch.id, null, true);
		await posten_umschalten(nudeln.id, null, true);
		await liste_einraeumen(undefined);
		expect(await im_vorrat()).toEqual({ Milch: '1 l', Spaghetti: '1000 g' });

		expect(kurz(await bon_abgleichen(bon(EINKAUF))).slice(0, 2)).toEqual(['1 bereit? Milch 1 l (schon 1)', '2 eingeraeumt? Spaghetti 1000 g (schon 1000)']);
		await bon_einraeumen(bon(EINKAUF));
		expect(await im_vorrat()).toEqual({ Milch: '2 l', Spaghetti: '1000 g' });
		expect(kurz(await bon_abgleichen(bon(EINKAUF))).slice(0, 2)).toEqual(['1 gebucht Milch 1 l (schon 1)', '2 eingeraeumt Spaghetti 1000 g (schon 1000)']);
		// Der Kauf stand schon da, es kommt kein zweiter dazu.
		expect(await db.select().from(kauf)).toHaveLength(2);
	});

	it('zwei Sorten sind ein Lebensmittel: Das Eingeräumte zählt einmal', async () => {
		const { Milch } = await bestand({ Milch: [0, 'l'] });
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: 1, quelle: 'station' });
		const b = bon([z(1, 'MILCH 1,5% 1L', { name: 'Milch', anzahl: 2, packung: { menge: 1, einheit: 'l' } }), z(2, 'MILCH 3,5% 1L', { name: 'Milch', packung: { menge: 1, einheit: 'l' } })]);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 bereit? Milch 1 l (schon 1)', '2 bereit? Milch 1 l']);
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Milch: '3 l' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Milch 1 l (schon 1)', '2 gebucht Milch 1 l']);
		expect((await db.select().from(kauf)).map((k) => k.lebensmittelId)).toEqual([Milch]);
	});

	it('ein zweiter Bon vom selben Tag rechnet dieselbe Buchung nicht noch einmal an', async () => {
		await bestand({ Milch: [0, 'l'] });
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: 2, quelle: 'station' });
		await bon_einraeumen(bon([EINKAUF[0]]));
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
		await bon_einraeumen(bon([EINKAUF[0]], { beleg: 'kvit:2' }));
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
	});

	it('was lange vorher oder danach eingeräumt wurde, gehört nicht dazu', async () => {
		await bestand({ Milch: [0, 'l'] });
		const [v] = await db.select().from(vorrat);
		await buchen({ vorratId: v.id, menge: 5, quelle: 'liste', zeitpunkt: new Date(Date.now() - 30 * 3_600_000) });
		await bon_einraeumen(bon([EINKAUF[0]]));
		expect(await im_vorrat()).toEqual({ Milch: '7 l' });
		// Ein Bon von vor vier Tagen findet nicht das von gestern.
		const alt = new Date(Date.now() - 4 * 86_400_000);
		await bon_einraeumen(bon([EINKAUF[0]], { beleg: 'kvit:alt', ...lokal(alt) }));
		expect(await im_vorrat()).toEqual({ Milch: '9 l' });
	});

	it('von Hand eingeräumt zählt nach der Kasse, ohne Uhrzeit nicht', async () => {
		await bestand({ Milch: [0, 'l'] });
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: 2, quelle: 'hand' });
		expect(kurz(await bon_abgleichen(bon([EINKAUF[0]])))).toEqual(['1 eingeraeumt? Milch 2 l (schon 2)']);
		expect(kurz(await bon_abgleichen(bon([EINKAUF[0]], { uhrzeit: null })))).toEqual(['1 bereit? Milch 2 l']);
	});

	it('gekocht, entnommen oder zurückgenommen ist nicht eingeräumt', async () => {
		await bestand({ Milch: [0, 'l'] });
		const [v] = await db.select().from(vorrat);
		const irrtum = await buchen({ vorratId: v.id, menge: 2, quelle: 'station' });
		await zuruecknehmen((irrtum as { buchung: { id: string } }).buchung.id);
		await buchen({ vorratId: v.id, menge: -1, quelle: 'station' });
		expect(kurz(await bon_abgleichen(bon([EINKAUF[0]])))).toEqual(['1 bereit? Milch 2 l']);
	});

	it('umgefüllt und gewogen, ehe der Bon kommt, zählt wie von Hand, danach nicht mehr', async () => {
		await bestand({ Mehl: [200, 'g'] });
		const [v] = await db.select().from(vorrat);
		await buchen({ vorratId: v.id, menge: 990, quelle: 'waage' });
		const b = bon([z(1, 'WEIZENMEHL', { name: 'Mehl', packung: { menge: 1, einheit: 'kg' } })]);
		expect(kurz((await bon_einraeumen(b)).posten)).toEqual(['1 gebucht Mehl 10 g (schon 990)']);
		await buchen({ vorratId: v.id, menge: 5, quelle: 'waage' });
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 gebucht Mehl 10 g (schon 990)']);
		expect(await im_vorrat()).toEqual({ Mehl: '1205 g' });
	});

	it('was die Liste schon eingeräumt hat, bleibt es auch, wenn der Bon wieder geht', async () => {
		await bestand({ Milch: [0, 'l'] });
		const p = (await posten_eintragen_mit_id('1 l Milch', undefined))!;
		await posten_umschalten(p.id, null, true);
		await liste_einraeumen(undefined);
		await bon_einraeumen(bon([EINKAUF[0]]));
		const davor = await db.select().from(kauf);
		expect(davor).toMatchObject([{ eingeraeumtDurch: 'liste', beleg: null }]);
		await bon_zuruecknehmen('kvit:1');
		expect(await db.select().from(kauf)).toEqual(davor);
		expect(await im_vorrat()).toEqual({ Milch: '1 l' });
	});

	it('von Hand eingeräumt und noch im Wagen: Die Liste räumt es kein zweites Mal ein', async () => {
		await bestand({ Milch: [0, 'l'] });
		const p = (await posten_eintragen_mit_id('2 l Milch', undefined))!;
		await posten_umschalten(p.id, null, true);
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: 2, quelle: 'hand' });
		await bon_einraeumen(bon([EINKAUF[0]]));
		expect(await auf_der_liste()).toEqual([]);
		await bon_zuruecknehmen('kvit:1');
		expect(await auf_der_liste()).toEqual(['✓Milch']);
		expect(await im_vorrat()).toEqual({ Milch: '2 l' });
	});
});

describe('Rückgängig', () => {
	it('stellt Vorrat, Liste und Käufe her, und danach geht es noch einmal', async () => {
		await bestand({ Milch: [1, 'l'], Spaghetti: [0, 'g'] });
		const milch = (await posten_eintragen_mit_id('2 l Milch', undefined))!;
		await posten_umschalten(milch.id, null, true);
		await posten_eintragen_mit_id('Spaghetti', undefined);
		await bon_einraeumen(bon(EINKAUF));
		expect(await auf_der_liste()).toEqual([]);

		expect(await bon_zuruecknehmen('kvit:1')).toEqual({ zurueckgenommen: 2 });
		expect(await im_vorrat()).toEqual({ Milch: '1 l', Spaghetti: '0 g' });
		expect(await auf_der_liste()).toEqual(['✓Milch', 'Spaghetti']);
		expect(await db.select({ d: kauf.eingeraeumtDurch, b: kauf.beleg, a: kauf.belegAngelegt }).from(kauf)).toEqual([{ d: null, b: null, a: false }]);
		expect(await bon_zuruecknehmen('kvit:1')).toEqual({ zurueckgenommen: 0 });

		// Die Namen bleiben gemerkt.
		expect(kurz(await bon_abgleichen(bon(EINKAUF))).slice(0, 2)).toEqual(['1 bereit Milch 2 l', '2 bereit Spaghetti 1000 g']);
		expect((await bon_einraeumen(bon(EINKAUF))).gebucht).toBe(2);
		expect(await im_vorrat()).toEqual({ Milch: '3 l', Spaghetti: '1000 g' });
	});

	it('nur angerechnet: Der Posten kommt zurück, die Buchung der Station bleibt', async () => {
		await bestand({ Milch: [0, 'l'] });
		await posten_eintragen_mit_id('Milch', undefined);
		await buchen({ vorratId: (await db.select().from(vorrat))[0].id, menge: 2, quelle: 'station' });
		await bon_einraeumen(bon([EINKAUF[0]]));
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([[], { Milch: '2 l' }]);
		await bon_zuruecknehmen('kvit:1');
		expect([await auf_der_liste(), await im_vorrat()]).toEqual([['Milch'], { Milch: '2 l' }]);
		expect(await db.select().from(kauf)).toEqual([]);
		expect(await db.select().from(bonDeckung)).toEqual([]);
	});

	it('einzeln im Vorrat zurückgenommen, lässt sich dieselbe Zeile wieder einräumen', async () => {
		await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'] });
		await posten_eintragen_mit_id('Milch', undefined);
		await bon_einraeumen(bon(EINKAUF));
		const [b] = await db.select().from(vorratBuchung).orderBy(asc(vorratBuchung.zeitpunkt));
		await zuruecknehmen(b.id);
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Milch: '0 l', Spaghetti: '1000 g' }, ['Milch']]);
		expect(kurz(await bon_abgleichen(bon(EINKAUF))).slice(0, 2)).toEqual(['1 bereit Milch 2 l', '2 gebucht Spaghetti 1000 g']);
		expect((await bon_einraeumen(bon(EINKAUF))).gebucht).toBe(1);
		expect(await im_vorrat()).toEqual({ Milch: '2 l', Spaghetti: '1000 g' });
	});
});

describe('Merken', () => {
	it('nimmt Neues auf, wenn es jemand sagt, und nicht noch einmal, wenn es jemand löscht', async () => {
		await bestand({ Brot: null });
		const b = bon(EINKAUF);
		expect(kurz(await bon_merken(b, 4, { lebensmittel: 'Brot', menge: '1 Stück', ort: 'kueche' }))[3]).toBe('4 bereit Brot 1 Stück');
		// Gemerkt heißt noch nicht eingeräumt.
		expect(await im_vorrat()).toEqual({});
		await bon_einraeumen(b);
		expect(await im_vorrat()).toEqual({ Brot: '1 Stück' });
		await zeile_loeschen((await db.select().from(vorrat))[0].id);
		expect(kurz(await bon_abgleichen(bon(EINKAUF, { beleg: 'kvit:2' })))[3]).toBe('4 neu? Brot 1 Stück');
	});

	it('Bananen je Kilo', async () => {
		await bestand({ Bananen: [0, 'Stück'] });
		await bon_merken(bon(EINKAUF), 3, { lebensmittel: 'Bananen', menge: '6 Stück' });
		expect(kurz(await bon_abgleichen(bon(EINKAUF)))[2]).toBe('3 bereit Bananen 6 Stück');
		expect(kurz(await bon_abgleichen(bon([z(1, 'BANANEN LOSE', { gewicht: 0.8 })], { beleg: 'kvit:2' })))).toEqual(['1 bereit Bananen 4 Stück']);
		// Eine einzelne kleine ist gerundet eine. Daraus darf nicht werden, dass zwanzig auf ein Kilo gehen.
		await bon_einraeumen(bon([z(1, 'BANANEN LOSE', { gewicht: 0.05 })], { beleg: 'kvit:3' }));
		expect(await im_vorrat()).toEqual({ Bananen: '1 Stück' });
		expect(kurz(await bon_abgleichen(bon([z(1, 'BANANEN LOSE', { gewicht: 1 })], { beleg: 'kvit:4' })))).toEqual(['1 bereit Bananen 5 Stück']);
	});

	it('ein Netz Zwiebeln ist nicht eine Zwiebel', async () => {
		const { Zwiebeln } = await bestand({ Zwiebeln: [2, 'Stück'] });
		await db.update(lebensmittel).set({ kategorie: 'obst-gemuese' }).where(eq(lebensmittel.id, Zwiebeln));
		const b = bon([z(1, 'ZWIEBELN 1KG', { name: 'Zwiebeln', packung: { menge: 1, einheit: 'kg' } })]);
		expect(kurz(await bon_abgleichen(b))).toEqual(['1 menge_fehlt? Zwiebeln – Stück']);
		expect(kurz(await bon_merken(b, 1, { lebensmittel: 'Zwiebeln', menge: '9 Stück' }))).toEqual(['1 bereit Zwiebeln 9 Stück']);
	});

	it('war es doch etwas anderes, gehört dem Bon nicht mehr, was er dafür angerechnet hat', async () => {
		await bestand({ Nudeln: [0, 'g'], Spaghetti: [0, 'g'] });
		const nudeln = (await db.select().from(vorrat).innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))).find((x) => x.lebensmittel.name === 'Nudeln')!;
		await posten_eintragen_mit_id('Nudeln', undefined);
		await buchen({ vorratId: nudeln.vorrat.id, menge: 500, quelle: 'station' });
		const b = bon([z(1, 'G&G SPAGHETTI', { name: 'Nudeln', packung: { menge: 500, einheit: 'g' } })]);
		await bon_einraeumen(b);
		expect(await db.select().from(bonDeckung)).toMatchObject([{ beleg: 'kvit:1', nr: 1, menge: 500, zaehlt: 500 }]);
		expect(await auf_der_liste()).toEqual([]);
		await bon_merken(b, 1, { lebensmittel: 'Spaghetti', menge: '500 g' });
		expect(await db.select().from(bonDeckung)).toEqual([]);
		expect(await auf_der_liste()).toEqual(['Nudeln']);
	});

	it('was nie in den Vorrat soll, bleibt draußen, bis jemand es anders sagt', async () => {
		await bestand({ Blumen: [1, 'Stück'] });
		expect(kurz(await bon_abgleichen(bon([EINKAUF[4]])))).toEqual(['5 bereit? Blumen 1 Stück']);
		expect(kurz(await bon_merken(bon([EINKAUF[4]]), 5, { lebensmittel: null }))).toEqual(['5 ohne – – –']);
		expect((await bon_einraeumen(bon([EINKAUF[4]]))).gebucht).toBe(0);
		expect(kurz(await bon_merken(bon([EINKAUF[4]]), 5, { lebensmittel: 'Blumen', menge: '1 Stück' }))).toEqual(['5 bereit Blumen 1 Stück']);
	});

	it('berichtigt, was schon eingeräumt ist, samt Liste und Kauf', async () => {
		const ids = await bestand({ Nudeln: [0, 'g'], Spaghetti: [0, 'g'] });
		await posten_eintragen_mit_id('Nudeln', undefined);
		await posten_eintragen_mit_id('Spaghetti', undefined);
		const b = bon([z(1, 'G&G SPAGHETTI', { name: 'Nudeln', packung: { menge: 500, einheit: 'g' } })]);
		await bon_einraeumen(b);
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Nudeln: '500 g', Spaghetti: '0 g' }, ['Spaghetti']]);
		expect(kurz(await bon_merken(b, 1, { lebensmittel: 'spaghetti', menge: '500 g' }))).toEqual(['1 gebucht Spaghetti 500 g']);
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Nudeln: '0 g', Spaghetti: '500 g' }, ['Nudeln']]);
		expect((await db.select().from(kauf)).map((k) => k.lebensmittelId)).toEqual([ids.Spaghetti]);
		// Doch gar nicht für den Vorrat: Dann kommt es dort wieder heraus. Gekauft sind die Spaghetti trotzdem.
		await bon_merken(b, 1, { lebensmittel: null });
		expect([await im_vorrat(), await auf_der_liste()]).toEqual([{ Nudeln: '0 g', Spaghetti: '0 g' }, ['Nudeln']]);
		expect(await db.select().from(kauf)).toMatchObject([{ lebensmittelId: ids.Spaghetti, beleg: 'kvit:1', eingeraeumtAm: null }]);
		await bon_zuruecknehmen('kvit:1');
		expect([await auf_der_liste(), await db.select().from(kauf)]).toEqual([['Nudeln', 'Spaghetti'], []]);
	});

	it('ein vertippter Name bleibt nicht als Lebensmittel zurück', async () => {
		const b = bon([EINKAUF[3]]);
		await bon_merken(b, 4, { lebensmittel: 'Brto', menge: '1 Stück' });
		await bon_merken(b, 4, { lebensmittel: 'Brot', menge: '1 Stück' });
		expect((await db.select().from(lebensmittel)).map((l) => l.name)).toEqual(['Brot']);
	});

	it('vergisst es wieder, samt dem Lebensmittel, das nur dafür angelegt war', async () => {
		await bestand({ Milch: [0, 'l'] });
		const b = bon(EINKAUF);
		const davor = kurz(await bon_abgleichen(b));
		await bon_merken(b, 4, { lebensmittel: 'Krustenbrot', menge: '1 Stück' });
		await bon_merken(b, 1, { lebensmittel: null });
		await bon_vergessen(b, 4);
		expect(kurz(await bon_vergessen(b, 1))).toEqual(davor);
		expect(kurz(await bon_vergessen(b, 1))).toEqual(davor);
		expect((await db.select().from(lebensmittel)).map((l) => l.name)).toEqual(['Milch']);
		// In einem anderen Laden bleibt es gemerkt, und Eingeräumtes bleibt eingeräumt.
		await bon_merken(bon(EINKAUF, { laden: 'ALDI' }), 1, { lebensmittel: 'Milch', menge: '4 l' });
		await bon_einraeumen(b);
		expect(kurz(await bon_vergessen(b, 1))[0]).toBe('1 gebucht Milch 4 l');
		expect(await im_vorrat()).toEqual({ Milch: '4 l' });
		expect((await db.select().from(bonName)).map((n) => n.laden)).toEqual(['ALDI']);
		await expect(bon_vergessen(b, 99)).rejects.toThrow('Diese Zeile gibt es auf dem Bon nicht.');
	});

	it('sagt, was nicht geht', async () => {
		await expect(bon_merken(bon(EINKAUF), 99, { lebensmittel: 'Milch', menge: '1 l' })).rejects.toThrow('Diese Zeile gibt es auf dem Bon nicht.');
		for (const menge of ['', 'viel', '0 g', '-1 l']) await expect(bon_merken(bon(EINKAUF), 1, { lebensmittel: 'Milch', menge })).rejects.toThrow('Bitte Menge und Einheit angeben');
		await expect(bon_merken(bon(EINKAUF), 1, { lebensmittel: '  ', menge: '1 l' })).rejects.toThrow('Bitte ein Lebensmittel angeben.');
		expect(await db.select().from(lebensmittel)).toEqual([]);
	});
});

describe('Drumherum', () => {
	it('Zusammenführen nimmt die gemerkten Namen mit', async () => {
		const { Milch, 'H-Milch': h } = await bestand({ Milch: [0, 'l'], 'H-Milch': [0, 'l'] });
		await bon_merken(bon(EINKAUF), 1, { lebensmittel: 'H-Milch', menge: '2 l' });
		await lebensmittel_zusammenfuehren(h, Milch, null);
		expect(kurz(await bon_abgleichen(bon(EINKAUF)))[0]).toBe('1 bereit Milch 2 l');
	});

	it('ein entfernter Lagerort nimmt sie mit', async () => {
		const keller = await lagerort_anlegen('Keller');
		await bon_merken(bon(EINKAUF), 4, { lebensmittel: 'Brot', menge: '1 Stück', ort: keller.schluessel });
		await lagerort_entfernen(keller.schluessel);
		expect((await db.select().from(bonName))[0].ort).toBeNull();
		expect((await bon_abgleichen(bon(EINKAUF)))[3]).toMatchObject({ stand: 'bereit', ort: 'kueche' });
	});
});

/* ------------------------------------------------------------------ */
/* Von außen                                                           */
/* ------------------------------------------------------------------ */

const als_eingabe = (b: Bon) => ({ ...b, zeilen: b.zeilen.map((x) => ({ ...x })) });

describe('Befehle', () => {
	it('der ganze Weg mit einem Schlüssel für den Haushalt', async () => {
		await bestand({ Milch: [0, 'l'], Bananen: [0, 'Stück'] });
		const bo = await person('Bo');
		const token = (await system_schluessel_anlegen('Kvit')).klartext;
		expect((await geht(token, 'kassenbon.wissen')).lebensmittel.map((l: { name: string }) => l.name)).toEqual(['Bananen', 'Milch']);
		const e = als_eingabe(bon(EINKAUF));
		expect(await geht(token, 'kassenbon.abgleichen', e)).toMatchObject({ posten: { length: 5 }, eingeraeumt: false });
		expect(gezeigt['kassenbon.abgleichen']).toContain('1 | Milch | 2 l | kommt dazu, vermutet');
		expect((await geht(token, 'kassenbon.merken', { ...e, nr: 3, lebensmittel: 'Bananen', menge: '6 Stück' })).posten[2]).toMatchObject({ stand: 'bereit', menge: 6 });
		expect([await person_nach_namen(' BO '), await person_nach_namen('niemand'), await person_nach_namen(null)]).toEqual([bo.id, null, null]);
		expect(await geht(token, 'kassenbon.einraeumen', { ...e, person: 'bo' })).toMatchObject({ gebucht: 2, zeilen: [1, 3], eingeraeumt: true });
		expect((await db.select().from(vorratBuchung)).map((b) => [b.quelle, b.benutzerId])).toEqual([['bon', bo.id], ['bon', bo.id]]);
		expect(await geht(token, 'kassenbon.zuruecknehmen', { beleg: e.beleg, zeilen: [3] })).toEqual({ zurueckgenommen: 1 });
		expect((await geht(token, 'kassenbon.abgleichen', e)).eingeraeumt).toBe(true);
		expect(await geht(token, 'kassenbon.zuruecknehmen', { beleg: e.beleg })).toEqual({ zurueckgenommen: 1 });
		expect((await geht(token, 'kassenbon.abgleichen', e)).eingeraeumt).toBe(false);
		await db.update(benutzer).set({ entferntAm: new Date() }).where(eq(benutzer.id, bo.id));
		expect(await person_nach_namen('bo')).toBeNull();
	});

	it('im Journal steht, wer getippt hat, nicht wem der Schlüssel gehört', async () => {
		await bestand({ Milch: [0, 'l'], Spaghetti: [0, 'g'] });
		const [anna, bo] = [await person('anna'), await person('bo')];
		const token = (await schluessel_anlegen(anna.id, 'Kvit', 'haushalt')).klartext;
		const e = als_eingabe(bon(EINKAUF));
		await geht(token, 'kassenbon.einraeumen', { ...e, zeilen: [e.zeilen[0]], person: 'bo' });
		await geht(token, 'kassenbon.einraeumen', { ...e, zeilen: [e.zeilen[1]] });
		expect((await db.select().from(vorratBuchung).orderBy(asc(vorratBuchung.zeitpunkt))).map((b) => b.benutzerId)).toEqual([bo.id, anna.id]);
	});

	it('krumme Eingaben: 400 mit einem Satz, und nichts ist gebucht', async () => {
		await bestand({ Milch: [0, 'l'] });
		const token = (await system_schluessel_anlegen('Kvit')).klartext;
		const e = als_eingabe(bon([EINKAUF[0]]));
		for (const [falsch, satz] of [
			[{ ...e, uhrzeit: '25:00' }, 'HH:MM'],
			[{ ...e, tag: '2026-02-30' }, 'gültiger Tag'],
			[{ ...e, tag: '2062-12-20' }, 'liegt in der Zukunft'],
			[{ ...e, zeilen: [e.zeilen[0], e.zeilen[0]] }, 'eigene „nr“'],
			[{ ...e, zeilen: [{ ...e.zeilen[0], anzahl: 0 }] }, 'mindestens 1'],
			[{ ...e, zeilen: [{ ...e.zeilen[0], gewicht: -1 }] }, 'mindestens'],
			[{ ...e, zeilen: [] }, 'nicht leer']
		] as const) {
			const r = await befehl(token, 'kassenbon.einraeumen', falsch);
			expect([r.status, r.daten.fehler]).toEqual([400, expect.stringContaining(satz)]);
		}
		expect(await im_vorrat()).toEqual({ Milch: '0 l' });
	});
});

describe('Verbindung mit Kvit', () => {
	const melden = async (token: string | null, koerper: unknown) => {
		const t = token ? await schluessel_aufloesen(token) : null;
		const locals = t ? { benutzer: t.benutzer ?? undefined, apiSystem: t.system ? { id: t.id, name: t.name } : undefined, apiBereich: t.bereich, apiSchluessel: t.herkunft } : { benutzer: await person('sitzung') };
		const r = await verbund_post({ request: new Request('http://styr.test', { method: 'POST', body: JSON.stringify(koerper) }), locals } as never);
		return { status: r.status, daten: await r.json() };
	};
	const ANGEBOT = { app: 'kvit', url: 'https://kvit.example.net/', instanz_id: 'k-1' };

	it.each([
		['http://local-kvit:3000', null, '/config/app/local_kvit/info'],
		['http://8a37b347-kvit:3000', 'http://8a37b347-kvit:3000', '/config/app/8a37b347_kvit/info'],
		['http://local-kvit:3000', 'https://kvit.example.net', 'https://kvit.example.net'],
		['http://local-kvit.haus.lan:3000', null, 'http://local-kvit.haus.lan:3000']
	])('öffnet Kvit aus der Seitenleiste über eine erreichbare Adresse (%s, %s)', async (url, link, ziel) => {
		const anna = await person('anna');
		const { klartext } = await schluessel_anlegen(anna.id, 'Kvit', 'haushalt');
		expect((await melden(klartext, { ...ANGEBOT, url, link })).status).toBe(200);
		const locals = { benutzer: anna, ingressPfad: '/api/hassio_ingress/test' };
		expect(await verbindungen_laden({ locals } as never)).toMatchObject({ kvit: { url, link: ziel } });
	});

	it('meldet sich an, steht in den Einstellungen und lässt sich dort trennen', async () => {
		const anna = await person('anna');
		const { id, klartext } = await schluessel_anlegen(anna.id, 'Kvit', 'haushalt');
		const r = await melden(klartext, ANGEBOT);
		expect([r.status, r.daten.app, r.daten.funktionen.kassenbons]).toEqual([200, 'styr', true]);
		expect((await verbindungen_laden({ locals: { benutzer: anna } } as never)) as object).toMatchObject({ kvit: { url: 'https://kvit.example.net' } });
		expect(await (await verbund_get({ locals: { benutzer: anna } } as never)).json()).toMatchObject({ kvit: { stand: 'verbunden', url: 'https://kvit.example.net' }, pleje: { stand: 'aus' } });

		const request = new Request('http://styr.test/', { method: 'POST', body: new URLSearchParams() });
		await (einstellungen as Record<string, (e: unknown) => unknown>).kvit_trennen({ request, locals: { benutzer: anna } });
		expect(await kvit_lesen()).toBeNull();
		expect(await db.select().from(apiSchluessel).where(eq(apiSchluessel.id, id))).toEqual([]);
		expect(await schluessel_aufloesen(klartext)).toBeNull();
	});

	it('Kvit trennt selbst; ein widerrufener Schlüssel nimmt die Verbindung mit', async () => {
		const anna = await person('anna');
		const eins = await schluessel_anlegen(anna.id, 'Kvit', 'haushalt');
		await melden(eins.klartext, ANGEBOT);
		const r = await verbund_delete({ params: { app: 'kvit' }, locals: { benutzer: anna } } as never);
		expect(await r.json()).toEqual({ app: 'kvit', getrennt: true });
		expect(await db.select().from(verbindung)).toEqual([]);

		const zwei = await schluessel_anlegen(anna.id, 'Kvit', 'haushalt');
		await melden(zwei.klartext, ANGEBOT);
		// Mit einem neuen Schlüssel noch einmal verbunden: Der alte ist abgelöst.
		const drei = await schluessel_anlegen(anna.id, 'Kvit', 'haushalt');
		await melden(drei.klartext, ANGEBOT);
		await melden(drei.klartext, ANGEBOT);
		expect([await schluessel_aufloesen(zwei.klartext), await schluessel_aufloesen(drei.klartext)]).toEqual([null, expect.anything()]);
		await schluessel_widerrufen(drei.id, anna.id);
		expect(await kvit_lesen()).toBeNull();
	});

	it('nur mit einem Schlüssel und einer Adresse, und Pleje bleibt davon unberührt', async () => {
		const anna = await person('anna');
		await db.insert(verbindung).values({ app: 'pleje', url: 'https://pleje.example.net', schluessel: 'pleje_x' });
		const { klartext: fuer_pleje } = await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje' });
		expect((await melden(null, ANGEBOT)).status).toBe(403);
		const { klartext } = await schluessel_anlegen(anna.id, 'Kvit', 'haushalt');
		expect((await melden(klartext, { ...ANGEBOT, url: 'kein ort' })).status).toBe(400);
		await melden(klartext, ANGEBOT);
		expect((await aktion(einstellungen as never, 'kvit_trennen'))?.status).toBe(401);
		await verbund_delete({ params: { app: 'kvit' }, locals: { benutzer: anna } } as never);
		expect((await db.select().from(verbindung)).map((v) => v.app)).toEqual(['pleje']);
		expect(await schluessel_aufloesen(fuer_pleje)).not.toBeNull();
	});
});
