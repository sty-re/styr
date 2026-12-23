/**
 * Was die Serverseite des Rezepteditors verspricht, wenn mehrere zugleich
 * am Werk sind oder die Sitzung nicht mehr gilt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, lebensmittel, rezept } from '#lib/server/db/schema';
import { neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import {
	dokument_lesen,
	dokument_sichern,
	fassung_behalten,
	fassung_lesen,
	fassungen_lesen,
	leeren_entwurf_loeschen,
	rezept_anlegen,
	variante_anlegen,
	zeilen_schreiben
} from '#lib/server/rezept_dokument';
import { schrittbild_speichern } from '#lib/server/schrittbilder';
import { sitzung_anlegen } from '#lib/server/auth';
import { lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { handle } from '../src/hooks.server';
import { POST as kochen } from '../src/routes/rezepte/[id]/kochen/+server';
import { leeren } from './hilfe';

let anna: string;
beforeEach(async () => {
	await leeren();
	[{ id: anna }] = await db.insert(benutzer).values({ oidcSub: 'anna', benutzername: 'anna', anzeigename: 'Anna' }).returning();
});
const dok = (titel: string, ...texte: string[]): Rezeptdokument => ({ ...neues_dokument(titel), schritte: texte.map((text) => neuer_schritt({ text })) });
const entwurf = (d: Rezeptdokument = neues_dokument()) => rezept_anlegen(d, { wer: anna, entwurf: true });
const lesen = async (id: string) => (await dokument_lesen(id))!;

describe('Ohne gültige Sitzung', () => {
	const fragen = async (kopf: Record<string, string>, { method = 'GET', cookie = '', isDataRequest = false } = {}) => {
		const request = new Request('http://styr.test/rezepte/x/dokument', { method, headers: kopf });
		const event = {
			request,
			url: new URL(request.url),
			locals: {},
			cookies: { get: (k: string) => (k.includes('sitzung') ? cookie || undefined : undefined), set: () => {}, delete: () => {} },
			getClientAddress: () => '127.0.0.1',
			isDataRequest,
			platform: {}
		};
		try {
			return await handle({ event: event as never, resolve: async () => new Response('da') });
		} catch (f) {
			return f as { status: number; location: string };
		}
	};
	it('bekommt der Editor 401 als JSON, eine Seite führt weiter zur Anmeldung', async () => {
		for (const [kopf, method] of [
			[{ accept: 'application/json' }, 'GET'],
			[{ accept: 'application/json', 'content-type': 'application/json' }, 'PUT'],
			[{ accept: '*/*', 'content-type': 'image/jpeg' }, 'POST']
		] as const) {
			const a = (await fragen(kopf, { method })) as Response;
			expect(a.status).toBe(401);
			expect(await a.json()).toEqual({ fehler: 'Bitte anmelden.' });
		}
		expect(await fragen({ accept: 'text/html,*/*' })).toMatchObject({ status: 303, location: expect.stringContaining('/anmelden?weiter=') });
		expect(await fragen({ accept: '*/*' }, { isDataRequest: true })).toMatchObject({ status: 303 });
		expect(await fragen({ accept: 'application/json', 'x-sveltekit-action': 'true', origin: 'http://styr.test' }, { method: 'POST' })).toMatchObject({ status: 303 });
	});
	it('und ebenso, wenn inzwischen jemand anderes angemeldet ist', async () => {
		const { id: cookie } = await sitzung_anlegen(anna);
		const mit = async (wer: string) => ((await fragen({ accept: 'application/json', 'x-styr-person': wer }, { cookie })) as Response).status;
		expect([await mit(anna), await mit(crypto.randomUUID())]).toEqual([200, 401]);
	});
});

describe('Leere Entwürfe aufräumen', () => {
	it('löscht nie, was gerade gesichert wurde', async () => {
		for (let n = 0; n < 12; n++) {
			const id = await entwurf();
			const sichern = dokument_sichern(id, dok('Suppe', 'Kochen.'), 1, anna, 'bearbeitet', { fertig: true });
			// Jedes Mal etwas später, damit das Aufräumen an jeder Stelle einmal dazwischenkommt.
			for (let i = 0; i < n; i++) await db.execute('select 1');
			const [s] = await Promise.all([sichern, leeren_entwurf_loeschen(id)]);
			expect(!!(await dokument_lesen(id))).toBe(s.art === 'gesichert');
		}
	});
	it('lässt stehen, woran noch etwas hängt', async () => {
		const [mit_foto, mit_fassung, leer] = [await entwurf(), await entwurf(), await entwurf()];
		await schrittbild_speichern(mit_foto, new Uint8Array([1]), 'image/jpeg');
		await fassung_behalten(mit_fassung, crypto.randomUUID(), dok('', 'Getippt.'), anna, 'Nicht übernommen');
		for (const id of [mit_foto, mit_fassung, leer]) await leeren_entwurf_loeschen(id);
		expect((await db.select({ id: rezept.id }).from(rezept)).map((r) => r.id).sort()).toEqual([mit_foto, mit_fassung].sort());
	});
});

