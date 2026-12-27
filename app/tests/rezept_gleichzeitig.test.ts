/**
 * Was die Serverseite des Rezepteditors verspricht, wenn mehrere zugleich
 * am Werk sind oder die Sitzung nicht mehr gilt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { benutzer, gekocht, lebensmittel, rezept, rezeptSchrittBild } from '#lib/server/db/schema';
import { neue_zutat, neuer_schritt, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import {
	dokument_lesen,
	dokument_sichern,
	fassung_behalten,
	fassung_lesen,
	fassung_zurueckholen,
	fassungen_lesen,
	leeren_entwurf_loeschen,
	rezept_anlegen,
	rezept_loeschen,
	variante_anlegen,
	zeilen_schreiben
} from '#lib/server/rezept_dokument';
import { fotos_aufraeumen, schrittbild_speichern } from '#lib/server/schrittbilder';
import { titelbild_abnehmen, titelbild_setzen } from '#lib/server/rezept_handgriffe';
import { verbrauch_oeffnen } from '#lib/server/verbrauch';
import { sitzung_anlegen } from '#lib/server/auth';
import { lebensmittel_zusammenfuehren } from '#lib/server/zusammenfuehren';
import { handle } from '../src/hooks.server';
import { load as rezeptseite } from '../src/routes/rezepte/[id]/+page.server';
import { DELETE, GET, PUT } from '../src/routes/rezepte/[id]/dokument/+server';
import * as bildweg from '../src/routes/rezepte/[id]/bild/+server';
import { POST as neues_rezept } from '../src/routes/rezepte/neu/+server';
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
	it('jede Antwort auf eine Anfrage mit Person trägt das Kennzeichen, auch ein Nein', async () => {
		const { id: cookie } = await sitzung_anlegen(anna);
		const kopf = { accept: 'application/json', 'x-styr-person': anna };
		const marke = async (c: string) => ((await fragen(kopf, { cookie: c })) as Response).headers.get('x-styr');
		expect([await marke(cookie), await marke('')]).toEqual(['1', '1']);
		expect(((await fragen({ accept: 'application/json' }, { cookie })) as Response).headers.get('x-styr')).toBeNull();
	});
});

/** Ruft den Endpunkt so auf, wie es der Editor tut. */
const dokument_weg = async (handler: any, id: string, koerper?: object) => {
	const request = new Request('http://styr.test/', { method: koerper ? 'PUT' : 'GET', headers: { 'content-type': 'application/json' }, ...(koerper ? { body: JSON.stringify(koerper) } : {}) });
	const a: Response = await handler({ params: { id }, locals: { benutzer: { id: anna } }, url: new URL(request.url), request });
	return { status: a.status, ...(await a.json()) };
};

