/**
 * Versionierte Schnittstelle `/api/v1/` für Home Assistant:
 * Schlüsselbereiche, Info, Einkaufsliste (inkl. `kauf`), Vorrat (inkl. Journal
 * und Rückgängig), Essensplan, Rezepte inkl. Bild, Heute und SSE-Ereignisse.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import {
	benutzer,
	einkaufsposten,
	essensplan,
	kauf,
	lebensmittel,
	produkt,
	rezept,
	rezeptBild,
	vorrat,
	vorratBuchung
} from '#lib/server/db/schema';
import { schluessel_anlegen, system_schluessel_anlegen } from '#lib/server/api_schluessel';
import { SITZUNGS_COOKIE, sitzung_anlegen } from '#lib/server/auth';
import { ist_leer } from '#lib/server/konten';
import { handle, herunterfahren, init } from '../src/hooks.server';
import { GET as info_get } from '../src/routes/api/v1/info/+server';
import { GET as heute_get } from '../src/routes/api/v1/heute/+server';
import { GET as liste_get, POST as liste_post } from '../src/routes/api/v1/liste/+server';
import { PATCH as liste_patch, DELETE as liste_delete } from '../src/routes/api/v1/liste/[id]/+server';
import { POST as liste_umschalten } from '../src/routes/api/v1/liste/[id]/umschalten/+server';
import { POST as liste_aufraeumen } from '../src/routes/api/v1/liste/aufraeumen/+server';
import { GET as vorrat_get } from '../src/routes/api/v1/vorrat/+server';
import { POST as vorrat_buchen } from '../src/routes/api/v1/vorrat/buchen/+server';
import { POST as vorrat_rueckgaengig } from '../src/routes/api/v1/vorrat/rueckgaengig/+server';
import { GET as plan_get, POST as plan_post } from '../src/routes/api/v1/essensplan/+server';
import { DELETE as plan_delete, PATCH as plan_patch } from '../src/routes/api/v1/essensplan/[id]/+server';
import { POST as plan_liste } from '../src/routes/api/v1/essensplan/auf-die-liste/+server';
import { GET as rezepte_get } from '../src/routes/api/v1/rezepte/+server';
import { GET as rezept_detail_get } from '../src/routes/api/v1/rezepte/[id]/+server';
import { GET as rezept_bild_get } from '../src/routes/api/v1/rezepte/[id]/bild/+server';
import { GET as ereignisse_get } from '../src/routes/api/v1/ereignisse/+server';
import { GET as metrics_get } from '../src/routes/metrics/+server';
import { POST as liste_alt_post } from '../src/routes/api/liste/+server';
import { load as kurzbefehle_load, actions as kurzbefehle_actions } from '../src/routes/einstellungen/kurzbefehle/+page.server';
import { alles_vergessen, nachricht, timer_melden } from '#lib/server/kochen';
import { scan_verarbeiten } from '#lib/server/station';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { dokument_lesen } from '#lib/server/rezept_dokument';
import { zuhoeren } from '#lib/server/live';
import { leeren, rezept_aus_text } from './hilfe';

beforeEach(async () => {
	alles_vergessen();
	await leeren();
});

async function person(name: string) {
	const [b] = await db
		.insert(benutzer)
		.values({ oidcSub: `test:${name}`, benutzername: name, anzeigename: name })
		.returning();
	return b;
}

const json_req = (pfad: string, method: string, body?: unknown) =>
	new Request(`http://styr.test${pfad}`, {
		method,
		headers: body !== undefined ? { 'content-type': 'application/json' } : {},
		body: body !== undefined ? JSON.stringify(body) : undefined
	});

/** Ruft `hooks.server.ts` wie SvelteKit auf, um Schlüsselprüfung und 403/401 real zu testen. */
async function ueber_hook(pfad: string, token?: string, sitzung?: string) {
	const headers = new Headers();
	if (token) headers.set('authorization', `Bearer ${token}`);
	const request = new Request(`http://styr.test${pfad}`, { headers });
	const event = {
		request,
		url: new URL(request.url),
		locals: {} as App.Locals,
		cookies: { get: (name: string) => (name === SITZUNGS_COOKIE ? sitzung : undefined), set: () => {}, delete: () => {} },
		getClientAddress: () => '127.0.0.1'
	};
	return handle({
		event: event as never,
		resolve: async (e) =>
			new Response(JSON.stringify({ ok: true, bereich: e.locals.apiBereich ?? null }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
	});
}

describe('Schlüsselbereiche (Scopes) auf /api/v1/', () => {
	it('weist einen Schlüssel mit Bereich „liste“ auf /api/v1/ mit 403 ab, lässt /api/liste aber durch', async () => {
		const anna = await person('anna');
		const listeKey = await schluessel_anlegen(anna.id, 'Siri');
		expect(listeKey.bereich).toBe('liste');

		const aufV1 = await ueber_hook('/api/v1/info', listeKey.klartext);
		expect(aufV1.status).toBe(403);
		const fehler = await aufV1.json();
		expect(fehler.fehler).toMatch(/Haushalt/i);

		const aufListeAlt = await ueber_hook('/api/liste', listeKey.klartext);
		expect(aufListeAlt.status).toBe(200);

		const haushaltKey = await schluessel_anlegen(anna.id, 'Home Assistant', 'haushalt');
		const aufV1Ok = await ueber_hook('/api/v1/info', haushaltKey.klartext);
		expect(aufV1Ok.status).toBe(200);

		const ohne = await ueber_hook('/api/v1/info');
		expect(ohne.status).toBe(401);

		const falsch = await ueber_hook('/api/v1/info', 'styr_ungueltig000000000000000000000');
		expect(falsch.status).toBe(401);
	});

	it('weist Bereich „liste“ auch direkt im Endpunkt mit 403 ab', async () => {
		const anna = await person('anna');
		const r = await info_get({ locals: { benutzer: anna, apiBereich: 'liste' } } as never);
		expect(r.status).toBe(403);
	});
});

describe('/metrics für Prometheus', () => {
	it('verlangt einen Schlüssel und nimmt auch den kleinsten', async () => {
		const anna = await person('anna');
		const liste = await schluessel_anlegen(anna.id, 'Prometheus');
		const haushalt = await schluessel_anlegen(anna.id, 'Home Assistant', 'haushalt');
		expect((await ueber_hook('/metrics', liste.klartext)).status).toBe(200);
		expect((await ueber_hook('/metrics', haushalt.klartext)).status).toBe(200);
		expect((await ueber_hook('/metrics', 'styr_' + 'x'.repeat(32))).status).toBe(401);
	});

	it('sagt ohne Schlüssel 401 statt zur Anmeldung zu leiten, auch mit Sitzung', async () => {
		const anna = await person('anna');
		const { id } = await sitzung_anlegen(anna.id);
		// Die Sitzung gilt, nur hier nicht.
		expect((await ueber_hook('/vorrat', undefined, id)).status).toBe(200);
		for (const sitzung of [undefined, id]) {
			const r = await ueber_hook('/metrics', undefined, sitzung);
			expect([r.status, r.headers.get('www-authenticate')]).toEqual([401, 'Bearer']);
			expect((await r.json()).fehler).toMatch(/Schlüssel/);
		}
	});

	it('öffnet mit dem Schlüssel weiter keine Seite', async () => {
		const anna = await person('anna');
		const liste = await schluessel_anlegen(anna.id, 'Prometheus');
		await expect(ueber_hook('/vorrat', liste.klartext)).rejects.toMatchObject({ status: 303 });
		await expect(ueber_hook('/metrics/mehr', liste.klartext)).rejects.toMatchObject({ status: 303 });
	});

	it('liefert die Zahlen als Text, ohne Namen', async () => {
		const [safran] = await db.insert(lebensmittel).values({ name: 'Safran', kategorie: 'gewuerze' }).returning();
		await db.insert(einkaufsposten).values({ lebensmittelId: safran.id });
		const r = await metrics_get({} as never);
		expect(r.headers.get('content-type')).toBe('text/plain; version=0.0.4; charset=utf-8');
		const text = await r.text();
		expect(text).toContain('# TYPE styr_liste_offen gauge\nstyr_liste_offen 1\n');
		expect(text).not.toContain('Safran');
	});
});

describe('GET /api/v1/info', () => {
	it('liefert Version, stabile Instanz-ID und konfigurierte Dienste', async () => {
		const anna = await person('anna');
		const r1 = await (await info_get({ locals: { benutzer: anna, apiBereich: 'haushalt' } } as never)).json();
		const r2 = await (await info_get({ locals: { benutzer: anna, apiBereich: 'haushalt' } } as never)).json();

		expect(r1.version).toMatch(/^\d+\.\d+\.\d+/);
		expect(r1.instanz_id).toMatch(/^[0-9a-f-]{36}$/i);
		expect(r2.instanz_id).toBe(r1.instanz_id);
		expect(r1.funktionen).toEqual(
			expect.objectContaining({
				web_push: false,
				ha_spiegelung: false,
				metriken: false,
				open_food_facts: false
			})
		);
	});
});

describe('Einkaufsliste (/api/v1/liste)', () => {
	it('trägt ein, benennt um, hakt ab (mit kauf-Zeile), nimmt zurück, löscht und räumt auf', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };

		const angelegt = await liste_post({
			request: json_req('/api/v1/liste', 'POST', { eingabe: '2 l Milch' }),
			locals
		} as never);
		expect(angelegt.status).toBe(201);
		const { posten } = await angelegt.json();
		expect(posten.name).toBe('Milch');
		expect(posten.menge).toBe(2);
		expect(posten.einheit).toBe('l');

		// Menge & Namen ändern
		const geaendert = await (
			await liste_patch({
				params: { id: posten.id },
				request: json_req(`/api/v1/liste/${posten.id}`, 'PATCH', { name: 'Hafermilch', menge: 3, einheit: 'l' }),
				locals
			} as never)
		).json();
		expect(geaendert.posten.name).toBe('Hafermilch');
		expect(geaendert.posten.menge).toBe(3);

		// Abhaken schreibt eine Zeile in `kauf`!
		const abgehakt = await (
			await liste_umschalten({
				params: { id: posten.id },
				request: json_req(`/api/v1/liste/${posten.id}/umschalten`, 'POST', { erledigt: true }),
				locals
			} as never)
		).json();
		expect(abgehakt.posten.erledigt).toBe(true);
		const kaeufe = await db.select().from(kauf).where(eq(kauf.postenId, posten.id));
		expect(kaeufe).toHaveLength(1);
		expect(kaeufe[0].menge).toBe(3);

		// Zurücknehmen löscht die `kauf`-Zeile wieder
		const offen = await (
			await liste_umschalten({
				params: { id: posten.id },
				request: json_req(`/api/v1/liste/${posten.id}/umschalten`, 'POST', { erledigt: false }),
				locals
			} as never)
		).json();
		expect(offen.posten.erledigt).toBe(false);
		expect(await db.select().from(kauf).where(eq(kauf.postenId, posten.id))).toHaveLength(0);

		// Wieder abhaken über PATCH, dann zweiten Posten anlegen und aufräumen
		await liste_patch({
			params: { id: posten.id },
			request: json_req(`/api/v1/liste/${posten.id}`, 'PATCH', { erledigt: true }),
			locals
		} as never);
		const zweit = await (
			await liste_post({
				request: json_req('/api/v1/liste', 'POST', { eingabe: 'Brot' }),
				locals
			} as never)
		).json();

		const stand = await (await liste_get({ url: new URL('http://styr.test/api/v1/liste'), locals } as never)).json();
		expect(stand.offen.map((p: { name: string }) => p.name)).toEqual(['Brot']);
		expect(stand.erledigt.map((p: { name: string }) => p.name)).toEqual(['Hafermilch']);

		const aufgeraeumt = await (await liste_aufraeumen({ locals } as never)).json();
		expect(aufgeraeumt.geloescht).toBe(1);
		// Kauf bleibt nach dem Aufräumen erhalten
		expect(await db.select().from(kauf).where(eq(kauf.postenId, posten.id))).toHaveLength(1);

		// Löschen
		const weg = await (await liste_delete({ params: { id: zweit.posten.id }, locals } as never)).json();
		expect(weg.geloescht).toBe(true);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
	});
});

