/**
 * Was eine Person gemeldet bekommen will und auf welchen Geräten
 * (Einstellungen › Mitteilungen). Verschickt wird in push.ts, morgen.ts
 * und kochen.ts.
 */
import { desc, eq } from 'drizzle-orm';
import { db } from './db';
import { benutzer, pushAnmeldung, type Benutzer } from './db/schema';
import { Fachfehler } from './fehler';
import { MORGENZEITEN, tag_berlin, uhrzeit_berlin } from './morgen';
import { an_benutzer, push_bereit } from './push';

const SCHALTER = { morgens: 'meldenMorgens', timer: 'meldenTimer' } as const;
export type Schalter = keyof typeof SCHALTER;
export const ist_schalter = (w: string): w is Schalter => Object.hasOwn(SCHALTER, w);

/**
 * Die angemeldeten Geräte einer Person, das jüngste zuerst. Den Endpunkt nur
 * für ihre eigene Seite: Wer ihn hat, kann dem Gerät schreiben. Daran erkennt
 * es, ob es selbst dabei ist.
 */
export function geraete_von(benutzerId: string): Promise<{ id: string; geraetename: string | null; zuletztBenutztAm: string | null }[]>;
export function geraete_von(benutzerId: string, mit_endpunkt: true): Promise<{ id: string; geraetename: string | null; zuletztBenutztAm: string | null; endpunkt: string }[]>;
export async function geraete_von(benutzerId: string, mit_endpunkt = false) {
	const geraete = await db
		.select({
			id: pushAnmeldung.id,
			geraetename: pushAnmeldung.geraetename,
			zuletztBenutztAm: pushAnmeldung.zuletztBenutztAm,
			endpunkt: pushAnmeldung.endpunkt
		})
		.from(pushAnmeldung)
		.where(eq(pushAnmeldung.benutzerId, benutzerId))
		.orderBy(desc(pushAnmeldung.angelegtAm));
	return geraete.map(({ endpunkt, ...g }) => ({ ...g, zuletztBenutztAm: g.zuletztBenutztAm?.toISOString() ?? null, ...(mit_endpunkt ? { endpunkt } : {}) }));
}

/**
 * Wer die Morgenmitteilung einschaltet oder die Uhrzeit verlegt, nachdem
 * sie heute schon vorbei ist, bekommt sie nicht sofort nachgereicht,
 * sondern ab morgen. Sonst klingelt es um halb drei nachmittags mit
 * dem Mittagessen.
 */
function heute_schon_vorbei(um: string, jetzt = new Date()) {
	return uhrzeit_berlin(jetzt) >= um ? tag_berlin(jetzt) : undefined;
}

export async function melden_schalten(b: Benutzer, welcher: Schalter, an: boolean): Promise<void> {
	const satz: Partial<typeof benutzer.$inferInsert> = { [SCHALTER[welcher]]: an };
	if (welcher === 'morgens' && an) {
		const vorbei = heute_schon_vorbei(b.morgensUm);
		if (vorbei) satz.morgensGesendetFuer = vorbei;
	}
	await db.update(benutzer).set(satz).where(eq(benutzer.id, b.id));
}

export async function uhrzeit_setzen(benutzerId: string, um: string): Promise<void> {
	if (!MORGENZEITEN.includes(um)) throw new Fachfehler('Bitte eine Viertelstunde zwischen 5 und 11 Uhr.');
	const vorbei = heute_schon_vorbei(um);
	await db
		.update(benutzer)
		.set({ morgensUm: um, ...(vorbei ? { morgensGesendetFuer: vorbei } : {}) })
		.where(eq(benutzer.id, benutzerId));
}

/** Probemitteilung an die eigenen Geräte. Gibt zurück, bei wie vielen sie ankam. */
export async function probe_senden(benutzerId: string): Promise<number> {
	if (!push_bereit()) throw new Fachfehler('Mitteilungen sind auf dem Server nicht eingerichtet.', 503);
	return (await an_benutzer(benutzerId, { titel: 'Styr', text: 'Mitteilungen kommen an.', pfad: '/einstellungen' })) ?? 0;
}
