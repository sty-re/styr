/**
 * Rezepte zeigen – für `/api/v1/rezepte` und die Befehle, dazu das Foto
 * eines Rezepts. Geschrieben wird ein Rezept nur in rezept_dokument.ts,
 * einzelne Handgriffe daran stehen in rezept_handgriffe.ts.
 */
import { and, asc, eq, gte, lte, max, sql } from 'drizzle-orm';
import { db } from './db';
import { essensplan, rezept, rezeptBild } from './db/schema';
import { bedarf_fuer_rezept, einkaufsstand } from './essensplan';
import { Fachfehler } from './fehler';
import type { Rezeptdokument } from '#lib/rezept_dokument';
import { rezepte_mit_gedaechtnis } from './gedaechtnis';
import { kochbare_rezepte } from './kochbar';
import { melden } from './live';
import { rezept_entfalten, rezepte_entfalten } from './rezept_entfalten';
import { anleitung_schreiben } from '#lib/anleitung';
import type { EntfaltetesRezept } from '#lib/kochseiten';
import { heute_als_text, tag_verschieben } from '#lib/termine';
import { zeitplan } from '#lib/zeitplan';
import { ist_uuid } from '#lib/uuid';

const FEHLT = 'Dieses Rezept gibt es nicht.';
const WEG = 'Dieses Rezept gibt es nicht mehr.';
/** Dasselbe Maß wie im Browser (lib/bild.ts), hier als Grenze gegen alles andere. */
export const REZEPTBILD_HOECHSTENS = 3 * 1024 * 1024;

/** Alle fertigen Rezepte mit Gedächtnis und Kochbarkeit, auf Wunsch auch die Entwürfe. */
export async function rezepte_lesen({ entwuerfe = false } = {}) {
	const [zeilen, gedaechtnisListe, kochbarListe] = await Promise.all([
		db
			.select({
				id: rezept.id,
				titel: rezept.titel,
				beschreibung: rezept.beschreibung,
				portionen: rezept.portionen,
				dauerMinuten: rezept.dauerMinuten,
				quelle: rezept.quelle,
				entwurf: rezept.entwurf,
				geaendertAm: rezept.geaendertAm,
				hatBild: sql<boolean>`${rezeptBild.id} is not null`
			})
			.from(rezept)
			.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
			.where(entwuerfe ? undefined : eq(rezept.entwurf, false))
			.orderBy(asc(rezept.titel)),
		rezepte_mit_gedaechtnis(heute_als_text()),
		kochbare_rezepte()
	]);
	const entfaltet = await rezepte_entfalten(zeilen);

	const gedaechtnis = new Map(gedaechtnisListe.map((g) => [g.id, g]));
	const kochbar = new Map(kochbarListe.map((k) => [k.rezeptId, k]));

	return zeilen.map((r, i) => {
		const g = gedaechtnis.get(r.id);
		const k = kochbar.get(r.id);
		const hatBild = Boolean(r.hatBild);
		return {
			id: r.id,
			name: r.titel || 'Ohne Titel',
			beschreibung: r.beschreibung,
			portionen: r.portionen,
			dauer_minuten: r.dauerMinuten,
			quelle: r.quelle,
			hat_bild: hatBild,
			bild_url: hatBild ? `/api/v1/rezepte/${r.id}/bild` : null,
			zutaten_anzahl: entfaltet[i]?.liste.length ?? 0,
			zuletzt_geplant: g?.zuletzt ?? null,
			demnaechst_geplant: g?.demnaechst ?? null,
			kochbar: !k ? 'unklar' : k.machbar ? 'alles_da' : k.fehlt.length <= 2 ? 'fast' : 'fehlt',
			fehlend_anzahl: k ? k.fehlt.length : null,
			geaendert_am: r.geaendertAm.toISOString(),
			...(entwuerfe ? { entwurf: r.entwurf } : {})
		};
	});
}

