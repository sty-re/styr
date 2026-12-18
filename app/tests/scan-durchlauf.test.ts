/**
 * Scan-Durchlauf mit 60 Artikeln (2026-12-07). Jeder Artikel geht den
 * ganzen Weg, den er an der Station im HWR geht:
 *
 *   Scanner tippt (amerikanische Tastencodes, deutsches Gerät)
 *   → ScanLeser setzt den Scan zusammen
 *   → code_lesen() erkennt die Art
 *   → DoppelSperre lässt die Nachlesung liegen
 *   → Aktion `scan` der Stationsseite (mit Open Food Facts)
 *   → Aktion `zuordnen` beim ersten Mal
 *   → Buchung im Vorrat, Entnahme, Rückgängig.
 *
 * Open Food Facts ist durch einen falschen Abruf ersetzt, der aus dem
 * Katalog unten antwortet – nichts geht ins Netz.
 *
 * Gemischt sind EAN-13, EAN-8, UPC-A, GS1 Digital Link, GS1-Elementfolgen
 * mit GS und Hauscodes; einige Artikel kennt Open Food Facts nicht und
 * bekommen ihren Namen von Hand.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { lebensmittel, produkt, vorrat, vorratBuchung } from '#lib/server/db/schema';
import { code_lesen, DoppelSperre, gtin_anzeigen, ScanLeser, zeichen_von_taste, type Taste } from '#lib/scan';
import { GS } from '#lib/gs1';
import { mit_pruefziffer } from '#lib/strichcode';
import { drossel_leeren, off_setzen } from '#lib/server/open_food_facts';
import { hauscode_anlegen } from '#lib/server/codes';
import { station_rueckgaengig, type ScanErgebnis } from '#lib/server/station';
import { aktion, leeren } from './hilfe';
import { actions as station_seite } from '../src/routes/vorrat/station/+page.server';

/* ------------------------------------------------------------------ */
/* Falsches Open Food Facts                                            */
/* ------------------------------------------------------------------ */

const off = vi.hoisted(() => ({
	/** Code wie Open Food Facts ihn sieht (EAN-13, EAN-8, UPC-A) → Produkt. */
	produkte: new Map<string, Record<string, string>>(),
	/** Jede Anfrage, in der Reihenfolge. */
	gefragt: [] as string[]
}));

vi.mock('../src/lib/server/abruf.ts', async (original) => {
	const echt = await original<typeof import('../src/lib/server/abruf')>();
	return {
		...echt,
		holen: async (url: URL) => {
			const treffer = /^\/api\/v3\/product\/(\d+)\.json$/.exec(url.pathname);
			if (url.hostname !== 'world.openfoodfacts.org' || !treffer) throw new echt.AbrufFehler('nicht im Test', 500);
			off.gefragt.push(treffer[1]);
			const p = off.produkte.get(treffer[1]);
			if (!p) throw new echt.AbrufFehler('unbekannt', 404);
			return {
				daten: new TextEncoder().encode(JSON.stringify({ status: 'success', product: p })),
				url
			};
		}
	};
});

/* ------------------------------------------------------------------ */
/* Katalog                                                             */
/* ------------------------------------------------------------------ */

type Art = 'ean13' | 'ean8' | 'upca' | 'digital_link' | 'elementfolge' | 'haus';

type Artikel = {
	/** Bei Open Food Facts: Produktname. Sonst der Name, den man von Hand eintippt. */
	name: string;
	marke: string | null;
	packung: string | null;
	/** Was ein Scan bucht. */
	je_scan: string;
	art: Art;
	/** false: Open Food Facts kennt den Code nicht. */
	bei_off: boolean;
};

