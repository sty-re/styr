/** Was beim Anklopfen (klopfen.ts) an Styr anders ist als in den anderen Apps. */
import { eq } from 'drizzle-orm';
import type { Partner } from '#lib/klopfen';
import { NAMEN } from '#lib/nachbar';
import { klopfschluessel_verwerfen, system_schluessel_anlegen } from './api_schluessel';
import { db } from './db';
import { benutzer, pushAnmeldung } from './db/schema';
import { Fachfehler } from './fehler';
import { kvit_einlassen, kvit_trennen, kvit_verbindung } from './kvit';
import type { Einlass, Welche } from './klopfen';
import { melden } from './live';
import { pleje_lesen } from './pflege';
import { an_benutzer } from './push';
import { eigene_adressen, einlassen, pleje_stand, trennen } from './verbund';

export const hier = {
	app: 'styr',
	partner: ['pleje', 'kvit'],
	Fehler: Fachfehler,
	adressen: () => eigene_adressen(),
	verbindung: (app: Partner) => (app === 'kvit' ? kvit_verbindung() : pleje_lesen()),
	/** Er taugt nur zum Verbinden (api_schluessel.ts). */
	schluessel: (app: Partner, von: string) => system_schluessel_anlegen(NAMEN[app], 'klopfen', { fuer: app, von }),
	verwerfen: klopfschluessel_verwerfen,
	einlassen: (app: Partner, z: Einlass, von: string) => (app === 'kvit' ? kvit_einlassen(z, von) : einlassen(z, { von })),
	/** Nur diese Verbindung, nicht, was inzwischen vielleicht dasteht. */
	trennen: (app: Partner, welche: Welche) => (app === 'kvit' ? kvit_trennen(null, welche) : trennen(null, welche)),
	/** Offene Seiten sehen nach. */
	melden: () => melden('klopfen'),
	/** Zuerst dem, der drüben getippt hat: Er sitzt davor. Heißt hier niemand so, oder hat er keine Mitteilungen an, allen. */
	async bescheid(_app: Partner, was: { titel: string; text: string; marke: string }, wer: string | null) {
		const alle = await db.selectDistinct({ id: benutzer.id, name: benutzer.benutzername }).from(pushAnmeldung).innerJoin(benutzer, eq(pushAnmeldung.benutzerId, benutzer.id));
		const er = alle.filter((b) => b.name.toLowerCase() === wer?.toLowerCase());
		await Promise.all((er.length ? er : alle).map((b) => an_benutzer(b.id, { ...was, pfad: '/heute' }, { eilig: true })));
	},
	/** Läuft Pleje als App in Home Assistant, kennt Styr danach auch den Weg dorthin. */
	danach: (app: Partner) => void (app === 'pleje' && pleje_stand().catch(() => undefined))
} as const;
