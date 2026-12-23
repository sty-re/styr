/**
 * Eingabefelder der Befehle: ein kleiner Ausschnitt aus JSON Schema
 * 2020-12, aus dem TypeScript den Typ der Eingabe ableitet. Nur was hier
 * gebaut wird, muss `pruefen()` verstehen.
 *
 *   felder: { eingabe: text('…', { hoechstens: 200 }), notiz: frei(text('…')) }
 *   → { eingabe: string; notiz?: string }
 */
import { bildtyp_aus_bytes } from '../bildtyp';
import { Fachfehler } from '../fehler';
import { tag_gueltig } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';

export type JsonSchema = {
	type?: string | string[];
	description?: string;
	enum?: readonly (string | null)[];
	format?: 'uuid' | 'date';
	minLength?: number;
	maxLength?: number;
	minimum?: number;
	maximum?: number;
	items?: JsonSchema;
	maxItems?: number;
	minItems?: number;
	properties?: Record<string, JsonSchema>;
	required?: string[];
	additionalProperties?: boolean | JsonSchema;
	examples?: unknown[];
	contentEncoding?: 'base64';
	contentMediaType?: string;
	writeOnly?: boolean;
};

export type Feld<T = unknown, P extends boolean = boolean> = { schema: JsonSchema; pflicht: P; wert?: T };
export type Felder = Record<string, Feld>;
type Wert<F> = F extends Feld<infer T, boolean> ? T : never;
type Pflicht<F extends Felder> = { [K in keyof F]: F[K]['pflicht'] extends true ? K : never }[keyof F];
export type Eingabe<F extends Felder> = { [K in Pflicht<F>]: Wert<F[K]> } & {
	[K in Exclude<keyof F, Pflicht<F>>]?: Wert<F[K]>;
};

const feld = <T>(schema: JsonSchema): Feld<T, true> => ({ schema, pflicht: true });

export const text = (description: string, { hoechstens = 200, mindestens = 1 } = {}) =>
	feld<string>({ type: 'string', description, minLength: mindestens, maxLength: hoechstens });
export const zahl = (description: string, { von, bis }: { von?: number; bis?: number } = {}) =>
	feld<number>({ type: 'number', description, ...grenzen(von, bis) });
export const ganzzahl = (description: string, { von, bis }: { von?: number; bis?: number } = {}) =>
	feld<number>({ type: 'integer', description, ...grenzen(von, bis) });
export const ja_nein = (description: string) => feld<boolean>({ type: 'boolean', description });
export const tag = (description: string) => feld<string>({ type: 'string', format: 'date', description });
export const id = (description: string) => feld<string>({ type: 'string', format: 'uuid', description });
export const auswahl = <const W extends string>(description: string, werte: readonly W[]) =>
	feld<W>({ type: 'string', enum: werte, description });
export const mehrere = <T>(description: string, einzeln: Feld<T, true>, hoechstens = 200, mindestens = 1) =>
	feld<T[]>({ type: 'array', description, items: einzeln.schema, minItems: mindestens, maxItems: hoechstens });
export const gruppe = <F extends Felder>(felder: F, extra: Pick<JsonSchema, 'description' | 'examples'> = {}) =>
	feld<Eingabe<F>>({ ...objekt(felder), ...extra });
/** Zeilen, wie sie eine frühere Antwort unter `geloescht` oder `buchungen` geliefert hat. */
export const zeilen = (description: string, { mindestens = 1 } = {}) =>
	feld<Record<string, unknown>[]>({ type: 'array', description, items: { type: 'object' }, minItems: mindestens, maxItems: 200 });
/** Passwörter: Die CLI nimmt sie nie als Argument, sondern aus Datei, stdin oder Eingabe ohne Echo. */
export const geheim = (description: string) =>
	feld<string>({ type: 'string', description, minLength: 1, maxLength: 1024, writeOnly: true });
export const bild = () =>
	feld<string>({
		type: 'string',
		description:
			'Bild als base64 (JPEG, PNG, WebP oder GIF, höchstens 3 MB). Über „styr mcp --dateien <ordner>“ geht auch eine Adresse file:///… in diesem Ordner.',
		contentEncoding: 'base64',
		contentMediaType: 'image/*'
	});

/** Eine Tonaufnahme. */
export const ton = (hoechstens: number) =>
	feld<string>({
		type: 'string',
		description: `Aufnahme als base64 (M4A, MP3, WebM, Ogg, WAV oder FLAC, höchstens ${hoechstens / 1024 / 1024} MB). Über „styr mcp --dateien <ordner>“ geht auch eine Adresse file:///… in diesem Ordner.`,
		contentEncoding: 'base64',
		contentMediaType: 'audio/*',
		maxLength: Math.ceil(hoechstens / 3) * 4
	});

/** Eine Datei ohne Vorschau, die der Server selbst prüft. */
export const datei = (description: string, hoechstens: number) =>
	feld<string>({
		type: 'string',
		description,
		contentEncoding: 'base64',
		contentMediaType: 'application/octet-stream',
		maxLength: Math.ceil(hoechstens / 3) * 4
	});

/** Darf fehlen. */
export const frei = <T>(f: Feld<T, true>): Feld<T, false> => ({ schema: f.schema, pflicht: false });
/** Darf fehlen oder `null` sein; `null` leert den Wert. */
export const leerbar = <T>(f: Feld<T, true>): Feld<T | null, false> => ({
	schema: {
		...f.schema,
		type: [f.schema.type as string, 'null'],
		...(f.schema.enum ? { enum: [...f.schema.enum, null] } : {})
	},
	pflicht: false
});