describe('Was mit einer Anfrage wurde', () => {
	it('steht im Stand: Die letzten Sicherungen des Editors mit ihrer Version', async () => {
		const id = await entwurf();
		const [erste, zweite] = [crypto.randomUUID(), crypto.randomUUID()];
		await dokument_weg(PUT, id, { id: erste, version: 1, dokument: dok('A') });
		// Jemand anderes ohne Id, etwa ein Assistent.
		await dokument_sichern(id, dok('B'), 2, anna, 'bearbeitet');
		const a = await dokument_weg(PUT, id, { id: zweite, version: 1, dokument: dok('C') });
		expect(a).toMatchObject({ status: 409, version: 3, dokument: { titel: 'B' }, sicherungen: [{ id: erste, version: 2 }] });
	});
	it('lässt sich entscheiden: Eine neue Version ohne Änderung, und die alte Anfrage kommt zu spät', async () => {
		const id = await entwurf(dok('A'));
		const { dokument, geaendertAm } = await lesen(id);
		expect(await dokument_sichern(id, dokument, 1, anna, 'bearbeitet')).toMatchObject({ stand: { version: 1 } });
		expect(await dokument_sichern(id, dokument, 1, anna, 'bearbeitet', { neue_version: true })).toMatchObject({ art: 'gesichert', stand: { version: 2, geaendertAm } });
		expect(await dokument_sichern(id, dok('Verspätet'), 1, anna, 'bearbeitet')).toMatchObject({ art: 'veraltet', stand: { dokument: { titel: 'A' } } });
	});
	it('ein gelöschtes Rezept lässt sich für einen offenen Editor wieder anlegen, mit einer Version, die keiner kennt', async () => {
		const id = await entwurf(dok('A', 'Kochen.'));
		const vorher = await lesen(id);
		await rezept_loeschen(id);
		const neu = async () => {
			const a: Response = await (neues_rezept as any)({ locals: { benutzer: { id: anna } }, request: new Request('http://styr.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }) });
			return { status: a.status, ...(await a.json()) };
		};
		const a = await neu();
		expect(a).toMatchObject({ status: 201, entwurf: true, dokument: { titel: '', schritte: [] } });
		expect(a.version).toBeGreaterThan(1_000_000);
		// Der Stand von früher kommt nicht versehentlich durch, mit der neuen Version schon, samt seinen Ids.
		expect(await dokument_sichern(id, vorher.dokument, 1, anna, 'bearbeitet')).toMatchObject({ art: 'veraltet' });
		expect(await dokument_sichern(id, vorher.dokument, a.version, anna, 'bearbeitet')).toMatchObject({ art: 'gesichert' });
		// Noch einmal: Es gibt es schon, also bleibt es, wie es ist.
		expect(await neu()).toMatchObject({ version: a.version + 1, dokument: { titel: 'A' } });
	});
	it('ein gelöschtes Rezept hat eine eigene Antwort, die es beim Namen nennt', async () => {
		const id = await entwurf(dok('A'));
		expect(await dokument_weg(DELETE, id)).toEqual({ status: 200, erfolg: true });
		const weg = { status: 410, art: 'rezept_weg', rezept: id };
		expect(await dokument_weg(GET, id)).toMatchObject(weg);
		expect(await dokument_weg(PUT, id, { version: 1, dokument: dok('B') })).toMatchObject(weg);
	});
});

describe('Das Titelbild gehört zum Dokument', () => {
	const foto = async (id: string, byte: number) => (await schrittbild_speichern(id, new Uint8Array([byte]), 'image/jpeg'))!;
	const gezeigt = async (id: string) => new Uint8Array(await (await (bildweg.GET as any)({ params: { id }, request: new Request('http://styr.test/'), setHeaders: () => {} })).arrayBuffer());

	it('an der Bildadresse lässt es sich nur lesen: Ein Tab von vor dem Update löscht dort nichts', () => {
		expect(Object.keys(bildweg)).toEqual(['GET']);
	});
	it('ein alter Tab löscht das neue nicht', async () => {
		const id = await entwurf(dok('A'));
		await titelbild_setzen(id, new Uint8Array([1]), 'image/jpeg', anna);
		const alter_tab = await lesen(id);
		await titelbild_setzen(id, new Uint8Array([2]), 'image/jpeg', anna);
		expect(await dokument_sichern(id, { ...alter_tab.dokument, bildId: null }, alter_tab.version, anna, 'bearbeitet')).toMatchObject({ art: 'veraltet' });
		expect(await gezeigt(id)).toEqual(new Uint8Array([2]));
	});
	it('kommt mit einer Fassung zurück, und solange eine es nennt, bleiben seine Bytes', async () => {
		const id = await entwurf(dok('A', 'Kochen.'));
		await titelbild_setzen(id, new Uint8Array([1]), 'image/jpeg', anna);
		const spaeter = Date.now() + 3_600_000;
		const s = await lesen(id);
		await dokument_sichern(id, { ...s.dokument, bildId: null }, s.version, anna, 'bearbeitet', { jetzt: spaeter });
		await expect(gezeigt(id)).rejects.toMatchObject({ status: 404 });
		await fotos_aufraeumen(id, db, spaeter + 48 * 3_600_000);
		const [f] = await fassungen_lesen(id);
		await fassung_zurueckholen(id, f.id, s.version + 1, anna);
		expect(await gezeigt(id)).toEqual(new Uint8Array([1]));
		// Das jetzige räumt niemand weg, auch ohne Fassung.
		await db.execute(sql`delete from rezept_fassung`);
		await fotos_aufraeumen(id, db, spaeter + 48 * 3_600_000);
		expect(await gezeigt(id)).toEqual(new Uint8Array([1]));
	});
	it('bleibt, wenn jemand ein Dokument ohne das Feld schickt, und geht mit null', async () => {
		const id = await entwurf(dok('A'));
		await titelbild_setzen(id, new Uint8Array([1]), 'image/jpeg', anna);
		const { version, dokument } = await lesen(id);
		const { bildId, ...ohne } = dokument;
		const e = await dokument_sichern(id, { ...ohne, titel: 'B' }, version, anna, 'bearbeitet');
		expect(e).toMatchObject({ stand: { dokument: { titel: 'B', bildId } } });
		await titelbild_abnehmen(id, anna);
		expect((await lesen(id)).dokument.bildId).toBeNull();
	});
	it('das eines anderen Rezepts und eins, das es nicht gibt, fallen weg, auch in einer Fassung', async () => {
		const [id, anderes] = [await entwurf(dok('A')), await entwurf(dok('B'))];
		const fremdes = await foto(anderes, 1);
		expect(await dokument_sichern(id, { ...dok('C'), bildId: fremdes }, 1, anna, 'bearbeitet')).toMatchObject({ stand: { dokument: { bildId: null } } });
		const f = crypto.randomUUID();
		await fassung_behalten(id, f, { ...dok('D'), bildId: crypto.randomUUID() }, anna, 'x');
		expect((await fassung_lesen(id, f))!.bildId).toBeNull();
		expect(await db.select().from(rezeptSchrittBild)).toHaveLength(1);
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
	it('öffnet statt der Rezeptseite den Editor und wird nicht verbraucht', async () => {
		const id = await entwurf(dok('Halb', 'Kochen.'));
		await expect(rezeptseite({ params: { id }, url: new URL('http://styr.test/') } as never)).rejects.toMatchObject({ status: 303, location: `/rezepte/${id}/bearbeiten` });
		expect(await verbrauch_oeffnen(id, anna, true)).toEqual({ art: 'nichts' });
		expect(await db.select().from(gekocht)).toEqual([]);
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
	// Gekürzt, und der lange Stand lässt sich trotzdem zurückholen.
	const spaeter = Date.now() + 3_600_000;
	await dokument_sichern(id, { ...jetzt.dokument, schritte: jetzt.dokument.schritte.slice(0, 5) }, jetzt.version, anna, 'bearbeitet', { jetzt: spaeter });
	const [f] = await fassungen_lesen(id);
	const e = await fassung_zurueckholen(id, f.id, jetzt.version + 1, anna);
	expect(e.art === 'gesichert' && e.stand.dokument.schritte.length).toBe(520);
});

it('legt eine Variante nur einmal an, wenn dieselbe Id noch einmal kommt', async () => {
	const [von, anderes] = [await rezept_anlegen(dok('Suppe', 'Kochen'), { wer: anna }), await rezept_anlegen(dok('Brot', 'Backen'), { wer: anna })];
	const id = crypto.randomUUID();
	expect(await Promise.all([1, 2].map(() => variante_anlegen(von, anna, undefined, id)))).toEqual([id, id]);
	expect(await db.select().from(rezept).where(eq(rezept.varianteVon, von))).toHaveLength(1);
	// Die Id eines fremden Rezepts gibt es nicht zurück.
	await expect(variante_anlegen(von, anna, undefined, anderes)).rejects.toThrow('anderen Rezept');
	expect(await variante_anlegen(von, anna)).not.toBe(id);
});
