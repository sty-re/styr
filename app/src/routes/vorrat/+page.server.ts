import { fail } from '@sveltejs/kit';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { einkaufsposten, lebensmittel, produkt, scanEingang, vorrat, vorratCharge } from '#lib/server/db/schema';
import { datum_setzen, entnahme_reihenfolge, merkmale_setzen } from '#lib/server/chargen';
import { eingabe_zerlegen, name_aufraeumen, einheit_waehlen, menge_lesen } from '#lib/eingabe';
import { einheit_grundform } from '#lib/menge';
import { bekannte_lebensmittel, lebensmittel_finden } from '#lib/server/lebensmittel';
import { liste_geaendert, melden } from '#lib/server/live';
import { buchen, nachkaufen, vorrat_geaendert, zuruecknehmen } from '#lib/server/vorrat';
import { eingang_lesen, eingang_zuordnen, je_scan_lesen, produkt_anzeigen, ZuordnungsFehler } from '#lib/server/station';
import { produkt_nachschlagen } from '#lib/server/open_food_facts';
import { fotos_von } from '#lib/server/produktbild';
import { gtin_anzeigen, ist_hauscode } from '#lib/scan';
import { abschnitt_von, abschnitte_bilden, ort_vorauswahl } from '#lib/orte';
import { lagerorte_lesen } from '#lib/server/lagerorte';
import { kategorien } from '#lib/kategorien';
import { zeilen_lesen, zeilen_zuruecklegen } from '#lib/server/rueckgaengig';
import { tag_gueltig } from '#lib/termine';
import type { DatumArt } from '#lib/haltbarkeit';
import { ist_uuid } from '#lib/uuid';
import { code_aktionen, hauscode_anlegen } from '#lib/server/codes';
import { stationen_an } from '#lib/server/station_geraet';
import { lebensmittel_umbenennen, lebensmittel_zusammenfuehren, UmbenennFehler } from '#lib/server/zusammenfuehren';
import { gekoppelte_waagen, waagen_an } from '#lib/server/waage_geraet';
import {
	angebot_verwerfen,
	auftrag_anlegen,
	auftrag_beenden,
	gewicht_uebernehmen,
	leergewicht_setzen,
	WaagenFehler
} from '#lib/server/waage';

const MASSEINHEITEN = new Set(['g', 'kg', 'ml', 'l']);

/**
 * Welche Orte zugeklappt sind, merkt sich jedes Gerät selbst (Cookie,
 * gesetzt von der Seite). Hier gelesen, damit die Seite gleich richtig
 * erscheint und nicht erst offen aufblitzt (2026-12-04).
 */
const ZU_COOKIE = 'styr_vorrat_zu';

/** Eine Charge für das Blatt (styr-intern #84). Zeiten als ISO-Text, JSON kennt kein Datum. */
function charge_zeigen(c: typeof vorratCharge.$inferSelect) {
	return {
		id: c.id,
		menge: c.menge,
		haltbarBis: c.haltbarBis ? c.haltbarBis.toISOString() : null,
		datumArt: (c.datumArt === 'mhd' || c.datumArt === 'verbrauch' ? c.datumArt : null) as DatumArt | null,
		nurMonat: c.nurMonat,
		los: c.los,
		serie: c.serie
	};
}