// prettier-ignore
const LISTE: [string, string | null, string | null, string, Art, boolean][] = [
	['Vollmilch', 'Weihenstephan', '1 l', '1 Packung', 'ean13', true],
	['Butter', 'Kerrygold', '250 g', '1 Packung', 'ean13', true],
	['Gouda jung', 'Milram', '400 g', '1 Packung', 'ean13', true],
	['Naturjoghurt', 'Andechser', '500 g', '1 Becher', 'ean13', true],
	['Schlagsahne', 'Bärenmarke', '200 g', '1 Becher', 'ean13', true],
	['Quark vom Hofladen', null, null, '1 Becher', 'ean13', false],
	['Spaghetti', 'Barilla', '500 g', '1 Packung', 'ean13', true],
	['Penne Rigate', 'Barilla', '500 g', '1 Packung', 'ean13', true],
	['Basmatireis', 'Oryza', '1 kg', '1 Packung', 'ean13', true],
	['Weizenmehl Type 405', 'Aurora', '1 kg', '1 Packung', 'ean13', true],
	['Zucker', 'Südzucker', '1 kg', '1 Packung', 'ean13', true],
	['Tomaten gehackt', 'Mutti', '400 g', '1 Dose', 'ean13', true],
	['Kichererbsen', 'Bonduelle', '400 g', '1 Dose', 'ean13', true],
	['Kokosmilch', 'Aroy-D', '400 ml', '1 Dose', 'ean13', true],
	['Thunfisch in Wasser', 'Saupiquet', '185 g', '1 Dose', 'ean13', true],
	['Erdnussbutter', 'Calvé', '350 g', '1 Glas', 'ean13', true],
	['Nuss-Nougat-Creme', 'Nutella', '450 g', '1 Glas', 'ean13', true],
	['Honig vom Imker', null, null, '1 Glas', 'ean13', false],
	['Haferflocken', 'Kölln', '500 g', '1 Packung', 'ean13', true],
	['Schokomüsli', 'Seitenbacher', '750 g', '1 Packung', 'ean13', true],
	['Cornflakes', "Kellogg's", '375 g', '1 Packung', 'ean13', true],
	['Knäckebrot', 'Wasa', '275 g', '1 Packung', 'ean13', true],
	['Zwieback', 'Brandt', '225 g', '1 Packung', 'ean13', true],
	['Apfelsaft naturtrüb', 'Hohes C', '1 l', '1 Flasche', 'ean13', true],
	['Orangensaft', 'Valensina', '1 l', '1 Flasche', 'ean13', true],
	['Mineralwasser still', 'Gerolsteiner', '0,75 l', '1 Flasche', 'ean13', true],
	['Kaffee ganze Bohne', 'Dallmayr', '1 kg', '1 Packung', 'ean13', true],
	['Schwarzer Tee', 'Teekanne', '20 Beutel', '1 Packung', 'ean13', true],
	['Kakaopulver', 'Kaba', '400 g', '1 Dose', 'ean13', true],
	['Holunderblütensirup', null, null, '1 Flasche', 'ean13', false],
	['Olivenöl nativ extra', 'Bertolli', '0,5 l', '1 Flasche', 'ean13', true],
	['Sonnenblumenöl', 'Thomy', '1 l', '1 Flasche', 'ean13', true],
	['Balsamico', 'Mazzetti', '250 ml', '1 Flasche', 'ean13', true],
	['Senf mittelscharf', 'Löwensenf', '250 ml', '1 Tube', 'ean13', true],
	['Tomatenketchup', 'Heinz', '500 ml', '1 Flasche', 'ean13', true],
	['Mayonnaise', 'Hellmann’s', '250 ml', '1 Tube', 'ean13', true],
	['Gemüsebrühe', 'Knorr', '7 Würfel', '1 Packung', 'ean13', true],
	['Paniermehl', 'Ja!', '400 g', '1 Packung', 'ean13', true],
	['Backpulver', 'Dr. Oetker', '4 x 15 g', '1 Packung', 'ean13', true],
	['Vanillezucker', 'Dr. Oetker', '8 g', '1 Packung', 'ean13', true],
	['Kaugummi Spearmint', "Wrigley's", '14 g', '1 Packung', 'ean8', true],
	['Pfefferminzbonbons', null, null, '1 Packung', 'ean8', false],
	['Goldbären', 'Haribo', '200 g', '1 Packung', 'ean8', true],
	['Vollmilchschokolade', 'Ritter Sport', '100 g', '1 Tafel', 'ean8', true],
	['Salzstangen', 'Lorenz', '250 g', '1 Packung', 'ean8', true],
	['Erdnüsse geröstet', 'ültje', '200 g', '1 Packung', 'ean8', true],
	['Cheddar', 'Tillamook', '226 g', '1 Packung', 'upca', true],
	['Ahornsirup', 'Maple Joe', '250 ml', '1 Flasche', 'upca', true],
	['Bagels', null, null, '1 Packung', 'upca', false],
	['Tortilla Chips', 'Old El Paso', '185 g', '1 Packung', 'upca', true],
	['Eier Freiland', 'Landkost', '10 Stück', '10 Stück', 'digital_link', true],
	['Bananen', 'Edeka Bio', '1 kg', '1 Packung', 'digital_link', true],
	['Frischkäse', 'Philadelphia', '175 g', '1 Packung', 'digital_link', true],
	['Mozzarella', 'Galbani', '125 g', '1 Packung', 'digital_link', true],
	['Hähnchenbrust', 'Wiesenhof', '400 g', '400 g', 'elementfolge', true],
	['Lachsfilet', 'Followfood', '250 g', '250 g', 'elementfolge', true],
	['Hackfleisch gemischt', 'Gut Ponholz', '500 g', '500 g', 'elementfolge', true],
	['Bauernbrot', null, null, '1 Stück', 'haus', false],
	['Eier vom Hof', null, null, '6 Stück', 'haus', false],
	['Erdbeermarmelade', null, null, '1 Glas', 'haus', false]
];

