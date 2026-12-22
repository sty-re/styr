/**
 * Rezepte lesen und ändern – für die Rezeptseiten, `/api/v1/rezepte` und
 * die Befehle. Fotos zu Schritten stehen in schrittbilder.ts, der Import
 * von einer Webseite in rezept_import.ts.
 *
 * Alles hier meldet die Änderung selbst.
 */
import { and, asc, count, eq, gte, lte, max, sql } from 'drizzle-orm';
import { db } from './db';
import { essensplan, lebensmittel, rezept, rezeptBild, rezeptZutat } from './db/schema';
import { bedarf_fuer_rezept, einkaufsstand } from './essensplan';
import { Fachfehler } from './fehler';
import { rezepte_mit_gedaechtnis } from './gedaechtnis';
import { kochbare_rezepte } from './kochbar';
import { lebensmittel_finden } from './lebensmittel';
import { melden } from './live';
import { schrittbilder_nachziehen } from './schrittbilder';
import { eingabe_zerlegen, einheit_waehlen, name_aufraeumen } from '#lib/eingabe';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';

const FEHLT = 'Dieses Rezept gibt es nicht.';
const WEG = 'Dieses Rezept gibt es nicht mehr.';
/** Dasselbe Maß wie im Browser (lib/bild.ts), hier als Grenze gegen alles andere. */
export const REZEPTBILD_HOECHSTENS = 3 * 1024 * 1024;

/** Alle Rezepte mit Gedächtnis und Kochbarkeit. */
export async function rezepte_lesen() {
	const heute = heute_als_text();
	const [zeilen, gedaechtnisListe, kochbarListe] = await Promise.all([
		db
			.select({
				id: rezept.id,
				titel: rezept.titel,
				beschreibung: rezept.beschreibung,
				portionen: rezept.portionen,
				dauerMinuten: rezept.dauerMinuten,
				quelle: rezept.quelle,
				geaendertAm: rezept.geaendertAm,
				zutatenAnzahl: count(rezeptZutat.id),
				hatBild: sql<boolean>`${rezeptBild.id} is not null`
			})
			.from(rezept)
			.leftJoin(rezeptZutat, eq(rezeptZutat.rezeptId, rezept.id))
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
			.groupBy(rezept.id, rezeptBild.id)
			.orderBy(asc(rezept.titel)),
		rezepte_mit_gedaechtnis(heute),
		kochbare_rezepte()
	]);

	const gedaechtnis = new Map(gedaechtnisListe.map((g) => [g.id, g]));
	const kochbar = new Map(kochbarListe.map((k) => [k.rezeptId, k]));

	return zeilen.map((r) => {
		const g = gedaechtnis.get(r.id);
		const k = kochbar.get(r.id);
		const hatBild = Boolean(r.hatBild);
		return {
			id: r.id,
			name: r.titel,
			beschreibung: r.beschreibung,
			portionen: r.portionen,
			dauer_minuten: r.dauerMinuten,
			quelle: r.quelle,
			hat_bild: hatBild,
			bild_url: hatBild ? `/api/v1/rezepte/${r.id}/bild` : null,
			zutaten_anzahl: Number(r.zutatenAnzahl),
			zuletzt_geplant: g?.zuletzt ?? null,
			demnaechst_geplant: g?.demnaechst ?? null,
			kochbar: !k ? 'unklar' : k.machbar ? 'alles_da' : k.fehlt.length <= 2 ? 'fast' : 'fehlt',
			fehlend_anzahl: k ? k.fehlt.length : null,
			geaendert_am: r.geaendertAm.toISOString()
		};
	});
}

