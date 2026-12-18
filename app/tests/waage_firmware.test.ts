/**
 * Firmware der Küchenwaage (docs/waage.md › Aktualisieren): je Platine
 * eine Fassung, Platine und Fassung aus dem Abbild, Auskunft und Abbild
 * mit Range, Zurückziehen.
 */
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { firmware_loeschen, firmware_speichern, FIRMWARE_HOECHSTENS } from '#lib/server/waage_geraet';
import { firmware_geaendert, stand, waage_vergessen } from '#lib/server/waage';
import { handle } from '../src/hooks.server';
import { GET as auskunft_get } from '../src/routes/waage/v1/firmware/[platine]/+server';
import { GET as abbild_get } from '../src/routes/waage/v1/firmware/[platine]/[datei]/+server';
import { leeren } from './hilfe';

beforeEach(async () => {
	await leeren();
	waage_vergessen();
});

/** Ein Abbild, wie es ESP-IDF schreibt: Kopf, Segmentkopf, esp_app_desc_t, dann Zufall. */
function abbild(projekt: string, fassung: string, groesse = 200_000): Uint8Array {
	const d = new Uint8Array(groesse);
	for (let i = 0; i < groesse; i++) d[i] = (i * 2654435761) >>> 24;
	d[0] = 0xe9;
	new DataView(d.buffer).setUint32(32, 0xabcd5432, true);
	d.fill(0, 48, 112);
	d.set(new TextEncoder().encode(fassung), 48);
	d.set(new TextEncoder().encode(projekt), 80);
	return d;
}

const sha = (d: Uint8Array) => createHash('sha256').update(d).digest('hex');

async function auskunft(platine: string) {
	const r = await auskunft_get({ params: { platine } } as any);
	return { status: r.status, body: await r.json() };
}

async function holen(platine: string, datei: string, range?: string) {
	const request = new Request(`https://styr.test/waage/v1/firmware/${platine}/${datei}`, {
		headers: range ? { range } : {}
	});
	const r = await abbild_get({ params: { platine, datei }, request } as any);
	return { r, bytes: new Uint8Array(await r.arrayBuffer()) };
}

describe('Hochladen', () => {
	it('liest Platine und Fassung aus dem Abbild', async () => {
		const d = abbild('styr-waage-testboard', '1.0.3');
		const f = await firmware_speichern(d, null);
		expect(f).toMatchObject({ platine: 'testboard', fassung: '1.0.3', groesse: d.byteLength, sha256: sha(d) });
	});

	it('lehnt ab, was nicht das Abbild einer bekannten Platine ist', async () => {
		const falsch = abbild('styr-waage-testboard', '1.0.3');
		falsch[0] = 0xea;
		await expect(firmware_speichern(falsch, null)).rejects.toThrow(/kein Abbild/);
		const ohne = abbild('styr-waage-testboard', '1.0.3');
		ohne[32] = 0;
		await expect(firmware_speichern(ohne, null)).rejects.toThrow(/App-Beschreibung/);
		await expect(firmware_speichern(abbild('styr-waage', '1.0.3'), null)).rejects.toThrow(/styr-waage-testboard/);
		await expect(firmware_speichern(abbild('styr-waage-messen', '1.0.3'), null)).rejects.toThrow(/nur/);
		await expect(firmware_speichern(abbild('styr-waage-testboard', 'v1.0.3-dirty'), null)).rejects.toThrow(/Fassung/);
		await expect(firmware_speichern(abbild('styr-waage-testboard', '1.0.3', FIRMWARE_HOECHSTENS + 1), null)).rejects.toThrow(
			/4 MB/
		);
		expect((await auskunft('testboard')).status).toBe(404);
	});
});

