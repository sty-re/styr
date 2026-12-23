/**
 * Aufnehmen an der Waage (2026-12-23): das Feld `aufnahme` im Stand und
 * die Meldungen `aufnahme_…`. Vorlage ist `docs/schnittstelle.md` im Repo
 * styr-waage; was eine Handlung bewirkt, steht in lib/aufnahme.ts.
 *
 * Die Waage liest einen Stand nur bis 8192 Byte und 768 JSON-Marken. Die
 * Grenzen unten halten das Feld klein, auch neben einem Kochschritt.
 */
import { hineingekommen, schritt_name, titel_vorschlag, type Handlung } from '#lib/aufnahme';
import { einheit_lesen, falten, name_aufraeumen } from '#lib/eingabe';
import { namen_suchen } from '#lib/namensvorschlag';
import type { Zutatzeile } from '#lib/rezept_dokument';
import { ist_uuid } from '#lib/uuid';
import {
	abweichungen,
	aufnahme_beginnen,
	aufnahme_fertig,
	aufnahme_handeln,
	aufnahme_verwerfen,
	aufnahme_zurueck,
	kann_zurueck,
	laufende_aufnahme,
	laufzeiten,
	NICHT_LEER,
	verbvorschlaege,
	vorschlaege,
	type Stand
} from './aufnahme';
import { wissen } from './aufnahme_wissen';
import { Fachfehler } from './fehler';
import type { Antwort, Standinhalt } from './waage';

/** Puffer der Firmware (kern/sse.h, kern/json.h), mit Luft für `nr` und die Kopfzeile. */
const STAND_BYTES = 7900;
const ZUTATEN = 8;
const VERBEN = 12;
const NEBENBEI = 3;
const NAME_BYTES = 90;
const TEXT_BYTES = 240;

export type Aufnahmezutat = { id: string; name: string; menge: number | null; einheit: string | null; gemessen: boolean };
export type Aufnahmestand = {
	id: string;
	rezept: string;
	art: 'neu' | 'nachkochen';
	titel: string;
	/** Was die Waage zeigt, solange nichts Neues auf ihr liegt. */
	ansicht: 'wiegen' | 'verb' | 'uhr' | 'durchsehen';
	/** Der Schritt, an dem gearbeitet wird, ab 1. Bei `durchsehen` die Zahl der Schritte. */
	nr: number;
	schritt: { id: string; verb: string; text: string; laeuft: boolean; gelaufen_ms: number; dauer_ms?: number; allein: boolean } | null;
	zutaten: Aufnahmezutat[];
	nebenbei: { id: string; verb: string; gelaufen_ms: number }[];
	/** Die zuletzt eingetragene Zutat, für „500 g Hackfleisch“ und „Name“. */
	zuletzt: string | null;
	vorschlaege: string[];
	verben: string[];
	zurueck: boolean;
	tara: { nr: number; g: number };
	/** Nur bei `durchsehen` und Nachkochen: so viel war anders. */
	anders?: number;
};

const kodierer = new TextEncoder();
/** Kürzt an einer Zeichengrenze, wie es die Firmware täte. */
function kuerzen(text: string, bytes: number): string {
	if (kodierer.encode(text).length <= bytes) return text;
	let t = text;
	while (kodierer.encode(t).length > bytes - 3) t = t.slice(0, -1);
	return `${t.trimEnd()}…`;
}

/** Viele kleine Zutaten sind kurz, aber je elf Marken. */
const WIEGEN_VIELE = 30;
export const zu_gross = (inhalt: Standinhalt) =>
	(inhalt.kochen?.wiegen.length ?? 0) > WIEGEN_VIELE || kodierer.encode(JSON.stringify(inhalt)).length > STAND_BYTES;

/** Der Kochschritt auf die Größe, die die Firmware ohnehin nur behält (kern/stand.h). */
export const kochen_kuerzen = (k: NonNullable<Standinhalt['kochen']>): NonNullable<Standinhalt['kochen']> => ({
	...k,
	rezept: { ...k.rezept, titel: kuerzen(k.rezept.titel, 120) },
	text: kuerzen(k.text, 760),
	wiegen: k.wiegen.slice(0, 12).map((w) => ({ ...w, name: kuerzen(w.name, NAME_BYTES) })),
	timer: k.timer.slice(0, 6)
});

