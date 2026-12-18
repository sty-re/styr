/**
 * Live-Abgleich (lib/server/live.ts, routes/live/+server.ts, 2026-12-04).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, vorrat as vorrat_tabelle } from '#lib/server/db/schema';
import { melden, zuhoeren, zuhoerende } from '#lib/server/live';
import { aktion, leeren } from './hilfe';
import { actions as liste } from '../src/routes/liste/+page.server';
import { actions as vorrat } from '../src/routes/vorrat/+page.server';
import { GET } from '../src/routes/live/+server';

beforeEach(leeren);

let abmelden: (() => void)[] = [];
afterEach(() => {
	abmelden.forEach((f) => f());
	abmelden = [];
});

function mitschreiben() {
	const gehoert: string[] = [];
	abmelden.push(zuhoeren((b) => gehoert.push(b)));
	return gehoert;
}

describe('Live-Abgleich', () => {
	it('meldet jede Änderung an der Liste', async () => {
		const gehoert = mitschreiben();

		await aktion(liste, 'hinzufuegen', { eingabe: '2 l Milch' });
		const [p] = await db.select().from(einkaufsposten);
		await aktion(liste, 'umschalten', { id: p.id });
		await aktion(liste, 'menge', { id: p.id, menge: '3 l' });
		await aktion(liste, 'kategorie', { id: p.id, kategorie: 'backwaren' });
		await aktion(liste, 'aufraeumen');

		expect(gehoert).toEqual(['liste', 'liste', 'liste', 'liste', 'liste']);
	});

	it('meldet auch, was aus dem Vorrat auf die Liste wandert', async () => {
		const [mehl] = await db.insert(lebensmittel).values({ name: 'Mehl' }).returning();
		const [v] = await db
			.insert(vorrat_tabelle)
			.values({ lebensmittelId: mehl.id, menge: 0, einheit: 'g' })
			.returning();
		const gehoert = mitschreiben();
		await aktion(vorrat, 'auf_die_liste', { id: v.id });
		expect(gehoert).toEqual(['liste']);
	});

	it('ein abgerissener Hörer hält die anderen nicht auf', () => {
		abmelden.push(
			zuhoeren(() => {
				throw new Error('Kanal zu');
			})
		);
		const gehoert = mitschreiben();
		melden('liste');
		expect(gehoert).toEqual(['liste']);
	});

	it('der Kanal schreibt Ereignisse und meldet sich beim Abbruch ab', async () => {
		const vorher = zuhoerende();
		const abbruch = new AbortController();
		const antwort = await GET({
			request: new Request('http://styr.test/live', { signal: abbruch.signal })
		} as any);
		expect(antwort.headers.get('content-type')).toContain('text/event-stream');
		expect(zuhoerende()).toBe(vorher + 1);

		const leser = antwort.body!.getReader();
		const text = new TextDecoder();
		expect(text.decode((await leser.read()).value)).toContain('retry: 3000');

		melden('liste');
		expect(text.decode((await leser.read()).value)).toBe('event: liste\ndata: {}\n\n');

		abbruch.abort();
		expect(zuhoerende()).toBe(vorher);
		expect((await leser.read()).done).toBe(true);
	});
});