describe('Fassungen', () => {
	it('dieselbe Id noch einmal ersetzt den Stand, statt einen zweiten anzulegen', async () => {
		const [id, fassung] = [await entwurf(), crypto.randomUUID()];
		await fassung_behalten(id, fassung, dok('', 'A'), anna, 'Nicht übernommen');
		await fassung_behalten(id, fassung, dok('', 'A und mehr'), anna, 'Nicht übernommen');
		expect(await fassungen_lesen(id)).toHaveLength(1);
		expect((await fassung_lesen(id, fassung))!.schritte[0].text).toBe('A und mehr');
		const anderes = await entwurf();
		await expect(fassung_behalten(anderes, fassung, dok('', 'B'), anna, 'x')).rejects.toThrow('gehört zu etwas anderem');
	});
	it('hält auch einen Stand fest, der nur Beschreibung und Quelle hat', async () => {
		const id = await entwurf({ ...neues_dokument('Suppe'), beschreibung: 'Von Oma', quelle: 'Heft' });
		const spaeter = Date.now() + 3_600_000;
		await dokument_sichern(id, dok('Suppe', 'Kochen.'), 1, anna, 'bearbeitet', { jetzt: spaeter });
		const [f] = await fassungen_lesen(id);
		expect(await fassung_lesen(id, f.id)).toMatchObject({ beschreibung: 'Von Oma', quelle: 'Heft' });
	});
});

it('Zusammenführen von Lebensmitteln macht offene Editoren alt, statt von ihnen zurückgenommen zu werden', async () => {
	const id = await rezept_anlegen({ ...dok('Eintopf', 'Kochen.'), zutaten: [neue_zutat({ name: 'Karotten', menge: 2 })] }, { wer: anna });
	const offen = await lesen(id);
	const [moehren] = await db.insert(lebensmittel).values({ name: 'Möhren', standardEinheit: 'Stück' }).returning();
	await lebensmittel_zusammenfuehren(offen.dokument.zutaten[0].lebensmittelId!, moehren.id, anna);
	const e = await dokument_sichern(id, { ...offen.dokument, titel: 'Eintopf 2' }, offen.version, anna, 'bearbeitet');
	expect(e).toMatchObject({ art: 'veraltet', stand: { dokument: { zutaten: [{ lebensmittelId: moehren.id, name: 'Möhren' }] } } });
	expect(await db.select().from(lebensmittel).where(eq(lebensmittel.name, 'Karotten'))).toEqual([]);
});

describe('Ein Entwurf', () => {
	it('lässt sich nicht kochen', async () => {
		const id = await entwurf(dok('Halb', 'Kochen.'));
		const anfrage = (rezeptId: string) =>
			kochen({
				params: { id: rezeptId },
				locals: { benutzer: { id: anna, anzeigename: 'Anna' } },
				request: new Request('http://styr.test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"art":"stand"}' })
			} as never);
		await expect(anfrage(id)).rejects.toMatchObject({ status: 404 });
	});
	it('kommt nicht als Rezept in ein anderes, was schon drinsteckt, bleibt', async () => {
		const halb = await entwurf(dok('Halb', 'Kochen.'));
		const id = await rezept_anlegen(dok('Ganz', 'Kochen.'), { wer: anna });
		const mit = (d: Rezeptdokument) => ({ ...d, schritte: [...d.schritte, neuer_schritt({ unterrezept: { id: halb, faktor: 1 } })] });
		const s = await lesen(id);
		await expect(dokument_sichern(id, mit(s.dokument), s.version, anna, 'bearbeitet')).rejects.toThrow('Das Rezept in Schritt 2 ist noch ein Entwurf.');
		// Aus der Zeit, als das noch ging.
		await zeilen_schreiben(db, id, mit(s.dokument));
		const alt = await lesen(id);
		expect(await dokument_sichern(id, { ...alt.dokument, titel: 'Ganz neu' }, alt.version, anna, 'bearbeitet')).toMatchObject({ art: 'gesichert' });
	});
});

it('ein umgezogenes Rezept mit mehr Schritten als erlaubt lässt sich weiter bearbeiten und abwandeln', async () => {
	const id = await rezept_anlegen(dok('Lang'), { wer: anna });
	const viele = Array.from({ length: 520 }, (_, i) => `Schritt ${i + 1}.`);
	await zeilen_schreiben(db, id, dok('Lang', ...viele));
	const s = await lesen(id);
	s.dokument.schritte[519].text = 'Servieren.';
	expect(await dokument_sichern(id, s.dokument, s.version, anna, 'bearbeitet')).toMatchObject({ art: 'gesichert' });
	expect(await variante_anlegen(id, anna)).toEqual(expect.any(String));
	// Noch länger wird es nicht.
	const jetzt = await lesen(id);
	const mehr = { ...jetzt.dokument, schritte: [...jetzt.dokument.schritte, neuer_schritt({ text: 'Mehr.' })] };
	await expect(dokument_sichern(id, mehr, jetzt.version, anna, 'bearbeitet')).rejects.toThrow('Schritte');
});
