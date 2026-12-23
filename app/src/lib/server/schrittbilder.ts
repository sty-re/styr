/**
 * Fotos zu den Schritten der Zubereitung (2026-12-06, Entwurf „B“).
 *
 * Ein Schritt ist kein Datensatz, sondern ein Absatz im freien Text
 * `rezept.anleitung`. Ein Foto hängt deshalb an der Stelle (`nr`, wie
 * `kochschritte()` zählt) und merkt sich den Text des Schritts. Wird
 * die Zubereitung umgeschrieben, folgt das Foto seinem Schritt:
 *
 * 1. Gleicher Text irgendwo in der neuen Fassung → dorthin.
 * 2. Sonst der ähnlichste Schritt (mindestens die Hälfte der Wörter
 *    gemeinsam) → dorthin.
 * 3. Sonst, wenn die Zahl der Schritte gleich blieb: dieselbe Stelle
 *    (der Schritt wurde umformuliert).
 * 4. Sonst ist der Schritt weg – und das Foto mit ihm.
 */
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { rezept, rezeptSchrittBild } from './db/schema';
import { kochschritte } from '#lib/kochschritte';

export const SCHRITTBILD_HOECHSTGROESSE = 3 * 1024 * 1024;

const norm = (t: string) => t.toLocaleLowerCase('de').replace(/\s+/g, ' ').trim();
const woerter = (t: string) => new Set(norm(t).match(/\p{L}+|\d+/gu) ?? []);

function aehnlichkeit(a: string, b: string): number {
	const wa = woerter(a);
	const wb = woerter(b);
	if (wa.size === 0 || wb.size === 0) return 0;
	let gemeinsam = 0;
	for (const w of wa) if (wb.has(w)) gemeinsam++;
	return gemeinsam / Math.max(wa.size, wb.size);
}

/** Id und Stelle aller Schrittfotos eines Rezepts – ohne die Bytes. */
export async function schrittbilder_von(rezeptId: string): Promise<{ id: string; nr: number }[]> {
	return db
		.select({ id: rezeptSchrittBild.id, nr: rezeptSchrittBild.nr })
		.from(rezeptSchrittBild)
		.where(eq(rezeptSchrittBild.rezeptId, rezeptId))
		.orderBy(asc(rezeptSchrittBild.nr));
}

/**
 * Legt das Foto zu Schritt `nr` ab und ersetzt ein vorhandenes. Gibt
 * null zurück, wenn es den Schritt nicht (mehr) gibt.
 */
export async function schrittbild_speichern(
	rezeptId: string,
	nr: number,
	daten: Uint8Array,
	typ: string
): Promise<string | null> {
	const [r] = await db.select({ anleitung: rezept.anleitung }).from(rezept).where(eq(rezept.id, rezeptId));
	if (!r) return null;
	const schritt = kochschritte(r.anleitung)[nr];
	if (!schritt) return null;
	return db.transaction(async (tx) => {
		await tx
			.delete(rezeptSchrittBild)
			.where(and(eq(rezeptSchrittBild.rezeptId, rezeptId), eq(rezeptSchrittBild.nr, nr)));
		const [neu] = await tx
			.insert(rezeptSchrittBild)
			.values({ rezeptId, nr, schrittText: schritt.text, daten, typ, groesse: daten.byteLength })
			.returning({ id: rezeptSchrittBild.id });
		return neu.id;
	});
}

/** Rechnet aus, wohin die Fotos nach dem Umschreiben gehören. Ohne Datenbank, für die Tests. */
export function neue_stellen(
	bilder: { id: string; nr: number; schrittText: string }[],
	alt_anzahl: number,
	neue_schritte: string[]
): { id: string; nr: number | null; schrittText: string | null }[] {
	const vergeben = new Set<number>();
	const ziel = new Map<string, number>();

	// 1. Gleicher Text.
	for (const b of bilder) {
		const i = neue_schritte.findIndex((t, j) => !vergeben.has(j) && norm(t) === norm(b.schrittText));
		if (i >= 0) {
			ziel.set(b.id, i);
			vergeben.add(i);
		}
	}
	// 2. Ähnlichster Schritt.
	for (const b of bilder) {
		if (ziel.has(b.id)) continue;
		let beste = -1;
		let wert = 0.5;
		neue_schritte.forEach((t, j) => {
			if (vergeben.has(j)) return;
			const a = aehnlichkeit(t, b.schrittText);
			if (a >= wert) {
				wert = a;
				beste = j;
			}
		});
		if (beste >= 0) {
			ziel.set(b.id, beste);
			vergeben.add(beste);
		}
	}
	// 3. Dieselbe Stelle, wenn nur umformuliert wurde.
	if (alt_anzahl === neue_schritte.length) {
		for (const b of bilder) {
			if (ziel.has(b.id) || vergeben.has(b.nr) || b.nr >= neue_schritte.length) continue;
			ziel.set(b.id, b.nr);
			vergeben.add(b.nr);
		}
	}
	return bilder.map((b) => {
		const nr = ziel.get(b.id);
		return nr === undefined
			? { id: b.id, nr: null, schrittText: null }
			: { id: b.id, nr, schrittText: neue_schritte[nr] };
	});
}

/** Nach dem Sichern einer neuen Zubereitung aufrufen – mit der alten Fassung. */
export async function schrittbilder_nachziehen(
	rezeptId: string,
	alte_anleitung: string | null,
	neue_anleitung: string | null
): Promise<void> {
	const bilder = await db
		.select({ id: rezeptSchrittBild.id, nr: rezeptSchrittBild.nr, schrittText: rezeptSchrittBild.schrittText })
		.from(rezeptSchrittBild)
		.where(eq(rezeptSchrittBild.rezeptId, rezeptId));
	if (bilder.length === 0) return;
	const neu = kochschritte(neue_anleitung).map((s) => s.text);
	const stellen = neue_stellen(bilder, kochschritte(alte_anleitung).length, neu);
	await db.transaction(async (tx) => {
		for (const s of stellen) {
			const vorher = bilder.find((b) => b.id === s.id)!;
			if (s.nr === null) {
				await tx.delete(rezeptSchrittBild).where(eq(rezeptSchrittBild.id, s.id));
			} else if (s.nr !== vorher.nr || s.schrittText !== vorher.schrittText) {
				await tx
					.update(rezeptSchrittBild)
					.set({ nr: s.nr, schrittText: s.schrittText! })
					.where(eq(rezeptSchrittBild.id, s.id));
			}
		}
	});
}

/** Ein Schrittfoto mit seinen Bytes, oder `null`. */
export async function schrittbild_lesen(rezeptId: string, id: string) {
	const [bild] = await db
		.select({ daten: rezeptSchrittBild.daten, typ: rezeptSchrittBild.typ, groesse: rezeptSchrittBild.groesse })
		.from(rezeptSchrittBild)
		.where(and(eq(rezeptSchrittBild.id, id), eq(rezeptSchrittBild.rezeptId, rezeptId)))
		.limit(1);
	return bild ?? null;
}

export async function schrittbild_entfernen(rezeptId: string, id: string): Promise<boolean> {
	const weg = await db
		.delete(rezeptSchrittBild)
		.where(and(eq(rezeptSchrittBild.id, id), eq(rezeptSchrittBild.rezeptId, rezeptId)))
		.returning({ id: rezeptSchrittBild.id });
	return weg.length > 0;
}