describe('Vorrat (/api/v1/vorrat)', () => {
	it('bucht über das Journal, liefert Nachschub-Kennzeichen und nimmt Buchung zurück', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };

		// Einräumen legt Lebensmittel, Vorratszeile und Journalzeile an
		const ein = await (
			await vorrat_buchen({
				request: json_req('/api/v1/vorrat/buchen', 'POST', {
					name: 'Nudeln',
					menge: 4,
					einheit: 'Packung',
					ort: 'hwr',
					haltbar_bis: tag_verschieben(heute_als_text(), 1)
				}),
				locals
			} as never)
		).json();
		expect(ein.ergebnis).toBe('gebucht');
		expect(ein.nachher).toBe(4);

		// Mindestmenge 3 setzen und 2 entnehmen → Bestand 2 < 3 (braucht Nachschub)
		await db.update(vorrat).set({ mindestmenge: 3 }).where(eq(vorrat.id, ein.vorrat_id));
		const aus = await (
			await vorrat_buchen({
				request: json_req('/api/v1/vorrat/buchen', 'POST', {
					vorrat_id: ein.vorrat_id,
					aktion: 'entnehmen',
					menge: 2
				}),
				locals
			} as never)
		).json();
		expect(aus.menge_gebucht).toBe(-2);
		expect(aus.nachher).toBe(2);

		const journal = await db.select().from(vorratBuchung);
		expect(journal).toHaveLength(2);

		const liste = await (await vorrat_get({ url: new URL('http://styr.test/api/v1/vorrat'), locals } as never)).json();
		expect(liste.bestand).toHaveLength(1);
		expect(liste.bestand[0]).toMatchObject({
			name: 'Nudeln',
			menge: 2,
			mindestmenge: 3,
			ort: 'hwr',
			braucht_nachschub: true
		});
		expect(liste.nachschub_anzahl).toBe(1);

		// Letzte Buchung zurücknehmen (ohne buchung_id → letzte innerhalb 10 Min)
		const rueck = await (
			await vorrat_rueckgaengig({
				request: json_req('/api/v1/vorrat/rueckgaengig', 'POST', {}),
				locals
			} as never)
		).json();
		expect(rueck.zurueckgenommen).toBe(true);
		expect(rueck.buchung_id).toBe(aus.buchung_id);

		const [nachRueck] = await db.select().from(vorrat).where(eq(vorrat.id, ein.vorrat_id));
		expect(nachRueck.menge).toBe(4);
	});
});

