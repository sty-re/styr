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
	it.each(['/anmelden', '/passwort/abc', '/station/koppeln', '/api/v1/anklopfen'])('nimmt %s nur kurze Formulare an', async (weg) => {
		const status = async (laenge: number) => (await anfragen({ method: 'POST', body: new URLSearchParams({ name: 'x'.repeat(laenge) }) }, async (e) => new Response(String(((await e.request.formData()).get('name') as string).length)), {}, weg)).status;
		expect([await status(200), await status(200_000)]).toEqual([200, 413]);
	});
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

describe('Einbetten', () => {
	it.each([['/anmelden', 200], ['/liste', 303], ['/api/v1/info', 401]])('keine fremde Seite darf %s in einen Rahmen setzen', async (pfad, status) => {
		const url = new URL(pfad, 'https://styr.example.net');
		const event = { request: new Request(url), url, route: { id: pfad }, cookies: { get: () => undefined, set: () => {}, delete: () => {} }, locals: {}, getClientAddress: () => '192.0.2.1' };
		const r = await Promise.resolve(handle({ event: event as never, resolve: (async () => new Response('seite')) as never })).catch((e: { status: number }) => e);
		// Eine Umleitung wirft SvelteKit. Der Browser zeigt sie nie an, also braucht sie den Schutz nicht.
		if (r instanceof Response) expect([r.status, r.headers.get('content-security-policy'), r.headers.get('x-frame-options'), r.headers.get('x-content-type-options')]).toEqual([status, "frame-ancestors 'self'", 'SAMEORIGIN', 'nosniff']);
		else expect(r.status).toBe(status);
	});
	it('lässt stehen, was ein Weg strenger setzt, etwa bei hochgeladenen Bildern', async () => {
		const url = new URL('/anmelden', 'https://styr.example.net');
		const event = { request: new Request(url), url, route: { id: '/anmelden' }, cookies: { get: () => undefined, set: () => {}, delete: () => {} }, locals: {}, getClientAddress: () => '192.0.2.1' };
		const streng = "default-src 'none'; sandbox";
		const r = await handle({ event: event as never, resolve: (async () => new Response('bild', { headers: { 'content-security-policy': streng } })) as never });
		expect(r.headers.get('content-security-policy')).toBe(streng);
	});
});