/** Was von einer langen Liste auf die Waage kommt: das Neueste, beim Nachkochen das, was noch fehlt. */
function ausschnitt(zutaten: Zutatzeile[], art: Aufnahmestand['art']): Zutatzeile[] {
	if (zutaten.length <= ZUTATEN) return zutaten;
	const offen = zutaten.filter((z) => z.gemessen === null).slice(0, ZUTATEN);
	return art === 'nachkochen' && offen.length > 0 ? offen : zutaten.slice(-ZUTATEN);
}

/** Das Feld `aufnahme`. undefined, wenn gerade niemand aufnimmt. */
export async function aufnahme_bauen(g: number | null, jetzt: number): Promise<Aufnahmestand | undefined> {
	const a = await laufende_aufnahme(jetzt);
	if (!a) return undefined;
	const { dokument: d, lage: l } = a;
	const lauf = laufzeiten(a, jetzt);
	const verb_von = (id: string) => kuerzen(schritt_name(d.schritte.find((s) => s.id === id)), 60);
	const durchsehen = l.phase === 'durchsehen';
	const s = durchsehen ? undefined : d.schritte.find((x) => x.id === l.jetzt?.schritt);
	const ansicht = durchsehen ? 'durchsehen' : lauf.has(s?.id ?? '') ? 'uhr' : s?.zutaten.length ? 'verb' : 'wiegen';
	return {
		id: a.id,
		rezept: a.rezeptId,
		art: l.art,
		titel: kuerzen(d.titel || (durchsehen ? titel_vorschlag(d) : ''), NAME_BYTES),
		ansicht,
		nr: durchsehen ? d.schritte.length : s ? d.schritte.indexOf(s) + 1 : d.schritte.length + 1,
		schritt: s
			? {
					id: s.id,
					verb: verb_von(s.id),
					text: kuerzen(s.text, TEXT_BYTES),
					laeuft: lauf.has(s.id),
					gelaufen_ms: lauf.get(s.id) ?? 0,
					...(l.art === 'nachkochen' && s.dauer_s ? { dauer_ms: s.dauer_s * 1000 } : {}),
					allein: s.laeuft_allein
				}
			: null,
		zutaten: ausschnitt(s?.zutaten ?? [], l.art).map((z) => ({
			id: z.id,
			name: kuerzen(z.name, NAME_BYTES),
			...hineingekommen(z),
			gemessen: z.gemessen !== null
		})),
		nebenbei: l.nebenbei.slice(-NEBENBEI).map((x) => ({ id: x.schritt, verb: verb_von(x.schritt), gelaufen_ms: lauf.get(x.schritt) ?? 0 })),
		zuletzt: l.zuletzt,
		vorschlaege: durchsehen ? [] : (await vorschlaege(a, g, jetzt)).map((n) => kuerzen(n, NAME_BYTES)),
		verben: durchsehen ? [] : (await verbvorschlaege(a, jetzt)).slice(0, VERBEN),
		zurueck: await kann_zurueck(a),
		tara: l.tara,
		...(durchsehen && l.art === 'nachkochen' ? { anders: (await abweichungen(a)).length } : {})
	};
}

/* --- Suche für die Bildschirmtastatur ---------------------------------- */

/** Bekannte Namen zu einem angefangenen Wort. `eigener` ist das Getippte selbst, wenn Styr es so noch nicht kennt. */
export async function namen_fuer_waage(q: string): Promise<{ namen: string[]; eigener: string | null }> {
	const t = name_aufraeumen(q.replace(/\s+/g, ' ')).slice(0, 60);
	const namen = namen_suchen((await wissen()).kandidaten, t).map((n) => kuerzen(n, NAME_BYTES));
	return { namen, eigener: t && !namen.some((n) => falten(n) === falten(t)) ? t : null };
}

/* --- Meldungen --------------------------------------------------------- */

const fehler = (status: number, text: string): Antwort => ({ status, body: { fehler: text } });
const gut: Antwort = { status: 200, body: {} };
const text = (x: unknown, hoechstens = 120) => (typeof x === 'string' && x.trim() && x.length <= hoechstens ? x : undefined);
const menge = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1_000_000 ? x : undefined);

