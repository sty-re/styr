/** Der Hinweis, wohin etwas geht (lib/ki_hinweise.svelte.ts), und was die Leitung tut, wenn er nicht mehr stimmt. */
import { expect, it, vi } from 'vitest';
import { Hinweise, sprechen_satz, type Angebot, type Angebote } from '#lib/ki_hinweise.svelte';
import { seite_im } from '#lib/rezept_leitung';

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
function aufbauen(vorher: Angebote, heute: Angebote) {
	const gezeigt: (string | null)[] = [];
	const hinweise = new Hinweise(vorher);
	const seite = seite_im({
		indexedDB: () => undefined,
		locks: () => undefined,
		kanal: () => undefined,
		jetzt: () => 0,
		fetch: async (_, init) => {
			const ziel = new Headers(init!.headers).get('x-styr-ziel');
			gezeigt.push(ziel);
			return Response.json(ziel === heute.sprache!.ziel ? { text: 'Salz' } : { hinweis: heute }, { status: ziel === heute.sprache!.ziel ? 200 : 409, headers: { 'x-styr': '1' } });
		}
	});
	return { gezeigt, hinweise, sagen: () => seite.lesewege_fuer('r', 'anna', hinweise).verstehen(new Blob(['x']), new AbortController().signal) };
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
