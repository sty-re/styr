import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { einkaufsposten } from '#lib/server/db/schema';
import { posten_text, spiegeln, type HaKonfig } from '#lib/server/ha-sync';
import { aktion, leeren } from './hilfe';
import { actions as liste } from '../src/routes/liste/+page.server';

/**
 * Ein Home Assistant aus Pappe: haelt `todo.einkaufsliste` im Speicher
 * und spricht dieselbe REST-Schnittstelle wie das echte.
 */
function falsches_ha(start: string[] = []) {
	let zaehler = 0;
	const items = start.map((summary) => ({ uid: `u${++zaehler}`, summary, status: 'needs_action' }));
	const aufrufe: string[] = [];
	const f: typeof fetch = async (url, init) => {
		const dienst = String(url).split('/api/services/todo/')[1].split('?')[0];
		const kopf = new Headers(init?.headers);
		if (kopf.get('Authorization') !== 'Bearer geheim') {
			return new Response('nope', { status: 401, statusText: 'Unauthorized' });
		}
		const body = JSON.parse(String(init?.body));
		aufrufe.push(dienst);
		if (dienst === 'get_items') {
			return Response.json({
				changed_states: [],
				service_response: { [body.entity_id]: { items: items.filter((i) => i.status === 'needs_action') } }
			});
		}
		if (dienst === 'add_item') {
			items.push({ uid: `u${++zaehler}`, summary: body.item, status: 'needs_action' });
		}
		if (dienst === 'remove_item') {
			for (const ziel of body.item as string[]) {
				const i = items.findIndex((x) => x.uid === ziel || x.summary === ziel);
				if (i >= 0) items.splice(i, 1);
			}
		}
		return Response.json([]);
	};
	const konfig: HaKonfig = {
		basis: 'http://ha.test:8123/',
		token: 'geheim',
		liste: 'todo.einkaufsliste',
		fetch: f
	};
	return { konfig, items, aufrufe };
}

const summen = (items: { summary: string }[]) => items.map((i) => i.summary).sort();

beforeEach(leeren);

describe('posten_text', () => {
	it('schreibt Posten so, wie man sie auf einen Zettel schreibt', () => {
		const p = { menge: null, einheit: null, name: null, freitext: null };
		expect(posten_text({ ...p, name: 'Brot' })).toBe('Brot');
		expect(posten_text({ ...p, name: 'Milch', menge: 2, einheit: 'l' })).toBe('2 l Milch');
		expect(posten_text({ ...p, name: 'Zucker', menge: 0.5, einheit: 'kg' })).toBe('0,5 kg Zucker');
		expect(posten_text({ ...p, freitext: 'Blumen für Oma' })).toBe('Blumen für Oma');
		expect(posten_text({ ...p, name: 'Eier', menge: 6 })).toBe('6 Eier');
	});
});

describe('Spiegelung nach Home Assistant', () => {
	it('bringt die offene Liste in ein leeres HA', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Liter Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const ha = falsches_ha();

		const r = await spiegeln(ha.konfig);
		expect(r).toEqual({ hinzugefuegt: 2, entfernt: 0, unveraendert: 0 });
		expect(summen(ha.items)).toEqual(['2 l Milch', 'Brot']);
	});

	it('merkt sich den Schlüssel aus HA am Posten', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const ha = falsches_ha();
		await spiegeln(ha.konfig);
		const [p] = await db.select().from(einkaufsposten);
		expect(p.haUid).toBe(ha.items[0].uid);
	});

	it('ist idempotent: ein zweiter Lauf ändert nichts', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const ha = falsches_ha();
		await spiegeln(ha.konfig);
		const r = await spiegeln(ha.konfig);
		expect(r).toEqual({ hinzugefuegt: 0, entfernt: 0, unveraendert: 1 });
		expect(ha.items).toHaveLength(1);
	});

	it('nimmt Abgehaktes und Entferntes aus HA heraus', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Eier' });
		const ha = falsches_ha();
		await spiegeln(ha.konfig);

		const posten = await db.select().from(einkaufsposten);
		const finde = (haUid: string) => posten.find((p) => p.haUid === haUid)!;
		const brot = ha.items.find((i) => i.summary === 'Brot')!;
		const milch = ha.items.find((i) => i.summary === 'Milch')!;
		await aktion(liste, 'umschalten', { id: finde(brot.uid).id });
		await aktion(liste, 'entfernen', { id: finde(milch.uid).id });

		const r = await spiegeln(ha.konfig);
		expect(r).toMatchObject({ entfernt: 2, hinzugefuegt: 0, unveraendert: 1 });
		expect(summen(ha.items)).toEqual(['Eier']);

		// Der abgehakte Posten trägt keinen Schlüssel mehr.
		const erledigt = await db.select().from(einkaufsposten).where(eq(einkaufsposten.erledigt, true));
		expect(erledigt[0].haUid).toBeNull();
	});

	it('Einbahnstraße: was in HA von Hand dazukommt, verschwindet wieder', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const ha = falsches_ha(['Brot', 'Schokolade (von Anna in HA getippt)']);
		const r = await spiegeln(ha.konfig);
		expect(r).toMatchObject({ entfernt: 1, unveraendert: 1 });
		expect(summen(ha.items)).toEqual(['Brot']);
		// Und in Styr taucht nichts davon auf.
		expect(await db.select().from(einkaufsposten)).toHaveLength(1);
	});

	it('gleicht eine geänderte Menge aus', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: '2 Liter Milch' });
		const ha = falsches_ha(['1 l Milch']);
		const r = await spiegeln(ha.konfig);
		expect(r).toMatchObject({ entfernt: 1, hinzugefuegt: 1 });
		expect(summen(ha.items)).toEqual(['2 l Milch']);
	});

	it('hält doppelte Zeilen auseinander', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Milch' });
		await aktion(liste, 'hinzufuegen', { eingabe: 'Milch' });
		const ha = falsches_ha();
		await spiegeln(ha.konfig);
		expect(summen(ha.items)).toEqual(['Milch', 'Milch']);
		expect((await spiegeln(ha.konfig)).unveraendert).toBe(2);
	});

	it('leert HA, wenn Styr nichts offen hat', async () => {
		const ha = falsches_ha(['Altlast', 'Noch eine']);
		const r = await spiegeln(ha.konfig);
		expect(r.entfernt).toBe(2);
		expect(ha.items).toHaveLength(0);
	});

	it('meldet einen falschen Token als Fehler und verändert nichts', async () => {
		await aktion(liste, 'hinzufuegen', { eingabe: 'Brot' });
		const ha = falsches_ha();
		await expect(spiegeln({ ...ha.konfig, token: 'falsch' })).rejects.toThrow(/401/);
		expect(ha.items).toHaveLength(0);
	});
});
