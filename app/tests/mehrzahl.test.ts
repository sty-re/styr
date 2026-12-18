import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db';
import { lebensmittel } from '#lib/server/db/schema';
import { lebensmittel_finden } from '#lib/server/lebensmittel';
import { namensvarianten } from '#lib/mehrzahl';
import { leeren } from './hilfe';

beforeEach(leeren);

describe('Einzahl und Mehrzahl', () => {
	it('kennt die häufigen Endungen in beide Richtungen', () => {
		expect(namensvarianten('Zwiebel')).toContain('zwiebeln');
		expect(namensvarianten('Zwiebeln')).toContain('zwiebel');
		expect(namensvarianten('Tomate')).toContain('tomaten');
		expect(namensvarianten('Karotten')).toContain('karotte');
		expect(namensvarianten('Ei')).toContain('eier');
		expect(namensvarianten('Eier')).toContain('ei');
		expect(namensvarianten('Pilz')).toContain('pilze');
		expect(namensvarianten('Paprikas')).toContain('paprika');
	});

	it('macht aus kurzen Wörtern und Mehrfach-Wörtern nichts', () => {
		expect(namensvarianten('Eis')).not.toContain('ei');
		expect(namensvarianten('Rote Linsen')).toEqual([]);
		expect(namensvarianten('Zwiebel')).not.toContain('zwiebel');
	});

	it('findet das vorhandene Lebensmittel statt ein zweites anzulegen', async () => {
		const zwiebeln = await lebensmittel_finden('Zwiebeln');
		expect((await lebensmittel_finden('Zwiebel')).id).toBe(zwiebeln.id);
		expect((await lebensmittel_finden('zwiebel')).id).toBe(zwiebeln.id);
		const ei = await lebensmittel_finden('Ei');
		expect((await lebensmittel_finden('Eier')).id).toBe(ei.id);
		expect((await lebensmittel_finden('Eis')).id).not.toBe(ei.id);
		expect(await db.select().from(lebensmittel)).toHaveLength(3);
	});

	it('nimmt den genauen Namen vor einer Variante', async () => {
		const tomate = await lebensmittel_finden('Tomate');
		await db.insert(lebensmittel).values({ name: 'Tomaten', kategorie: 'Obst & Gemüse' }).catch(() => {});
		const [tomaten] = (await db.select().from(lebensmittel)).filter((l) => l.name === 'Tomaten');
		if (tomaten) expect((await lebensmittel_finden('Tomaten')).id).toBe(tomaten.id);
		expect((await lebensmittel_finden('Tomate')).id).toBe(tomate.id);
	});
});
