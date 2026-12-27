/** Was `hooks.server.ts` mit jeder Anfrage macht, bevor eine Seite sie sieht, und was es der Antwort mitgibt. */
import { describe, expect, it } from 'vitest';
import { handle } from '../src/hooks.server';

async function anfragen(init: RequestInit, antwort: (e: { request: Request }) => Promise<Response> | Response, kopf: Record<string, string> = {}, weg = '/anmelden') {
	const request = new Request(`http://styr.test${weg}`, { ...init, headers: { origin: 'http://styr.test', ...kopf } });
	const event = { request, url: new URL(request.url), locals: {}, cookies: { get: () => undefined, set: () => {}, delete: () => {} }, isDataRequest: false, getClientAddress: () => '10.0.0.9' };
	return handle({ event: event as never, resolve: (async (e: { request: Request }) => antwort(e)) as never });
}

describe('Ein Nullzeichen', () => {
	it('fällt aus Formularen heraus, alles andere bleibt, auch eine Datei', async () => {
		const daten = new FormData();
		daten.set('name', 'Mil\0ch');
		daten.append('viele', 'a');
		daten.append('viele', 'b');
		daten.set('bild', new File(['x\0y'], 'x.jpg'));
		await anfragen({ method: 'POST', body: daten }, async ({ request }) => {
			const d = await request.formData();
			expect([d.get('name'), d.getAll('viele'), await (d.get('bild') as File).text()]).toEqual(['Milch', ['a', 'b'], 'x\0y']);
			return new Response();
		});
	});

	it('fällt aus JSON heraus, ein kaputtes bleibt ein Fehler', async () => {
		await anfragen({ method: 'POST', body: JSON.stringify({ a: ['x\0y', 1, null] }) }, async ({ request }) => {
			expect(await request.json()).toEqual({ a: ['xy', 1, null] });
			return new Response();
		});
		await anfragen({ method: 'POST', body: '{halb' }, async ({ request }) => {
			await expect(request.json()).rejects.toThrow(SyntaxError);
			return new Response();
		});
	});
});

describe('Nicht angemeldet', () => {
	it.each([
		['/liste?laden=aldi', '/anmelden?weiter=%2Fliste%3Fladen%3Daldi'],
		['/liste?/umschalten', '/anmelden?weiter=%2Fliste']
	])('%s führt zur Anmeldung und danach zurück zur Seite', async (weg, ziel) => {
		const antwort = anfragen({ method: weg.includes('?/') ? 'POST' : 'GET' }, () => new Response(), { accept: 'text/html' }, weg);
		await expect(antwort).rejects.toMatchObject({ status: 303, location: ziel });
	});
});

describe('Das Kennzeichen `x-styr`', () => {
	it('tragen eigene Fehler immer, damit sie niemand für die des Proxys davor hält', async () => {
		for (const status of [500, 502, 503]) expect((await anfragen({}, () => new Response('x', { status }))).headers.get('x-styr')).toBe('1');
	});
	it('sonst nur, wer eine Person nennt', async () => {
		expect((await anfragen({}, () => new Response('x'))).headers.has('x-styr')).toBe(false);
		expect((await anfragen({}, () => new Response('x'), { 'x-styr-person': 'anna' })).headers.get('x-styr')).toBe('1');
	});
});