export const load: PageServerLoad = async ({ cookies }) => {
	const orte = await lagerorte_lesen();
	const bestand = await db
		.select({
			id: vorrat.id,
			lebensmittelId: vorrat.lebensmittelId,
			name: lebensmittel.name,
			kategorie: lebensmittel.kategorie,
			menge: vorrat.menge,
			einheit: vorrat.einheit,
			mindestmenge: vorrat.mindestmenge,
			haltbarBis: vorrat.haltbarBis,
			ort: vorrat.ort,
			notiz: vorrat.notiz
		})
		.from(vorrat)
		.innerJoin(lebensmittel, eq(vorrat.lebensmittelId, lebensmittel.id))
		.orderBy(asc(lebensmittel.name));

	// Was gerade auf der Einkaufsliste steht, damit die Zeile nicht
	// zum zweiten Mal "auf die Liste" anbietet.
	const aufDerListe = await db
		.select({ lebensmittelId: einkaufsposten.lebensmittelId })
		.from(einkaufsposten)
		.where(eq(einkaufsposten.erledigt, false));

	const listenIds = new Set(aufDerListe.map((p) => p.lebensmittelId).filter(Boolean));

	// Codes je Lebensmittel für das Blatt „Vorrat ändern“ (styr-intern #68).
	const codes = await db
		.select({
			id: produkt.id,
			code: produkt.code,
			lebensmittelId: produkt.lebensmittelId,
			bezeichnung: produkt.bezeichnung,
			menge: produkt.menge,
			einheit: produkt.einheit
		})
		.from(produkt)
		.where(
			bestand.length > 0
				? inArray(produkt.lebensmittelId, [...new Set(bestand.map((b) => b.lebensmittelId))])
				: sql`false`
		);

	// Die Packungen je Zeile (styr-intern #84), in Entnahme-Reihenfolge: Das Blatt
	// zeigt sie so, die Zeile nimmt die erste für ihre Angabe.
	const chargen = new Map<string, ReturnType<typeof charge_zeigen>[]>();
	if (bestand.length > 0) {
		const alle = await db
			.select()
			.from(vorratCharge)
			.where(and(inArray(vorratCharge.vorratId, bestand.map((b) => b.id)), sql`${vorratCharge.menge} > 0`));
		const nach_zeile = new Map<string, typeof alle>();
		for (const c of alle) nach_zeile.set(c.vorratId, [...(nach_zeile.get(c.vorratId) ?? []), c]);
		for (const [id, cs] of nach_zeile) chargen.set(id, entnahme_reihenfolge(cs).map(charge_zeigen));
	}

	return {
		/** Scanstationen eingeschaltet (STATIONEN): nur dann die Verweise dorthin. */
		stationen: stationen_an(),
		eingang: await eingang_lesen(),
		bekannte: (await bekannte_lebensmittel()).map((l) => l.name),
		codes: await (async () => {
			const fotos = await fotos_von(codes.map((c) => c.id));
			return codes.map((c) => ({ ...c, haus: ist_hauscode(c.code), code: gtin_anzeigen(c.code), foto: fotos.get(c.id) ?? null }));
		})(),
		bestand: bestand.map((b) => ({
			...b,
			haltbarBis: b.haltbarBis ? b.haltbarBis.toISOString() : null,
			chargen: chargen.get(b.id) ?? [],
			stehtAufDerListe: listenIds.has(b.lebensmittelId)
		})),
		/** Lagerorte in ihrer Reihenfolge (Einstellungen › Lagerorte). */
		orte,
		zu: (cookies.get(ZU_COOKIE) ?? '').split(',').filter((o) => abschnitte_bilden(orte).some((x) => x.schluessel === o)),
		// Nur mit einer gekoppelten Küchenwaage gibt es „Mit der Waage wiegen“ (docs/waage.md).
		waagen: await gekoppelte_waagen()
	};
};

const WAAGEN_AUS = { fehler: 'Küchenwaagen sind ausgeschaltet (WAAGEN).' };

