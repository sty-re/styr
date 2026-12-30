/**
 * Personen entfernen und zurückholen (styr-intern #94) und der Link zum neuen
 * Passwort (styr-intern #93), lib/server/personen.ts.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, kauf, lebensmittel, passwortLink, pushAnmeldung, sitzung } from '#lib/server/db/schema';
import { konfig_setzen } from '#lib/server/anmeldung_konfig';
import { bremse_zuruecksetzen, lokal_anmelden, passwort_hashen } from '#lib/server/passwort';
import { konto_mit_einladung, oidc_zulassen } from '#lib/server/konten';
import { einladung_anlegen } from '#lib/server/einladung';
import { kvit_annehmen, kvit_lesen } from '#lib/server/kvit';
import { AnmeldeFehler } from '#lib/server/anmeldefehler';
import { ansprueche_lesen, SITZUNGSDAUER_MS, sitzung_pruefen, sitzungs_hash } from '#lib/server/auth';
import { GET as ereignisse_get } from '../src/routes/api/v1/ereignisse/+server';
import { schluessel_anlegen, schluessel_pruefen, system_schluessel_anlegen } from '#lib/server/api_schluessel';
import {
	passwort_link_anlegen,
	passwort_link_lesen,
	passwort_neu_setzen,
	person_entfernen,
	person_zurueckholen,
	personen_lesen,
	PersonFehler
} from '#lib/server/personen';
import { abo_einrichten } from '#lib/server/kalender_abo';
import { actions as personen_aktionen, load as personen_laden } from '../src/routes/einstellungen/personen/+page.server';
import { actions as passwort_aktionen } from '../src/routes/passwort/[token]/+page.server';
import { leeren } from './hilfe';

const OIDC = {
	issuer: 'https://sso.test/realms/styr',
	client_id: 'styr',
	name: 'SSO',
	anmeldung: 'alle' as const,
	gruppen: [] as string[],
	emails: [] as string[]
};
const PASSWORT = 'richtig-langes-passwort';
const NEU = 'ganz-neues-passwort';

beforeEach(async () => {
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen({ oidc: OIDC, lokal: true });
});
afterAll(() => konfig_setzen(undefined));

async function lokale_person(name: string) {
	const [b] = await db
		.insert(benutzer)
		.values({ benutzername: name, anzeigename: name[0].toUpperCase() + name.slice(1), passwortHash: await passwort_hashen(PASSWORT) })
		.returning();
	return b;
}

async function sitzungen(benutzerId: string, ...ids: string[]) {
	for (const id of ids) {
		await db.insert(sitzung).values({ id: sitzungs_hash(id), benutzerId, laeuftAbAm: new Date(Date.now() + 60_000) });
	}
}

/** Ruft eine Aktion der Seite auf, angemeldet als `ich`. */
async function aktion(
	aktionen: Record<string, (e: any) => any>,
	name: string,
	felder: Record<string, string>,
	ich: typeof benutzer.$inferSelect | null,
	params: Record<string, string> = {}
) {
	const request = new Request('http://styr.test/', { method: 'POST', body: new URLSearchParams(felder) });
	const gesetzt: Record<string, string> = {};
	const cookies = { set: (n: string, w: string) => (gesetzt[n] = w), get: () => undefined, delete: () => {} };
	try {
		const wert = await aktionen[name]({
			request,
			params,
			locals: { benutzer: ich ?? undefined },
			url: new URL('https://styr.test/einstellungen/personen'),
			cookies
		});
		return { wert, gesetzt };
	} catch (wurf) {
		return { wurf: wurf as { status?: number; location?: string }, gesetzt };
	}
}

