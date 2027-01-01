import { eq } from 'drizzle-orm';
import { stand, type Freigaben } from '#lib/ha_freigaben';
import { ist_uuid } from '#lib/uuid';
import { db } from './db';
import { apiSchluessel } from './db/schema';
import { Fachfehler } from './fehler';
import { schluessel_stroeme_schliessen, type Ereignis } from './live';
import type { tagesueberblick } from './tagesueberblick';

/** Nur die Wege der Integration. Neu hinzukommende Befehle bleiben gesperrt. */
export function erlaubt(f: Freigaben, methode: string, pfad: string) {
	if (!pfad.startsWith('/api/v1/')) return false;
	const weg = pfad.slice('/api/v1/'.length);
	if (methode === 'GET') {
		if (['info', 'heute', 'ereignisse'].includes(weg)) return true;
		if (weg === 'liste') return f.liste;
		if (weg === 'vorrat') return f.vorrat;
		return f.essen && (weg === 'essensplan' || /^rezepte(\/[\da-f-]+(\/bild)?)?$/i.test(weg));
	}
	if (methode === 'POST') {
		if (/^liste(\/aufraeumen|\/[\da-f-]+\/umschalten)?$/i.test(weg)) return f.liste && f.liste_aendern;
		if (weg === 'vorrat/buchen' || weg === 'vorrat/rueckgaengig') return f.vorrat && f.vorrat_aendern;
		if (weg === 'essensplan') return f.essen && f.essen_aendern;
		if (weg === 'essensplan/auf-die-liste') return f.essen && f.liste && f.liste_aendern;
	}
	if (methode !== 'PATCH' && methode !== 'DELETE') return false;
	if (/^liste\/[\da-f-]+$/i.test(weg)) return f.liste && f.liste_aendern;
	return f.essen && f.essen_aendern && /^essensplan\/[\da-f-]+$/i.test(weg);
}

export async function sichern(id: string, benutzerId: string, vorher: string, freigaben: Freigaben) {
	if (!ist_uuid(id)) throw new Fachfehler('Ungültiger Schlüssel.');
	await db.transaction(async (tx) => {
		const [s] = await tx.select().from(apiSchluessel).where(eq(apiSchluessel.id, id)).for('update');
		if (!s || s.bereich !== 'haushalt' || s.fuer || (!s.system && s.benutzerId !== benutzerId)) {
			throw new Fachfehler('Für diesen Schlüssel kannst du keine Freigaben ändern.', 403);
		}
		if (stand(s.freigaben) !== vorher) throw new Fachfehler('Die Freigaben haben sich geändert. Öffne sie erneut.', 409);
		await tx.update(apiSchluessel).set({ freigaben }).where(eq(apiSchluessel.id, id));
	});
	schluessel_stroeme_schliessen(id);
}

/** Zwischen Einlass und Registrierung kann sich der Zugang geändert haben. */
export async function strom_erlaubt(id: string, erwartet: Freigaben | null) {
	const [s] = await db.select({ f: apiSchluessel.freigaben }).from(apiSchluessel).where(eq(apiSchluessel.id, id));
	return !!s && stand(s.f) === stand(erwartet);
}

export function ereignisdaten(e: Ereignis, f: Freigaben) {
	if (e.art === 'station_scan' && !f.vorrat) return { aktion: e.daten.aktion };
	if (e.art === 'bestand_unter_minimum' && !f.vorrat) return {};
	if (e.art === 'kochtimer_abgelaufen' && !f.kochen) return {};
	return e.daten;
}

export function ueberblick(t: Awaited<ReturnType<typeof tagesueberblick>>, f: Freigaben) {
	return {
		heute: t.heute,
		liste_offen_anzahl: t.liste_offen_anzahl,
		vorrat_nachschub_anzahl: t.vorrat_nachschub_anzahl,
		vorrat_eingang_anzahl: t.vorrat_eingang_anzahl,
		ablaufend_anzahl: t.ablaufend_anzahl,
		zahlen: {
			abgelaufen: t.ablaufend.filter((a) => a.tage_bis < 0).length,
			ablauf_heute: t.ablaufend.filter((a) => a.tage_bis === 0).length,
			essen_heute: t.essen_heute.length,
			fehlt_heute: t.fehlt_fuer_heute.length,
			bald_dran: t.bald_dran.length,
			kochen: t.kochen.length,
			timer: t.kochen.reduce((n, k) => n + k.timer.length, 0)
		},
		...(f.liste ? { liste_offen: t.liste_offen, bald_dran: t.bald_dran } : {}),
		...(f.vorrat ? { ablaufend: t.ablaufend, vorrat_nachschub: t.vorrat_nachschub } : {}),
		...(f.essen ? {
			essen_heute: t.essen_heute, woche: t.woche,
			fehlt_fuer_heute: t.fehlt_fuer_heute.map((a) => ({
				...a, vorhanden: f.vorrat ? a.vorhanden : null, auf_der_liste: f.liste ? a.auf_der_liste : null
			}))
		} : {}),
		...(f.kochen ? { kochen: t.kochen.map(({ namen: _namen, ...k }) => k) } : {})
	};
}
