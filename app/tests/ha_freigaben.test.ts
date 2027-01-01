import { beforeEach, expect, it } from 'vitest';
import { handle } from '../src/hooks.server';
import { actions as bestaetigen } from '../src/routes/home-assistant/+page.server';
import { actions as bearbeiten } from '../src/routes/einstellungen/kurzbefehle/+page.server';
import { GET as info } from '../src/routes/api/v1/info/+server';
import { GET as heute } from '../src/routes/api/v1/heute/+server';
import { GET as strom } from '../src/routes/api/v1/ereignisse/+server';
import { POST as eintragen } from '../src/routes/api/v1/liste/+server';
import { integration } from '#lib/server/ha_integration';
import { db } from '#lib/server/db';
import { benutzer, einkaufsposten, lebensmittel, vorrat, vorratBuchung } from '#lib/server/db/schema';
import { schluessel_anlegen, schluessel_aufloesen } from '#lib/server/api_schluessel';
import { heute_als_text } from '#lib/termine';
import { ereignis_melden } from '#lib/server/live';
import { POST as buchen } from '../src/routes/api/v1/vorrat/buchen/+server';
import { POST as zurueck } from '../src/routes/api/v1/vorrat/rueckgaengig/+server';
import { GET as rezept } from '../src/routes/api/v1/rezepte/[id]/+server';
import { GET as plan, POST as planen } from '../src/routes/api/v1/essensplan/+server';
import { leeren, rezept_aus_text } from './hilfe';

let wer: string;
beforeEach(async () => {
	await leeren();
	const [p] = await db.insert(benutzer).values({ benutzername: 'anna', anzeigename: 'Anna' }).returning();
	wer = p.id;
});

const formular = (aktion: unknown, daten: Record<string, string>, id = wer) => (aktion as (e: unknown) => Promise<any>)({
	locals: { benutzer: { id } }, request: new Request('http://styr.test/', { method: 'POST', body: new URLSearchParams(daten) })
});
async function koppeln(wahl: Record<string, string> = {}) {
	const anfrage = (body: object) => integration.anfrage(new Request('http://styr.test/api/v1/home-assistant', {
		method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: 'styr', ...body })
	}));
	const { device_code, user_code } = await (await anfrage({ action: 'start', liste_aendern: true })).json();
	const a = integration.ansehen(user_code)!;
	expect(await formular(bestaetigen.default, { ...a, wahl: 'ja', ...wahl })).toEqual({ erlaubt: true });
	const { api_key } = await (await anfrage({ action: 'redeem', device_code })).json();
	return api_key as string;
}
function ruf(key: string, pfad: string, ziel: unknown = () => new Response(), method = 'GET', daten?: object) {
	const url = new URL(pfad, 'http://styr.test');
	const request = new Request(url, { method, headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify(daten) });
	const event = { url, params: { id: pfad.split('/').at(-1) }, request, locals: {}, cookies: { get: () => undefined }, getClientAddress: () => '127.0.0.1' };
	return handle({ event: event as never, resolve: ziel as never });
}

it('teilt nach der Bestätigung nur die gewählten Bereiche und keine Einkaufstexte im Überblick', async () => {
	const key = await koppeln();
	const voll = await schluessel_anlegen(wer, 'Test', 'haushalt');
	expect((await ruf(voll.klartext, '/api/v1/liste', eintragen, 'POST', { eingabe: 'Milch' })).ok).toBe(true);
	const tag = await (await ruf(key, '/api/v1/heute', heute)).json();
	expect(tag.liste_offen_anzahl).toBe(1);
	expect(JSON.stringify(tag)).not.toContain('Milch');
	expect((await (await ruf(key, '/api/v1/info', info)).json()).freigaben.liste).toBe(false);
	expect((await ruf(key, '/api/v1/liste')).status).toBe(403);
	expect((await ruf(voll.klartext, '/api/v1/liste')).ok).toBe(true);
});

it('öffnet mit einem eingeschränkten Schlüssel nur die freigegebenen API-Wege', async () => {
	const key = await koppeln({ liste: 'on', liste_aendern: 'on' });
	for (const pfad of ['/metrics', '/api/liste', '/api/mcp', '/api/v1/befehle', '/api/v1/verbund', '/api/v1/unbekannt']) {
		expect((await ruf(key, pfad)).status, pfad).toBe(403);
	}
});

it('trennt Leserechte, Änderungen und die Übergabe fehlender Zutaten', async () => {
	const key = await koppeln({ liste: 'on', vorrat_aendern: 'on', essen: 'on' });
	expect((await ruf(key, '/api/v1/liste')).ok).toBe(true);
	expect((await ruf(key, '/api/v1/liste', eintragen, 'POST', { eingabe: 'Milch' })).status).toBe(403);
	expect((await ruf(key, '/api/v1/vorrat/buchen', undefined, 'POST')).status).toBe(403);
	expect((await ruf(key, '/api/v1/rezepte')).ok).toBe(true);
	expect((await ruf(key, '/api/v1/essensplan/auf-die-liste', undefined, 'POST')).status).toBe(403);
});