const katalog: Artikel[] = LISTE.map(([name, marke, packung, je_scan, art, bei_off]) => ({
	name,
	marke,
	packung,
	je_scan,
	art,
	bei_off
}));

/** Erfundene, aber gültige Codes (richtige Prüfziffer), je Artikel einer. */
function codes_fuer(i: number, a: Artikel): { gedruckt: string; gtin: string } {
	const ean13 = mit_pruefziffer('40' + String(1_000_000_000 + i * 7919).slice(-10));
	const g14 = '0' + ean13;
	switch (a.art) {
		case 'ean13':
			return { gedruckt: ean13, gtin: g14 };
		case 'ean8': {
			const ean8 = mit_pruefziffer('40' + String(10_000 + i * 37).slice(-5));
			return { gedruckt: ean8, gtin: ean8.padStart(14, '0') };
		}
		case 'upca': {
			const upc = mit_pruefziffer('07' + String(100_000_000 + i * 1013).slice(-9));
			return { gedruckt: upc, gtin: upc.padStart(14, '0') };
		}
		case 'digital_link':
			return { gedruckt: `https://id.gs1.org/01/${g14}/10/LOT${i}?17=271231`, gtin: g14 };
		case 'elementfolge':
			return { gedruckt: `01${g14}10CH${i}${GS}17271231`, gtin: g14 };
		case 'haus':
			return { gedruckt: '', gtin: '' }; // vergibt Styr beim Anlegen
	}
}

const artikel = katalog.map((a, i) => ({ ...a, ...codes_fuer(i, a), lebensmittelId: '' }));

/* ------------------------------------------------------------------ */
/* Scanner                                                             */
/* ------------------------------------------------------------------ */

/**
 * Zeichen → Taste, aus der echten Übersetzung gebaut. `key` ist bewusst
 * Unsinn: Ein deutsch eingestelltes Gerät meldet für die Taste ein
 * anderes Zeichen, Styr darf nur `code` und `shiftKey` lesen.
 */
const TASTEN = (() => {
	const codes = [
		...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
		...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((b) => `Key${b}`),
		'Minus', 'Equal', 'Slash', 'Semicolon', 'Period', 'Comma', 'Quote',
		'BracketLeft', 'BracketRight', 'Backslash', 'Backquote', 'Space'
	];
	const karte = new Map<string, Taste>();
	for (const code of codes)
		for (const shiftKey of [false, true]) {
			const t: Taste = { code, key: 'ö', shiftKey, ctrlKey: false, altKey: false, metaKey: false };
			const z = zeichen_von_taste(t);
			if (z && !karte.has(z)) karte.set(z, t);
		}
	karte.set(GS, { code: 'BracketRight', key: 'ä', shiftKey: false, ctrlKey: true, altKey: false, metaKey: false });
	return karte;
})();

/** Der Scanner „tippt“ den Code, 6 ms je Taste, und schließt mit Enter. */
function scanner(leser: ScanLeser, text: string, start: number): { gelesen: string | null; ende: number } {
	let t = start;
	for (const z of text) {
		const taste = TASTEN.get(z);
		if (!taste) throw new Error(`Kein Tastencode für ${JSON.stringify(z)}`);
		expect(leser.taste(taste, t)).toBeNull();
		t += 6;
	}
	const gelesen = leser.taste({ code: 'Enter', key: 'Enter', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }, t);
	return { gelesen, ende: t };
}