/** Die Schritte, wie Schnittstelle und Befehle sie nennen. */
const schritte_zeigen = (r: EntfaltetesRezept) =>
	r.schritte.map((s) => ({
		id: s.id,
		abschnitt: s.abschnitt,
		text: s.text,
		dauer_sekunden: s.dauer_s,
		laeuft_allein: s.laeuft_allein,
		platz: s.platz,
		grad: s.grad,
		hitze: s.hitze,
		wartet_auf: s.nach,
		unterrezept: s.aus ? { id: s.aus.id, name: s.aus.titel } : null,
		hat_bild: s.bildId !== null,
		zutaten: s.zutaten.map((z) => ({
			id: z.id,
			lebensmittel_id: z.lebensmittelId,
			name: z.bezeichnung,
			menge: z.menge,
			einheit: z.einheit
		}))
	}));

/**
 * Ein Rezept mit Schritten, Zutaten und ihrem Stand im Vorrat, für
 * `portionen` oder wie es dasteht. Entwürfe nur auf Wunsch.
 */
export async function rezept_lesen(id: string, { portionen, entwuerfe = false }: { portionen?: number; entwuerfe?: boolean } = {}) {
	const [gefunden] = ist_uuid(id)
		? await db
				.select({
					beschreibung: rezept.beschreibung,
					dauerMinuten: rezept.dauerMinuten,
					quelle: rezept.quelle,
					entwurf: rezept.entwurf,
					angelegtAm: rezept.angelegtAm,
					geaendertAm: rezept.geaendertAm,
					hatBild: sql<boolean>`${rezeptBild.id} is not null`
				})
				.from(rezept)
				.leftJoin(rezeptBild, eq(rezeptBild.rezeptId, rezept.id))
				.where(and(eq(rezept.id, id), entwuerfe ? undefined : eq(rezept.entwurf, false)))
				.limit(1)
		: [];
	const r = gefunden ? await rezept_entfalten(id, portionen) : null;
	if (!gefunden || !r) throw new Fachfehler(FEHLT, 404);

	const heute = heute_als_text();
	const [[zuletzt], [demnaechst], bedarf] = await Promise.all([
		db
			.select({ datum: max(essensplan.datum) })
			.from(essensplan)
			.where(and(eq(essensplan.rezeptId, id), lte(essensplan.datum, heute))),
		db
			.select({ datum: sql<string | null>`min(${essensplan.datum})` })
			.from(essensplan)
			.where(and(eq(essensplan.rezeptId, id), gte(essensplan.datum, tag_verschieben(heute, 1)))),
		bedarf_fuer_rezept(id, portionen)
	]);

	const stand = new Map(bedarf.map((b) => [b.lebensmittelId, b]));
	const hatBild = Boolean(gefunden.hatBild);

	return {
		id,
		name: r.titel,
		beschreibung: gefunden.beschreibung,
		portionen: r.portionen,
		dauer_minuten: gefunden.dauerMinuten,
		anleitung: anleitung_schreiben(r.schritte),
		quelle: gefunden.quelle,
		hat_bild: hatBild,
		bild_url: hatBild ? `/api/v1/rezepte/${id}/bild` : null,
		zuletzt_geplant: zuletzt?.datum ?? null,
		demnaechst_geplant: demnaechst?.datum ?? null,
		einkaufsstand: einkaufsstand(bedarf),
		angelegt_am: gefunden.angelegtAm.toISOString(),
		geaendert_am: gefunden.geaendertAm.toISOString(),
		zutaten: r.liste.map((z) => {
			const b = z.lebensmittelId ? stand.get(z.lebensmittelId) : undefined;
			const status: 'da' | 'knapp' | 'fehlt' | 'liste' | 'unklar' | null = !b
				? null
				: (b.zustand === 'fehlt' || b.zustand === 'knapp') && b.stehtAufDerListe
					? 'liste'
					: b.zustand;
			return {
				id: z.id,
				lebensmittel_id: z.lebensmittelId,
				name: z.bezeichnung,
				menge: z.menge,
				einheit: z.einheit,
				status
			};
		}),
		schritte: schritte_zeigen(r),
		...(entwuerfe ? { entwurf: gefunden.entwurf } : {})
	};
}

/**
 * Wann welcher Schritt beginnt, damit das Essen um `essen_um` („18:30“)
 * auf dem Tisch steht. Gerechnet wird auf der Wanduhr, nicht mit einem
 * Datum: Was am Abend vorher beginnt, trägt `tage_vorher`.
 */
