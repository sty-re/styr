/** Endet eine Sitzung, hört auf dem Gerät auch auf, was dort noch offen ist. Sonst läse jemand weiter mit, den ein neues Passwort gerade aussperrt. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen, sitzung_beenden } from '#lib/server/auth';
import type { Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { erstes_konto_anlegen, konto_mit_einladung } from '#lib/server/konten';
import { bremse_zuruecksetzen } from '#lib/server/passwort';
import { passwort_link_anlegen, passwort_neu_setzen, person_entfernen } from '#lib/server/personen';
import { passwort_aendern } from '#lib/server/profil';
import { GET as strom } from '../src/routes/live/+server';
import { leeren } from './hilfe';

beforeEach(async () => {
	await leeren();
	bremse_zuruecksetzen();
	konfig_setzen(konfig_bilden({}));
	vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

const NEU = 'ganz neues Passwort';
it.each<[string, (anna: Benutzer, ben: Benutzer, sitzung: string) => Promise<unknown>]>([
	['abgemeldet', async (_, __, sitzung) => sitzung_beenden(sitzung)],
	['das Passwort geändert', async (_, ben) => passwort_aendern(ben, 'noch ein Passwort', NEU, undefined)],
	['über einen Link ein neues Passwort gesetzt', async (anna, ben) => passwort_neu_setzen((await passwort_link_anlegen(ben.id, anna.id)).token, NEU)],
	['aus dem Haushalt entfernt', async (anna, ben) => person_entfernen(ben.id, anna.id)]
])('%s: Der offene Strom endet', async (_, tun) => {
	const anna = await erstes_konto_anlegen({ anzeigename: 'Anna', benutzername: 'anna', passwort: 'ein langes Passwort' });
	const ben = await konto_mit_einladung((await einladung_anlegen(anna.id)).token, { anzeigename: 'Ben', benutzername: 'ben', passwort: 'noch ein Passwort' });
	const { id } = await sitzung_anlegen(ben.id);
	const leser = ((await strom({ request: new Request('https://styr.test/') } as never)) as Response).body!.getReader();
	expect((await leser.read()).done).toBe(false);
	await tun(anna, ben, id);
	const zu = async () => { while (!(await leser.read()).done); return 'zu'; };
	expect(await Promise.race([zu(), new Promise((f) => setTimeout(f, 500, 'noch offen'))])).toBe('zu');
});