/* ------------------------------------------------------------------ */
/* Station                                                             */
/* ------------------------------------------------------------------ */

let nr = 0;
const neuer_schluessel = () => `durchlauf-${++nr}-${Math.random().toString(36).slice(2, 10)}`;

async function station_scan(code: string, felder: Record<string, string> = {}): Promise<ScanErgebnis> {
	drossel_leeren(); // zwischen zwei Artikeln vergeht im HWR mehr als eine Sekunde
	const r = await aktion(station_seite, 'scan', { code, schluessel: neuer_schluessel(), ...felder });
	if (!r || !('ergebnis' in r)) throw new Error(`Aktion scan lehnt ${code} ab: ${JSON.stringify(r?.data ?? r)}`);
	return r.ergebnis;
}

function gebucht(r: ScanErgebnis) {
	if (r.art !== 'gebucht') throw new Error(`erwartet gebucht, war ${r.art}: ${JSON.stringify(r)}`);
	return r;
}

const menge_je_scan = (je: string) => Number(je.split(' ')[0]);

/** Was die Station aus einem Text macht – ab dem Scanner bis vor die Aktion. */
const leser = new ScanLeser();
const sperre = new DoppelSperre();
let uhr = 1_000_000;

function lesen_wie_die_station(a: (typeof artikel)[number]) {
	uhr += 5000; // nächste Packung
	const { gelesen, ende } = scanner(leser, a.gedruckt, uhr);
	expect(gelesen, 'Scanner liefert den Text unverstümmelt').toBe(a.gedruckt);
	const g = code_lesen(gelesen!);
	expect(g).toEqual({
		art: 'produkt',
		gtin: a.gtin,
		quelle: a.art === 'ean13' || a.art === 'ean8' || a.art === 'upca' ? 'ean' : a.art
	});
	if (g.art !== 'produkt') throw new Error();
	expect(sperre.neu(g.gtin, g.quelle, ende), 'erster Scan zählt').toBe(true);
	// Der Präsentationsscanner liest dieselbe Packung 250 ms später nach.
	const nach = scanner(leser, a.gedruckt, ende + 250);
	expect(sperre.neu(g.gtin, g.quelle, nach.ende), 'Nachlesung zählt nicht').toBe(false);
	uhr = nach.ende;
	return g.gtin;
}

/* ------------------------------------------------------------------ */
/* Durchlauf                                                           */
/* ------------------------------------------------------------------ */

beforeAll(async () => {
	off_setzen(true);
	await leeren();
	drossel_leeren();
	for (const a of artikel) {
		if (a.art === 'haus') {
			const [l] = await db.insert(lebensmittel).values({ name: a.name, standardEinheit: a.je_scan.split(' ')[1] }).returning();
			const p = await hauscode_anlegen({ lebensmittelId: l.id, menge: menge_je_scan(a.je_scan), einheit: a.je_scan.split(' ')[1] });
			a.gedruckt = p.code;
			a.gtin = p.code;
			continue;
		}
		if (a.bei_off)
			off.produkte.set(gtin_anzeigen(a.gtin), {
				product_name_de: a.name,
				...(a.marke ? { brands: `${a.marke}, Testhandel` } : {}),
				...(a.packung ? { quantity: a.packung } : {})
			});
	}
});

describe('Katalog', () => {
	it('hat mindestens 50 Artikel, jeden Code nur einmal und alle Arten', () => {
		expect(artikel.length).toBeGreaterThanOrEqual(50);
		expect(new Set(artikel.map((a) => a.gtin)).size).toBe(artikel.length);
		expect(new Set(artikel.map((a) => a.art))).toEqual(new Set(['ean13', 'ean8', 'upca', 'digital_link', 'elementfolge', 'haus']));
	});
});

