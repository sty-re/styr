/** Der Hinweis, wohin etwas geht (lib/ki_hinweise.svelte.ts), und was die Leitung tut, wenn er nicht mehr stimmt. */
import { describe, expect, it, vi } from 'vitest';
import { Hinweise, sprechen_satz, type Angebot, type Angebote } from '#lib/ki_hinweise.svelte';
import { seite_im } from '#lib/rezept_leitung';
import { bis_sichtbar } from '#lib/sichtbar';

vi.mock('#lib/netz', () => ({ offline: () => false, am_netz: (f: unknown) => f instanceof TypeError }));
vi.mock('#lib/pfad', () => ({ pfad: (p: string) => p }));

it('nennt alle, zu denen Gesprochenes geht', () => {
	expect(sprechen_satz({ wohin: null })).toBe('Was du sprichst, bleibt in deinem Netz.');
	expect(sprechen_satz({ wohin: null, danach: null })).toMatch(/bleibt in deinem Netz/);
	expect(sprechen_satz({ wohin: null, danach: 'Anthropic' })).toMatch(/Aufgeschrieben wird in deinem Netz.*an Anthropic/);
	expect(sprechen_satz({ wohin: 'OpenAI' })).toMatch(/an OpenAI\.$/);
	expect(sprechen_satz({ wohin: 'OpenAI', danach: 'Anthropic' })).toMatch(/an OpenAI\..*an Anthropic/);
	expect(sprechen_satz({ wohin: 'OpenAI', danach: 'OpenAI' })).toBe('Was du sprichst, geht zum Aufschreiben und Lesen an OpenAI.');
});

const angebot = (ziel: string, neu: boolean): Angebot => ({ wohin: 'X', neu, ziel });
const alles = (a: Angebot): Angebote => ({ lesen: a, sprache: a });
/** Ein Server, der nur `heute` annimmt. */
function aufbauen(vorher: Angebote, heute: Angebote, sichtbar?: (s: AbortSignal) => Promise<void>) {
	const gezeigt: (string | null)[] = [];
	const hinweise = new Hinweise(vorher);
	const seite = seite_im({
		indexedDB: () => undefined,
		locks: () => undefined,
		kanal: () => undefined,
		jetzt: () => 0,
		sichtbar,
		fetch: async (_, init) => {
			const ziel = new Headers(init!.headers).get('x-styr-ziel');
			gezeigt.push(ziel);
			return Response.json(ziel === heute.sprache!.ziel ? { text: 'Salz' } : { hinweis: heute }, { status: ziel === heute.sprache!.ziel ? 200 : 409, headers: { 'x-styr': '1' } });
		}
	});
	return { gezeigt, hinweise, sagen: (signal = new AbortController().signal) => seite.lesewege_fuer('r', 'anna', hinweise).verstehen(new Blob(['x']), signal) };
}

it('bei einem neuen Empfänger fragt sie erst, dann geht dasselbe noch einmal', async () => {
	const { gezeigt, hinweise, sagen } = aufbauen(alles(angebot('alt', false)), alles(angebot('neu', true)));
	expect(await sagen()).toEqual({ art: 'hinweis' });
	expect([hinweise.muss('sprache'), gezeigt]).toEqual([true, ['alt']]);
	hinweise.gesagt('sprache');
	expect(await sagen()).toEqual({ art: 'da', text: 'Salz' });
	expect(gezeigt).toEqual(['alt', 'neu']);
});

it('kennt die Person den neuen schon, fragt sie nicht. Und im Kreis geht es nie', async () => {
	const bekannt = aufbauen(alles(angebot('alt', false)), alles(angebot('neu', false)));
	expect(await bekannt.sagen()).toEqual({ art: 'da', text: 'Salz' });
	const immer_anders = aufbauen(alles(angebot('alt', false)), { lesen: null, sprache: angebot('neu', false) });
	immer_anders.hinweise.neue = () => {};
	expect(await immer_anders.sagen()).toEqual({ art: 'hinweis' });
	expect(immer_anders.gezeigt).toHaveLength(2);
});

it('was die Person noch nicht kennt, geht nicht hinaus, auch wenn jemand vergaß zu fragen', async () => {
	const { gezeigt, sagen } = aufbauen(alles(angebot('neu', true)), alles(angebot('neu', true)));
	expect(await sagen()).toEqual({ art: 'hinweis' });
	expect(gezeigt).toEqual([]);
});

it('das Ja gilt nur für die Empfänger, die dastanden, und bei Gesprochenem stehen immer alle da', () => {
	const mit = (sprecher: string, leser: string): Angebote => ({ lesen: { wohin: leser, neu: false, ziel: leser }, sprache: { wohin: sprecher, danach: leser, neu: true, ziel: `${sprecher}+${leser}` } });
	const h = new Hinweise(mit('OpenAI', 'Anthropic'));
	const frage = h.frage('sprache');
	// Nur der Sprachdienst hat gewechselt, und das Lesen ist längst bestätigt.
	h.neue(mit('Neuland', 'Anthropic'));
	frage.ja();
	expect(h.muss('sprache')).toBe(true);
	expect(h.frage('sprache').nachricht).toMatch(/Neuland.*Anthropic/);
	h.frage('sprache').ja();
	expect(h.muss('sprache')).toBe(false);
});

describe('Im Hintergrund', () => {
	const seite = () => Object.assign(new EventTarget(), { visibilityState: 'hidden' as DocumentVisibilityState });
	const gleich = () => new Promise((f) => setTimeout(f));

	it('beginnt keine Anfrage: Sie wartet, bis die Seite wieder zu sehen ist', async () => {
		const s = seite();
		const { gezeigt, sagen } = aufbauen(alles(angebot('x', false)), alles(angebot('x', false)), (signal) => bis_sichtbar(signal, s as never));
		const lauf = sagen();
		await gleich();
		expect(gezeigt).toEqual([]);
		s.visibilityState = 'visible';
		s.dispatchEvent(new Event('visibilitychange'));
		expect(await lauf).toEqual({ art: 'da', text: 'Salz' });
	});

	it('auch kein zweiter Versuch, und nach einem Abbruch gar nichts mehr', async () => {
		const s = seite();
		s.visibilityState = 'visible';
		const weg = new AbortController();
		let versuche = 0;
		const { gezeigt, sagen } = aufbauen(alles(angebot('alt', false)), alles(angebot('neu', false)), async (signal) => {
			if (++versuche === 2) s.visibilityState = 'hidden';
			await bis_sichtbar(signal, s as never);
		});
		const lauf = sagen(weg.signal);
		await gleich();
		expect(gezeigt).toEqual(['alt']);
		weg.abort();
		expect(await lauf).toEqual({ art: 'netz' });
		expect(gezeigt).toEqual(['alt']);
	});
});