describe('Essensplan, Rezepte und Heute (/api/v1/)', () => {
	it('plant Essen, übernimmt Fehlendes auf die Liste, liefert Rezept + Bild und Heute-Überblick', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };
		const heute = heute_als_text();

		const [lm] = await db.insert(lebensmittel).values({ name: 'Tomaten', standardEinheit: 'g' }).returning();
		const r = { id: await rezept_aus_text({ titel: 'Tomatensuppe', zutaten: ['500 g Tomaten'], anleitung: 'Tomaten schneiden. 20 Minuten kochen.' }) };
		await db.update(rezept).set({ dauerMinuten: 25 });
		await db.insert(rezept).values({ titel: 'Halb fertig', entwurf: true });
		const bildBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
		await db.insert(rezeptBild).values({ rezeptId: r.id, daten: bildBytes, typ: 'image/jpeg', groesse: bildBytes.byteLength });

		// Rezeptliste, Detail und Bild
		const rezepte = await (await rezepte_get({ locals } as never)).json();
		expect(rezepte.rezepte).toHaveLength(1);
		expect(rezepte.rezepte[0]).toMatchObject({
			id: r.id,
			name: 'Tomatensuppe',
			dauer_minuten: 25,
			bild_url: `/api/v1/rezepte/${r.id}/bild`
		});

		const detail = await (await rezept_detail_get({ params: { id: r.id }, locals } as never)).json();
		expect(detail.rezept.zutaten).toMatchObject([{ lebensmittel_id: lm.id, name: 'Tomaten', menge: 500, einheit: 'g' }]);
		expect(detail.rezept.anleitung).toBe('1. Tomaten schneiden.\n\n2. 20 Minuten kochen.');
		expect(detail.rezept.schritte).toMatchObject([
			{ text: 'Tomaten schneiden.', dauer_sekunden: null, zutaten: [{ name: 'Tomaten', menge: 500 }] },
			{ text: '20 Minuten kochen.', dauer_sekunden: 1200, zutaten: [] }
		]);

		const bildAntwort = await rezept_bild_get({
			params: { id: r.id },
			request: new Request(`http://styr.test/api/v1/rezepte/${r.id}/bild`),
			locals,
			setHeaders: () => {}
		} as never);
		expect(bildAntwort.status).toBe(200);
		expect(new Uint8Array(await bildAntwort.arrayBuffer())).toEqual(bildBytes);

		// Bild mit Bereich `liste` abgelehnt
		const bildVerboten = await rezept_bild_get({
			params: { id: r.id },
			request: new Request(`http://styr.test/api/v1/rezepte/${r.id}/bild`),
			locals: { benutzer: anna, apiBereich: 'liste' },
			setHeaders: () => {}
		} as never);
		expect(bildVerboten.status).toBe(403);

		// Essensplan: Rezept für heute planen + Freitext für morgen
		const geplant = await (
			await plan_post({
				request: json_req('/api/v1/essensplan', 'POST', { datum: heute, rezept_id: r.id }),
				locals
			} as never)
		).json();
		expect(geplant.eintrag.name).toBe('Tomatensuppe');

		const frei = await (
			await plan_post({
				request: json_req('/api/v1/essensplan', 'POST', { datum: tag_verschieben(heute, 1), freitext: 'Reste' }),
				locals
			} as never)
		).json();

		const plan = await (
			await plan_get({
				url: new URL(`http://styr.test/api/v1/essensplan?von=${heute}&bis=${tag_verschieben(heute, 2)}`),
				locals
			} as never)
		).json();
		expect(plan.eintraege).toHaveLength(2);
		expect(plan.fehlt_anzahl).toBe(1);

		// Heute-Überblick
		const tag = await (await heute_get({ locals, url: new URL('http://styr.test/api/v1/heute') } as never)).json();
		expect(tag.essen_heute[0].name).toBe('Tomatensuppe');
		expect(tag.fehlt_fuer_heute[0].name).toBe('Tomaten');

		// Fehlendes auf die Liste
		const uebernommen = await (
			await plan_liste({
				request: json_req('/api/v1/essensplan/auf-die-liste', 'POST', { von: heute, bis: heute }),
				locals
			} as never)
		).json();
		expect(uebernommen.eingetragen).toBe(1);
		expect(await db.select().from(einkaufsposten)).toHaveLength(1);

		// Für doppelt so viele: Der Bedarf rechnet mit, ein Entwurf lässt sich nicht planen.
		const aendern = (koerper: object) =>
			plan_patch({
				params: { id: geplant.eintrag.id },
				request: json_req(`/api/v1/essensplan/${geplant.eintrag.id}`, 'PATCH', koerper),
				locals
			} as never);
		expect((await (await aendern({ portionen: 8 })).json()).eintrag.portionen).toBe(8);
		expect((await aendern({ portionen: 0 })).status).toBe(400);
		const doppelt = await (await heute_get({ locals, url: new URL('http://styr.test/api/v1/heute') } as never)).json();
		expect(doppelt.fehlt_fuer_heute[0].menge).toBe(1000);
		const [entwurf] = await db.select().from(rezept).where(eq(rezept.entwurf, true));
		expect((await aendern({ rezept_id: entwurf.id })).status).toBe(404);
		expect((await rezept_detail_get({ params: { id: entwurf.id }, locals } as never)).status).toBe(404);

		// Freitext-Eintrag entfernen
		const weg = await (await plan_delete({ params: { id: frei.eintrag.id }, locals } as never)).json();
		expect(weg.geloescht).toBe(true);
		expect(await db.select().from(essensplan)).toHaveLength(1);
	});
});

