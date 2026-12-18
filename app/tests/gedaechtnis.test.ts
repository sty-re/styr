/**
 * Essensplan mit Gedächtnis (lib/gedaechtnis.ts, lib/server/gedaechtnis.ts – 2026-12-04).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { essensplan, rezept } from '#lib/server/db/schema';
import { lange_nicht, tage_zwischen, wann_text } from '#lib/gedaechtnis';
import { rezepte_mit_gedaechtnis } from '#lib/server/gedaechtnis';
import { actions } from '../src/routes/essen/+page.server';
import { leeren } from './hilfe';

beforeEach(leeren);

const HEUTE = '2026-12-04';

describe('Text', () => {
	it('grob, aber ehrlich', () => {
		expect(wann_text(null, HEUTE)).toBe('noch nie');
		expect(wann_text('2026-12-04', HEUTE)).toBe('heute');
		expect(wann_text('2026-12-03', HEUTE)).toBe('gestern');
		expect(wann_text('2026-11-25', HEUTE)).toBe('vor 9 Tagen');
		expect(wann_text('2026-11-13', HEUTE)).toBe('vor 3 Wochen');
		expect(wann_text('2026-08-01', HEUTE)).toBe('vor 4 Monaten');
		expect(wann_text('2025-10-01', HEUTE)).toBe('vor über einem Jahr');
		// Über den Monatswechsel und die Zeitumstellung hinweg ganze Tage.
		expect(tage_zwischen('2026-10-24', '2026-10-26')).toBe(2);
	});
});

describe('Gedächtnis aus dem Plan', () => {
	async function anlegen(titel: string, tage: string[]) {
		const [r] = await db.insert(rezept).values({ titel }).returning();
		for (const datum of tage) await db.insert(essensplan).values({ datum, rezeptId: r.id });
		return r;
	}

	it('zuletzt bis heute, demnächst danach, Vorschläge: lange her zuerst, dann noch nie', async () => {
		await anlegen('Gulasch', ['2026-09-10', '2026-10-20']); // vor 6 Wochen
		await anlegen('Crêpes', ['2026-11-01']); // vor 5 Wochen
		await anlegen('Linsencurry', ['2026-11-28']); // vor 6 Tagen – zu frisch
		await anlegen('Lasagne', ['2026-10-01', '2026-12-06']); // wieder geplant
		await anlegen('Pizza', ['2026-12-04']); // heute
		await anlegen('Risotto', []); // noch nie

		const alle = await rezepte_mit_gedaechtnis(HEUTE);
		const von = (t: string) => alle.find((r) => r.titel === t)!;
		expect(von('Gulasch')).toMatchObject({ zuletzt: '2026-10-20', demnaechst: null });
		expect(von('Lasagne')).toMatchObject({ zuletzt: '2026-10-01', demnaechst: '2026-12-06' });
		expect(von('Pizza').zuletzt).toBe('2026-12-04');
		expect(von('Risotto')).toMatchObject({ zuletzt: null, demnaechst: null });

		expect(lange_nicht(alle, HEUTE).map((r) => r.titel)).toEqual(['Gulasch', 'Crêpes', 'Risotto']);
		expect(lange_nicht(alle, HEUTE, 1).map((r) => r.titel)).toEqual(['Gulasch']);
	});

	it('ein Vorschlags-Chip plant das Rezept, auch wenn die Auswahlliste leer bleibt', async () => {
		const gulasch = await anlegen('Gulasch', []);
		const daten = new FormData();
		daten.append('datum', '2026-12-05');
		daten.append('rezept_id', ''); // die Auswahlliste
		daten.append('freitext', '');
		daten.append('rezept_id', gulasch.id); // der getippte Chip
		const ergebnis = await actions.planen({
			request: new Request('http://styr.test/essen?/planen', { method: 'POST', body: daten }),
			locals: {}
		} as any);
		expect(ergebnis).toEqual({ erfolg: true });
		const [e] = await db.select().from(essensplan);
		expect(e).toMatchObject({ datum: '2026-12-05', rezeptId: gulasch.id });
	});
});
