/**
 * Mitkochen von beiden Seiten (2026-12-27): `lib/mitkochen.ts` im Browser
 * gegen `lib/server/kochen.ts`, dazwischen eine Leitung, die abreißt oder
 * hängt. Einzeln stimmten beide, was dazwischen verloren ging, sah niemand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alles_vergessen, laufende_sitzung, nachricht } from '#lib/server/kochen';
import { mitkochen, type Kochinhalt, type Kochstand, type KochTimer } from '#lib/mitkochen';

type Zuhoerer = { bereiche: Record<string, () => void>; verbunden?: () => void };
const live = vi.hoisted(() => ({ hoeren: new Set<unknown>() }));
vi.mock('#lib/live', () => ({ hoeren: (z: unknown) => (live.hoeren.add(z), () => void live.hoeren.delete(z)) }));
vi.mock('#lib/pfad', () => ({ pfad: (weg: string) => weg }));

const R = '11111111-1111-4111-8111-111111111111';
const S1 = '22222222-2222-4222-8222-222222222221';
const S2 = '22222222-2222-4222-8222-222222222222';
const ANNA = { id: 'anna', name: 'Anna', farbe: '#2f9e44', bildUrl: null };
const BEN = { id: 'ben', name: 'Ben', farbe: '#d13438', bildUrl: null };
const uhr: KochTimer = { id: `${S2}-0`, schritt: S2, sekunden: 600, laeuft: true, rest_ms: 600_000 };

/** Die Leitung von Annas Gerät. */
let netz: 'da' | 'weg' = 'da';
let ms = 0;
const gesendet: Record<string, unknown>[] = [];

/** Annas Kochmodus: handelt zuerst bei sich, wie `Kochmodus.svelte`. */
function anna(sitzung: string | null = null) {
	const ich = { seite: 0, haken: [] as string[], timer: [] as KochTimer[], stand: null as Kochstand | null, beendet: null as string | null, vorbei: 0 };
	const lesen = (): Kochinhalt => ({ seite: ich.seite, schritt: null, haken: ich.haken, timer: ich.timer, essen_ms: null, meine: [], portionen: 4 });
	const v = mitkochen({
		rezeptId: R,
		sitzung,
		lesen,
		zeigen: (s) => Object.assign(ich, { stand: s, seite: s.seite, haken: s.haken, timer: s.timer }),
		beendet: (name) => (ich.beendet = name),
		vorbei: () => Object.assign(ich, { vorbei: ich.vorbei + 1, seite: 0, haken: [], timer: [] }),
		verbunden: () => {}
	});
	return {
		ich,
		v,
		blaettern: (seite: number) => ((ich.seite = seite), v.tun({ art: 'seite', seite, schritt: null })),
		timer: (t: KochTimer) => ((ich.timer = [...ich.timer, t]), v.tun({ art: 'timer', timer: t }))
	};
}
const ben = (n: object) => nachricht(R, BEN, { geraet: 'ben', ...n })!;
const ben_kocht = (mehr: object = {}) => ben({ art: 'abgleichen', sitzung: null, version: null, seite: 0, haken: [], timer: [], ...mehr }).stand!;
const ereignis = (art: string) => (live.hoeren as Set<Zuhoerer>).forEach((z) => z.bereiche[art]?.());
const vergehen = (t: number) => vi.advanceTimersByTimeAsync(t);

