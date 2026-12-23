/**
 * Was vom Telefon kommt, prüfen und ausführen: die Handlungen aus
 * lib/aufnahme.ts und dazu Rückgängig und das Ende. Benutzt vom Endpunkt
 * `/rezepte/[id]/aufnehmen/stand`.
 */
import { einheit_grundform } from '#lib/menge';
import type { Handlung } from '#lib/aufnahme';
import { HOECHSTENS } from '#lib/rezept_dokument';
import { ist_uuid } from '#lib/uuid';
import {
	aufnahme_fertig,
	aufnahme_handeln,
	aufnahme_lesen,
	aufnahme_nachtragen,
	aufnahme_sicht,
	aufnahme_uebernehmen,
	aufnahme_verwerfen,
	aufnahme_zurueck,
	handlungs_id,
	ziel_nach,
	type Aufnahmesicht
} from './aufnahme';
import { Fachfehler } from './fehler';

/** Weiter zurück reicht keine Uhr: Was länger im Gerät lag, zählt, als wäre es so lange her. */
const HOECHSTENS_HER_MS = 48 * 3_600_000;

type Roh = Record<string, unknown>;
const falsch = (): never => {
	throw new Fachfehler('Unverständlich.');
};
const id = (x: unknown): string => (typeof x === 'string' && ist_uuid(x) ? x.toLowerCase() : falsch());
const text = (x: unknown, hoechstens: number): string => (typeof x === 'string' && x.length <= hoechstens ? x : falsch());
const zahl = (x: unknown, von: number, bis: number): number => (typeof x === 'number' && Number.isFinite(x) && x >= von && x <= bis ? x : falsch());
const oder = <T>(x: unknown, wie: (x: unknown) => T): T | undefined => (x === undefined || x === null ? undefined : wie(x));
const leer_oder = <T>(x: unknown, wie: (x: unknown) => T): T | null => oder(x, wie) ?? null;

const liste = (x: unknown, hoechstens: number): Roh[] =>
	x === undefined ? [] : Array.isArray(x) && x.length <= hoechstens && x.every((y) => y && typeof y === 'object') ? x : falsch();

const name = (x: unknown) => text(x, HOECHSTENS.name);
const menge = (x: unknown) => zahl(x, 0.001, 1_000_000);
const einheit = (x: unknown) => einheit_grundform(text(x, HOECHSTENS.kurz).trim()) || null;

/** Eine Handlung aus fremder Hand, oder ein Fehler. */
export function handlung_lesen(n: Roh): Handlung {
	const wo = { schritt: oder(n.schritt, id), dazu: n.dazu === true };
	switch (n.art) {
		case 'wiegen':
			return { art: n.art, g: Math.round(zahl(n.g, 1, 100_000)), name: oder(n.name, name), ...wo };
		case 'zutat_dazu':
			return { art: n.art, name: oder(n.name, name), menge: leer_oder(n.menge, menge), einheit: leer_oder(n.einheit, einheit), ...wo };
		case 'benennen':
		case 'umbenennen':
			return { art: n.art, zutat: id(n.zutat), name: name(n.name) };
		case 'menge_aendern':
			return { art: n.art, zutat: id(n.zutat), menge: leer_oder(n.menge, menge), einheit: leer_oder(n.einheit, einheit) };
		case 'zutat_weg':
			return { art: n.art, zutat: id(n.zutat) };
		case 'verb':
			return { art: n.art, verb: text(n.verb, HOECHSTENS.kurz), schritt: wo.schritt };
		case 'satz':
			return {
				art: n.art,
				text: text(n.text, HOECHSTENS.text),
				...(wo.schritt ? { schritt: wo.schritt } : {}),
				alt: oder(n.alt, (x) => text(x, HOECHSTENS.text)),
				zutaten: liste(n.zutaten, 20).map((z) => ({ name: name(z.name), menge: leer_oder(z.menge, menge), einheit: leer_oder(z.einheit, einheit) })),
				sekunden: oder(n.sekunden, (x) => zahl(x, 1, 30 * 86_400))
			};
		case 'saetze':
			return { art: n.art, saetze: liste(n.saetze, HOECHSTENS.schritte).map((x) => ({ schritt: id(x.schritt), alt: text(x.alt, HOECHSTENS.text), neu: text(x.neu, HOECHSTENS.text) })) };
		case 'text':
			return { art: n.art, schritt: id(n.schritt), text: text(n.text, HOECHSTENS.text) };
		case 'zeit':
			return { art: n.art, schritt: id(n.schritt), sekunden: leer_oder(n.sekunden, (x) => zahl(x, 1, 30 * 86_400)) };
		case 'schritt_beginnen':
		case 'schritt_weg':
			return { art: n.art, schritt: id(n.schritt) };
		case 'schritt_fertig':
			return { art: n.art, schritt: wo.schritt };
		case 'foto':
			return { art: n.art, bild: leer_oder(n.bild, id), schritt: wo.schritt };
		case 'beenden':
			return { art: n.art };
		case 'runden':
			return { art: n.art, runden: n.runden === true, eintrag: oder(n.eintrag, id) };
	}
	return falsch();
}

