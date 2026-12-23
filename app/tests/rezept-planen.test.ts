/**
 * Rezept-Detail (Paket B, 2026-12-04): "Auf den Essensplan …" mit dem
 * Fehlenden auf die Liste, und das Ändern von Name und Portionen.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten, essensplan, rezept } from '#lib/server/db/schema';
import { neue_zutat } from '#lib/rezept_dokument';
import { rezept_anlegen } from '#lib/server/rezept_dokument';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { aktion, leeren } from './hilfe';
import { rezepte_anlegen, vorrat_anlegen } from './daten';
import { actions, load } from '../src/routes/rezepte/[id]/+page.server';
import { GET, PUT } from '../src/routes/rezepte/[id]/dokument/+server';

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

	it('kauft für so viele ein, wie auf dem Plan stehen', async () => {
		const id = await rezept_anlegen(
			{ titel: 'Brot', portionen: 1, schritte: [], zutaten: [neue_zutat({ name: 'Roggenmehl', menge: 100, einheit: 'g' })] },
			{ wer: null }
		);
		await aktion(actions, 'planen', { datum: heute_als_text(), liste: 'an', portionen: '5.5' }, { id });
		expect(await db.select({ p: essensplan.portionen }).from(essensplan)).toEqual([{ p: 6 }]);
		expect(await db.select({ m: einkaufsposten.menge }).from(einkaufsposten)).toEqual([{ m: 600 }]);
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
	const ben = { id: null, anzeigename: 'Ben' };
	const holen = async (id: string) => (await GET({ params: { id }, locals: { benutzer: ben } } as never)).json();
	const sichern = async (id: string, koerper: object) => {
		const a = await PUT({
			params: { id },
			locals: { benutzer: ben },
			request: new Request('http://styr.test/', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) })
		} as never);
		return { status: a.status, ...(await a.json()) };
	};

	it('ändert Name und Portionen und prüft beides', async () => {
		const id = await id_von('Rührei');
		const { version, dokument } = await holen(id);
		expect(await sichern(id, { version, dokument: { ...dokument, titel: 'Rührei mit Schnittlauch', portionen: 2 } })).toMatchObject({
			status: 200,
			version: version + 1
		});
		const [r] = await db.select().from(rezept).where(eq(rezept.id, id));
		expect(r).toMatchObject({ titel: 'Rührei mit Schnittlauch', portionen: 2 });

		const falsch = (teil: object) => sichern(id, { version: version + 1, dokument: { ...dokument, ...teil } });
		expect(await falsch({ titel: '' })).toMatchObject({ status: 400, fehler: 'Ohne Namen geht es nicht.' });
		expect(await falsch({ portionen: 0 })).toMatchObject({ status: 400 });
		expect(await falsch({ portionen: 2.5 })).toMatchObject({ status: 400 });
	});

	it('wer einen alten Stand schickt, bekommt 409 mit dem aktuellen und ändert nichts', async () => {
		const id = await id_von('Rührei');
		const { version, dokument } = await holen(id);
		await sichern(id, { version, dokument: { ...dokument, titel: 'Omelett' } });
		const a = await sichern(id, { version, dokument: { ...dokument, titel: 'Eierstich' } });
		expect(a).toMatchObject({ status: 409, version: version + 1, dokument: { titel: 'Omelett' } });
		expect((await holen(id)).dokument.titel).toBe('Omelett');
	});
});