describe('Einräumen: jeder Artikel einmal neu, dann × 2', () => {
	it.each(artikel.map((a) => [a.name, a] as const))('%s', async (_name, a) => {
		const gtin = lesen_wie_die_station(a);
		const je = menge_je_scan(a.je_scan);

		const erster = await station_scan(gtin, { richtung: 'ein' });
		let id: string;
		if (a.art === 'haus') {
			// Hauscodes sind beim Anlegen schon zugeordnet: gleich gebucht.
			const b = gebucht(erster);
			expect(b.buchung.name).toBe(a.name);
			id = b.buchung.lebensmittelId;
		} else {
			expect(erster.art).toBe('unbekannt');
			if (erster.art !== 'unbekannt') throw new Error();
			const p = erster.produkt;
			expect(p.code).toBe(gtin_anzeigen(gtin));
			if (a.bei_off) {
				expect(p.bezeichnung).toBe(a.name);
				expect(p.marke).toBe(a.marke);
				expect(p.packung).not.toBeNull();
				expect(p.neuerName).not.toBe('');
			} else {
				expect(p.bezeichnung).toBeNull();
				expect(p.neuerName).toBe('');
			}
			const name = p.neuerName || a.name;
			const z = await aktion(station_seite, 'zuordnen', {
				produkt: p.id,
				neuer_name: name,
				je_scan: a.je_scan,
				schluessel: neuer_schluessel(),
				richtung: 'ein'
			});
			const b = gebucht(z.ergebnis);
			expect(b.buchung.name).toBe(name);
			expect(b.buchung.jetzt).toBe(je);
			id = b.buchung.lebensmittelId;
		}
		a.lebensmittelId = id;

		// Ein Sechserpack mit „× 2“ von der Befehlskarte.
		const zweiter = gebucht(await station_scan(gtin, { richtung: 'ein', faktor: '2' }));
		expect(zweiter.buchung.lebensmittelId).toBe(id);
		expect(zweiter.buchung.richtung).toBe('ein');
		expect(zweiter.buchung.jetzt).toBe(3 * je);
	});
});

describe('Entnehmen im Ruhezustand: jeder Artikel einmal', () => {
	it.each(artikel.map((a) => [a.name, a] as const))('%s', async (_name, a) => {
		const gtin = lesen_wie_die_station(a);
		const r = gebucht(await station_scan(gtin)); // richtung auto
		expect(r.buchung.richtung).toBe('aus');
		expect(r.buchung.lebensmittelId).toBe(a.lebensmittelId);
		expect(r.buchung.jetzt).toBe(2 * menge_je_scan(a.je_scan));
		expect(r.runde).toBe(false);
	});
});

describe('Bestand nach dem Durchlauf', () => {
	it('jeder Artikel hat ein eigenes Lebensmittel und eine Zeile im HWR mit 2 × je Scan', async () => {
		expect(new Set(artikel.map((a) => a.lebensmittelId)).size).toBe(artikel.length);
		const zeilen = await db.select().from(vorrat);
		expect(zeilen).toHaveLength(artikel.length);
		for (const a of artikel) {
			const z = zeilen.filter((v) => v.lebensmittelId === a.lebensmittelId);
			expect(z, a.name).toHaveLength(1);
			expect(z[0].menge, a.name).toBe(2 * menge_je_scan(a.je_scan));
			expect(z[0].ort, a.name).toBe('hwr');
		}
	});

	it('das Journal hat je Artikel drei Buchungen, alle von der Station', async () => {
		const b = await db.select().from(vorratBuchung);
		expect(b).toHaveLength(3 * artikel.length);
		expect(new Set(b.map((x) => x.quelle))).toEqual(new Set(['station']));
		expect(b.filter((x) => x.menge < 0)).toHaveLength(artikel.length);
	});

	it('jeder Code ist genau einmal als Produkt gespeichert und zugeordnet', async () => {
		const p = await db.select().from(produkt);
		expect(p).toHaveLength(artikel.length);
		expect(p.every((x) => x.lebensmittelId)).toBe(true);
		const offen = artikel.filter((a) => a.art !== 'haus' && a.bei_off);
		for (const a of offen) {
			const [x] = p.filter((y) => y.code === a.gtin);
			expect(x, a.name).toMatchObject({ nachschlag: 'gefunden', bezeichnung: a.name });
		}
	});

	it('Open Food Facts wurde je Strichcode genau einmal gefragt, nie nach einem Hauscode', () => {
		const strichcodes = artikel.filter((a) => a.art !== 'haus').map((a) => gtin_anzeigen(a.gtin));
		expect([...off.gefragt].sort()).toEqual([...strichcodes].sort());
	});
});

