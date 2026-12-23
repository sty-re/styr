/**
 * Was am Telefon beim Aufnehmen geschah und noch nicht am Server ist. Eine
 * Bearbeitung wie im Rezepteditor, nur besteht sie aus Handlungen statt aus
 * einem Dokument: Sie liegt in derselben Ablage (lib/rezept_ablage.ts),
 * geht durch dieselbe Leitung und wird genauso nachgeholt und beim
 * Abmelden gelöscht (lib/rezept_leitung.ts).
 *
 * Geschickt wird in der Reihenfolge, in der es geschah, jede Handlung mit
 * ihrer Id und wie lange sie her ist. Angekommen ist sie erst, wenn Styr
 * den Stand der Aufnahme zurückgibt oder sagt, dass sie zu Ende ist. Kommt
 * sie zweimal an, zählt sie einmal (lib/server/aufnahme.ts).
 *
 * **Ein Foto, das der Server nicht nimmt,** bleibt hier, bis es jemand noch
 * einmal schickt oder wegnimmt.
 *
 * **Ist das Rezept gelöscht,** bleibt alles liegen. Mit dem Stand, auf dem
 * die Handlungen aufbauen, wird daraus wieder ein Rezept (`als_gemerkt()`).
 */
import { abschluss, anwenden, AufnahmeFehler, OHNE_INHALT, type Aufnahme, type Handlung } from './aufnahme';
import { alle_fotos, neuer_schritt, neues_dokument } from './rezept_dokument';
import type { Ablage, Foto, Gemerkt, Scheitern } from './rezept_editor.svelte';
import type { Aufnahmeantwort } from './server/aufnahme_weg';
import { neue_id } from './uuid';

export type Wartend = {
	id: string;
	/** Zeitpunkt nach der Uhr dieses Geräts. */
	wann: number;
	/** Rückgängig nennt die Handlung, die es meint. Ein Foto heißt wie seine Handlung. */
	handlung: Handlung | { art: 'zurueck'; ziel: string };
	/** Schon einmal losgeschickt: Vielleicht kam es an, nur die Antwort nicht. */
	versucht?: boolean;
};
/** Ein Foto, das der Server nicht nimmt, und warum. */
export type Abgelehnt = Wartend & { grund: string };
/** Eine Bearbeitung aus Handlungen, wie sie im Gerät liegt. `basis`: der letzte Stand vom Server, den sie kannte. */
export type Handlungen = { handlungen: readonly Wartend[]; abgelehnt: readonly Abgelehnt[]; basis: Aufnahme };

export type Ergebnis = { art: 'da'; antwort: Aufnahmeantwort } | Scheitern;
/** Was eine Aufnahme den Server fragt. */
export interface Aufnahmewege {
	lesen(): Promise<Ergebnis>;
	senden(w: Wartend, foto?: Foto): Promise<Ergebnis>;
	/** Etwas, das nur mit Netz geht: fertig, übernehmen, verwerfen. */
	abschliessen(was: Record<string, unknown>): Promise<Ergebnis>;
	/** Namen zu einem angefangenen Wort oder einem Gewicht. Ohne Netz keine. */
	namen(frage: Record<string, string>, signal: AbortSignal): Promise<string[]>;
}

export const ZU_SPAET = 'Die Aufnahme war schon zu Ende. Was danach noch kam, liegt unter Fassungen.';
const GELOESCHT = 'Das Rezept wurde gelöscht.';
/** So lange wartet eine Handlung höchstens darauf, dass sie im Gerät vermerkt ist. */
const VERMERK_MS = 1000;
/** Nimmt das Gerät nichts an, der nächste Versuch. */
const ABLAGE_NOCHMAL_MS = 5000;

/** Was davon noch gilt: ohne das, was gleich wieder zurückgenommen wurde. */
export function geltende(wartet: readonly Wartend[]): Wartend[] {
	const noch: Wartend[] = [];
	for (const w of wartet)
		if (w.handlung.art !== 'zurueck') noch.push(w);
		else if (noch.at(-1)?.id === w.handlung.ziel) noch.pop();
	return noch;
}