it('beendet beim Einschränken den Ereignisstrom und lehnt fremde oder veraltete Änderungen ab', async () => {
	const key = await koppeln({ liste: 'on', liste_aendern: 'on' });
	const { id } = (await schluessel_aufloesen(key))!;
	const leser = (await ruf(key, '/api/v1/ereignisse', strom)).body!.getReader();
	await leser.read();
	const daten = { id, vorher: 'liste,liste_aendern', vorrat: 'on' };
	expect((await formular(bearbeiten.freigaben, daten, crypto.randomUUID())).status).toBe(403);
	expect((await ruf(key, '/api/v1/liste', eintragen, 'POST', { eingabe: 'Milch' })).ok).toBe(true);
	expect(await formular(bearbeiten.freigaben, daten)).toEqual({ gesichert: true });
	while (!(await leser.read()).done) { /* Noch ausstehende Änderungen der Liste. */ }
	expect((await ruf(key, '/api/v1/liste')).status).toBe(403);
	expect((await ruf(key, '/api/v1/vorrat')).ok).toBe(true);
	expect((await formular(bearbeiten.freigaben, daten)).status).toBe(409);
});

it('verrät im Essensplan und Rezept ohne Listenfreigabe nicht, was schon auf der Liste steht', async () => {
	const [lm] = await db.insert(lebensmittel).values({ name: 'Tomaten', standardEinheit: 'g' }).returning();
	const id = await rezept_aus_text({ titel: 'Suppe', zutaten: ['500 g Tomaten'], anleitung: 'Tomaten schneiden.' });
	await db.insert(einkaufsposten).values({ lebensmittelId: lm.id });
	const mit = await koppeln({ essen: 'on', essen_aendern: 'on', liste: 'on' });
	const ohne = await koppeln({ essen: 'on' });
	expect((await ruf(mit, '/api/v1/essensplan', planen, 'POST', { datum: heute_als_text(), rezept_id: id })).ok).toBe(true);
	const detail = async (k: string) => (await (await ruf(k, '/api/v1/rezepte/' + id, rezept)).json()).rezept;
	const bedarf = async (k: string) => (await ruf(k, '/api/v1/essensplan', plan)).json();
	expect(await detail(mit)).toMatchObject({ einkaufsstand: 'liste', zutaten: [{ status: 'liste' }] });
	expect(await bedarf(mit)).toMatchObject({ fehlt_anzahl: 0 });
	expect(await detail(ohne)).toMatchObject({ einkaufsstand: 'fehlt', zutaten: [{ status: 'fehlt' }] });
	expect(await bedarf(ohne)).toMatchObject({ fehlt_anzahl: 1, bedarf: [{ vorhanden: null, steht_auf_der_liste: null }] });
	await db.update(einkaufsposten).set({ menge: 100, einheit: 'g' });
	expect(await bedarf(mit)).toMatchObject({ fehlt_anzahl: 1, bedarf: [{ steht_auf_der_liste: true, fehlt_noch: true }] });
});

it('beschränkt auch manuell erstellte Zugänge und trennt Listenänderungen vom Essensplan', async () => {
	const { neu } = await formular(bearbeiten.anlegen, {
		bereich: 'haushalt', home_assistant: 'ja', name: 'Küche', liste: 'on', liste_aendern: 'on', essen: 'on'
	});
	expect((await ruf(neu.klartext, '/api/v1/essensplan/auf-die-liste', undefined, 'POST')).ok).toBe(true);
	expect((await ruf(neu.klartext, '/api/v1/essensplan', undefined, 'POST')).status).toBe(403);
	expect((await ruf(neu.klartext, '/api/v1/vorrat')).status).toBe(403);
});

it('überträgt beim Scannen ohne Vorratsfreigabe nur den Vorgang', async () => {
	const leser = (await ruf(await koppeln(), '/api/v1/ereignisse', strom)).body!.getReader();
	await leser.read();
	try {
		ereignis_melden({ art: 'station_scan', daten: {
			station: 'Keller', lebensmittel_id: crypto.randomUUID(), name: 'Tee', aktion: 'entnehmen', menge: 1, einheit: 'Packung'
		} });
		const text = new TextDecoder().decode((await leser.read()).value);
		expect(JSON.parse(text.split('data: ')[1])).toEqual({ aktion: 'entnehmen' });
	} finally {
		await leser.cancel();
	}
});

it('nimmt gekoppelte Buchungen nur mit Schreibfreigabe für beide Bereiche zurück', async () => {
	const rechte = { vorrat: 'on', vorrat_aendern: 'on' };
	const key = await koppeln(rechte);
	const antwort = await ruf(key, '/api/v1/vorrat/buchen', buchen, 'POST', { name: 'Milch', menge: 2, einheit: 'l' });
	expect(antwort.ok).toBe(true);
	const { buchung_id } = await antwort.json();
	const [kauf] = await db.insert(einkaufsposten).values({ freitext: 'Milch' }).returning();
	await db.update(vorratBuchung).set({ postenAngelegt: kauf.id });
	const umkehren = (k: string) => ruf(k, '/api/v1/vorrat/rueckgaengig', zurueck, 'POST', { buchung_id });
	expect((await umkehren(key)).status).toBe(403);
	expect(await db.select().from(einkaufsposten)).toHaveLength(1);
	expect(await db.select().from(vorrat)).toMatchObject([{ menge: 2 }]);
	expect((await umkehren(await koppeln({ ...rechte, liste: 'on', liste_aendern: 'on' }))).ok).toBe(true);
	expect(await db.select().from(einkaufsposten)).toHaveLength(0);
});