/**
 * `ende`: Die Aufnahme ist vorbei. Weiter geht es beim Rezept mit dieser Id,
 * oder es gibt keins mehr (null). `spaet`: Die Handlung kam danach und steht
 * nicht im Rezept, höchstens unter seinen Fassungen.
 */
export type Aufnahmeantwort = { sicht: Aufnahmesicht; was?: string | null } | { ende: string | null; spaet?: boolean };

/** Was die Seite zeigt, oder dass es vorbei ist. null: Diese Aufnahme gab es nie, oder das ist lange her. */
export async function aufnahme_holen(rezeptId: string): Promise<Aufnahmeantwort | null> {
	const sicht = await aufnahme_sicht(rezeptId);
	if (sicht) return { sicht };
	const ziel = await ziel_nach(rezeptId);
	return ziel === undefined ? null : { ende: ziel };
}

/**
 * Eine Nachricht vom Telefon: `{ id, her_ms, von, art, … }`. `her_ms`: So lange
 * ist sie her, wenn sie ohne Netz gewartet hat. `von` ist die Bearbeitung, zu
 * der sie gehört, für Nachzügler.
 */
export async function aufnahme_nachricht(rezeptId: string, n: unknown, wer: string | null, jetzt = Date.now()): Promise<Aufnahmeantwort | null> {
	if (!n || typeof n !== 'object' || Array.isArray(n)) return falsch();
	const r = n as Roh;
	if (!handlungs_id(r.id)) return falsch();
	const wann = jetzt - Math.min(oder(r.her_ms, (x) => zahl(x, 0, Number.MAX_SAFE_INTEGER)) ?? 0, HOECHSTENS_HER_MS);
	switch (r.art) {
		case 'zurueck': {
			if (!(await aufnahme_lesen(rezeptId))) return aufnahme_holen(rezeptId);
			const { was } = await aufnahme_zurueck(rezeptId, r.id, wann, handlungs_id(r.ziel) ? r.ziel : undefined);
			const a = await aufnahme_holen(rezeptId);
			return a && 'sicht' in a ? { ...a, was } : a;
		}
		case 'fertig':
			return {
				ende: await aufnahme_fertig(rezeptId, { titel: oder(r.titel, (x) => text(x, HOECHSTENS.titel)), portionen: oder(r.portionen, (x) => Math.round(zahl(x, 1, 99))) }, wann)
			};
		case 'uebernehmen':
			return { ende: await aufnahme_uebernehmen(rezeptId, Array.isArray(r.ohne) ? r.ohne.filter((x) => typeof x === 'string').slice(0, 1000) : [], wer, wann) };
		case 'verwerfen':
		{
			const ende = await aufnahme_verwerfen(rezeptId, { jetzt: wann, nur_leer: r.nur_leer === true });
			return ende === undefined ? aufnahme_holen(rezeptId) : { ende };
		}
	}
	const h = handlung_lesen(r);
	if (!(await aufnahme_lesen(rezeptId))) {
		const e = wer && (await aufnahme_nachtragen(rezeptId, h, r.id, oder(r.von, id) ?? r.id, wer, wann));
		return e ? { ende: e.ziel, ...(e.spaet ? { spaet: true } : {}) } : null;
	}
	await aufnahme_handeln(rezeptId, h, r.id, wann);
	return aufnahme_holen(rezeptId);
}