/** Die Aufnahme mit allem, was noch wartet. Was nicht mehr geht, fällt aus. */
export function mit_wartendem({ handlungen, abgelehnt, basis }: Handlungen): Aufnahme {
	let a = basis;
	for (const w of [...abgelehnt, ...geltende(handlungen)]) {
		try {
			a = anwenden(a, w.handlung as Handlung, w.id, w.wann);
		} catch (f) {
			if (!(f instanceof AufnahmeFehler)) throw f;
		}
	}
	return a;
}

/** Steht darin etwas, das jemand vermissen würde? */
export const hat_inhalt = ({ handlungen, abgelehnt }: Pick<Handlungen, 'handlungen' | 'abgelehnt'>) =>
	abgelehnt.length > 0 || geltende(handlungen).some((w) => !OHNE_INHALT.includes(w.handlung.art as Handlung['art']));

/** Dasselbe als Bearbeitung des Editors: Aus einer gelöschten Aufnahme wird so wieder ein Entwurf. Fotos, die nur der Server hatte, sind mit dem Rezept weg. */
export function als_gemerkt(h: Handlungen, fotos: ReadonlyMap<string, Foto>): Gemerkt {
	const d = abschluss(mit_wartendem(h).dokument);
	// Zwei Fotos am selben Schritt: Das neuere gilt. Ein abgelehntes soll aber niemand verlieren, der es nicht weggenommen hat.
	for (const { id } of h.abgelehnt) if (!alle_fotos(d).includes(id)) d.schritte = [...d.schritte, neuer_schritt({ bildId: id })];
	const da = (id: string | null) => (id && fotos.has(id) ? id : null);
	const dokument = alle_fotos(d).length === 0 ? d : { ...d, bildId: da(d.bildId), schritte: d.schritte.map((s) => ({ ...s, bildId: da(s.bildId) })) };
	return { version: 0, entwurf: true, dokument, basis: neues_dokument(), fassung: neue_id(), unterwegs: [] };
}

export class Schlange {
	#wartet: readonly Wartend[];
	#abgelehnt: readonly Abgelehnt[] = [];
	#fotos: Map<string, Foto>;
	/** Fotos, die noch verkleinert werden. */
	#liest = new Map<string, Promise<unknown>>();
	/** Die wievielte Änderung das ist, und welche im Gerät liegt. */
	#aenderung = 0;
	#abgelegt = 0;
	#ablegen: Promise<unknown> = Promise.resolve();
	#nochmal: ReturnType<typeof setTimeout> | undefined;
	/** false: Das Gerät nimmt nichts an. Was wartet, hängt an der offenen Seite. */
	ablage_geht = true;
	#zu = false;

	#wege: Aufnahmewege;
	#ablage: Ablage<Handlungen> & { anhalten(grund: string): Promise<void> };
	#basis: () => Aufnahme;
	#sagen: (text: string) => void;
	#angekommen: (a: Aufnahmeantwort, w: Wartend) => void;
	#geaendert: () => void;
	#beendet: () => void;

	/** Mit `gemerkt` geht es dort weiter, wo eine frühere aufgehört hat. Auch was der Server schon abgelehnt hat, versucht es noch einmal. */
	constructor(o: {
		wege: Aufnahmewege;
		ablage: Ablage<Handlungen> & { anhalten(grund: string): Promise<void> };
		basis: () => Aufnahme;
		sagen: (text: string) => void;
		angekommen: (a: Aufnahmeantwort, w: Wartend) => void;
		geaendert?: () => void;
		/** Diese Person hat sich auf diesem Gerät abgemeldet. */
		beendet?: () => void;
		gemerkt?: { stand: Handlungen; fotos: ReadonlyMap<string, Foto> };
	}) {
		this.#wege = o.wege;
		this.#ablage = o.ablage;
		this.#basis = o.basis;
		this.#sagen = o.sagen;
		this.#angekommen = o.angekommen;
		this.#geaendert = o.geaendert ?? (() => {});
		this.#beendet = o.beendet ?? (() => {});
		const g = o.gemerkt?.stand;
		this.#wartet = g ? [...g.handlungen, ...g.abgelehnt.map(({ grund: _, ...w }) => w)] : [];
		this.#fotos = new Map(o.gemerkt?.fotos);
	}