export async function zeitplan_lesen(id: string, essen_um: string) {
	const m = essen_um.trim().match(/^([01]?\d|2[0-3])[:.]([0-5]\d)$/);
	if (!m) throw new Fachfehler('Die Essenszeit bitte wie 18:30 angeben.');
	const r = await rezept_entfalten(id);
	if (!r) throw new Fachfehler(FEHLT, 404);
	if (r.schritte.length === 0) throw new Fachfehler('Dieses Rezept hat noch keine Schritte.');
	const plan = zeitplan(r.schritte);
	const essen = Number(m[1]) * 60 + Number(m[2]);
	const uhr = (s: number) => {
		const minuten = Math.floor(essen - (plan.gesamt_s - s) / 60);
		const am_tag = ((minuten % 1440) + 1440) % 1440;
		return {
			um: `${String(Math.floor(am_tag / 60)).padStart(2, '0')}:${String(am_tag % 60).padStart(2, '0')}`,
			tage_vorher: 0 - Math.floor(minuten / 1440)
		};
	};
	return {
		rezept: r.titel,
		essen_um: uhr(plan.gesamt_s).um,
		beginn: uhr(0),
		gesamt_minuten: Math.round(plan.gesamt_s / 60),
		selbst_minuten: Math.round(plan.selbst_s / 60),
		schritte: r.schritte
			.map((s, i) => ({ s, nr: i + 1, z: plan.zeilen[i] }))
			.sort((a, b) => a.z.von_s - b.z.von_s || a.nr - b.nr)
			.map(({ s, nr, z }) => ({
				nr,
				id: s.id,
				...uhr(z.von_s),
				bis: uhr(z.bis_s).um,
				dauer_minuten: Math.round((z.bis_s - z.von_s) / 60),
				geschaetzt: z.geschaetzt,
				laeuft_allein: s.laeuft_allein,
				platz: s.platz,
				text: s.text
			}))
	};
}

/** Ein gespeicherter Stand zum Lesen: nicht entfaltet und nicht gegen den Vorrat gehalten. */
export const fassung_zeigen = (d: Rezeptdokument) => ({
	name: d.titel || 'Ohne Titel',
	portionen: d.portionen,
	beschreibung: d.beschreibung,
	schritte: d.schritte.map((s, i) => ({
		nr: i + 1,
		abschnitt: s.abschnitt,
		text: s.text,
		dauer_sekunden: s.dauer_s,
		laeuft_allein: s.laeuft_allein,
		grad: s.grad,
		hitze: s.hitze,
		unterrezept: s.unterrezept,
		zutaten: s.zutaten.map(({ name, menge, einheit }) => ({ name, menge, einheit }))
	})),
	zutaten: d.zutaten.map(({ name, menge, einheit }) => ({ name, menge, einheit }))
});

/**
 * Gibt es das Rezept (noch)? Wer es in einem anderen Fenster gelöscht
 * hat, bekommt sonst beim Sichern einen Fehler 500 statt eines Satzes
 * (styr-intern #22). Einen Entwurf plant, kauft und kocht man nicht.
 */
export async function rezept_vorhanden(id: string): Promise<void> {
	const [r] = ist_uuid(id) ? await db.select({ entwurf: rezept.entwurf }).from(rezept).where(eq(rezept.id, id)) : [];
	if (!r) throw new Fachfehler(WEG, 404);
	if (r.entwurf) throw new Fachfehler('Dieses Rezept ist noch ein Entwurf.', 404);
}

export async function rezeptbild_lesen(rezeptId: string) {
	const [bild] = await db.select().from(rezeptBild).where(eq(rezeptBild.rezeptId, rezeptId)).limit(1);
	return bild ?? null;
}

/** Ein Bild je Rezept: Ein zweites ersetzt das erste. Auch ein Entwurf darf eins haben. */
export async function rezeptbild_setzen(rezeptId: string, daten: Uint8Array, typ: string): Promise<void> {
	const [r] = ist_uuid(rezeptId) ? await db.select({ id: rezept.id }).from(rezept).where(eq(rezept.id, rezeptId)) : [];
	if (!r) throw new Fachfehler(WEG, 404);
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
