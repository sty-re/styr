/** Entnehmen in einer Einheit, in der nichts daliegt (`styr.book_stock` in Home Assistant, `/api/v1/bestand`): Die Meldung sagt, was da ist. */
import { beforeEach, expect, it } from 'vitest';
import { bestand_buchen } from '#lib/server/bestand';
import { leeren } from './hilfe';

beforeEach(leeren);
const grund = (f: Promise<unknown>) => f.then(() => null, (e: Error) => e.message);

it('nennt, was in einer anderen Einheit da ist, statt „nichts“', async () => {
	await bestand_buchen({ name: 'Reis', menge: 2, einheit: 'kg' }, undefined);
	expect(await grund(bestand_buchen({ name: 'Reis', menge: -1, einheit: 'Packung' }, undefined))).toBe('Im Vorrat steht davon: 2 kg. In der Einheit „Packung“ ist nichts da.');
	await bestand_buchen({ name: 'Reis', menge: 1, einheit: 'Dose' }, undefined);
	expect(await grund(bestand_buchen({ name: 'Reis', menge: -1, einheit: 'Packung' }, undefined))).toMatch(/^Im Vorrat steht davon: (2 kg und 1 Dose|1 Dose und 2 kg)\. In der Einheit „Packung“ ist nichts da\.$/);
});

it('ist wirklich nichts da, bleibt es bei der bisherigen Meldung', async () => {
	await bestand_buchen({ name: 'Reis', menge: 2, einheit: 'kg' }, undefined);
	await bestand_buchen({ name: 'Reis', menge: -2, einheit: 'kg' }, undefined);
	expect(await grund(bestand_buchen({ name: 'Reis', menge: -1, einheit: 'Packung' }, undefined))).toBe('Laut Styr ist davon nichts im Vorrat.');
	expect(await grund(bestand_buchen({ name: 'Hirse', menge: -1, einheit: 'kg' }, undefined))).toBe('Laut Styr ist davon nichts im Vorrat.');
});
