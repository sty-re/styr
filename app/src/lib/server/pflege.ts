/**
 * Was an Haus und Technik zu pflegen ist, für die Kachel auf „Heute“. Kommt
 * aus Pleje (lib/server/verbund.ts), Styr zeigt es nur und führt hin.
 *
 * „Heute“ ist die Startseite und darf nicht auf Pleje warten: Nach 20
 * Sekunden holt Styr im Hintergrund nach und zeigt solange den letzten
 * Stand. Nur ganz ohne Stand wartet die Seite, höchstens gut eine Sekunde;
 * danach fehlt die Kachel eben.
 */
import { eq } from 'drizzle-orm';
import type { Tx } from './api_schluessel';
import { db } from './db';
import { verbindung, type Verbindung } from './db/schema';
import { grund } from './log';

export type Pflege = {
	/** Überfällig oder in den nächsten sieben Tagen dran. */
	jetzt: number;
	ueberfaellig: number;
	/** Die Aufgaben dazu, dringend zuerst. */
	namen: string[];
	link: string | null;
	ha_pfad: string | null;
};

const FRISCH = 20_000;
const BRAUCHBAR = 15 * 60_000;
const WARTEN = 1200;

let stand: { am: number; wert: Pflege } | null = null;
let laeuft: Promise<Pflege | null> | null = null;

/** Die Verbindung zu Pleje mit Adresse und Schlüssel, `null` ohne. */
export async function pleje_lesen(tx: Tx = db): Promise<Verbindung | null> {
	return (await tx.select().from(verbindung).where(eq(verbindung.app, 'pleje')))[0] ?? null;
}

/** Nach dem Verbinden oder Trennen. */
export function pflege_vergessen() {
	stand = null;
	laeuft = null;
}

const zahl = (w: unknown) => (typeof w === 'number' && Number.isFinite(w) ? w : 0);
const text = (w: unknown) => (typeof w === 'string' ? w : '');

/** Aus Plejes `GET /api/v1/heute`; unbekannte oder fehlende Felder schaden nicht. */
export function pflege_deuten(daten: unknown): Omit<Pflege, 'link' | 'ha_pfad'> | null {
	const d = daten as { zahlen?: Record<string, unknown>; aufgaben?: unknown } | null;
	if (!d || typeof d !== 'object' || !d.zahlen) return null;
	const aufgaben = Array.isArray(d.aufgaben) ? (d.aufgaben as { titel?: unknown }[]) : [];
	return {
		jetzt: zahl(d.zahlen.jetzt),
		ueberfaellig: zahl(d.zahlen.ueberfaellig),
		namen: aufgaben.map((a) => text(a?.titel)).filter(Boolean)
	};
}

async function holen(): Promise<Pflege | null> {
	const v = await pleje_lesen();
	if (!v) return null;
	const r = await fetch(`${v.url}/api/v1/heute`, {
		headers: { Authorization: `Bearer ${v.schluessel}` },
		redirect: 'manual',
		signal: AbortSignal.timeout(6000)
	});
	const p = r.ok ? pflege_deuten(await r.json().catch(() => null)) : null;
	if (!p) throw new Error(`Pleje antwortet mit ${r.status}`);
	// Ohne eigene Adresse führt nur Home Assistant hinein.
	return { ...p, link: v.link ?? (v.haPfad ? null : v.url), ha_pfad: v.haPfad };
}

function nachholen(): Promise<Pflege | null> {
	if (laeuft) return laeuft;
	const lauf: Promise<Pflege | null> = holen()
		.then((wert) => {
			// Inzwischen getrennt oder neu verbunden: Das Ergebnis gilt nicht mehr.
			if (laeuft === lauf) stand = wert && { am: Date.now(), wert };
			return wert;
		})
		.catch((f) => {
			console.warn('Styr: Pflege aus Pleje nicht lesbar:', grund(f));
			return null;
		})
		.finally(() => {
			if (laeuft === lauf) laeuft = null;
		});
	laeuft = lauf;
	return lauf;
}

export async function pflege_heute(): Promise<Pflege | null> {
	const alter = stand ? Date.now() - stand.am : Infinity;
	if (stand && alter < FRISCH) return stand.wert;
	const lauf = nachholen();
	if (stand && alter < BRAUCHBAR) return stand.wert;
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const zu_lang = new Promise<null>((r) => (uhr = setTimeout(() => r(null), WARTEN)));
	return Promise.race([lauf, zu_lang]).finally(() => clearTimeout(uhr));
}
