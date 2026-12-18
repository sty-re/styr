/**
 * Schnittstelle für Kurzbefehle (lib/server/api_schluessel.ts,
 * routes/api/liste, lib/sprache.ts – 2026-12-04).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, einkaufsposten, lebensmittel } from '#lib/server/db/schema';
import {
	schluessel_anlegen,
	schluessel_pruefen,
	schluessel_von,
	schluessel_widerrufen
} from '#lib/server/api_schluessel';
import { zuhoeren } from '#lib/server/live';
import { aufzaehlung_trennen, eingetragen_sagen, liste_sagen } from '#lib/sprache';
import { leeren } from './hilfe';
import { GET, POST } from '../src/routes/api/liste/+server';
import { actions as liste_aktionen } from '../src/routes/liste/+page.server';
import { gilt_fuer, laden_abtrennen } from '#lib/laeden';
import { posten_eintragen } from '#lib/server/liste';

beforeEach(leeren);

async function person(name: string) {
	const [b] = await db
		.insert(benutzer)
		.values({ oidcSub: `test:${name}`, benutzername: name, anzeigename: name })
		.returning();
	return b;
}

const anfrage = (koerper: unknown) =>
	new Request('http://styr.test/api/liste', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: typeof koerper === 'string' ? koerper : JSON.stringify(koerper)
	});

let abmelden: (() => void) | undefined;
afterEach(() => abmelden?.());

describe('Schlüssel', () => {
	it('gilt für seine Person, nur der Hash liegt in der Datenbank', async () => {
		const ben = await person('ben');
		const { klartext } = await schluessel_anlegen(ben.id, 'Kurzbefehl iPhone');
		expect(klartext).toMatch(/^styr_[A-Za-z0-9_-]{32}$/);

		const [zeile] = await db.select().from(apiSchluessel);
		expect(zeile.hash).not.toContain(klartext.slice(5));
		expect(zeile.anfang).toBe(klartext.slice(0, 9));

		expect((await schluessel_pruefen(klartext))?.id).toBe(ben.id);
		// Letztes Zeichen sicher ändern: Endete der Schlüssel schon auf x, bliebe er gültig.
		expect(await schluessel_pruefen(klartext.slice(0, -1) + (klartext.endsWith('x') ? 'y' : 'x'))).toBeNull();
		expect(await schluessel_pruefen('irgendwas')).toBeNull();

		const [nach] = await db.select().from(apiSchluessel);
		expect(nach.zuletztBenutztAm).not.toBeNull();
	});

	it('widerrufen kann nur, wem er gehört', async () => {
		const ben = await person('ben');
		const anna = await person('anna');
		const { id, klartext } = await schluessel_anlegen(ben.id, 'Siri');

		expect(await schluessel_widerrufen(id, anna.id)).toBe(false);
		expect(await schluessel_pruefen(klartext)).not.toBeNull();
		expect(await schluessel_von(anna.id)).toHaveLength(0);

		expect(await schluessel_widerrufen(id, ben.id)).toBe(true);
		expect(await schluessel_pruefen(klartext)).toBeNull();
	});
});

describe('POST /api/liste', () => {
	it('trägt eine Aufzählung ein, nichts doppelt, mit Satz zum Vorlesen', async () => {
		const ben = await person('ben');
		const gehoert: string[] = [];
		abmelden = zuhoeren((b) => gehoert.push(b));

		const erst = await (await POST({ request: anfrage({ eingabe: 'Milch, Butter und 2 l Sahne' }), locals: { benutzer: ben } } as any)).json();
		expect(erst.eingetragen).toEqual(['Milch', 'Butter', 'Sahne']);
		expect(erst.text).toBe('Milch, Butter und Sahne stehen jetzt auf der Einkaufsliste.');

		const zweit = await (await POST({ request: anfrage({ text: 'milch und Eier.' }), locals: { benutzer: ben } } as any)).json();
		expect(zweit.eingetragen).toEqual(['Eier']);
		expect(zweit.schon_drauf).toEqual(['Milch']);
		expect(zweit.text).toBe('Eier steht jetzt auf der Einkaufsliste. Milch stand schon drauf.');

		const posten = await db.select().from(einkaufsposten);
		expect(posten).toHaveLength(4);
		expect(posten.every((p) => p.hinzugefuegtVon === ben.id)).toBe(true);
		const [sahne] = posten.filter((p) => p.menge === 2);
		expect(sahne.einheit).toBe('l');
		expect(gehoert).toEqual(['liste', 'liste']);
	});

	it('weist Unsinn freundlich ab', async () => {
		const ben = await person('ben');
		const kaputt = await POST({ request: anfrage('kein json'), locals: { benutzer: ben } } as any);
		expect(kaputt.status).toBe(400);
		const leer = await POST({ request: anfrage({ eingabe: '  ' }), locals: { benutzer: ben } } as any);
		expect(leer.status).toBe(400);
		await expect(POST({ request: anfrage({ eingabe: 'Milch' }), locals: {} } as any)).rejects.toMatchObject({ status: 401 });
	});
});

describe('GET /api/liste', () => {
	it('liest die offenen Posten in der Reihenfolge des Ladens vor', async () => {
		const ben = await person('ben');
		await POST({ request: anfrage({ eingabe: 'Spülmittel, 2 l Milch und Äpfel' }), locals: { benutzer: ben } } as any);
		await db.update(einkaufsposten).set({ erledigt: true }).where(eq(einkaufsposten.menge, 2));

		const r = await (await GET({ locals: { benutzer: ben }, url: new URL('http://styr.test/api/liste') } as any)).json();
		expect(r.offen.map((p: { name: string }) => p.name)).toEqual(['Äpfel', 'Spülmittel']);
		expect(r.offen.every((p: { menge: string | null }) => p.menge === null)).toBe(true);
		expect(r.text).toBe('Auf der Einkaufsliste stehen: Äpfel und Spülmittel.');
	});
});

describe('Läden', () => {
	const formular = (felder: Record<string, string>) => {
		const daten = new FormData();
		for (const [k, v] of Object.entries(felder)) daten.set(k, v);
		return new Request('http://styr.test/liste?/laden', { method: 'POST', body: daten });
	};

	it('ordnet über das Kontextmenü zu und filtert in der Schnittstelle', async () => {
		const ben = await person('ben');
		await POST({ request: anfrage({ eingabe: 'Milch, Sahne und Spülmittel' }), locals: { benutzer: ben } } as any);
		const [sahne] = await db
			.select({ id: einkaufsposten.id })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
			.where(eq(lebensmittel.name, 'Sahne'));
		const [spueli] = await db
			.select({ id: einkaufsposten.id })
			.from(einkaufsposten)
			.innerJoin(lebensmittel, eq(einkaufsposten.lebensmittelId, lebensmittel.id))
			.where(eq(lebensmittel.name, 'Spülmittel'));

		const gehoert: string[] = [];
		abmelden = zuhoeren((b) => gehoert.push(b));
		expect(await liste_aktionen.laden({ request: formular({ id: sahne.id, laden: 'aldi' }) } as any)).toEqual({ erfolg: true });
		await liste_aktionen.laden({ request: formular({ id: spueli.id, laden: 'edeka' }) } as any);
		expect(gehoert).toEqual(['liste', 'liste']);
		expect((await liste_aktionen.laden({ request: formular({ id: sahne.id, laden: 'lidl' }) } as any))?.status).toBe(400);

		const lesen = async (laden?: string) =>
			(
				await GET({
					locals: { benutzer: ben },
					url: new URL(`http://styr.test/api/liste${laden ? `?laden=${laden}` : ''}`)
				} as any)
			).json();

		const alle = await lesen();
		expect(alle.offen).toHaveLength(3);
		expect(alle.anderswo).toBe(0);
		expect(alle.offen.find((p: { name: string }) => p.name === 'Sahne').laden).toBe('aldi');

		const edeka = await lesen('edeka');
		expect(edeka.offen.map((p: { name: string }) => p.name).sort()).toEqual(['Milch', 'Spülmittel']);
		expect(edeka.anderswo).toBe(1);
		expect(edeka.laden.ort).toBe('EDEKA');
		expect(edeka.text).toMatch(/^Für EDEKA stehen auf der Liste: /);

		expect((await GET({ locals: { benutzer: ben }, url: new URL('http://styr.test/api/liste?laden=lidl') } as any)).status).toBe(400);

		// "Überall" nimmt die Zuordnung zurück.
		await liste_aktionen.laden({ request: formular({ id: sahne.id, laden: '' }) } as any);
		expect((await lesen('edeka')).anderswo).toBe(0);
	});

	it('gilt_fuer: ohne Laden überall, ohne Filter alles', () => {
		expect(gilt_fuer(null, 'aldi')).toBe(true);
		expect(gilt_fuer('aldi', null)).toBe(true);
		expect(gilt_fuer('aldi', 'aldi')).toBe(true);
		expect(gilt_fuer('edeka', 'aldi')).toBe(false);
	});
});

describe('Sprache', () => {
	it('trennt Aufzählungen', () => {
		expect(aufzaehlung_trennen('Milch, Butter und zwei Liter Sahne')).toEqual(['Milch', 'Butter', 'zwei Liter Sahne']);
		expect(aufzaehlung_trennen('Brot sowie Käse plus Wurst.')).toEqual(['Brot', 'Käse', 'Wurst']);
		expect(aufzaehlung_trennen('Undine-Tee')).toEqual(['Undine-Tee']);
	});

	it('Sätze', () => {
		expect(eingetragen_sagen([], [])).toBe('Ich habe nichts verstanden, was auf die Liste soll.');
		expect(liste_sagen([])).toBe('Die Einkaufsliste ist leer.');
		expect(liste_sagen(['Brot'])).toBe('Auf der Einkaufsliste steht: Brot.');
		expect(liste_sagen([], 'ALDI')).toBe('Für ALDI steht nichts auf der Liste.');
		expect(liste_sagen(['Brot'], 'ALDI')).toBe('Für ALDI steht auf der Liste: Brot.');
	});

	it('laden_abtrennen: Laden am Ende mit Vorwort oder @ (2026-12-06)', () => {
		expect(laden_abtrennen('Milch von aldi')).toEqual({ rest: 'Milch', laden: 'aldi' });
		expect(laden_abtrennen('2 l Milch bei ALDI')).toEqual({ rest: '2 l Milch', laden: 'aldi' });
		expect(laden_abtrennen('Parmesan vom Edeka')).toEqual({ rest: 'Parmesan', laden: 'edeka' });
		expect(laden_abtrennen('Parmesan @edeka')).toEqual({ rest: 'Parmesan', laden: 'edeka' });
		expect(laden_abtrennen('Brot aus dem EDEKA.')).toEqual({ rest: 'Brot', laden: 'edeka' });
		// Ohne Vorwort bleibt es ein Name, „bei ALDI“ allein ist kein Posten.
		expect(laden_abtrennen('Kaldi')).toEqual({ rest: 'Kaldi', laden: null });
		expect(laden_abtrennen('Milch aldi')).toEqual({ rest: 'Milch aldi', laden: null });
		expect(laden_abtrennen('bei ALDI')).toEqual({ rest: 'bei ALDI', laden: null });
	});

	it('„Milch von ALDI“ trägt Milch ein und merkt sich den Laden', async () => {
		const ben = await person('ben');
		const r = await posten_eintragen('2 l Milch von aldi', ben.id);
		expect(r).toEqual({ name: 'Milch', schon_drauf: false, laden: 'aldi' });
		const [m] = await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Milch'));
		expect(m.laden).toBe('aldi');
		const [p] = await db.select().from(einkaufsposten);
		expect(p.lebensmittelId).toBe(m.id);
		expect(p.menge).toBe(2);
		// Schon offen: kein zweiter Posten, die Zuordnung ändert sich trotzdem.
		const zweit = await posten_eintragen('Milch bei EDEKA', ben.id, { doppelt: false });
		expect(zweit).toEqual({ name: 'Milch', schon_drauf: true, laden: 'edeka' });
		expect((await db.select().from(lebensmittel).where(eq(lebensmittel.id, m.id)))[0].laden).toBe('edeka');
	});

	it('Läden zuordnen: mehrere auf einmal, Unsinn wird abgelehnt', async () => {
		const ben = await person('ben');
		await posten_eintragen('Milch', ben.id);
		await posten_eintragen('Butter', ben.id);
		const ids = Object.fromEntries(
			(await db.select({ id: lebensmittel.id, name: lebensmittel.name }).from(lebensmittel)).map((l) => [l.name, l.id])
		);
		const senden = (zuordnung: string) => {
			const daten = new FormData();
			daten.set('zuordnung', zuordnung);
			return liste_aktionen.laeden({ request: new Request('http://styr.test/liste?/laeden', { method: 'POST', body: daten }) } as any);
		};
		expect(await senden(JSON.stringify({ [ids.Milch]: 'aldi', [ids.Butter]: 'edeka' }))).toEqual({ erfolg: true, geaendert: 2 });
		expect(await senden(JSON.stringify({ [ids.Butter]: '' }))).toEqual({ erfolg: true, geaendert: 1 });
		const laeden = Object.fromEntries(
			(await db.select({ name: lebensmittel.name, laden: lebensmittel.laden }).from(lebensmittel)).map((l) => [l.name, l.laden])
		);
		expect(laeden).toEqual({ Milch: 'aldi', Butter: null });
		expect((await senden(JSON.stringify({ [ids.Milch]: 'lidl' })))?.status).toBe(400);
		expect((await senden('kein json'))?.status).toBe(400);
		expect((await senden(JSON.stringify({ 'x; drop': 'aldi' })))?.status).toBe(400);
	});
});
