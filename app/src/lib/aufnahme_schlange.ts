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
 */
import type { Handlung } from './aufnahme';
import type { Ablage, Foto, Scheitern } from './rezept_editor.svelte';
import type { Aufnahmeantwort } from './server/aufnahme_weg';

export type Wartend = {
	id: string;
	/** Zeitpunkt nach der Uhr dieses Geräts. */
	wann: number;
	/** Rückgängig nennt die Handlung, die es meint. Ein Foto heißt wie seine Handlung. */
	handlung: Handlung | { art: 'zurueck'; ziel: string };
	/** Schon einmal losgeschickt: Vielleicht kam es an, nur die Antwort nicht. */
	versucht?: boolean;
};
/** Eine Bearbeitung aus Handlungen, wie sie im Gerät liegt. */
export type Handlungen = { handlungen: readonly Wartend[] };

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

export const ZU_SPAET = 'Die Aufnahme war schon zu Ende. Was danach noch kam, liegt unter Fassungen, wenn es das Rezept gibt.';

export class Schlange {
	#wartet: readonly Wartend[];
	#fotos: Map<string, Foto>;
	/** Fotos, die noch verkleinert werden. */
	#liest = new Map<string, Promise<unknown>>();
	/** Die wievielte Änderung das ist, und welche im Gerät liegt. */
	#aenderung = 0;
	#abgelegt = 0;
	#ablegen: Promise<unknown> = Promise.resolve();
	/** false: Das Gerät nimmt nichts an. Was wartet, hängt an der offenen Seite. */
	ablage_geht = true;

	#wege: Aufnahmewege;
	#ablage: Ablage<Handlungen>;
	#sagen: (text: string) => void;
	#angekommen: (a: Aufnahmeantwort, w: Wartend) => void;
	#geaendert: () => void;
	#beendet: () => void;
	#zu = false;

	constructor(o: {
		wege: Aufnahmewege;
		ablage: Ablage<Handlungen>;
		sagen: (text: string) => void;
		angekommen: (a: Aufnahmeantwort, w: Wartend) => void;
		geaendert?: () => void;
		/** Diese Person hat sich auf diesem Gerät abgemeldet. */
		beendet?: () => void;
		gemerkt?: { stand: Handlungen; fotos: ReadonlyMap<string, Foto> };
	}) {
		this.#wege = o.wege;
		this.#ablage = o.ablage;
		this.#sagen = o.sagen;
		this.#angekommen = o.angekommen;
		this.#geaendert = o.geaendert ?? (() => {});
		this.#beendet = o.beendet ?? (() => {});
		this.#wartet = o.gemerkt?.stand.handlungen ?? [];
		this.#fotos = new Map(o.gemerkt?.fotos);
	}

	get wartet() {
		return this.#wartet;
	}
	/** Reiht etwas ein. Ein Foto hat seinen Platz sofort, auch wenn es noch nicht so weit ist. Wirft, wenn es sich nicht lesen lässt. */
	async dazu(w: Wartend, foto?: Promise<Foto>) {
		if (foto) this.#liest.set(w.id, foto);
		this.#setzen([...this.#wartet, w]);
		if (!foto) return;
		try {
			const f = await foto;
			// Inzwischen zurückgenommen.
			if (!this.#liest.has(w.id)) return;
			this.#fotos.set(w.id, f);
			this.#aenderung++;
		} catch (f) {
			this.weg(w);
			throw f;
		} finally {
			this.#liest.delete(w.id);
			void this.merken();
		}
	}
	weg(...ws: Wartend[]) {
		for (const { id } of ws) {
			this.#fotos.delete(id);
			this.#liest.delete(id);
		}
		this.#setzen(this.#wartet.filter((w) => !ws.includes(w)));
	}
	#setzen(wartet: readonly Wartend[]) {
		if (this.#zu) return;
		this.#wartet = wartet;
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
		const nr = this.#aenderung;
		const { handlungen } = this.#abzulegen;
		this.#urteil(await this.#ablage.schreiben(handlungen.length > 0 ? { handlungen } : null, new Map(this.#fotos)), nr);
	}
	/** Ein Foto liegt erst da, wenn auch seine Bytes da sind. */
	get #abzulegen(): Handlungen {
		return { handlungen: this.#wartet.filter((w) => !this.#liest.has(w.id)) };
	}
	#urteil(e: Awaited<ReturnType<Ablage['schreiben']>>, nr: number) {
		if (e === 'abgemeldet') {
			this.#zu = true;
			this.#wartet = [];
			this.#fotos.clear();
			this.#liest.clear();
			this.#geaendert();
			return this.#beendet();
		}
		if (e === 'da') this.#abgelegt = nr;
		if (this.ablage_geht === (e === 'da')) return;
		this.ablage_geht = e === 'da';
		this.#geaendert();
	}

	/** Hat sich diese Person hier abgemeldet? Die Ablage sagt es bei jedem Schreiben, auch wenn es nichts zu schreiben gibt. */
	async nachsehen() {
		if (this.#zu) return;
		const nr = this.#aenderung;
		this.#urteil(await this.#ablage.schreiben(this.#abzulegen, new Map(this.#fotos)), nr);
		if (!this.#zu && this.#wartet.length === 0) await this.#ablage.schreiben(null, new Map());
	}

	/** Schickt, was wartet. null: Es ist alles oben. */
	async schicken(): Promise<Scheitern | null> {
		while (this.#wartet.length > 0) {
			// Erst im Gerät, dann unterwegs: Geht die Seite dazwischen zu, holt es der nächste Besuch nach.
			await this.merken();
			const w = this.#wartet[0];
			if (!w) break;
			const foto = this.#liest.get(w.id);
			if (foto) {
				await foto.catch(() => {});
				// Dann liegt es auch im Gerät, oder es ist wieder weg.
				await Promise.resolve();
				continue;
			}
			w.versucht = true;
			const e = await this.#wege.senden(w, this.#fotos.get(w.id));
			if (e.art === 'da') {
				this.weg(w);
				this.#angekommen(e.antwort, w);
			} else if (e.art === 'abgelehnt') {
				// Dann hat auch das Zurücknehmen danach nichts zu tun.
				const danach = this.#wartet[1];
				this.weg(w, ...(danach?.handlung.art === 'zurueck' && danach.handlung.ziel === w.id ? [danach] : []));
				this.#sagen(e.fehler);
			} else return e;
		}
		await this.merken();
		return null;
	}
}