describe('Person entfernen (styr-intern #94)', () => {
	it('sperrt Sitzungen, Schlüssel und Mitteilungen und behält die Einträge', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		await sitzungen(anna.id, 'anna-handy', 'anna-ipad');
		await sitzungen(jan.id, 'jan-handy');
		await schluessel_anlegen(anna.id, 'Kurzbefehl');
		await db.insert(pushAnmeldung).values({ benutzerId: anna.id, endpunkt: 'https://push.test/a', p256dh: 'x', auth: 'y' });
		const [milch] = await db.insert(lebensmittel).values({ name: 'Milch' }).returning();
		await db.insert(kauf).values({ lebensmittelId: milch.id, gekauftVon: anna.id });

		await person_entfernen(anna.id, jan.id);

		const [a] = await db.select().from(benutzer).where(eq(benutzer.id, anna.id));
		expect(a.entferntAm).not.toBeNull();
		expect((await db.select().from(sitzung)).map((s) => s.id)).toEqual([sitzungs_hash('jan-handy')]);
		expect(await db.select().from(apiSchluessel)).toHaveLength(0);
		expect(await db.select().from(pushAnmeldung)).toHaveLength(0);
		expect((await db.select().from(kauf))[0].gekauftVon).toBe(anna.id);
		expect((await lokal_anmelden('anna', PASSWORT, 'a')).ok).toBe(false);
	});

	it('nimmt auch mit, was sie vorher ausgestellt hat: Einladungen und Passwort-Links für andere', async () => {
		const [jan, anna] = [await lokale_person('jan'), await lokale_person('anna')];
		const einladung = (await einladung_anlegen(anna.id)).token;
		const fuer_jan = (await passwort_link_anlegen(jan.id, anna.id)).token;
		await person_entfernen(anna.id, jan.id);
		await expect(konto_mit_einladung(einladung, { anzeigename: 'Anna', benutzername: 'anna2', passwort: PASSWORT })).rejects.toThrow(/gibt es nicht/);
		expect((await passwort_link_lesen(fuer_jan)).stand).toBe('unbekannt');
	});

	it('was genau während des Entfernens noch entsteht, gilt auch nicht', async () => {
		const [jan, anna] = [await lokale_person('jan'), await lokale_person('anna')];
		const [, einladung, link] = await Promise.all([person_entfernen(anna.id, jan.id), einladung_anlegen(anna.id), passwort_link_anlegen(jan.id, anna.id)]);
		await expect(konto_mit_einladung(einladung.token, { anzeigename: 'Anna', benutzername: 'anna2', passwort: PASSWORT })).rejects.toThrow(/gibt es nicht/);
		expect((await passwort_link_lesen(link.token)).stand).toBe('unbekannt');
	});

	it('entfernen sich zwei gleichzeitig gegenseitig, bleibt eine Person übrig', async () => {
		const [jan, anna] = [await lokale_person('jan'), await lokale_person('anna')];
		const r = await Promise.allSettled([person_entfernen(anna.id, jan.id), person_entfernen(jan.id, anna.id)]);
		expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect((await db.select().from(benutzer)).filter((b) => !b.entferntAm)).toHaveLength(1);
	});

	it('beendet offene Ereignisströme', async () => {
		const [jan, anna] = [await lokale_person('jan'), await lokale_person('anna')];
		const r = await ereignisse_get({ request: new Request('http://styr.test/api/v1/ereignisse'), locals: { benutzer: anna, apiBereich: 'haushalt' } } as never);
		const leser = r.body!.getReader();
		await leser.read();
		await person_entfernen(anna.id, jan.id);
		let ende = false;
		for (let i = 0; i < 5 && !ende; i++) ende = (await leser.read()).done;
		expect(ende).toBe(true);
	});

	it('nennt vorher die Verbindungen, die mit ihr enden', async () => {
		const [anna, bo] = [await lokale_person('anna'), await lokale_person('bo')];
		await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje', von: anna.id });
		// Kvit kommt mit dem Schlüssel herein, den Styr ihm beim Verbinden ausstellt (kvit.ts).
		const kvit = await system_schluessel_anlegen('Kvit', 'kassenbon', { von: anna.id });
		const herkunft = (id: string) => ({ id, fuer: null, von: anna.id, ueber: null }) as never;
		await kvit_annehmen({ url: 'http://kvit:3000', link: null, instanz_id: null }, herkunft(kvit.id));
		// Klopft gerade jemand, steht noch keine Verbindung.
		await system_schluessel_anlegen('Pleje', 'klopfen', { fuer: 'pleje', von: bo.id });
		await schluessel_anlegen(bo.id, 'Kurzbefehl');
		const verbindet = async () => Object.fromEntries((await personen_lesen()).personen.map((p) => [p.benutzername, p.verbindet]));
		expect(await verbindet()).toEqual({ anna: ['Kvit', 'Pleje'], bo: [] });
		await person_entfernen(anna.id, bo.id);
		expect(await verbindet()).toEqual({ bo: [] });
		expect(await kvit_lesen()).toBeNull();
		// Von Hand verbunden, mit einem eigenen Schlüssel: Auch der endet mit der Person.
		await schluessel_anlegen(bo.id, 'Kvit', 'haushalt');
		const [eigener] = await db.select().from(apiSchluessel).where(eq(apiSchluessel.name, 'Kvit'));
		await kvit_annehmen({ url: 'http://kvit:3000', link: null, instanz_id: null }, herkunft(eigener.id));
		expect(await verbindet()).toEqual({ bo: ['Kvit'] });
	});

	it('lässt sich nicht selbst entfernen', async () => {
		const jan = await lokale_person('jan');
		await expect(person_entfernen(jan.id, jan.id)).rejects.toBeInstanceOf(PersonFehler);
		const { wert } = await aktion(personen_aktionen, 'entfernen', { id: jan.id }, jan);
		expect(wert).toMatchObject({ status: 400 });
	});

	it('die 90 Tage einer Sitzung zählen ab dem letzten Öffnen', async () => {
		const anna = await lokale_person('anna');
		await sitzungen(anna.id, 'handy');
		const in_tagen = (tage: number) => db.update(sitzung).set({ laeuftAbAm: new Date(Date.now() + tage * 86_400_000) });
		await in_tagen(88);
		// Lässt sich das gerade nicht eintragen, gilt die Anmeldung trotzdem.
		vi.spyOn(db, 'update').mockImplementationOnce(() => ({ set: () => ({ where: () => Promise.reject(new Error('No space left on device')) }) }) as never);
		expect(await sitzung_pruefen('handy')).toEqual({ benutzer: expect.objectContaining({ id: anna.id }) });
		expect((await sitzung_pruefen('handy'))?.verlaengert_bis?.getTime()).toBeGreaterThan(Date.now() + SITZUNGSDAUER_MS - 60_000);
		expect((await sitzung_pruefen('handy'))?.verlaengert_bis).toBeUndefined();
	});

	it('sperrt auch eine Sitzung oder einen Schlüssel, die beim Entfernen durchrutschen', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		await sitzungen(anna.id, 'spaet');
		const { klartext } = await schluessel_anlegen(anna.id, 'Kurzbefehl');
		await db.update(benutzer).set({ entferntAm: new Date() }).where(eq(benutzer.id, anna.id));
		expect(await sitzung_pruefen('spaet')).toBeNull();
		expect(await schluessel_pruefen(klartext)).toBeNull();
		expect(jan.entferntAm).toBeNull();
	});

	it('lässt über OIDC niemanden zurück, auch nicht mit OIDC_ANMELDUNG=alle, außer mit Einladung', async () => {
		const jan = await lokale_person('jan');
		const ben_a = ansprueche_lesen({ sub: 's-ben', preferred_username: 'ben', name: 'Ben' });
		const ben = await oidc_zulassen(ben_a);
		await person_entfernen(ben.id, jan.id);

		await expect(oidc_zulassen(ben_a)).rejects.toSatisfy((f) => f instanceof AnmeldeFehler && f.grund === 'entfernt');

		const { token } = await einladung_anlegen(jan.id);
		const zurueck = await oidc_zulassen(ben_a, token);
		expect(zurueck.id).toBe(ben.id);
		expect(zurueck.entferntAm).toBeNull();
		expect(await db.select().from(benutzer)).toHaveLength(2);
	});

	it('holt zurück, danach geht die Anmeldung wieder', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		await aktion(personen_aktionen, 'entfernen', { id: anna.id }, jan);

		const geladen = (await personen_laden({ locals: { benutzer: jan } } as any)) as any;
		expect(geladen.personen.map((p: { id: string }) => p.id)).toEqual([jan.id]);
		expect(geladen.entfernt.map((p: { id: string }) => p.id)).toEqual([anna.id]);

		const { wert } = await aktion(personen_aktionen, 'zurueckholen', { id: anna.id }, jan);
		expect(wert).toEqual({ zurueckgeholt: 'Anna' });
		// Was dem Haushalt gehört, läuft weiter, wenn jemand geht. Der Dialog sagt es nur, wenn es das gibt.
		expect(geladen.bleibt).toEqual({ abo: false, stationen: false });
		await abo_einrichten();
		expect(((await personen_laden({ locals: { benutzer: jan } } as any)) as any).bleibt).toEqual({ abo: true, stationen: false });
		expect((await lokal_anmelden('anna', PASSWORT, 'a')).ok).toBe(true);
		await person_zurueckholen(anna.id, jan.id);
	});
});

