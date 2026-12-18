/**
 * Rezept-Detail (Paket B, 2026-12-04): "Auf den Essensplan …" mit dem
 * Fehlenden auf die Liste, und das Blatt "Bearbeiten".
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, essensplan, rezept } from '#lib/server/db/schema';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { aktion, leeren } from './hilfe';
import { rezepte_anlegen, vorrat_anlegen } from './daten';
import { actions, load } from '../src/routes/rezepte/[id]/+page.server';

beforeEach(async () => {
	await leeren();
	await vorrat_anlegen();
	await rezepte_anlegen();
});

const id_von = async (titel: string) =>
	(await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.titel, titel)))[0].id;

const laden = async (id: string) =>
	(await load({ params: { id } } as never)) as Exclude<Awaited<ReturnType<typeof load>>, void>;

describe('Auf den Essensplan', () => {
	it('plant an einen Tag und trägt auf Wunsch das Fehlende ein', async () => {
		const id = await id_von('Linsensuppe');
		const vorher = await laden(id);
		expect(vorher.fehlt.length).toBeGreaterThan(0);
		expect(vorher.zuletzt).toBeNull();

		const morgen = tag_verschieben(heute_als_text(), 1);
		const r = await aktion(actions, 'planen', { datum: morgen, liste: 'an' }, { id });
		expect(r).toMatchObject({ erfolg: true, geplant: morgen, eingetragen: vorher.fehlt.length });

		const plan = await db.select().from(essensplan).where(eq(essensplan.rezeptId, id));
		expect(plan.map((p) => p.datum)).toEqual([morgen]);
		const liste = await db.select().from(einkaufsposten);
		expect(liste).toHaveLength(vorher.fehlt.length);

		// Danach fehlt nichts mehr, was nicht schon auf der Liste steht – und der Tag hat einen Punkt.
		const nachher = await laden(id);
		expect(nachher.fehlt).toEqual([]);
		expect(nachher.demnaechst).toBe(morgen);
		if (morgen <= tag_verschieben(nachher.montag, 13)) expect(nachher.belegt).toContain(morgen);

		// Ein zweites Mal ohne Liste: nichts Neues auf dem Zettel.
		const r2 = await aktion(actions, 'planen', { datum: morgen, liste: 'aus' }, { id });
		expect(r2).toMatchObject({ eingetragen: 0 });
		const am_tag = await db.select().from(essensplan).where(eq(essensplan.datum, morgen));
		expect(am_tag.map((p) => p.position).sort()).toEqual([0, 1]);
	});

	it('nimmt keine vergangenen oder unsinnigen Tage an', async () => {
		const id = await id_von('Rührei');
		const gestern = tag_verschieben(heute_als_text(), -1);
		expect(await aktion(actions, 'planen', { datum: gestern }, { id })).toMatchObject({ status: 400 });
		expect(await aktion(actions, 'planen', { datum: 'morgen' }, { id })).toMatchObject({ status: 400 });
		expect(await db.select().from(essensplan)).toHaveLength(0);
	});

	it('zeigt, wann es das zuletzt gab', async () => {
		const id = await id_von('Rührei');
		const vor_drei = tag_verschieben(heute_als_text(), -3);
		await db.insert(essensplan).values({ datum: vor_drei, rezeptId: id });
		expect((await laden(id)).zuletzt).toBe(vor_drei);
	});
});

describe('Rezept bearbeiten', () => {
	it('ändert Name und Portionen und prüft beides', async () => {
		const id = await id_von('Rührei');
		expect(await aktion(actions, 'bearbeiten', { titel: 'Rührei mit Schnittlauch', portionen: '2' }, { id })).toMatchObject({
			bearbeitet: true
		});
		const [r] = await db.select().from(rezept).where(eq(rezept.id, id));
		expect(r).toMatchObject({ titel: 'Rührei mit Schnittlauch', portionen: 2 });

		expect(await aktion(actions, 'bearbeiten', { titel: '', portionen: '2' }, { id })).toMatchObject({ status: 400 });
		expect(await aktion(actions, 'bearbeiten', { titel: 'X', portionen: '0' }, { id })).toMatchObject({ status: 400 });
		expect(await aktion(actions, 'bearbeiten', { titel: 'X', portionen: '2,5' }, { id })).toMatchObject({ status: 400 });
	});
});
