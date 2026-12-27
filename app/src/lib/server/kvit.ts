/**
 * Verbindung mit Kvit, der App neben Paperless (2026-12-26): Sie liest
 * Kassenbons und räumt sie hier ein (kassenbon.ts, docs/kassenbon.md).
 *
 * Anders als bei Pleje (verbund.ts) geht alles in eine Richtung: Kvit fragt,
 * Styr antwortet. Styr braucht deshalb keinen Schlüssel von dort. Kvit kommt
 * mit einem herein, den jemand hier angelegt hat, und meldet sich damit
 * einmal an, damit es unter Einstellungen › Verbindungen steht und sich dort
 * trennen lässt. An dem Schlüssel hängt die Verbindung: Wird er widerrufen,
 * sind beide weg.
 */
import { eq } from 'drizzle-orm';
import { apiSchluessel, verbindung, type Verbindung } from './db/schema';
import { alle_stroeme_schliessen } from './live';
import { schluessel_loeschen, verbund_sperren, type SchluesselHerkunft } from './api_schluessel';
import { db } from './db';
import { Fachfehler } from './fehler';
import { adresse_glatt } from '#lib/verbund';

const KVIT = eq(verbindung.app, 'kvit');

export const kvit_lesen = async (): Promise<Verbindung | null> => (await db.select().from(verbindung).where(KVIT))[0] ?? null;

/** `POST /api/v1/verbund` mit `app: "kvit"`. */
export async function kvit_annehmen(a: { url: string; instanz_id: string | null }, mit: SchluesselHerkunft | null): Promise<void> {
	if (!mit) throw new Fachfehler('Dafür braucht es einen Schlüssel aus Styr › Einstellungen › Kurzbefehle.', 403);
	const url = adresse_glatt(a.url);
	if (!url) throw new Fachfehler('„url“ ist keine Adresse.');
	const werte = { url, link: url, schluessel: '', instanzId: a.instanz_id, gegenseitig: true, schluesselId: mit.id, geaendertAm: new Date() };
	await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		const [bisher] = await tx.select({ id: verbindung.schluesselId }).from(verbindung).where(KVIT);
		await tx.insert(verbindung).values({ app: 'kvit', ...werte }).onConflictDoUpdate({ target: verbindung.app, set: werte });
		// Kam Kvit bisher mit einem anderen herein, ist der abgelöst. Sonst überlebte er das Trennen.
		if (bisher?.id && bisher.id !== mit.id) await schluessel_loeschen(eq(apiSchluessel.id, bisher.id), tx);
	});
	console.log(`Styr: mit Kvit verbunden (${url}).`);
}

/** Trennen, von hier oder von Kvit aus. Der Schlüssel endet mit, und Kvit merkt es bei der nächsten Frage. */
export async function kvit_trennen(): Promise<void> {
	const weg = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		const [v] = await tx.delete(verbindung).where(KVIT).returning();
		if (v?.schluesselId) await schluessel_loeschen(eq(apiSchluessel.id, v.schluesselId), tx);
		return v !== undefined;
	});
	if (!weg) return;
	alle_stroeme_schliessen();
	console.log('Styr: Verbindung zu Kvit getrennt.');
}