/** Ein Rezept mit Zutaten, ihrem Stand im Vorrat und der Zubereitung. */
export async function rezept_lesen(id: string) {
	const [gefunden] = await db
		.select({
			id: rezept.id,
			titel: rezept.titel,
			beschreibung: rezept.beschreibung,
			portionen: rezept.portionen,
			dauerMinuten: rezept.dauerMinuten,
			anleitung: rezept.anleitung,
			quelle: rezept.quelle,
			angelegtAm: rezept.angelegtAm,
			geaendertAm: rezept.geaendertAm,
			hatBild: sql<boolean>`${rezeptBild.id} is not null`
		})
		.from(rezept)
		.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
		.where(eq(rezept.id, id))
		.limit(1);

	if (!gefunden) throw new Fachfehler(FEHLT, 404);

	const heute = heute_als_text();
	const [zutaten, [zuletzt], [demnaechst], bedarf] = await Promise.all([
		db
			.select({
				id: rezeptZutat.id,
				lebensmittelId: rezeptZutat.lebensmittelId,
				name: lebensmittel.name,
				freitext: rezeptZutat.freitext,
				menge: rezeptZutat.menge,
				einheit: rezeptZutat.einheit,
				position: rezeptZutat.position
			})
			.from(rezeptZutat)
			.leftJoin(lebensmittel, eq(rezeptZutat.lebensmittelId, lebensmittel.id))
			.where(eq(rezeptZutat.rezeptId, id))
			.orderBy(asc(rezeptZutat.position), asc(rezeptZutat.id)),
		db
			.select({ datum: max(essensplan.datum) })
			.from(essensplan)
			.where(and(eq(essensplan.rezeptId, id), lte(essensplan.datum, heute))),
		db
			.select({ datum: sql<string | null>`min(${essensplan.datum})` })
			.from(essensplan)
			.where(and(eq(essensplan.rezeptId, id), gte(essensplan.datum, tag_verschieben(heute, 1)))),
		bedarf_fuer_rezept(id)
	]);

	const stand = new Map(bedarf.map((b) => [b.lebensmittelId, b]));
	const hatBild = Boolean(gefunden.hatBild);

	return {
		id: gefunden.id,
		name: gefunden.titel,
		beschreibung: gefunden.beschreibung,
		portionen: gefunden.portionen,
		dauer_minuten: gefunden.dauerMinuten,
		anleitung: gefunden.anleitung,
		quelle: gefunden.quelle,
		hat_bild: hatBild,
		bild_url: hatBild ? `/api/v1/rezepte/${gefunden.id}/bild` : null,
		zuletzt_geplant: zuletzt?.datum ?? null,
		demnaechst_geplant: demnaechst?.datum ?? null,
		einkaufsstand: einkaufsstand(bedarf),
		angelegt_am: gefunden.angelegtAm.toISOString(),
		geaendert_am: gefunden.geaendertAm.toISOString(),
		zutaten: zutaten.map((z) => {
			const b = z.lebensmittelId ? stand.get(z.lebensmittelId) : undefined;
			const status: 'da' | 'knapp' | 'fehlt' | 'liste' | 'unklar' | null = !b
				? null
				: (b.zustand === 'fehlt' || b.zustand === 'knapp') && b.stehtAufDerListe
					? 'liste'
					: b.zustand;
			return {
				id: z.id,
				lebensmittel_id: z.lebensmittelId,
				name: z.name ?? z.freitext ?? 'Ohne Namen',
				menge: z.menge,
				einheit: z.einheit,
				status
			};
		})
	};
}

/**
 * Gibt es das Rezept (noch)? Wer es in einem anderen Fenster gelöscht
 * hat, bekommt sonst beim Sichern einen Fehler 500 statt eines Satzes
 * (styr-intern #22).
 */
export async function rezept_vorhanden(id: string): Promise<void> {
	const [r] = ist_uuid(id) ? await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, id)) : [];
	if (!r) throw new Fachfehler(WEG, 404);
}

/** Ein leeres Rezept mit Namen. Gibt die Id zurück. */
export async function rezept_anlegen(roh: string, benutzerId: string | undefined): Promise<string> {
	const titel = name_aufraeumen(roh.trim());
	if (!titel) throw new Fachfehler('Bitte einen Namen eintragen.');
	if (titel.length > 120) throw new Fachfehler('Das ist zu lang.');
	const [angelegt] = await db.insert(rezept).values({ titel, angelegtVon: benutzerId }).returning({ id: rezept.id });
	melden('rezepte');
	return angelegt.id;
}