describe('Link zum neuen Passwort (styr-intern #93)', () => {
	it('gilt einmal, setzt das Passwort, beendet alle Sitzungen und meldet hier an', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		await sitzungen(anna.id, 'alt-1', 'alt-2');

		const { wert } = await aktion(personen_aktionen, 'passwort_link', { id: anna.id }, jan);
		const adresse = (wert as { passwort_link: { adresse: string; fuer: string } }).passwort_link;
		expect(adresse.fuer).toBe('Anna');
		const token = adresse.adresse.split('/passwort/')[1];

		expect(await passwort_link_lesen(token)).toMatchObject({
			stand: 'gueltig',
			person: { anzeigename: 'Anna', benutzername: 'anna' },
			von: 'Jan'
		});

		const r = await aktion(passwort_aktionen, 'default', { passwort: NEU }, null, { token });
		expect(r.wurf).toMatchObject({ status: 303, location: '/' });
		expect(Object.keys(r.gesetzt)).toEqual(['styr_sitzung']);
		const rest = await db.select().from(sitzung);
		expect(rest).toHaveLength(1);
		expect(rest[0].id).toBe(sitzungs_hash(r.gesetzt.styr_sitzung));

		expect((await lokal_anmelden('anna', NEU, 'a')).ok).toBe(true);
		expect((await lokal_anmelden('anna', PASSWORT, 'a')).ok).toBe(false);
		expect((await passwort_link_lesen(token)).stand).toBe('benutzt');
		await expect(passwort_neu_setzen(token, 'noch-ein-passwort')).rejects.toThrow(/schon neu gesetzt/);
	});

	it('verlangt zehn Zeichen und verbraucht den Link dabei nicht', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		const { token } = await passwort_link_anlegen(anna.id, jan.id);
		const r = await aktion(passwort_aktionen, 'default', { passwort: 'kurz' }, null, { token });
		expect(r.wert).toMatchObject({ status: 400, data: { fehler: expect.stringMatching(/10 Zeichen/) } });
		expect((await passwort_link_lesen(token)).stand).toBe('gueltig');
	});

	it('nur für lokale Konten anderer Personen, und der neueste ersetzt den älteren', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		const ben = await oidc_zulassen(ansprueche_lesen({ sub: 's-ben', preferred_username: 'ben' }));

		await expect(passwort_link_anlegen(jan.id, jan.id)).rejects.toThrow(/Profil/);
		await expect(passwort_link_anlegen(ben.id, jan.id)).rejects.toThrow(/nicht mit Passwort/);

		const erster = await passwort_link_anlegen(anna.id, jan.id);
		const zweiter = await passwort_link_anlegen(anna.id, jan.id);
		expect((await passwort_link_lesen(erster.token)).stand).toBe('unbekannt');
		expect((await passwort_link_lesen(zweiter.token)).stand).toBe('gueltig');
		expect(await db.select().from(passwortLink)).toHaveLength(1);
	});

	it('gilt nach 24 Stunden nicht mehr, und nicht für eine entfernte Person', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		const alt = await passwort_link_anlegen(anna.id, jan.id, new Date(Date.now() - 25 * 60 * 60 * 1000));
		expect((await passwort_link_lesen(alt.token)).stand).toBe('abgelaufen');
		await expect(passwort_neu_setzen(alt.token, NEU)).rejects.toThrow(/abgelaufen/);

		const { token } = await passwort_link_anlegen(anna.id, jan.id);
		await person_entfernen(anna.id, jan.id);
		expect((await passwort_link_lesen(token)).stand).toBe('unbekannt');
		await expect(passwort_link_anlegen(anna.id, jan.id)).rejects.toThrow(/nicht mehr zum Haushalt/);
	});

	it('hebt eine Sperre nach Fehlversuchen auf', async () => {
		const jan = await lokale_person('jan');
		const anna = await lokale_person('anna');
		for (let i = 0; i < 5; i++) await lokal_anmelden('anna', 'falsch-falsch-falsch', 'a');
		expect(await lokal_anmelden('anna', PASSWORT, 'a')).toMatchObject({ ok: false, grund: 'gesperrt' });

		const { token } = await passwort_link_anlegen(anna.id, jan.id);
		await passwort_neu_setzen(token, NEU);
		expect((await lokal_anmelden('anna', NEU, 'a')).ok).toBe(true);
	});
});
