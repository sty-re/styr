/**
 * „Rückgängig“ im Browser (lib/rueckgaengig.ts, 2026-12-27): Der Hinweis
 * bleibt beim Seitenwechsel stehen. Zurück muss es auf der Seite gehen, auf
 * der gelöscht wurde.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { geloescht_melden, zuruecknehmen } from '#lib/rueckgaengig';

const gesehen = vi.hoisted(() => ({ hinweis: null as { text: string; rueckgaengig: () => Promise<void> } | null, gerufen: [] as unknown[][] }));
vi.mock('#lib/hinweis.svelte', () => ({ hinweis_zeigen: (h: typeof gesehen.hinweis) => (gesehen.hinweis = h) }));
vi.mock('#lib/netz', () => ({ ergebnis_setzen: async () => false, netz_sicher: (_was: string, nachher: unknown) => () => nachher, neu_laden: async () => true, absenden: async (...a: unknown[]) => (gesehen.gerufen.push(a), true) }));

beforeEach(() => Object.assign(gesehen, { hinweis: null, gerufen: [] }));

const loeschen = async (action: string, geloescht: unknown[]) => {
	const danach = await geloescht_melden('„Lasagne“ herausgenommen', '„Lasagne“')({ action: new URL(action) } as never);
	await danach!({ result: { type: 'success', status: 200, data: { geloescht } }, update: async () => {} } as never);
};

it('holt es dort zurück, wo es gelöscht wurde, gleich, welche Seite inzwischen offen ist', async () => {
	await loeschen('http://styr.test/essen?woche=2026-12-27&/entfernen', [{ id: 'a' }]);
	expect(gesehen.hinweis!.text).toBe('„Lasagne“ herausgenommen');
	await gesehen.hinweis!.rueckgaengig();
	expect(gesehen.gerufen).toEqual([['wiederherstellen', { zeilen: '[{"id":"a"}]' }, '„Lasagne“', '/essen']]);
});

it('auch, was ohne Formular ging, geht dort zurück, wo es geschah', async () => {
	const zurueck = zuruecknehmen('charge_zurueck', { buchung: 'b' }, '„Mais“', '/vorrat');
	await zurueck();
	expect(gesehen.gerufen).toEqual([['charge_zurueck', { buchung: 'b' }, '„Mais“', '/vorrat']]);
});

it('ohne gelöschte Zeile gibt es nichts zurückzuholen', async () => {
	await loeschen('http://styr.test/essen?/entfernen', []);
	expect(gesehen.hinweis).toBeNull();
});