export const actions: Actions = {
	hinzufuegen: async ({ request, locals }) => {
		const daten = await request.formData();
		const eingabe = String(daten.get('eingabe') ?? '').trim();
		if (!eingabe) return fail(400, { fehler: 'Bitte etwas eintragen.' });
		if (eingabe.length > 200) return fail(400, { fehler: 'Das ist zu lang.' });

		const zerlegt = eingabe_zerlegen(eingabe);
		const name = name_aufraeumen(zerlegt.name);
		if (!name) return fail(400, { fehler: 'Bitte etwas eintragen.' });

		const orte = await lagerorte_lesen();
		const gewuenscht = String(daten.get('ort') ?? '');
		const ort = orte.some((o) => o.schluessel === gewuenscht) ? gewuenscht : ort_vorauswahl(orte);
		const eintrag = await lebensmittel_finden(name, zerlegt.einheit);

		const einheit = einheit_grundform(
			einheit_waehlen(zerlegt.menge, zerlegt.einheit, eintrag.standardEinheit) ?? 'Stück'
		);

		// "Butter" allein hieße "1 g Butter" (styr-intern #18). Gezählt wird ohne
		// Zahl nur, was man zählen kann; das Einräumen von der Liste lehnt
		// denselben Fall ab.
		if (zerlegt.menge === null && MASSEINHEITEN.has(einheit)) {
			const beispiel = { g: '500 g', kg: '1 kg', ml: '250 ml', l: '1 l' }[einheit];
			return fail(400, { fehler: `Wie viel? Etwa „${beispiel} ${name}“.` });
		}

		// Gibt es das Lebensmittel am selben Ort **in derselben Einheit**
		// schon, wird aufaddiert statt eine zweite Zeile anzulegen – zwei
		// Zeilen "Milch" im Kühlschrank wären der Anfang vom Datenmüll.
		// Die Einheit gehört zum Vergleich: "1 l" und "500 ml" zu 501
		// zusammenzuzaehlen, wie es bis zum 2026-11-17 geschah, war falsch
		// (aufgefallen im Test). Styr rechnet nicht um, also bleiben es
		// zwei Zeilen.
		const [vorhanden] = await db
			.select({ id: vorrat.id })
			.from(vorrat)
			.where(
				sql`${vorrat.lebensmittelId} = ${eintrag.id} and ${vorrat.ort} = ${ort} and ${vorrat.einheit} = ${einheit}`
			)
			.limit(1);

		// Seit 2026-12-06 über die gemeinsame Buchung (lib/server/vorrat.ts):
		// Journal, und zwei schnelle Einträge überschreiben sich nicht.
		await buchen({
			vorratId: vorhanden?.id,
			neu: { lebensmittelId: eintrag.id, einheit, ort },
			menge: zerlegt.menge ?? 1,
			quelle: 'hand',
			benutzerId: locals.benutzer?.id
		});

		// Aus dem Blatt „Ohne Code“ mit „Hauscode anlegen“
		// (2026-12-07): Ein Scan zählt, was gerade eingetragen wurde
		// („6 Eier“ → 6 Stück je Scan). Gibt es schon einen Hauscode mit
		// derselben Menge, bleibt es bei dem; eine andere Packungsgröße
		// (12 statt 6 Eier) bekommt einen eigenen.
		let haus: string | null = null;
		if (daten.get('hauscode') === '1') {
			const je_scan = zerlegt.menge ?? 1;
			const [da] = await db
				.select({ code: produkt.code })
				.from(produkt)
				.where(
					sql`${produkt.lebensmittelId} = ${eintrag.id} and ${produkt.code} like 'STRH%' and ${produkt.menge} = ${je_scan} and ${produkt.einheit} = ${einheit}`
				)
				.limit(1);
			haus = da?.code ?? (await hauscode_anlegen({ lebensmittelId: eintrag.id, menge: je_scan, einheit, ort })).code;
		}
		vorrat_geaendert();
		// In welchem Abschnitt es steht, damit die Seite ihn aufklappt.
		const [l] = await db
			.select({ kategorie: lebensmittel.kategorie })
			.from(lebensmittel)
			.where(eq(lebensmittel.id, eintrag.id));
		return { erfolg: true, hauscode: haus, abschnitt: abschnitt_von(ort, l?.kategorie ?? 'sonstiges') };
	},

	/** Plus und Minus an der Zeile. Unter null geht es nicht (lib/server/vorrat.ts). */
	aendern: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const schritt = Number(daten.get('schritt') ?? 0);
		if (!ist_uuid(id) || !Number.isFinite(schritt) || schritt === 0) return fail(400);
		const [da] = await db.select({ id: vorrat.id }).from(vorrat).where(eq(vorrat.id, id)).limit(1);
		if (!da) return fail(404);
		await buchen({ vorratId: id, menge: schritt, quelle: 'hand', benutzerId: locals.benutzer?.id });
		vorrat_geaendert();
		return { erfolg: true };
	},

	bearbeiten: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);

		// Geprüft seit 2026-12-06 (styr-intern #21): "2 l" wurde als NaN
		// gespeichert, ein falsches Datum endete mit 500 oder rollte still
		// weiter (31.2. → 3.3.).
		const mindest_roh = String(daten.get('mindestmenge') ?? '').trim();
		const mindest = mindest_roh === '' ? null : menge_lesen(mindest_roh);
		if (mindest_roh !== '' && (mindest === null || !Number.isFinite(mindest))) {
			return fail(400, { fehler: 'Bitte eine Zahl eintragen.' });
		}
		// Seit styr-intern #84 hat das Blatt kein Datumsfeld mehr, die Packungen haben
		// eigene Aktionen. Nur eine Seite von vorher schickt es noch.
		const mit_datum = daten.has('haltbar_bis');
		const haltbar = String(daten.get('haltbar_bis') ?? '');
		// "2026-02-31" gibt es nicht – `new Date()` machte daraus still den 3. März.
		if (haltbar !== '' && !tag_gueltig(haltbar)) {
			return fail(400, { fehler: 'Das ist kein gültiges Datum.' });
		}
		const ort = String(daten.get('ort') ?? '');

		const zeile = await db.transaction(async (tx) => {
			const [z] = await tx
				.update(vorrat)
				.set({
					mindestmenge: mindest,
					ort: (await lagerorte_lesen(tx)).some((o) => o.schluessel === ort) ? ort : null,
					geaendertAm: new Date(),
					geaendertVon: locals.benutzer?.id
				})
				.where(eq(vorrat.id, id))
				.returning({ lebensmittelId: vorrat.lebensmittelId, haltbarBis: vorrat.haltbarBis });
			// Das Datum gehört seit styr-intern #80 den Chargen: Das Feld zeigt das früheste
			// und setzt es an der Charge, die als nächste drankommt
			// (lib/server/chargen.ts). Unverändert bleibt alles, wie es ist.
			const datum = haltbar === '' ? null : new Date(haltbar);
			if (mit_datum && z && (z.haltbarBis?.getTime() ?? null) !== (datum?.getTime() ?? null)) await datum_setzen(tx, id, datum);
			return z;
		});

		// Die Kategorie gehört dem Lebensmittel, nicht der Zeile: Sie gilt
		// an jedem Ort und auf der Liste, die danach umsortiert.
		const kategorie = String(daten.get('kategorie') ?? '');
		if (zeile && kategorien.some((k) => k.schluessel === kategorie)) {
			const geaendert = await db
				.update(lebensmittel)
				.set({ kategorie })
				.where(and(eq(lebensmittel.id, zeile.lebensmittelId), ne(lebensmittel.kategorie, kategorie)))
				.returning({ id: lebensmittel.id });
			if (geaendert.length > 0) melden('liste');
		}

		vorrat_geaendert();
		return { erfolg: true };
	},

	/**
	 * Eine Packung im Blatt ändern (styr-intern #84): Datum, Art, „nur der Monat“ und
	 * Menge. Die Menge geht über `buchen()` auf genau diese Charge, also
	 * mit Journal; das Datum ist keine Mengenänderung und steht nur an der
	 * Charge.
	 */
	charge_sichern: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const vorratId = String(daten.get('vorrat') ?? '');
		if (!ist_uuid(id) || !ist_uuid(vorratId)) return fail(400);
		const datum_roh = String(daten.get('datum') ?? '');
		if (datum_roh !== '' && !tag_gueltig(datum_roh)) return fail(400, { fehler: 'Das ist kein gültiges Datum.' });
		const art_roh = String(daten.get('art') ?? '');
		const art = art_roh === 'mhd' || art_roh === 'verbrauch' ? art_roh : null;
		const menge_roh = String(daten.get('menge') ?? '').trim();
		const menge = menge_roh === '' ? null : menge_lesen(menge_roh);
		if (menge_roh !== '' && (menge === null || !Number.isFinite(menge) || menge < 0)) {
			return fail(400, { fehler: 'Bitte eine Zahl eintragen.' });
		}

		const [c] = await db
			.select({ menge: vorratCharge.menge })
			.from(vorratCharge)
			.where(and(eq(vorratCharge.id, id), eq(vorratCharge.vorratId, vorratId)));
		if (!c) return fail(404, { fehler: 'Diese Packung gibt es nicht mehr.' });

		if (menge !== null && menge !== c.menge) {
			await buchen({ vorratId, chargeId: id, menge: menge - c.menge, quelle: 'hand', benutzerId: locals.benutzer?.id });
		}
		if (menge !== 0) {
			await db.transaction((tx) =>
				merkmale_setzen(tx, vorratId, id, {
					haltbarBis: datum_roh === '' ? null : new Date(datum_roh),
					datumArt: art,
					nurMonat: daten.get('nur_monat') === '1'
				})
			);
		}
		vorrat_geaendert();
		return { erfolg: true };
	},

	/** Eine Packung löschen (styr-intern #84): eine Entnahme genau dieser Charge, mit Rückgängig über das Journal. */
	charge_loeschen: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		const vorratId = String(daten.get('vorrat') ?? '');
		if (!ist_uuid(id) || !ist_uuid(vorratId)) return fail(400);
		const [c] = await db
			.select({ menge: vorratCharge.menge })
			.from(vorratCharge)
			.where(and(eq(vorratCharge.id, id), eq(vorratCharge.vorratId, vorratId)));
		if (!c) return fail(404, { fehler: 'Diese Packung gibt es nicht mehr.' });
		const r = await buchen({ vorratId, chargeId: id, menge: -c.menge, quelle: 'hand', benutzerId: locals.benutzer?.id });
		vorrat_geaendert();
		return { erfolg: true, buchung: r.art === 'gebucht' ? r.buchung.id : null };
	},

	/* --- Küchenwaage (2026-12-18, lib/server/waage.ts) --------------- */

	/** „Mit der Waage wiegen“: Die Waage zeigt die Zeile und schickt ihr Gewicht. */
	waage_auftrag: async ({ request, locals }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const id = String((await request.formData()).get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			return { auftrag: await auftrag_anlegen(id, locals.benutzer?.id ?? null) };
		} catch (f) {
			if (f instanceof WaagenFehler) return fail(400, { fehler: f.message });
			throw f;
		}
	},

	waage_leergewicht: async ({ request }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const d = await request.formData();
		const g = menge_lesen(String(d.get('g') ?? '').trim() || '0');
		if (g === null || !leergewicht_setzen(String(d.get('auftrag') ?? ''), g)) return fail(400);
		return { erfolg: true };
	},

	waage_abbrechen: async ({ request }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const auftrag = String((await request.formData()).get('auftrag') ?? '');
		if (!auftrag) return fail(400);
		auftrag_beenden(auftrag);
		return { erfolg: true };
	},

	/**
	 * „Übernehmen“: Das gewogene Gewicht ohne Leergewicht wird der neue
	 * Bestand; gebucht wird der Unterschied. Mit Auftrag bucht derselbe
	 * Auftrag nur einmal, auch wenn der Knopf an der Waage schneller war.
	 */
	waage_uebernehmen: async ({ request, locals }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		const d = await request.formData();
		const vorratId = String(d.get('id') ?? '');
		const g = Number(d.get('g'));
		const leer = menge_lesen(String(d.get('leer') ?? '').trim() || '0');
		const auftrag = String(d.get('auftrag') ?? '');
		const angebot = String(d.get('angebot') ?? '');
		if (!ist_uuid(vorratId) || !Number.isFinite(g) || leer === null) return fail(400);
		try {
			const r = await gewicht_uebernehmen({
				vorratId,
				brutto_g: g,
				leergewicht_g: leer,
				benutzerId: locals.benutzer?.id ?? null,
				schluessel: auftrag ? `waage:${auftrag}` : angebot ? `waage:${angebot}` : undefined
			});
			const buchung = r.art === 'gebucht' && !r.doppelt ? r.buchung.id : null;
			if (auftrag) auftrag_beenden(auftrag, 'uebernommen', buchung);
			if (angebot) angebot_verwerfen(angebot);
			return {
				erfolg: true,
				buchung,
				nachher: r.art === 'gebucht' ? r.nachher : r.vorher
			};
		} catch (f) {
			if (f instanceof WaagenFehler) return fail(400, { fehler: f.message });
			throw f;
		}
	},

	waage_angebot_verwerfen: async ({ request }) => {
		if (!waagen_an()) return fail(404, WAAGEN_AUS);
		angebot_verwerfen(String((await request.formData()).get('angebot') ?? ''));
		return { erfolg: true };
	},

	/** „Rückgängig“ nach `charge_loeschen`: legt die Charge mit ihrer Id wieder an. */
	charge_zurueck: async ({ request }) => {
		const daten = await request.formData();
		const buchung = String(daten.get('buchung') ?? '');
		if (!ist_uuid(buchung)) return fail(400);
		const r = await zuruecknehmen(buchung);
		if (r.art === 'fehlt') return fail(404);
		vorrat_geaendert();
		return { erfolg: true };
	},

	entfernen: async ({ request }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		// Die Chargen gehen mit der Zeile (cascade) und kommen mit Rückgängig wieder.
		const geloescht = await db.transaction(async (tx) => {
			const chargen = await tx.select().from(vorratCharge).where(eq(vorratCharge.vorratId, id));
			const zeilen = await tx.delete(vorrat).where(eq(vorrat.id, id)).returning();
			return zeilen.map((z) => ({ ...z, chargen }));
		});
		vorrat_geaendert();
		return { erfolg: true, geloescht };
	},

	/** "Rückgängig" nach dem Entfernen (lib/server/rueckgaengig.ts). */
	wiederherstellen: async ({ request }) => {
		const daten = await request.formData();
		const n = await zeilen_zuruecklegen(vorrat, daten);
		// Die Chargen stecken in jeder Zeile (`entfernen`). Fehlen sie, legt
		// die nächste Buchung eine Charge mit dem Datum der Zeile an.
		let chargen: unknown[] = [];
		try {
			const roh = JSON.parse(String(daten.get('zeilen') ?? '[]'));
			if (Array.isArray(roh)) chargen = roh.flatMap((z) => (Array.isArray(z?.chargen) ? z.chargen : []));
		} catch {
			chargen = [];
		}
		if (n > 0 && chargen.length > 0) {
			const f = new FormData();
			f.set('zeilen', JSON.stringify(chargen));
			await zeilen_zuruecklegen(vorratCharge, f);
		}
		if (n > 0) vorrat_geaendert();
		return n === 0 ? fail(400) : { erfolg: true };
	},

	/**
	 * Der eigentliche Gewinn der gemeinsamen Tabelle `lebensmittel`:
	 * Was zur Neige geht, wandert mit einem Griff auf die Einkaufsliste.
	 */
	auf_die_liste: async ({ request, locals }) => {
		const daten = await request.formData();
		const id = String(daten.get('id') ?? '');
		if (!ist_uuid(id)) return fail(400);
		// Die Regel steht seit 2026-12-06 in lib/server/vorrat.ts – die
		// Station nutzt sie beim Unterschreiten der Mindestmenge ebenso.
		const r = await nachkaufen(id, locals.benutzer?.id);
		if (!r) return fail(404);
		if (r.postenId) liste_geaendert();
		return { erfolg: true };
	},

	/**
	 * Alle aus „Braucht Nachschub“ auf einmal (2026-12-13). Die Seite
	 * schickt, was sie zeigt, damit der Knopf hält, was er verspricht.
	 * Was inzwischen gelöscht ist oder auf der Liste steht, überspringt
	 * `nachkaufen()`.
	 */
	alle_auf_die_liste: async ({ request, locals }) => {
		const ids = (await request.formData()).getAll('id').map(String).filter(ist_uuid);
		if (ids.length === 0) return fail(400);
		const eingetragen = await db.transaction(async (q) => {
			let n = 0;
			for (const id of new Set(ids)) if ((await nachkaufen(id, locals.benutzer?.id, q))?.postenId) n++;
			return n;
		});
		if (eingetragen > 0) liste_geaendert();
		return { erfolg: true, eingetragen };
	},

	/* --- Eingang der Scanstation (styr-intern #71) --------------------------- */

	/** Die Angaben zum Zuordnen eines Codes aus dem Eingang (Blatt). */
	eingang_oeffnen: async ({ request }) => {
		const id = String((await request.formData()).get('produkt') ?? '');
		if (!ist_uuid(id)) return fail(400);
		const [p] = await db.select().from(produkt).where(eq(produkt.id, id));
		if (!p) return fail(404);
		// Was an der Station ohne Netz oder über der Drossel nicht gefragt wurde, jetzt.
		return { produkt: await produkt_anzeigen(await produkt_nachschlagen(p)) };
	},

	/** Zuordnen und nachbuchen, was beim Einräumen gescannt wurde. */
	eingang_zuordnen: async ({ request, locals }) => {
		const d = await request.formData();
		const produktId = String(d.get('produkt') ?? '');
		const lebensmittelId = String(d.get('lebensmittel') ?? '');
		if (!ist_uuid(produktId) || (lebensmittelId && !ist_uuid(lebensmittelId))) return fail(400);
		try {
			const gebucht = await eingang_zuordnen(
				{
					produktId,
					lebensmittelId: lebensmittelId || null,
					neuerName: String(d.get('name') ?? ''),
					...je_scan_lesen(d.get('je_scan')),
					ort: String(d.get('ort') ?? '') || null
				},
				locals.benutzer?.id ?? null
			);
			return { erfolg: true, gebucht };
		} catch (f) {
			if (f instanceof ZuordnungsFehler) return fail(400, { fehler: f.message });
			throw f;
		}
	},

	/** „Verwerfen“: Die Scans dieses Codes gehen weg, mit Rückgängig. */
	eingang_verwerfen: async ({ request }) => {
		const id = String((await request.formData()).get('produkt') ?? '');
		if (!ist_uuid(id)) return fail(400);
		const geloescht = await db.delete(scanEingang).where(eq(scanEingang.produktId, id)).returning();
		vorrat_geaendert();
		return { erfolg: true, geloescht };
	},

	eingang_wiederherstellen: async ({ request }) => {
		const n = await zeilen_zuruecklegen(scanEingang, await request.formData());
		if (n > 0) vorrat_geaendert();
		return n === 0 ? fail(400) : { erfolg: true };
	},

	/* --- Lebensmittel umbenennen und zusammenführen (2026-12-06) ------ */

	/** Neuer Name, überall. Gibt es ihn schon, kommt `gibt_es` zurück und die Seite fragt nach. */
	umbenennen: async ({ request }) => {
		const d = await request.formData();
		const id = String(d.get('lebensmittel') ?? '');
		if (!ist_uuid(id)) return fail(400);
		try {
			return { ergebnis: await lebensmittel_umbenennen(id, String(d.get('name') ?? '')) };
		} catch (f) {
			if (f instanceof UmbenennFehler) return fail(400, { fehler: f.message });
			throw f;
		}
	},

	/** Nach der Rückfrage: alles von `quelle` an `ziel`, `quelle` geht weg. */
	zusammenfuehren: async ({ request, locals }) => {
		const d = await request.formData();
		const quelle = String(d.get('quelle') ?? '');
		const ziel = String(d.get('ziel') ?? '');
		if (!ist_uuid(quelle) || !ist_uuid(ziel)) return fail(400);
		try {
			return { ergebnis: await lebensmittel_zusammenfuehren(quelle, ziel, locals.benutzer?.id ?? null) };
		} catch (f) {
			if (f instanceof UmbenennFehler) return fail(400, { fehler: f.message });
			throw f;
		}
	},

	/* --- Codes eines Lebensmittels (styr-intern #68) ------------------------- */

	/** Menge je Scan, Einheit, Ort oder Lebensmittel eines Codes ändern. Alte Buchungen bleiben. */
	...code_aktionen
};