	get wartet() {
		return this.#wartet;
	}
	get abgelehnt() {
		return this.#abgelehnt;
	}
	/** Liegt alles, was nicht oben ist, jetzt im Gerät? */
	get gemerkt() {
		return this.#wartet.length + this.#abgelehnt.length === 0 || (this.#abgelegt === this.#aenderung && this.#liest.size === 0);
	}
	/** So, wie es im Gerät liegt. Ein Foto liegt erst da, wenn auch seine Bytes da sind. */
	get stand(): Handlungen {
		return { handlungen: this.#wartet.filter((w) => !this.#liest.has(w.id)), abgelehnt: this.#abgelehnt, basis: this.#basis() };
	}

	/** Reiht etwas ein. Ein Foto hat seinen Platz sofort, auch wenn es noch nicht so weit ist. Wirft, wenn es sich nicht lesen lässt. */
	async dazu(w: Wartend, foto?: Promise<Foto>) {
		if (foto) this.#liest.set(w.id, foto);
		this.#setzen([...this.#wartet, w]);
		if (!foto) return;
		try {
			const f = await foto;
			// Inzwischen zurückgenommen.
			if (this.#liest.has(w.id)) this.#fotos.set(w.id, f);
		} catch (f) {
			this.weg(w);
			throw f;
		} finally {
			this.#liest.delete(w.id);
			this.neu_ablegen();
		}
	}
	weg(...ws: Pick<Wartend, 'id'>[]) {
		const ids = new Set(ws.map((w) => w.id));
		for (const id of ids) {
			this.#fotos.delete(id);
			this.#liest.delete(id);
		}
		this.#setzen(
			this.#wartet.filter((w) => !ids.has(w.id)),
			this.#abgelehnt.filter((w) => !ids.has(w.id))
		);
	}
	/** Ein abgelehntes Foto versucht es noch einmal. */
	noch_einmal(id: string) {
		const da = this.#abgelehnt.find((w) => w.id === id);
		if (!da) return;
		const { grund: _, ...w } = da;
		this.#setzen([...this.#wartet, w], this.#abgelehnt.filter((x) => x !== da));
	}
	#setzen(wartet: readonly Wartend[], abgelehnt = this.#abgelehnt) {
		if (this.#zu) return;
		this.#wartet = wartet;
		this.#abgelehnt = abgelehnt;
		this.neu_ablegen();
	}

	/* --- Im Gerät ------------------------------------------------------ */

	/** Auch wenn sich nichts geändert hat: Vielleicht hat ein anderer Tab den Datensatz genommen. */
	neu_ablegen() {
		this.#aenderung++;
		this.#geaendert();
		void this.merken();
	}
	/** Fertig, wenn im Gerät liegt, was jetzt wartet. Immer nur eins zugleich. */
	merken(): Promise<unknown> {
		return (this.#ablegen = this.#ablegen.then(async () => {
			if (this.#aenderung !== this.#abgelegt) await this.sofort_merken();
		}));
	}
	/** Ohne auf einen laufenden Schreibvorgang zu warten: für den Moment, in dem die Seite geht. */
	async sofort_merken() {
		if (this.#zu) return;
		clearTimeout(this.#nochmal);
		const nr = this.#aenderung;
		const { stand } = this;
		const etwas = stand.handlungen.length + stand.abgelehnt.length > 0;
		const e = await this.#ablage.schreiben(etwas ? stand : null, new Map(this.#fotos));
		if (this.#zu) return;
		if (e === 'abgemeldet') {
			this.beenden();
			return this.#beendet();
		}
		if (e === 'da') this.#abgelegt = nr;
		else if (etwas) this.#nochmal = setTimeout(() => void this.merken(), ABLAGE_NOCHMAL_MS);
		this.ablage_geht = e === 'da';
		this.#geaendert();
	}
	/** Alles, was hier steht, sobald auch das letzte Foto verkleinert ist. */
	async fertig_gelesen(): Promise<{ stand: Handlungen; fotos: ReadonlyMap<string, Foto> }> {
		while (this.#liest.size > 0) await Promise.allSettled(this.#liest.values()).then(() => Promise.resolve());
		return { stand: this.stand, fotos: new Map(this.#fotos) };
	}
	/** Hier geschieht nichts mehr, und es bleibt nichts stehen. */
	beenden() {
		this.#zu = true;
		clearTimeout(this.#nochmal);
		this.#wartet = this.#abgelehnt = [];
		this.#fotos.clear();
		this.#liest.clear();
		this.#geaendert();
	}
	/**
	 * Die Seite geht. Was nicht oben ist, liegt danach im Gerät. Was der
	 * Server so nicht nimmt oder nicht mehr nehmen kann, geht von selbst
	 * nicht mehr hoch und steht zur Wahl. true: Es wartet noch etwas auf die
	 * Verbindung.
	 */
	async schliessen(geloescht = false): Promise<boolean> {
		// Ein Foto, das noch verkleinert wird, soll mit.
		await this.fertig_gelesen();
		if (geloescht && !hat_inhalt(this.stand)) this.weg(...this.#wartet);
		await this.merken();
		this.#zu = true;
		clearTimeout(this.#nochmal);
		const grund = geloescht ? GELOESCHT : this.#wartet.length === 0 ? this.#abgelehnt[0]?.grund : undefined;
		if (grund && this.#wartet.length + this.#abgelehnt.length > 0) await this.#ablage.anhalten(grund);
		return this.#wartet.length > 0 && !geloescht;
	}

	/** Wartet auf die Ablage, aber nicht lange: Ist sie blockiert, ist der Server die einzige Sicherung. */
	async #vermerkt() {
		let uhr: ReturnType<typeof setTimeout>;
		await Promise.race([this.merken(), new Promise((r) => (uhr = setTimeout(r, VERMERK_MS)))]).finally(() => clearTimeout(uhr));
	}

	/* --- Zum Server ---------------------------------------------------- */

	/** Schickt, was wartet. null: Es ist alles oben, bis auf Fotos, die der Server nicht nimmt. */
	async schicken(): Promise<Scheitern | null> {
		while (this.#wartet.length > 0) {
			const foto = this.#liest.get(this.#wartet[0].id);
			if (foto) {
				await foto.catch(() => {});
				await Promise.resolve();
				continue;
			}
			// Erst im Gerät, dann unterwegs: Geht die Seite dazwischen zu, holt es der nächste Besuch nach.
			await this.#vermerkt();
			const w = this.#wartet[0];
			if (!w || this.#liest.has(w.id)) continue;
			w.versucht = true;
			const e = await this.#wege.senden(w, this.#fotos.get(w.id));
			if (this.#zu) return null;
			if (e.art === 'da') {
				this.weg(w);
				this.#angekommen(e.antwort, w);
			} else if (e.art === 'abgelehnt') {
				const danach = this.#wartet[1];
				const zurueck = danach?.handlung.art === 'zurueck' && danach.handlung.ziel === w.id;
				// Dann hat auch das Zurücknehmen danach nichts zu tun.
				if (zurueck) this.weg(w, danach);
				else if (w.handlung.art === 'foto' && this.#fotos.has(w.id)) this.#setzen(this.#wartet.slice(1), [...this.#abgelehnt, { ...w, grund: e.fehler }]);
				else {
					this.weg(w);
					this.#sagen(e.fehler);
				}
			} else return e;
		}
		await this.#vermerkt();
		return null;
	}
}