/** „500 g Mehl“ ans Ende der Zutaten, mit demselben Lebensmittel wie in Liste und Vorrat. */
export async function zutat_hinzufuegen(rezeptId: string, eingabe: string): Promise<string> {
	if (!eingabe.trim()) throw new Fachfehler('Bitte etwas eintragen.');
	if (eingabe.length > 200) throw new Fachfehler('Das ist zu lang.');
	const zerlegt = eingabe_zerlegen(eingabe.trim());
	const name = name_aufraeumen(zerlegt.name);
	if (!name) throw new Fachfehler('Bitte etwas eintragen.');
	await rezept_vorhanden(rezeptId);

	const eintrag = await lebensmittel_finden(name, zerlegt.einheit);
	// Ans Ende der Liste: Die Reihenfolge der Zutaten ist beim Kochen
	// die Reihenfolge, in der man sie hinstellt.
	const [letzte] = await db
		.select({ hoechste: sql<number>`coalesce(max(${rezeptZutat.position}), -1)` })
		.from(rezeptZutat)
		.where(eq(rezeptZutat.rezeptId, rezeptId));
	const [neu] = await db
		.insert(rezeptZutat)
		.values({
			rezeptId,
			lebensmittelId: eintrag.id,
			menge: zerlegt.menge,
			einheit: einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit),
			position: (letzte?.hoechste ?? -1) + 1
		})
		.returning({ id: rezeptZutat.id });
	melden('rezepte');
	return neu.id;
}

export async function zutat_entfernen(id: string): Promise<boolean> {
	const weg = await db.delete(rezeptZutat).where(eq(rezeptZutat.id, id)).returning({ id: rezeptZutat.id });
	melden('rezepte');
	return weg.length > 0;
}

/**
 * Name, Portionen und Zubereitung; was fehlt, bleibt. Schrittfotos folgen
 * ihrem Schritt (schrittbilder.ts).
 */
export async function rezept_bearbeiten(
	id: string,
	a: { titel?: string; portionen?: number; anleitung?: string | null }
): Promise<void> {
	const set: Partial<typeof rezept.$inferInsert> = {};
	if (a.titel !== undefined) {
		set.titel = name_aufraeumen(a.titel.trim());
		if (!set.titel) throw new Fachfehler('Ohne Namen geht es nicht.');
		if (set.titel.length > 120) throw new Fachfehler('Das ist zu lang.');
	}
	if (a.portionen !== undefined) {
		if (!Number.isInteger(a.portionen) || a.portionen < 1 || a.portionen > 99) {
			throw new Fachfehler('Portionen bitte als ganze Zahl von 1 bis 99.');
		}
		set.portionen = a.portionen;
	}
	if (a.anleitung !== undefined) set.anleitung = a.anleitung?.trim() || null;
	if (Object.keys(set).length === 0) throw new Fachfehler('Bitte angeben, was sich ändern soll.');

	const [vorher] = ist_uuid(id)
		? await db.select({ anleitung: rezept.anleitung }).from(rezept).where(eq(rezept.id, id))
		: [];
	if (!vorher) throw new Fachfehler(WEG, 404);
	await db.update(rezept).set(set).where(eq(rezept.id, id));
	if (set.anleitung !== undefined && set.anleitung !== vorher.anleitung) {
		await schrittbilder_nachziehen(id, vorher.anleitung, set.anleitung);
	}
	melden('rezepte');
}

/** Zutaten, Fotos und Plan hängen am Fremdschlüssel und gehen mit. */
export async function rezept_loeschen(id: string): Promise<void> {
	if (!ist_uuid(id)) throw new Fachfehler(WEG, 404);
	await db.delete(rezept).where(eq(rezept.id, id));
	melden('rezepte');
}

export async function rezeptbild_lesen(rezeptId: string) {
	const [bild] = await db.select().from(rezeptBild).where(eq(rezeptBild.rezeptId, rezeptId)).limit(1);
	return bild ?? null;
}

/** Ein Bild je Rezept: Ein zweites ersetzt das erste. */
export async function rezeptbild_setzen(rezeptId: string, daten: Uint8Array, typ: string): Promise<void> {
	await rezept_vorhanden(rezeptId);
	await db.transaction(async (tx) => {
		await tx.delete(rezeptBild).where(eq(rezeptBild.rezeptId, rezeptId));
		await tx.insert(rezeptBild).values({ rezeptId, daten, typ, groesse: daten.byteLength });
	});
	melden('rezepte');
}

export async function rezeptbild_entfernen(rezeptId: string): Promise<void> {
	await db.delete(rezeptBild).where(eq(rezeptBild.rezeptId, rezeptId));
	melden('rezepte');
}