beforeEach(() => {
	vi.useFakeTimers();
	alles_vergessen();
	live.hoeren.clear();
	gesendet.length = 0;
	netz = 'da';
	ms = 20;
	vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
	vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
	vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
		await new Promise((r) => setTimeout(r, ms));
		if (netz === 'weg') throw new TypeError('Failed to fetch');
		const n = JSON.parse(body);
		gesendet.push(n);
		const a = nachricht(R, ANNA, n);
		return new Response(JSON.stringify(a ?? {}), { status: a ? 200 : 400 });
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('Lücke im Netz', () => {
	it('ein Timer aus der Lücke bleibt, auch wenn der andere inzwischen etwas abgehakt hat', async () => {
		const a = anna();
		await vergehen(100);
		const { sitzung } = ben_kocht();
		ereignis('kochen');
		await vergehen(100);

		netz = 'weg';
		a.timer(uhr);
		await vergehen(1000);
		ben({ art: 'haken', sitzung, id: 'mehl', an: true });
		await vergehen(9000);
		netz = 'da';
		await vergehen(5000);

		const s = laufende_sitzung(R)!;
		expect(s.haken).toEqual(['mehl']);
		expect(s.timer).toHaveLength(1);
		// Die Uhr lief weiter, solange das Netz weg war.
		expect(s.timer[0].rest_ms).toBeLessThan(600_000 - 9_000);
		expect(s.timer[0].rest_ms).toBeGreaterThan(600_000 - 17_000);
		expect(a.ich.haken).toEqual(['mehl']);
		expect(a.ich.timer).toHaveLength(1);
	});

	it('wer in der Lücke blättert, wirft danach niemanden zurück', async () => {
		const a = anna();
		await vergehen(100);
		const { sitzung } = ben_kocht();
		ereignis('kochen');
		await vergehen(100);
		netz = 'weg';
		a.blaettern(1);
		await vergehen(1000);
		ben({ art: 'seite', sitzung, seite: 5 });
		netz = 'da';
		await vergehen(5000);
		expect(laufende_sitzung(R)!.seite).toBe(5);
		expect(a.ich.seite).toBe(5);
	});

	it('was der Server nie annimmt, hält das Weitere nicht auf', async () => {
		const a = anna();
		await vergehen(100);
		a.timer({ ...uhr, sekunden: 0 });
		a.v.tun({ art: 'haken', id: 'mehl', an: true });
		await vergehen(500);
		expect(laufende_sitzung(R)!.haken).toEqual(['mehl']);
	});
});

describe('Einsteigen', () => {
	it('wer gleich weitertippt, bevor er den Stand sieht, wirft die anderen nicht zurück', async () => {
		ben_kocht({ seite: 7 });
		ms = 900;
		const a = anna();
		await vergehen(250);
		a.blaettern(1);
		await vergehen(4000);
		expect(laufende_sitzung(R)!.seite).toBe(7);
		expect(a.ich.seite).toBe(7);
	});

	it('allein gilt der schnelle Tipp', async () => {
		ms = 900;
		const a = anna();
		await vergehen(250);
		a.blaettern(1);
		await vergehen(4000);
		expect(laufende_sitzung(R)!.seite).toBe(1);
		expect(a.ich.seite).toBe(1);
	});

	it('hat jemand das gemerkte Kochen inzwischen beendet, fängt es vorn an', async () => {
		const { sitzung } = ben_kocht({ seite: 5, haken: ['mehl'] });
		ben({ art: 'beenden', sitzung });
		const a = anna(sitzung);
		Object.assign(a.ich, { seite: 5, haken: ['mehl'] });
		await vergehen(200);
		expect(a.ich).toMatchObject({ vorbei: 1, beendet: null, seite: 0, haken: [] });
		expect(laufende_sitzung(R)).toMatchObject({ seite: 0, haken: [] });
	});
});

describe('Verlassen', () => {
	it('ein Timer, der gerade erst gestellt ist, kommt noch vor dem „Fertig“ an', async () => {
		const a = anna();
		await vergehen(100);
		a.timer(uhr);
		a.v.verlassen(true);
		await vergehen(500);
		expect(gesendet.map((n) => n.art).slice(-2)).toEqual(['timer', 'beenden']);
		expect(laufende_sitzung(R)!.timer).toHaveLength(1);
	});

	it('„Fertig“ in einer Netzlücke kommt an, sobald das Netz wieder da ist, einmal', async () => {
		const a = anna();
		await vergehen(100);
		netz = 'weg';
		a.timer(uhr);
		a.v.verlassen(true);
		await vergehen(15_000);
		expect(laufende_sitzung(R)!.geraete).toBe(1);
		netz = 'da';
		await vergehen(5000);
		expect(gesendet.map((n) => n.art).slice(-2)).toEqual(['timer', 'beenden']);
		// Der Ofen läuft weiter, gekocht wird nicht mehr.
		expect(laufende_sitzung(R)).toMatchObject({ geraete: 0, timer: [{ id: uhr.id }] });
		await vergehen(60_000);
		expect(gesendet.filter((n) => n.art === 'beenden')).toHaveLength(1);
	});

	it('ist das Rezept inzwischen gelöscht, fragt es nicht eine halbe Stunde lang nach', async () => {
		const a = anna();
		await vergehen(100);
		let n = 0;
		vi.stubGlobal('fetch', async () => (n++, new Response('{}', { status: 404, headers: { 'x-styr': '1' } })));
		a.v.verlassen(true);
		await vergehen(60_000);
		expect(n).toBe(1);
	});

	it.each([1500, 20_000])('kocht inzwischen jemand weiter, gilt das nach %i ms nachgeholte „Fertig“ nur für das eigene Gerät', async (luecke) => {
		const a = anna();
		await vergehen(100);
		const { sitzung } = ben_kocht();
		await vergehen(100);
		netz = 'weg';
		a.v.verlassen(true);
		await vergehen(luecke);
		ben({ art: 'seite', sitzung, seite: 6 });
		netz = 'da';
		await vergehen(9000);
		expect(gesendet.at(-1)).toMatchObject({ art: 'beenden' });
		expect(laufende_sitzung(R)).toMatchObject({ sitzung, seite: 6, geraete: 1 });
	});

	it.each([2000, 6000])('wer nach %i ms wieder anfängt, wird vom „Fertig“ von eben nicht hinausgeworfen', async (pause) => {
		const a = anna();
		await vergehen(100);
		netz = 'weg';
		a.v.verlassen(true);
		await vergehen(pause);
		const wieder = anna();
		netz = 'da';
		await vergehen(20_000);
		ereignis('kochen');
		await vergehen(100);
		expect([wieder.ich.beendet, laufende_sitzung(R) ? 'kocht' : 'weg']).toEqual([null, 'kocht']);
	});

	it('wer schließt, während die Sitzung gerade entsteht, bleibt nicht als Gerät stehen', async () => {
		const a = anna();
		await vergehen(5);
		a.v.verlassen(false);
		await vergehen(500);
		expect(laufende_sitzung(R)).toBeNull();
	});
});

describe('Lebenszeichen', () => {
	it('ein offenes Gerät zählt weiter, ein beendetes nach drei Minuten nicht mehr', async () => {
		ben_kocht();
		const a = anna();
		await vergehen(100);
		expect(a.ich.stand!.geraete).toBe(2);
		await vergehen(200_000);
		expect(a.ich.stand!.geraete).toBe(1);
		expect(laufende_sitzung(R)!.geraete).toBe(1);
	});
});
