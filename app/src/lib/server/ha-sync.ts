/**
 * Spiegelung der Einkaufsliste nach Home Assistant – eine Einbahnstrasse.
 *
 * Styr fuehrt, `todo.einkaufsliste` liest. Was in HA von Hand
 * eingetragen wird, verschwindet beim naechsten Abgleich (gewollt,
 * siehe docs/architektur.md, Abschnitt 4).
 *
 * Der Abgleich ist ein **Vergleich des ganzen Zustands**, kein
 * Nachspielen einzelner Aenderungen: HA wird gefragt, was offen ist,
 * und dann wird entfernt und ergaenzt, bis es dem entspricht, was in
 * Styr offen ist. Das ist unempfindlich gegen verlorene Aufrufe und
 * gegen Aenderungen, die in HA vorbei an Styr passiert sind.
 *
 * Gespiegelt wird nur, was **offen** ist. Abgehakte Posten fuehrt HA
 * nicht.
 */
import { eq } from 'drizzle-orm';
import { db } from './db';
import { einkaufsposten, lebensmittel } from './db/schema';

export type HaKonfig = {
	basis: string;
	token: string;
	/** z. B. `todo.einkaufsliste` */
	liste: string;
	/** Nur fuer Tests: eigener fetch. */
	fetch?: typeof fetch;
};

export type Ergebnis = { hinzugefuegt: number; entfernt: number; unveraendert: number };

type HaEintrag = { uid: string; summary: string; status: string };

/** Was in HA auf dem Zettel steht: "2 l Milch", "Eier", "Blumen für Oma". */
export function posten_text(p: {
	menge: number | null;
	einheit: string | null;
	name: string | null;
	freitext: string | null;
}): string {
	const bezeichnung = (p.name ?? p.freitext ?? '').trim();
	if (p.menge === null || p.menge === undefined) return bezeichnung;
	const zahl = String(Math.round(p.menge * 100) / 100).replace('.', ',');
	return [zahl, p.einheit, bezeichnung].filter(Boolean).join(' ');
}

async function aufruf(k: HaKonfig, dienst: string, koerper: unknown, mit_antwort = false) {
	const f = k.fetch ?? fetch;
	const adresse = `${k.basis.replace(/\/$/, '')}/api/services/todo/${dienst}${mit_antwort ? '?return_response' : ''}`;
	const antwort = await f(adresse, {
		method: 'POST',
		headers: { Authorization: `Bearer ${k.token}`, 'Content-Type': 'application/json' },
		body: JSON.stringify(koerper),
		// Alle Abgleiche warten hintereinander: Hinge einer, stünde die Spiegelung, bis Node nach fünf Minuten aufgibt.
		signal: AbortSignal.timeout(8000)
	});
	if (!antwort.ok) {
		throw new Error(`Home Assistant ${dienst}: ${antwort.status} ${antwort.statusText}`);
	}
	return antwort.json() as Promise<any>;
}

async function offene_in_ha(k: HaKonfig): Promise<HaEintrag[]> {
	const antwort = await aufruf(
		k,
		'get_items',
		{ entity_id: k.liste, status: ['needs_action'] },
		true
	);
	return antwort?.service_response?.[k.liste]?.items ?? [];
}

export async function spiegeln(k: HaKonfig): Promise<Ergebnis> {
	// Was in Styr offen ist.
	const offen = await db
		.select({
			id: einkaufsposten.id,
			menge: einkaufsposten.menge,
			einheit: einkaufsposten.einheit,
			freitext: einkaufsposten.freitext,
			name: lebensmittel.name
		})
		.from(einkaufsposten)
		.leftJoin(lebensmittel, eq(lebensmittel.id, einkaufsposten.lebensmittelId))
		.where(eq(einkaufsposten.erledigt, false));

	const gewuenscht = offen
		.map((p) => ({ id: p.id, text: posten_text(p) }))
		.filter((p) => p.text !== '');

	const inHa = await offene_in_ha(k);

	// Zusammenfuehren nach Text. Doppelte sind erlaubt ("2x Milch" als
	// zwei Zeilen), deshalb wird abgezaehlt statt nachgeschlagen.
	const uebrig = [...gewuenscht];
	const zuEntfernen: string[] = [];
	let unveraendert = 0;
	for (const e of inHa) {
		const i = uebrig.findIndex((p) => p.text === e.summary);
		if (i >= 0) {
			uebrig.splice(i, 1);
			unveraendert++;
		} else {
			zuEntfernen.push(e.uid);
		}
	}

	if (zuEntfernen.length > 0) {
		await aufruf(k, 'remove_item', { entity_id: k.liste, item: zuEntfernen });
	}
	for (const p of uebrig) {
		await aufruf(k, 'add_item', { entity_id: k.liste, item: p.text });
	}

	// Schluessel merken, damit man in Styr sieht, was drueben ankam.
	if (gewuenscht.length > 0 || zuEntfernen.length > 0) {
		const jetzt = await offene_in_ha(k);
		const frei = [...jetzt];
		for (const p of gewuenscht) {
			const i = frei.findIndex((e) => e.summary === p.text);
			const uid = i >= 0 ? frei.splice(i, 1)[0].uid : null;
			await db.update(einkaufsposten).set({ haUid: uid }).where(eq(einkaufsposten.id, p.id));
		}
	}
	// Abgehakte tragen keinen Schluessel mehr.
	await db.update(einkaufsposten).set({ haUid: null }).where(eq(einkaufsposten.erledigt, true));

	return { hinzugefuegt: uebrig.length, entfernt: zuEntfernen.length, unveraendert };
}