describe('SSE /api/v1/ereignisse', () => {
	let controller: AbortController | undefined;
	afterEach(() => controller?.abort());

	it('streamt Ereignisse nach Änderungen an Liste, Vorrat (inkl. Minimum), Plan, Timer und Scan', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };
		controller = new AbortController();

		const antwort = await ereignisse_get({
			request: new Request('http://styr.test/api/v1/ereignisse', { signal: controller.signal }),
			locals
		} as never);
		expect(antwort.status).toBe(200);
		expect(antwort.headers.get('content-type')).toContain('text/event-stream');

		const reader = antwort.body!.getReader();
		const decoder = new TextDecoder();
		const lesen = async () => decoder.decode((await reader.read()).value);

		// Verbindungs-Bestätigung
		expect(await lesen()).toContain(': verbunden');

		// 1. Einkaufsliste geändert
		await liste_post({
			request: json_req('/api/v1/liste', 'POST', { eingabe: 'Butter' }),
			locals
		} as never);
		expect(await lesen()).toContain('event: liste');

		// 2. Vorrat unter Minimum -> `bestand_unter_minimum` + `vorrat`
		const ein = await (
			await vorrat_buchen({
				request: json_req('/api/v1/vorrat/buchen', 'POST', { name: 'Kaffee', menge: 2, einheit: 'Packung' }),
				locals
			} as never)
		).json();
		expect(await lesen()).toContain('event: vorrat');

		await db.update(vorrat).set({ mindestmenge: 2 }).where(eq(vorrat.id, ein.vorrat_id));
		await vorrat_buchen({
			request: json_req('/api/v1/vorrat/buchen', 'POST', { vorrat_id: ein.vorrat_id, menge: -1 }),
			locals
		} as never);
		const evMin = await lesen();
		const evVorrat = await lesen();
		const zusammen = evMin + evVorrat;
		expect(zusammen).toContain('event: bestand_unter_minimum');
		expect(zusammen).toContain('"name":"Kaffee"');
		expect(zusammen).toContain('event: vorrat');

		// 3. Essensplan geändert
		await plan_post({
			request: json_req('/api/v1/essensplan', 'POST', { datum: heute_als_text(), freitext: 'Pizza' }),
			locals
		} as never);
		expect(await lesen()).toContain('event: essensplan');

		// 4. Kochtimer abgelaufen
		const rez = { id: await rezept_aus_text({ titel: 'Eier', anleitung: '6 Minuten kochen.' }) };
		const [{ id: schritt }] = (await dokument_lesen(rez.id))!.dokument.schritte;
		await lesen(); // rezepte
		const stand = nachricht(
			rez.id,
			{ id: anna.id, name: anna.anzeigename, farbe: anna.farbe, bildUrl: null },
			{ art: 'abgleichen', geraet: 'g1', sitzung: null, version: null, seite: 0, haken: [], timer: [] },
			0
		)!.stand!;
		await lesen(); // kochen
		nachricht(
			rez.id,
			{ id: anna.id, name: anna.anzeigename, farbe: anna.farbe, bildUrl: null },
			{
				art: 'timer',
				geraet: 'g1',
				sitzung: stand.sitzung,
				timer: { id: 't1', schritt, sekunden: 60, laeuft: true, rest_ms: 60_000 }
			},
			0
		);
		await lesen(); // kochen
		await timer_melden(61_000, async () => 0);
		const evTimer = await lesen();
		expect(evTimer).toContain('event: kochtimer_abgelaufen');
		expect(evTimer).toContain('"rezept_titel":"Eier"');

		// 5. Station-Scan
		const [lm] = await db.insert(lebensmittel).values({ name: 'Mehl', standardEinheit: 'kg' }).returning();
		await db
			.insert(produkt)
			.values({ code: '04000000000017', lebensmittelId: lm.id, menge: 1, einheit: 'kg', ort: 'hwr' });
		await scan_verarbeiten({
			gtin: '04000000000017',
			schluessel: 'scan-1',
			richtung: 'ein',
			station: { name: 'HWR', ort: 'hwr' }
		});
		const ev1 = await lesen();
		const ev2 = await lesen();
		const scanText = ev1 + ev2;
		expect(scanText).toContain('event: station_scan');
		expect(scanText).toContain('"station":"HWR"');
		expect(scanText).toContain('"aktion":"einraeumen"');
	});
});

