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

/** Ohne alle drei Werte gibt es keine Mitteilungen. */
export function push_bereit(): boolean {
	return Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT);
}

let eingerichtet = false;
function einrichten(): boolean {
	if (!push_bereit()) return false;
	if (!eingerichtet) {
		setVapidDetails(VAPID_SUBJECT!, VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!);
		eingerichtet = true;
	}
	return true;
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

/**
 * Schickt eine Mitteilung an alle Geraete eines Benutzers.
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
): Promise<number> {
	if (!einrichten()) return 0;

	const geraete = await db
		.select()
		.from(pushAnmeldung)
		.where(eq(pushAnmeldung.benutzerId, benutzer_id));
	if (geraete.length === 0) return 0;

	const nutzlast = JSON.stringify(mitteilung);
	let zugestellt = 0;

	await Promise.all(
		geraete.map(async (g) => {
			try {
				await sendNotification(
					{ endpoint: g.endpunkt, keys: { p256dh: g.p256dh, auth: g.auth } },
					nutzlast,
					// Ohne Grenze haengt ein stiller Push-Dienst die Antwort
					// der App mit sich; acht Sekunden sind mehr als genug.
					{ timeout: 8000, TTL: eilig ? 600 : 60 * 60 * 24, urgency: eilig ? 'high' : 'normal' }
				);
				zugestellt++;
				await db
					.update(pushAnmeldung)
					.set({ zuletztBenutztAm: new Date() })
					.where(eq(pushAnmeldung.id, g.id));
			} catch (fehler) {
				const code = fehler instanceof WebPushError ? fehler.statusCode : 0;
				if (code === 404 || code === 410) {
					await db.delete(pushAnmeldung).where(eq(pushAnmeldung.id, g.id));
					console.warn(`Push: Anmeldung ${g.id} ist abgelaufen, entfernt.`);
				} else {
					console.error(`Push an ${g.geraetename ?? g.id} fehlgeschlagen:`, fehler);
				}
			}
		})
	);

	return zugestellt;
}