describe('Je Platine', () => {
	it('hält je Platine eine Fassung, getrennt voneinander', async () => {
		const t1 = abbild('styr-waage-testboard', '1.0.1');
		const p = abbild('styr-waage-platine-a', '1.1.0', 150_000);
		await firmware_speichern(t1, null);
		await firmware_speichern(p, null);
		const t2 = abbild('styr-waage-testboard', '1.0.2', 180_000);
		await firmware_speichern(t2, null);

		expect(await auskunft('testboard')).toEqual({ status: 200, body: { fassung: '1.0.2', groesse: 180_000, sha256: sha(t2) } });
		expect(await auskunft('platine-a')).toEqual({ status: 200, body: { fassung: '1.1.0', groesse: 150_000, sha256: sha(p) } });
		// Die alte Fassung des Testboards ist weg, und keine Platine bekommt das Abbild der anderen.
		expect((await holen('testboard', '1.0.1.bin')).r.status).toBe(404);
		expect((await holen('platine-a', '1.0.2.bin')).r.status).toBe(404);
		expect((await holen('testboard', '1.1.0.bin')).r.status).toBe(404);
		expect((await auskunft('unbekannt')).status).toBe(404);

		await firmware_geaendert();
		expect((await stand()).fassungen).toEqual({ testboard: '1.0.2', 'platine-a': '1.1.0' });
	});

	it('zurückgezogen sagt die Auskunft keine, die andere Platine bleibt', async () => {
		await firmware_speichern(abbild('styr-waage-testboard', '1.0.1'), null);
		await firmware_speichern(abbild('styr-waage-platine-a', '1.1.0'), null);
		expect((await stand()).fassungen).toEqual({ testboard: '1.0.1', 'platine-a': '1.1.0' });

		expect(await firmware_loeschen('testboard')).toBe(true);
		await firmware_geaendert();
		expect((await auskunft('testboard')).status).toBe(404);
		expect((await holen('testboard', '1.0.1.bin')).r.status).toBe(404);
		expect((await stand()).fassungen).toEqual({ 'platine-a': '1.1.0' });
		expect(await firmware_loeschen('testboard')).toBe(false);
	});
});

describe('Abbild', () => {
	const d = abbild('styr-waage-testboard', '1.0.1', 100_000);
	beforeEach(async () => {
		await firmware_speichern(d, null);
	});

	it('ganz, mit ETag und ohne Kompression', async () => {
		const { r, bytes } = await holen('testboard', '1.0.1.bin');
		expect(r.status).toBe(200);
		expect(r.headers.get('etag')).toBe(`"${sha(d)}"`);
		expect(r.headers.get('content-length')).toBe('100000');
		expect(r.headers.get('accept-ranges')).toBe('bytes');
		expect(r.headers.get('content-type')).toBe('application/octet-stream');
		expect(r.headers.get('content-encoding')).toBeNull();
		expect(bytes).toEqual(d);
	});

	it('mit Range: Anfang, Mitte, ab einem Byte bis zum Ende, die letzten Bytes', async () => {
		for (const [range, von, bis] of [
			['bytes=0-99', 0, 99],
			['bytes=40000-40009', 40_000, 40_009],
			['bytes=99000-', 99_000, 99_999],
			['bytes=-10', 99_990, 99_999],
			['bytes=99990-200000', 99_990, 99_999]
		] as const) {
			const { r, bytes } = await holen('testboard', '1.0.1.bin', range);
			expect(r.status, range).toBe(206);
			expect(r.headers.get('content-range')).toBe(`bytes ${von}-${bis}/100000`);
			expect(r.headers.get('content-length')).toBe(String(bis - von + 1));
			expect(r.headers.get('etag')).toBe(`"${sha(d)}"`);
			expect(bytes).toEqual(d.subarray(von, bis + 1));
		}
	});

	it('ein unerfüllbarer Bereich gibt 416 mit der Größe', async () => {
		for (const range of ['bytes=100000-', 'bytes=500-100', 'bytes=-0']) {
			const { r } = await holen('testboard', '1.0.1.bin', range);
			expect(r.status, range).toBe(416);
			expect(r.headers.get('content-range')).toBe('bytes */100000');
		}
	});

	it('ohne Schlüssel kommt die Waage an nichts davon', async () => {
		for (const pfad of ['/waage/v1/firmware/testboard', '/waage/v1/firmware/testboard/1.0.1.bin']) {
			const event = {
				url: new URL(`https://styr.test${pfad}`),
				request: new Request(`https://styr.test${pfad}`),
				cookies: { get: () => undefined, set() {}, delete() {} },
				locals: {},
				getClientAddress: () => '10.0.0.7'
			};
			const r = await handle({ event: event as any, resolve: async () => new Response('durch') });
			expect(r.status, pfad).toBe(401);
		}
	});
});
