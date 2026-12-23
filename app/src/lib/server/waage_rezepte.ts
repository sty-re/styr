/**
 * „Entdecken“ an der Waage (2026-12-18): durch die Rezepte blättern, eins
 * ansehen und das Kochen starten (Meldung `kochen`, lib/server/waage.ts).
 * Nur lesen; hier wird nichts geändert und nichts gebucht.
 *
 * Die Liste steht wie die Rezeptübersicht nach dem Titel, bei gleichem
 * Titel nach der Id, damit Seiten nicht springen; Entwürfe fehlen. Ein
 * Rezept hat hier dieselben Schritte wie im Kochmodus
 * (`rezept_entfalten()`). `minuten` eines Schritts ist die Summe der
 * Zeiten, die der Kochmodus dort als Timer zeigt, gerundet auf ganze
 * Minuten.
 *
 * Fotos gibt es nur als JPEG, wie im Stand; ihre Adresse trägt die Id
 * des Fotos (lib/server/waage_bild.ts).
 */
import { and, asc, count, eq } from 'drizzle-orm';
import { db } from './db';
import { rezept, rezeptSchrittBild } from './db/schema';
import { menge_zeigen } from '#lib/menge';
import { zeit_und_hitze } from '#lib/schritt_details';
import { ist_uuid } from '#lib/uuid';
import { rezept_entfalten } from './rezept_entfalten';
import { BILD_BREITE, BILD_HOEHE } from './waage';

/** Mehr Rezepte gibt eine Seite nicht her. */
export const SEITE_HOECHSTENS = 50;
const LISTE_BREITE = 400;
const LISTE_HOEHE = 240;

export type RezeptKurz = { id: string; titel: string; minuten?: number; portionen: number; bild?: string };
export type RezeptLang = RezeptKurz & {
	zutaten: { name: string; menge?: string }[];
	schritte: { text: string; minuten?: number; bild?: string }[];
};

const bild = (art: 'rezept' | 'schritt', id: string, b: number, h: number) => `/waage/v1/bild/${art}/${id}?b=${b}&h=${h}`;
const mit_minuten = (m: number | null) => (m !== null && m > 0 ? { minuten: m } : {});

/** Eine Seite der Rezeptliste, ab dem `ab`-ten Rezept. */
export async function rezepte_fuer_waage(ab: number, anzahl: number): Promise<{ gesamt: number; rezepte: RezeptKurz[] }> {
	const [{ gesamt }] = await db.select({ gesamt: count() }).from(rezept).where(eq(rezept.entwurf, false));
	const zeilen = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			minuten: rezept.dauerMinuten,
			portionen: rezept.portionen,
			bildId: rezeptSchrittBild.id,
			bildTyp: rezeptSchrittBild.typ
		})
		.from(rezept)
		.leftJoin(rezeptSchrittBild, eq(rezeptSchrittBild.id, rezept.bildId))
		.where(eq(rezept.entwurf, false))
		.orderBy(asc(rezept.titel), asc(rezept.id))
		.limit(Math.min(Math.max(anzahl, 0), SEITE_HOECHSTENS))
		.offset(Math.max(ab, 0));
	return {
		gesamt: Number(gesamt),
		rezepte: zeilen.map((r) => ({
			id: r.id,
			titel: r.titel,
			...mit_minuten(r.minuten),
			portionen: r.portionen,
			...(r.bildId && r.bildTyp === 'image/jpeg' ? { bild: bild('rezept', r.bildId, LISTE_BREITE, LISTE_HOEHE) } : {})
		}))
	};
}

/** Ein Rezept zum Ansehen an der Waage, oder null, wenn es das nicht gibt. */
export async function rezept_fuer_waage(id: string): Promise<RezeptLang | null> {
	if (!ist_uuid(id)) return null;
	const [kopf] = await db
		.select({ foto: rezeptSchrittBild.id, typ: rezeptSchrittBild.typ })
		.from(rezept)
		.leftJoin(rezeptSchrittBild, eq(rezeptSchrittBild.id, rezept.bildId))
		.where(and(eq(rezept.id, id), eq(rezept.entwurf, false)));
	const r = kopf ? await rezept_entfalten(id) : null;
	if (!r) return null;
	return {
		id,
		titel: r.titel,
		...mit_minuten(r.dauer_minuten),
		portionen: r.portionen,
		...(kopf.foto && kopf.typ === 'image/jpeg' ? { bild: bild('rezept', kopf.foto, BILD_BREITE, BILD_HOEHE) } : {}),
		zutaten: r.liste.map((z) => {
			const menge = menge_zeigen(z.menge, z.einheit);
			return menge ? { name: z.bezeichnung, menge } : { name: z.bezeichnung };
		}),
		schritte: r.schritte.map((s) => {
			const sekunden = zeit_und_hitze(s).zeiten.reduce((summe, z) => summe + z.sekunden, 0);
			return {
				text: s.text,
				...mit_minuten(Math.round(sekunden / 60)),
				...(s.bildId && s.bildTyp === 'image/jpeg' ? { bild: bild('schritt', s.bildId, BILD_BREITE, BILD_HOEHE) } : {})
			};
		})
	};
}