describe('Systemschlüssel, Validierung, Essensplan-PATCH, Heute-Tage und Shutdown', () => {
	it('Systemschlüssel blockiert keine Ersteinrichtung, authentifiziert /api/v1/ und lässt sich widerrufen', async () => {
		const sys = await system_schluessel_anlegen('Home Assistant (App)', 'haushalt');
		// Keine Person angelegt -> Ersteinrichtung bleibt offen!
		expect(await ist_leer()).toBe(true);

		const infoResp = await ueber_hook('/api/v1/info', sys.klartext);
		expect(infoResp.status).toBe(200);

		const locals = { apiSystem: { id: sys.id, name: 'Home Assistant (App)' }, apiBereich: 'haushalt' as const };
		const postenResp = await liste_post({
			request: json_req('/api/v1/liste', 'POST', { eingabe: 'Haferflocken' }),
			locals
		} as never);
		expect(postenResp.status).toBe(201);
		const { posten } = await postenResp.json();
		expect(posten.name).toBe('Haferflocken');

		// Auch /api/liste funktioniert mit Systemschlüssel
		const altResp = await liste_alt_post({
			request: json_req('/api/liste', 'POST', { eingabe: 'Zucker' }),
			locals
		} as never);
		expect(altResp.status).toBe(200);

		// Vorrat buchen und Essensplan anlegen ohne Person
		const buchResp = await vorrat_buchen({
			request: json_req('/api/v1/vorrat/buchen', 'POST', { name: 'Reis', menge: 2, einheit: 'kg' }),
			locals
		} as never);
		expect(buchResp.status).toBe(200);

		const planResp = await plan_post({
			request: json_req('/api/v1/essensplan', 'POST', { datum: heute_als_text(), freitext: 'Suppe' }),
			locals
		} as never);
		expect(planResp.status).toBe(201);

		// Erscheint in Einstellungen › Kurzbefehle und kann dort widerrufen werden
		const anna = await person('anna');
		const seite = (await kurzbefehle_load({
			locals: { benutzer: anna },
			url: new URL('http://styr.test/einstellungen/kurzbefehle')
		} as never)) as { systemSchluessel: Array<{ id: string; name: string }> };
		expect(seite.systemSchluessel).toHaveLength(1);
		expect(seite.systemSchluessel[0].name).toBe('Home Assistant (App)');

		const fd = new FormData();
		fd.set('id', sys.id);
		await kurzbefehle_actions.widerrufen({
			request: new Request('http://styr.test/einstellungen/kurzbefehle?/widerrufen', {
				method: 'POST',
				body: fd
			}),
			locals: { benutzer: anna }
		} as never);

		const nachWiderruf = await ueber_hook('/api/v1/info', sys.klartext);
		expect(nachWiderruf.status).toBe(401);
	});

	it('validiert notiz in POST /api/v1/liste vor dem Schreiben in die Datenbank', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };

		const zuLang = await liste_post({
			request: json_req('/api/v1/liste', 'POST', {
				eingabe: 'Butter',
				notiz: 'x'.repeat(201)
			}),
			locals
		} as never);
		expect(zuLang.status).toBe(400);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);

		const falscherTyp = await liste_post({
			request: json_req('/api/v1/liste', 'POST', {
				eingabe: 'Butter',
				notiz: 12345
			}),
			locals
		} as never);
		expect(falscherTyp.status).toBe(400);
		expect(await db.select().from(einkaufsposten)).toHaveLength(0);
	});

	it('liefert in GET /api/v1/heute kochen[*].rezept_id (snake_case) und unterstützt ?tage=', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };
		const heute = heute_als_text();

		const [rez] = await db.insert(rezept).values({ titel: 'Pfannkuchen' }).returning();
		nachricht(
			rez.id,
			{ id: anna.id, name: anna.anzeigename, farbe: anna.farbe, bildUrl: null },
			{ art: 'abgleichen', geraet: 'g1', sitzung: null, version: null, seite: 0, haken: [], timer: [] },
			Date.now()
		);

		// Zwei Vorratsposten: einer in 1 Tag, einer in 5 Tagen, einer in 12 Tagen
		for (const [name, tage] of [
			['Joghurt', 1],
			['Quark', 5],
			['Käse', 12]
		] as const) {
			await vorrat_buchen({
				request: json_req('/api/v1/vorrat/buchen', 'POST', {
					name,
					menge: 1,
					einheit: 'Stück',
					haltbar_bis: tag_verschieben(heute, tage)
				}),
				locals
			} as never);
		}

		// Standard (ohne ?tage=): 7 Tage Liste, <= 2 Tage Anzahl
		const standard = await (
			await heute_get({ locals, url: new URL('http://styr.test/api/v1/heute') } as never)
		).json();
		expect(standard.kochen).toHaveLength(1);
		expect(standard.kochen[0].rezept_id).toBe(rez.id);
		expect('rezeptId' in standard.kochen[0]).toBe(false);
		expect(standard.ablaufend.map((a: { name: string }) => a.name)).toEqual(['Joghurt', 'Quark']);
		expect(standard.ablaufend_anzahl).toBe(1);

		// Mit ?tage=5: beide drin und ablaufend_anzahl === 2
		const fuenf = await (
			await heute_get({ locals, url: new URL('http://styr.test/api/v1/heute?tage=5') } as never)
		).json();
		expect(fuenf.ablaufend.map((a: { name: string }) => a.name)).toEqual(['Joghurt', 'Quark']);
		expect(fuenf.ablaufend_anzahl).toBe(2);

		// Mit ?tage=14: alle drei drin
		const vierzehn = await (
			await heute_get({ locals, url: new URL('http://styr.test/api/v1/heute?tage=14') } as never)
		).json();
		expect(vierzehn.ablaufend_anzahl).toBe(3);

		// Ungültiges ?tage= liefert 400
		const ungueltig = await heute_get({
			locals,
			url: new URL('http://styr.test/api/v1/heute?tage=-1')
		} as never);
		expect(ungueltig.status).toBe(400);
	});

	it('liefert bei ungültigen UUIDs überall einheitlich 400', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };
		const kaputt = 'keine-uuid';

		expect((await rezept_detail_get({ params: { id: kaputt }, locals } as never)).status).toBe(400);
		expect(
			(
				await rezept_bild_get({
					params: { id: kaputt },
					request: new Request(`http://styr.test/api/v1/rezepte/${kaputt}/bild`),
					locals,
					setHeaders: () => {}
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await liste_patch({
					params: { id: kaputt },
					request: json_req(`/api/v1/liste/${kaputt}`, 'PATCH', { name: 'Neu' }),
					locals
				} as never)
			).status
		).toBe(400);
		expect((await liste_delete({ params: { id: kaputt }, locals } as never)).status).toBe(400);
		expect(
			(
				await liste_umschalten({
					params: { id: kaputt },
					request: json_req(`/api/v1/liste/${kaputt}/umschalten`, 'POST', {}),
					locals
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await plan_patch({
					params: { id: kaputt },
					request: json_req(`/api/v1/essensplan/${kaputt}`, 'PATCH', { freitext: 'Neu' }),
					locals
				} as never)
			).status
		).toBe(400);
		expect((await plan_delete({ params: { id: kaputt }, locals } as never)).status).toBe(400);
		expect(
			(
				await plan_post({
					request: json_req('/api/v1/essensplan', 'POST', { datum: heute_als_text(), rezept_id: kaputt }),
					locals
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await plan_liste({
					request: json_req('/api/v1/essensplan/auf-die-liste', 'POST', { rezept_id: kaputt }),
					locals
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await vorrat_buchen({
					request: json_req('/api/v1/vorrat/buchen', 'POST', { vorrat_id: kaputt, menge: 1 }),
					locals
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await vorrat_rueckgaengig({
					request: json_req('/api/v1/vorrat/rueckgaengig', 'POST', { buchung_id: kaputt }),
					locals
				} as never)
			).status
		).toBe(400);
	});

	it('verschiebt und ändert Essensplan-Einträge über PATCH /api/v1/essensplan/[id]', async () => {
		const anna = await person('anna');
		const locals = { benutzer: anna, apiBereich: 'haushalt' as const };
		const heute = heute_als_text();
		const morgen = tag_verschieben(heute, 1);

		const [rez] = await db.insert(rezept).values({ titel: 'Lasagne' }).returning();
		const angelegt = await (
			await plan_post({
				request: json_req('/api/v1/essensplan', 'POST', { datum: heute, freitext: 'Reste' }),
				locals
			} as never)
		).json();
		const id = angelegt.eintrag.id;

		// Auf morgen verschieben und zu Rezept wechseln
		const verschoben = await plan_patch({
			params: { id },
			request: json_req(`/api/v1/essensplan/${id}`, 'PATCH', { datum: morgen, rezept_id: rez.id }),
			locals
		} as never);
		expect(verschoben.status).toBe(200);
		const d1 = await verschoben.json();
		expect(d1.eintrag).toMatchObject({
			id,
			datum: morgen,
			rezept_id: rez.id,
			freitext: null,
			name: 'Lasagne'
		});

		// Wieder zurück auf Freitext (Datum bleibt unverändert)
		const zuFreitext = await plan_patch({
			params: { id },
			request: json_req(`/api/v1/essensplan/${id}`, 'PATCH', { freitext: 'Pizza bestellen' }),
			locals
		} as never);
		expect(zuFreitext.status).toBe(200);
		const d2 = await zuFreitext.json();
		expect(d2.eintrag).toMatchObject({
			id,
			datum: morgen,
			rezept_id: null,
			freitext: 'Pizza bestellen',
			name: 'Pizza bestellen'
		});

		// Ungültige Kombinationen: leerer Body, beides gleichzeitig, alles löschen
		expect(
			(
				await plan_patch({
					params: { id },
					request: json_req(`/api/v1/essensplan/${id}`, 'PATCH', {}),
					locals
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await plan_patch({
					params: { id },
					request: json_req(`/api/v1/essensplan/${id}`, 'PATCH', { rezept_id: rez.id, freitext: 'Beides' }),
					locals
				} as never)
			).status
		).toBe(400);
		expect(
			(
				await plan_patch({
					params: { id },
					request: json_req(`/api/v1/essensplan/${id}`, 'PATCH', { freitext: null }),
					locals
				} as never)
			).status
		).toBe(400);
	});

	it('registriert sveltekit:shutdown und schließt offene SSE-Ströme beim Herunterfahren', async () => {
		await init();
		expect(process.listenerCount('sveltekit:shutdown' as never)).toBeGreaterThanOrEqual(1);

		const anna = await person('anna');
		const controller = new AbortController();
		const antwort = await ereignisse_get({
			request: new Request('http://styr.test/api/v1/ereignisse', { signal: controller.signal }),
			locals: { benutzer: anna, apiBereich: 'haushalt' }
		} as never);
		const reader = antwort.body!.getReader();
		await reader.read(); // : verbunden

		await herunterfahren();
		const ende = await reader.read();
		expect(ende.done).toBe(true);
	});
});

describe('Eingaben, die schon immer so beantwortet wurden', () => {
	it('lehnt ein leeres „bis“ ab und sagt bei fehlendem Inhalt, welche Felder es braucht', async () => {
		const anna = await person('anna');
		const ruf = (query: string) =>
			plan_get({ locals: { benutzer: anna }, url: new URL(`http://styr.test/api/v1/essensplan${query}`) } as never) as Promise<Response>;
		expect((await ruf('')).status).toBe(200);
		expect((await ruf('?bis=')).status).toBe(400);
		expect((await ruf('?von=')).status).toBe(400);
		const r = (await plan_post({ locals: { benutzer: anna }, request: json_req('/api/v1/essensplan', 'POST', { datum: '2030-01-05' }) } as never)) as Response;
		expect([r.status, (await r.json()).fehler]).toEqual([400, 'Bitte „rezept_id“ oder „freitext“ angeben.']);
	});

	it('meldet die Liste auch, wenn sich an etwas Vorhandenem nur der Laden ändert', async () => {
		const anna = await person('anna');
		const eintragen = (eingabe: string) =>
			liste_post({ locals: { benutzer: anna }, request: json_req('/api/v1/liste', 'POST', { eingabe, doppelt: false }) } as never);
		await eintragen('Milch');
		let gemeldet = 0;
		const ab = zuhoeren((bereich) => void (bereich === 'liste' && gemeldet++));
		await eintragen('Milch');
		expect(gemeldet).toBe(0);
		await eintragen('Milch von ALDI');
		ab();
		expect(gemeldet).toBe(1);
	});
});