/** Was die Waage zu einer laufenden Aufnahme meldet, als Handlung. Ein Satz, wenn etwas fehlt. */
function handlung(n: Record<string, unknown>): Handlung | string {
	const zutat = typeof n.zutat === 'string' && ist_uuid(n.zutat) ? n.zutat : undefined;
	const schritt = typeof n.schritt === 'string' && ist_uuid(n.schritt) ? n.schritt : undefined;
	const dazu = n.dazu === true;
	const wo = { ...(schritt ? { schritt } : {}), dazu };
	switch (n.art) {
		case 'aufnahme_wiegen':
			return Number.isInteger(n.g) && (n.g as number) > 0 && (n.g as number) <= 100_000
				? { art: 'wiegen', g: n.g as number, name: text(n.name), ...wo }
				: 'g muss eine ganze Zahl über 0 sein.';
		case 'aufnahme_zutat':
			return { art: 'zutat_dazu', name: text(n.name), menge: menge(n.menge) ?? null, einheit: einheit(n.einheit), ...wo };
		case 'aufnahme_benennen':
			return zutat && text(n.name) ? { art: 'benennen', zutat, name: text(n.name)! } : 'zutat und name fehlen.';
		case 'aufnahme_menge':
			return zutat && (n.menge === null || menge(n.menge)) ? { art: 'menge_aendern', zutat, menge: menge(n.menge) ?? null, einheit: einheit(n.einheit) } : 'zutat und menge fehlen.';
		case 'aufnahme_verb':
			return text(n.verb, 60) ? { art: 'verb', verb: text(n.verb, 60)!, ...(schritt ? { schritt } : {}) } : 'verb fehlt.';
		case 'aufnahme_zeit':
			return schritt && Number.isInteger(n.sekunden) && (n.sekunden as number) >= 0 && (n.sekunden as number) <= 172_800
				? { art: 'zeit', schritt, sekunden: (n.sekunden as number) || null }
				: 'schritt und sekunden fehlen.';
		case 'aufnahme_schritt_fertig':
			return { art: 'schritt_fertig', ...(schritt ? { schritt } : {}) };
		case 'aufnahme_loeschen':
			return zutat ? { art: 'zutat_weg', zutat } : schritt ? { art: 'schritt_weg', schritt } : 'zutat oder schritt fehlt.';
		case 'aufnahme_beenden':
			return { art: 'beenden' };
	}
	return 'Diese Meldung kennt Styr nicht.';
}
/** Einen Vorschlag, den Styr für die Waage gekürzt hat („Bio-Dinkelvollkorn…“), nimmt sie, wie er dasteht. Gemeint ist der ganze Name. */
async function ganzer_name(name: unknown): Promise<unknown> {
	if (typeof name !== 'string' || !name.endsWith('…')) return name;
	return (await wissen()).kandidaten.find((k) => kuerzen(k.name, NAME_BYTES) === name)?.name ?? name;
}
const einheit = (x: unknown): string | null => {
	const e = text(x, 40)?.trim();
	return e ? (einheit_lesen(e) ?? e) : null;
};

/**
 * Eine Meldung `aufnahme_…`. Alle außer `aufnahme_beginnen` nennen die
 * Aufnahme, die die Waage zeigt; läuft inzwischen eine andere, kommt 409.
 */
export async function aufnahme_melden(n: Record<string, unknown>, id: string, jetzt: number): Promise<Antwort | null> {
	try {
		if (n.art === 'aufnahme_beginnen') {
			if (n.rezept !== undefined && (typeof n.rezept !== 'string' || !ist_uuid(n.rezept))) return fehler(400, 'rezept ist keine Id.');
			await aufnahme_beginnen({ id, rezept: n.rezept as string | undefined }, null, jetzt);
			return gut;
		}
		const a: Stand | null = await laufende_aufnahme(jetzt);
		if (!a || a.id !== n.aufnahme) return fehler(409, 'Diese Aufnahme läuft nicht mehr.');
		if (n.art === 'aufnahme_zurueck') await aufnahme_zurueck(a.rezeptId, id, jetzt);
		else if (n.art === 'aufnahme_verwerfen') {
			if ((await aufnahme_verwerfen(a.rezeptId, { jetzt, nur_leer: n.nur_leer === true })) === undefined) throw NICHT_LEER();
		}
		else if (n.art === 'aufnahme_fertig') {
			if (a.lage.art === 'nachkochen') return fehler(409, 'Was davon ins Rezept soll, wird am Telefon gewählt.');
			await aufnahme_fertig(a.rezeptId, { runden: n.runden !== false, titel: text(n.titel) }, jetzt);
		} else {
			const h = handlung({ ...n, name: await ganzer_name(n.name) });
			if (typeof h === 'string') return fehler(400, h);
			await aufnahme_handeln(a.rezeptId, h, id, jetzt);
		}
		return gut;
	} catch (f) {
		if (f instanceof Fachfehler) return fehler(f.status, f.message);
		throw f;
	}
}
