/**
 * Mitteilungen aufs Handy (Web Push).
 *
 * Zwei Anlässe: die Morgenmitteilung zum Essen (lib/server/morgen.ts)
 * und seit 2026-12-14 ein abgelaufener Timer beim Kochen
 * (lib/server/kochen.ts). Bis 2026-12-06 meldete Styr auch, wenn jemand eine
 * Aufgabe zugeschoben bekam; das ging mit den Aufgaben. Einkauf und
 * Vorrat melden sich bewusst nicht; eine App, die staendig klingelt,
 * schaltet man ab.
 *
 * Auf dem iPhone entsteht eine Anmeldung erst, wenn Styr ueber "Zum
 * Home-Bildschirm" installiert ist. Im Safari-Tab gibt es die
 * Erlaubnisabfrage nicht, und `PushManager` fehlt dort schlicht.
 *
 * Fehlen die VAPID-Schluessel, laeuft Styr ohne Mitteilungen weiter
 * (siehe src/env.ts). Kein Aufruf hier wirft deshalb nach aussen: Was
 * immer eine Mitteilung ausloest, darf nicht scheitern, nur weil der
 * Push-Dienst von Apple gerade nicht antwortet.
 */
import { eq } from 'drizzle-orm';
import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { VAPID_PRIVATE_KEY, VAPID_SUBJECT } from '$app/env/private';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { db } from './db';
import { pushAnmeldung } from './db/schema';
import { direkte_origin_lesen } from './ingress';
import { fuers_log } from './log';
import { fertig, gemeldet, geraet_weg } from './zuletzt';

/**
 * Der Kontakt steht in jeder Mitteilung, und die Push-Dienste nehmen nur `mailto:` mit
 * einer Adresse oder `https://`, Apple auch kein localhost. `null`: So nimmt ihn keiner.
 */
function kontakt_lesen(roh: string): string | null {
	const mail = roh.replace(/^mailto:/i, '');
	if (/^[^\s@<>:/]+@[^\s@<>:/]+$/.test(mail)) return `mailto:${mail}`;
	const url = URL.parse(roh);
	return url?.protocol === 'https:' && url.hostname !== 'localhost' ? roh : null;
}

/** Ein unbrauchbarer Kontakt hält niemanden auf: Dann gilt der, den auch start.sh nimmt, wenn keiner da ist. */
function kontakt(): string {
	const eigener = kontakt_lesen(VAPID_SUBJECT!);
	if (eigener) return eigener;
	const vorgabe = kontakt_lesen(direkte_origin_lesen() ?? '') ?? 'https://sty.re';
	console.warn(`Push: VAPID_SUBJECT taugt nicht als Kontakt, nötig ist eine E-Mail-Adresse oder eine https-Adresse (nicht localhost). Es gilt ${vorgabe}.`);
	return vorgabe;
}

let eingerichtet: boolean | undefined;
/** Ohne alle drei Werte gibt es keine Mitteilungen, und mit unbrauchbaren Schlüsseln auch nicht. */
export function push_bereit(): boolean {
	if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return false;
	if (eingerichtet === undefined) {
		try {
			setVapidDetails(kontakt(), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
			eingerichtet = true;
		} catch (f) {
			console.error('Push: Die VAPID-Schlüssel sind unbrauchbar, es gibt keine Mitteilungen:', (f as Error).message);
			eingerichtet = false;
		}
	}
	return eingerichtet;
}

export type Mitteilung = {
	titel: string;
	text?: string;
	/** Wohin ein Tipp auf die Mitteilung fuehrt. */
	pfad?: string;
	/**
	 * Gleiche Marke ersetzt die vorige Mitteilung (Service Worker, `tag`).
	 * Je Anlass eine eigene.
	 */
	marke?: string;
};

/** Länger wartet niemand auf einen Push-Dienst. */
const FRIST_MS = 8000;

/**
 * Die Frist von `web-push` zählt nur, solange auf der Leitung nichts kommt.
 * Bricht sie mitten in der Antwort ab, wartet es für immer, und mit ihm alle
 * anderen Geräte. Deshalb eine eigene.
 */
async function mit_frist<T>(versand: Promise<T>): Promise<T> {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const zu_lang = new Promise<never>((_, nein) => (uhr = setTimeout(() => nein(new Error('Der Push-Dienst antwortet nicht.')), FRIST_MS + 1000)));
	try {
		return await Promise.race([versand, zu_lang]);
	} finally {
		clearTimeout(uhr);
	}
}

/**
 * Schickt eine Mitteilung an alle Geraete eines Benutzers. Gibt zurück, wie
 * viele sie angenommen haben; `null`, wenn es gar keine gibt.
 *
 * Antwortet ein Push-Dienst mit 404 oder 410, ist die Anmeldung tot –
 * die Seite wurde vom Home-Bildschirm geworfen oder der Browser hat
 * aufgeraeumt. Dann fliegt die Zeile raus, sonst sammeln sich Leichen,
 * und jeder Versand wartet auf ihren Zeitablauf.
 */
export async function an_benutzer(
	benutzer_id: string,
	mitteilung: Mitteilung,
	/** `eilig`: sofort zustellen, auch im Stromsparmodus, und nach zehn Minuten verfallen. */
	{ eilig = false } = {}
): Promise<number | null> {
	if (!push_bereit()) return null;

	const geraete = await db
		.select()
		.from(pushAnmeldung)
		.where(eq(pushAnmeldung.benutzerId, benutzer_id));
	if (geraete.length === 0) return null;

	const m = fertig(mitteilung);
	let zugestellt = 0;

	await Promise.all(
		geraete.map(async (g) => {
			// Was danach noch in die Datenbank soll, darf scheitern: Verschickt ist verschickt.
			const vermerken = (was: Promise<unknown>) => was.catch((f) => console.error('Push:', fuers_log(f)));
			try {
				await mit_frist(
					sendNotification(
						{ endpoint: g.endpunkt, keys: { p256dh: g.p256dh, auth: g.auth } },
						m.inhalt,
						// Ohne Grenze haengt ein stiller Push-Dienst die Antwort
						// der App mit sich; acht Sekunden sind mehr als genug.
						{ timeout: FRIST_MS, TTL: eilig ? 600 : 60 * 60 * 24, urgency: eilig ? 'high' : 'normal' }
					)
				);
			} catch (fehler) {
				const code = fehler instanceof WebPushError ? fehler.statusCode : 0;
				if (code === 404 || code === 410) {
					geraet_weg(g.endpunkt);
					await vermerken(db.delete(pushAnmeldung).where(eq(pushAnmeldung.id, g.id)));
					console.warn(`Push: Anmeldung ${g.id} ist abgelaufen, entfernt.`);
				} else {
					// Nicht der ganze Fehler: `WebPushError` trägt den Endpunkt, und wer den hat, kann dem Gerät schreiben.
					console.error(`Push an ${g.geraetename ?? g.id} fehlgeschlagen: ${code ? `Antwort ${code}` : fehler instanceof Error ? fehler.message : String(fehler)}`);
				}
				return;
			}
			zugestellt++;
			gemeldet(g.endpunkt, m);
			await vermerken(db.update(pushAnmeldung).set({ zuletztBenutztAm: new Date() }).where(eq(pushAnmeldung.id, g.id)));
		})
	);

	return zugestellt;
}
