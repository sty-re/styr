/**
 * Kalender-Abo (2026-12-04, Paket C, Muster und ICS-Teil aus der
 * Torterei): der Essensplan als ICS unter
 * einer geheimen Adresse, `/kalender/abo/<token>.ics` – **eine** für den
 * ganzen Haushalt, nicht je Person.
 *
 * Die Kalender-App von iOS hat keine Sitzung, deshalb ist der Token der
 * einzige Schutz (hooks.server.ts lässt `/kalender/abo/` offen). Er hat
 * 192 Bit und steht in `haushalt.kalender_token`. "Neue Adresse" ersetzt
 * ihn, "Abo beenden" löscht ihn – die alte Adresse liefert dann 404.
 * Erreichbar ist sie ohnehin nur im Tailnet; iCloud kann sie deshalb
 * nicht abholen, abonniert wird "Auf meinem iPhone".
 *
 * Alles als ganztägige Termine: Styr kennt keine Uhrzeiten. Inhalt:
 * Essen (Rezeptname oder freier Text). Bis 2026-12-06 auch offene
 * Aufgaben mit Termin; die sind mit den Aufgaben gegangen und
 * verschwinden beim nächsten Abruf aus dem Kalender.
 * Nie Vorrat oder Einkaufsliste – die ändern sich stündlich, und ein
 * Kalender ist dafür der falsche Ort.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { asc, eq, gte, sql } from 'drizzle-orm';
import { db } from './db';
import { essensplan, haushalt, rezept } from './db/schema';
import { tag_berlin } from './morgen';

/** So weit reicht das Abo zurück; alles Kommende ist immer dabei. */
export const TAGE_ZURUECK = 60;

const TOKEN_MUSTER = /^[A-Za-z0-9_-]{32}$/;

export function token_erzeugen(): string {
	return randomBytes(24).toString('base64url');
}

export async function abo_token(): Promise<string | null> {
	const [h] = await db.select().from(haushalt).where(eq(haushalt.id, 1));
	return h?.kalenderToken ?? null;
}

async function token_setzen(token: string | null) {
	await db
		.insert(haushalt)
		.values({ id: 1, kalenderToken: token })
		.onConflictDoUpdate({ target: haushalt.id, set: { kalenderToken: token } });
}

/**
 * "Abo einrichten": Gibt es schon eine Adresse, bleibt sie (styr-intern #35).
 * Vorher schrieb jeder Tipp einen neuen Token – aus einem alten Fenster
 * oder von der zweiten Person zerstörte das die gerade abonnierte
 * Adresse. In einer Anweisung, damit zwei gleichzeitige Tipps nicht
 * beide schreiben. Gibt den geltenden Token zurück.
 */
export async function abo_einrichten(): Promise<string> {
	const [h] = await db
		.insert(haushalt)
		.values({ id: 1, kalenderToken: token_erzeugen() })
		.onConflictDoUpdate({
			target: haushalt.id,
			set: { kalenderToken: sql`coalesce(${haushalt.kalenderToken}, excluded.kalender_token)` }
		})
		.returning({ token: haushalt.kalenderToken });
	return h.token!;
}

/** "Neue Adresse erstellen" (nach Rückfrage): ein frischer Token ersetzt den alten. */
export async function abo_erneuern(): Promise<string> {
	const token = token_erzeugen();
	await token_setzen(token);
	return token;
}

export async function abo_beenden(): Promise<void> {
	await token_setzen(null);
}

/** Passt ein Dateiname `<token>.ics` zur geltenden Adresse? */
export async function abo_datei_gilt(datei: string): Promise<boolean> {
	const token = datei.endsWith('.ics') ? datei.slice(0, -4) : '';
	if (!TOKEN_MUSTER.test(token)) return false;
	const gilt = await abo_token();
	if (!gilt) return false;
	// Zeitkonstant vergleichen; gleiche Länge sichert TOKEN_MUSTER.
	return gilt.length === token.length && timingSafeEqual(Buffer.from(gilt), Buffer.from(token));
}

export type AboTermin = {
	uid: string;
	tag: string;
	titel: string;
	text: string | null;
	pfad: string;
	kategorie: 'Essen';
	geaendertAm: Date;
	/** SEQUENCE: Sekunden seit dem Anlegen bis zur letzten Änderung – wächst mit jeder Änderung. */
	sequenz: number;
};

/** Seit 2026-12-06 (styr-intern #36) aus `geaendert_am`, vorher stand dort immer das Anlegen. */
const sequenz = (angelegt: Date, geaendert: Date) =>
	Math.max(0, Math.floor((geaendert.getTime() - angelegt.getTime()) / 1000));
const spaeter = (a: Date, b: Date | null) => (b && b > a ? b : a);