const grenzen = (von?: number, bis?: number) => ({
	...(von === undefined ? {} : { minimum: von }),
	...(bis === undefined ? {} : { maximum: bis })
});

export function objekt(felder: Felder): JsonSchema {
	const required = Object.keys(felder).filter((k) => felder[k].pflicht);
	return {
		type: 'object',
		...(Object.keys(felder).length > 0
			? { properties: Object.fromEntries(Object.entries(felder).map(([k, f]) => [k, f.schema])) }
			: {}),
		...(required.length > 0 ? { required } : {}),
		additionalProperties: false
	};
}

const ARTEN: Record<string, { name: string; passt: (w: unknown) => boolean }> = {
	string: { name: 'Text', passt: (w) => typeof w === 'string' },
	number: { name: 'eine Zahl', passt: (w) => typeof w === 'number' && Number.isFinite(w) },
	integer: { name: 'eine ganze Zahl', passt: (w) => Number.isSafeInteger(w) },
	boolean: { name: 'true oder false', passt: (w) => typeof w === 'boolean' },
	array: { name: 'eine Liste', passt: Array.isArray },
	object: { name: 'ein Objekt', passt: (w) => typeof w === 'object' && w !== null && !Array.isArray(w) },
	null: { name: 'null', passt: (w) => w === null }
};

/** Der erste Fehler als Satz, oder `null`, wenn alles passt. */
export function pruefen(schema: JsonSchema, wert: unknown, wo = 'Eingabe'): string | null {
	const arten = schema.type === undefined ? [] : [schema.type].flat();
	if (arten.length > 0 && !arten.some((a) => ARTEN[a].passt(wert))) {
		return `„${wo}“ muss ${arten.map((a) => ARTEN[a].name).join(' oder ')} sein.`;
	}
	if (schema.enum && !schema.enum.includes(wert as string | null)) {
		return `„${wo}“ kennt nur: ${schema.enum.filter((x) => x !== null).join(', ')}.`;
	}
	if (typeof wert === 'string') {
		if (schema.minLength && wert.trim().length < schema.minLength) return `„${wo}“ darf nicht leer sein.`;
		if (schema.maxLength !== undefined && wert.length > schema.maxLength) {
			return `„${wo}“ ist zu lang (höchstens ${schema.maxLength} Zeichen).`;
		}
		if (schema.format === 'uuid' && !ist_uuid(wert)) return `„${wo}“ muss eine ID (UUID) sein.`;
		if (schema.format === 'date' && !tag_gueltig(wert)) return `„${wo}“ muss ein gültiger Tag (JJJJ-MM-TT) sein.`;
	}
	if (typeof wert === 'number') {
		if (schema.minimum !== undefined && wert < schema.minimum) return `„${wo}“ muss mindestens ${schema.minimum} sein.`;
		if (schema.maximum !== undefined && wert > schema.maximum) return `„${wo}“ darf höchstens ${schema.maximum} sein.`;
	}
	if (Array.isArray(wert)) {
		if (schema.minItems && wert.length < schema.minItems) return `„${wo}“ darf nicht leer sein.`;
		if (schema.maxItems !== undefined && wert.length > schema.maxItems) {
			return `„${wo}“ darf höchstens ${schema.maxItems} Einträge haben.`;
		}
		for (const [i, w] of wert.entries()) {
			const f = schema.items && pruefen(schema.items, w, `${wo}[${i}]`);
			if (f) return f;
		}
	} else if (typeof wert === 'object' && wert !== null) {
		const o = wert as Record<string, unknown>;
		for (const k of schema.required ?? []) if (o[k] === undefined) return `„${k}“ fehlt.`;
		for (const [k, w] of Object.entries(o)) {
			const s = schema.properties && Object.hasOwn(schema.properties, k) ? schema.properties[k] : undefined;
			if (!s) {
				if (schema.additionalProperties === false) {
					const bekannt = Object.keys(schema.properties ?? {});
					return `„${k}“ gibt es hier nicht.${bekannt.length > 0 ? ` Bekannt: ${bekannt.join(', ')}.` : ''}`;
				}
				continue;
			}
			// Fehlende freie Felder kommen von manchen Clients als `undefined` oder `null`.
			if (w === undefined) continue;
			const f = pruefen(s, w, k);
			if (f) return f;
		}
	}
	return null;
}

/** base64 (auch als data:-Adresse) zu Bytes. Der Typ kommt aus den Bytes, nicht aus einer Angabe. */
export function bild_auspacken(roh: string, hoechstens: number): { daten: Uint8Array; typ: string } {
	const b64 = roh.replace(/^data:[^,]*;base64,/, '').replace(/\s+/g, '');
	if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(b64)) throw new Fachfehler('Das Bild ist kein gültiges base64.');
	const daten = new Uint8Array(Buffer.from(b64, 'base64'));
	if (daten.byteLength === 0) throw new Fachfehler('Das Bild ist leer.');
	if (daten.byteLength > hoechstens) {
		throw new Fachfehler(`Das Bild ist zu groß (höchstens ${Math.floor(hoechstens / 1024 / 1024)} MB).`, 413);
	}
	const typ = bildtyp_aus_bytes(daten);
	if (!typ) throw new Fachfehler('Das ist kein Bild. Angenommen werden JPEG, PNG, WebP und GIF.', 415);
	return { daten, typ };
}