describe('Sonderfälle an der Station', () => {
	it('derselbe Scan zweimal gesendet (Netz wackelt) bucht einmal', async () => {
		const a = artikel[0];
		const schluessel = neuer_schluessel();
		const r1 = gebucht((await aktion(station_seite, 'scan', { code: a.gtin, schluessel, richtung: 'aus' })).ergebnis);
		const r2 = gebucht((await aktion(station_seite, 'scan', { code: a.gtin, schluessel, richtung: 'aus' })).ergebnis);
		expect(r2.doppelt).toBe(true);
		expect(r2.buchung.id).toBe(r1.buchung.id);
		expect(r1.buchung.jetzt).toBe(1);
	});

	it('Rückgängig von der Befehlskarte nimmt die letzte Buchung zurück', async () => {
		const a = artikel[0];
		const r = await station_rueckgaengig(null);
		expect(r?.zurueckgenommen).toBe(true);
		expect(r?.lebensmittelId).toBe(a.lebensmittelId);
		const [z] = await db.select().from(vorrat).where(eq(vorrat.lebensmittelId, a.lebensmittelId));
		expect(z.menge).toBe(2);
	});

	it('bis leer entnehmen, danach meldet die Station „leer“', async () => {
		const a = artikel[1];
		gebucht(await station_scan(a.gtin, { richtung: 'aus' }));
		gebucht(await station_scan(a.gtin, { richtung: 'aus' }));
		const r = await station_scan(a.gtin, { richtung: 'aus' });
		expect(r).toMatchObject({ art: 'leer', name: expect.any(String) });
	});

	it('EAN und Digital Link derselben Packung kurz nacheinander zählen einmal', () => {
		const a = artikel.find((x) => x.art === 'digital_link')!;
		const ean = a.gtin.slice(1);
		const s = new DoppelSperre();
		const g1 = code_lesen(scanner(new ScanLeser(), ean, 0).gelesen!);
		const g2 = code_lesen(scanner(new ScanLeser(), a.gedruckt, 1000).gelesen!);
		if (g1.art !== 'produkt' || g2.art !== 'produkt') throw new Error();
		expect(g1.gtin).toBe(g2.gtin);
		expect(s.neu(g1.gtin, g1.quelle, 100)).toBe(true);
		expect(s.neu(g2.gtin, g2.quelle, 1500)).toBe(false);
	});

	it('Waage-Etikett, Werbe-QR und Fehllesung kommen gar nicht erst zur Buchung', async () => {
		expect(code_lesen(mit_pruefziffer('212345601995'))).toEqual({ art: 'waage' });
		expect(code_lesen('https://www.example.com/gewinnspiel?code=K7')).toEqual({ art: 'kein_produkt' });
		const falsch = artikel[2].gedruckt.slice(0, -1) + ((Number(artikel[2].gedruckt.at(-1)) + 1) % 10);
		expect(code_lesen(falsch)).toEqual({ art: 'unlesbar' });
		const r = await aktion(station_seite, 'scan', { code: falsch, schluessel: neuer_schluessel() });
		expect(r.status).toBe(400);
	});

	it('langsames Tippen am Mac wird kein Scan', () => {
		const l = new ScanLeser();
		let t = 0;
		for (const z of artikel[3].gedruckt) l.taste(TASTEN.get(z)!, (t += 180));
		expect(l.taste({ code: 'Enter', key: 'Enter', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }, t + 180)).toBeNull();
	});

	it('Drossel: zwölf neue Codes in einer Minute – zehn werden nachgeschlagen, die übrigen beim nächsten Scan', async () => {
		drossel_leeren();
		const neu = Array.from({ length: 12 }, (_, i) => {
			const ean = mit_pruefziffer('4099' + String(10_000_000 + i).slice(-8));
			off.produkte.set(ean, { product_name_de: `Drosselprobe ${i + 1}` });
			return '0' + ean;
		});
		const namen: (string | null)[] = [];
		for (const g of neu) {
			const r = await aktion(station_seite, 'scan', { code: g, schluessel: neuer_schluessel(), richtung: 'ein' });
			if (r.ergebnis.art !== 'unbekannt') throw new Error(r.ergebnis.art);
			namen.push(r.ergebnis.produkt.bezeichnung);
		}
		expect(namen.filter(Boolean)).toHaveLength(10);
		expect(namen.slice(10)).toEqual([null, null]);

		const spaeter = await station_scan(neu[11], { richtung: 'ein' });
		expect(spaeter.art === 'unbekannt' && spaeter.produkt.bezeichnung).toBe('Drosselprobe 12');
	});
});