const zurueck = (heute: string, tage: number) => {
	const [j, m, t] = heute.split('-').map(Number);
	return new Date(Date.UTC(j, m - 1, t - tage)).toISOString().slice(0, 10);
};

export async function abo_termine(jetzt = new Date()): Promise<AboTermin[]> {
	const ab = zurueck(tag_berlin(jetzt), TAGE_ZURUECK);

	const essen = await db
		.select({
			id: essensplan.id,
			datum: essensplan.datum,
			titel: rezept.titel,
			rezeptId: essensplan.rezeptId,
			freitext: essensplan.freitext,
			angelegtAm: essensplan.angelegtAm,
			geaendertAm: essensplan.geaendertAm,
			// Ein umbenanntes Rezept ändert den Titel des Termins mit.
			rezeptGeaendertAm: rezept.geaendertAm
		})
		.from(essensplan)
		.leftJoin(rezept, eq(rezept.id, essensplan.rezeptId))
		.where(gte(essensplan.datum, ab))
		.orderBy(asc(essensplan.datum), asc(essensplan.position));

	return essen.map((e) => {
		const geaendert = spaeter(e.geaendertAm, e.rezeptGeaendertAm);
		return {
			uid: `essen-${e.id}@styr.cj`,
			tag: e.datum,
			titel: `Essen: ${e.titel ?? e.freitext ?? 'ohne Namen'}`,
			text: null,
			pfad: e.rezeptId ? `/rezepte/${e.rezeptId}` : `/essen?woche=${e.datum}`,
			kategorie: 'Essen' as const,
			geaendertAm: geaendert,
			sequenz: sequenz(e.angelegtAm, geaendert)
		};
	});
}

/* ------------------------------------------------------------------ */
/* ICS (RFC 5545), aus der Torterei                                    */
/* ------------------------------------------------------------------ */

/** Text-Werte: Backslash, Semikolon, Komma und Zeilenumbruch maskieren. */
export function ics_text(wert: string): string {
	return wert.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/**
 * Zeilen länger als 75 Oktette falten (RFC 5545, 3.1). Geschnitten wird
 * nur zwischen ganzen Zeichen, damit kein Umlaut zerbricht.
 */
export function ics_falten(zeile: string): string {
	const teile: string[] = [];
	let aktuell = '';
	let laenge = 0;
	for (const zeichen of zeile) {
		const n = Buffer.byteLength(zeichen);
		const grenze = teile.length ? 74 : 75; // Folgezeilen beginnen mit einem Leerzeichen
		if (laenge + n > grenze) {
			teile.push(aktuell);
			aktuell = '';
			laenge = 0;
		}
		aktuell += zeichen;
		laenge += n;
	}
	teile.push(aktuell);
	return teile.join('\r\n ');
}

const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const datum = (iso: string) => iso.replace(/-/g, '');

function tag_danach(iso: string): string {
	const d = new Date(`${iso}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}

export function ics_bauen(termine: AboTermin[], { origin, jetzt = new Date() }: { origin: string; jetzt?: Date }): string {
	const zeilen = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Styr//Styr//DE',
		'CALSCALE:GREGORIAN',
		'METHOD:PUBLISH',
		'X-WR-CALNAME:Styr',
		'X-WR-CALDESC:Essensplan aus Styr',
		'X-WR-TIMEZONE:Europe/Berlin',
		'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
		'X-PUBLISHED-TTL:PT1H'
	];
	for (const t of termine) {
		const link = `${origin}${t.pfad}`;
		zeilen.push(
			'BEGIN:VEVENT',
			`UID:${t.uid}`,
			`DTSTAMP:${utc(jetzt)}`,
			`LAST-MODIFIED:${utc(t.geaendertAm)}`,
			`SEQUENCE:${t.sequenz}`,
			`DTSTART;VALUE=DATE:${datum(t.tag)}`,
			`DTEND;VALUE=DATE:${datum(tag_danach(t.tag))}`,
			// Ganztägig und "frei": Ein Essen blockiert keinen Termin.
			'TRANSP:TRANSPARENT',
			`SUMMARY:${ics_text(t.titel)}`,
			`DESCRIPTION:${ics_text([t.text, link].filter(Boolean).join('\n\n'))}`,
			`URL:${link}`,
			`CATEGORIES:${t.kategorie}`,
			'END:VEVENT'
		);
	}
	zeilen.push('END:VCALENDAR');
	return zeilen.map(ics_falten).join('\r\n') + '\r\n';
}

/** Die beiden Adressen des Abos, oder `null`, wenn es aus ist. */
export async function abo_adressen(url: URL) {
	const token = await abo_token();
	if (!token) return null;
	const pfad = `${url.host}/kalender/abo/${token}.ics`;
	return { https: `${url.protocol}//${pfad}`, webcal: `webcal://${pfad}` };
}
