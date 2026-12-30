/** `styr anmelden`: Anfrage, Bestätigung im Browser, einmaliges Abholen (lib/server/cli_anmeldung.ts). */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { ANFRAGE_MS, cli_vergessen } from '#lib/server/cli_anmeldung';
import { person_entfernen, person_zurueckholen } from '#lib/server/personen';
import { POST as beginnen } from '../src/routes/anmelden/cli/+server';
import { POST as abholen } from '../src/routes/anmelden/cli/abholen/+server';
import { actions, load } from '../src/routes/verbinden/+page.server';
import { cli_abholen, cli_beginnen, cli_bestaetigen } from '#lib/server/cli_anmeldung';
import { DROSSEL_PLAETZE, drossel } from '#lib/server/drossel';
import { leeren } from './hilfe';

beforeEach(async () => {
	cli_vergessen();
	await leeren();
});

async function person(name: string) {
	const [b] = await db.insert(benutzer).values({ oidcSub: `test:${name}`, benutzername: name, anzeigename: name }).returning();
	return b;
}
type Person = Awaited<ReturnType<typeof person>>;

async function post(ziel: (e: never) => unknown, koerper: unknown, adresse = '10.0.0.5') {
	const request = new Request('http://styr.test/anmelden/cli', { method: 'POST', body: JSON.stringify(koerper) });
	const r = (await ziel({ request, url: new URL(request.url), getClientAddress: () => adresse } as never)) as Response;
	return { status: r.status, daten: await r.json() };
}
const seite = (b: Person, code: string) =>
	load({ locals: { benutzer: b }, url: new URL(`http://styr.test/verbinden?code=${code}`) } as never) as Promise<{
		anfrage: { name: string; bereich: string } | null;
		fehler: string | null;
	}>;
const klick = (b: Person | undefined, aktion: 'bestaetigen' | 'ablehnen', felder: Record<string, string>) =>
	actions[aktion]!({
		request: new Request('http://styr.test/verbinden', { method: 'POST', body: new URLSearchParams(felder) }),
		locals: { benutzer: b }
	} as never) as Promise<{ status?: number; fertig?: string }>;

describe('styr anmelden', () => {
	it('gibt nach der Bestätigung genau einmal einen Schlüssel heraus', async () => {
		const anna = await person('anna');
		const { daten: a } = await post(beginnen, { name: 'laptop' });
		expect(a.seite).toBe(`http://styr.test/verbinden?code=${a.code}`);
		expect((await post(abholen, { geheimnis: a.geheimnis })).status).toBe(202);

		// Das Öffnen der Seite allein bestätigt nichts.
		expect((await seite(anna, a.code)).anfrage).toMatchObject({ name: 'laptop', bereich: 'alles' });
		expect((await post(abholen, { geheimnis: a.geheimnis })).status).toBe(202);

		// Die Person entscheidet über den Bereich, nicht das Terminal.
		expect(await klick(anna, 'bestaetigen', { code: a.code, name: 'laptop', bereich: 'haushalt' })).toEqual({ fertig: 'verbunden' });
		expect(await db.$count(apiSchluessel)).toBe(0);

		const beide = await Promise.all([post(abholen, { geheimnis: a.geheimnis }), post(abholen, { geheimnis: a.geheimnis })]);
		expect(beide.map((r) => r.status).sort()).toEqual([200, 410]);
		const s = beide.find((r) => r.status === 200)!.daten;
		expect(await schluessel_aufloesen(s.schluessel)).toMatchObject({ bereich: 'haushalt', benutzer: { id: anna.id } });
	});

	it('bekommt nichts bei Ablehnung, ohne Anmeldung, nach zehn Minuten oder mit dem kurzen Code', async () => {
		const anna = await person('anna');
		const { daten: a } = await post(beginnen, { name: 'x' });
		expect((await klick(undefined, 'bestaetigen', { code: a.code, name: 'x', bereich: 'alles' })).status).toBe(401);
		expect((await post(abholen, { geheimnis: a.code })).status).toBe(410);
		await klick(anna, 'ablehnen', { code: a.code });
		expect((await post(abholen, { geheimnis: a.geheimnis })).status).toBe(403);

		const alt = cli_beginnen('y', 'alles', '10.0.0.6', 1000);
		await expect(cli_bestaetigen(alt.code, anna.id, 'y', 'alles', 1000 + ANFRAGE_MS)).rejects.toMatchObject({ status: 404 });
		await expect(cli_abholen(alt.geheimnis, 1000 + ANFRAGE_MS)).rejects.toMatchObject({ status: 410 });
		expect(await db.$count(apiSchluessel)).toBe(0);
	});

	it('gibt einer inzwischen entfernten Person keinen Schlüssel mehr', async () => {
		const [anna, ben] = [await person('anna'), await person('ben')];
		const { daten: a } = await post(beginnen, { name: 'x' });
		await klick(ben, 'bestaetigen', { code: a.code, name: 'x', bereich: 'alles' });
		await person_entfernen(ben.id, anna.id);
		// Auch nicht, wenn sie gleich wieder dazugehört.
		await person_zurueckholen(ben.id, anna.id);
		expect((await post(abholen, { geheimnis: a.geheimnis })).status).toBe(410);
		expect(await db.$count(apiSchluessel)).toBe(0);
	});

	it('begrenzt Anfragen je Adresse, falsche Codes je Person und Schlüssel je Person', async () => {
		const anna = await person('anna');
		for (let i = 0; i < 10; i++) expect((await post(beginnen, {})).status).toBe(200);
		expect((await post(beginnen, {})).status).toBe(429);
		const { daten: a } = await post(beginnen, {}, '10.0.0.9');

		for (let i = 0; i < 10; i++) expect((await klick(anna, 'bestaetigen', { code: 'ABCDE-FGH23', name: 'x', bereich: 'alles' })).status).toBe(404);
		// Jetzt hilft auch der richtige nicht mehr, sonst ließe sich weiter raten.
		expect((await klick(anna, 'bestaetigen', { code: a.code, name: 'x', bereich: 'alles' })).status).toBe(429);

		const ben = await person('ben');
		for (let i = 0; i < 10; i++) await schluessel_anlegen(ben.id, `s${i}`);
		expect((await klick(ben, 'bestaetigen', { code: a.code, name: 'x', bereich: 'alles' })).status).toBe(400);
	});

	it('zählt keinen Versuch, solange die Warteschlange voll ist, und merkt sich begrenzt viele Absender', () => {
		for (let i = 0; i < 100; i++) cli_beginnen('x', 'alles', `10.0.0.${i}`, 1000);
		for (let i = 0; i < 20; i++) expect(() => cli_beginnen('x', 'alles', '10.1.1.1', 1000)).toThrow(/Zu viele/);
		// Die ersten hundert sind abgelaufen, der Wartende hat noch alle Versuche.
		for (let i = 0; i < 10; i++) cli_beginnen('x', 'alles', '10.1.1.1', 1000 + ANFRAGE_MS + i);

		const d = drossel(2, 60_000);
		for (let i = 0; i < DROSSEL_PLAETZE * 2; i++) d.erlaubt(`a${i}`, 5);
		expect(d.groesse()).toBe(DROSSEL_PLAETZE);
	});
});
