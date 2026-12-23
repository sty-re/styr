/**
 * Eine Aufnahme am Telefon (docs/aufnehmen.md). Jede Handlung gilt sofort
 * hier und geht dann der Reihe nach zum Server. Gezeigt wird immer der
 * letzte Stand vom Server und darauf, was noch wartet: Ohne Netz läuft es
 * weiter, und mit Netz springt nichts.
 *
 * Alle Anfragen gehen durch eine Kette. So kann eine Antwort nie einen
 * älteren Stand bringen als die davor.
 */
import { goto } from '$app/navigation';
import { anwenden, AufnahmeFehler, type Aufnahme, type Handlung } from './aufnahme';
import { anfragen, abschliessen, merken, offene_aufnahmen, senden, stand_weg, vergessen, wartende, type Wartend } from './aufnahme_schlange';
import { hinweis_zeigen } from './hinweis.svelte';
import { keine_verbindung } from './netz';
import { pfad } from './pfad';
import type { Aufnahmesicht } from './server/aufnahme';
import type { Aufnahmeantwort } from './server/aufnahme_weg';

const NOCHMAL_MS = 4000;

/** Laufzeiten werden zu Zeitpunkten nach der Uhr dieses Geräts. */
const als_aufnahme = (s: Aufnahmesicht, jetzt: number): Aufnahme => ({
	dokument: s.dokument,
	lage: {
		...s.lage,
		jetzt: s.jetzt && { schritt: s.jetzt.schritt, beginn: s.jetzt.gelaufen_ms === null ? null : jetzt - s.jetzt.gelaufen_ms },
		nebenbei: s.nebenbei.map((x) => ({ schritt: x.schritt, beginn: jetzt - x.gelaufen_ms }))
	}
});

export class Aufnahmeleitung {
	readonly rezeptId: string;
	#sicht = $state.raw<Aufnahmesicht>()!;
	#stand = $state.raw<Aufnahme>()!;
	#wartet = $state.raw<Wartend[]>([]);
	/** Fotos, die noch unterwegs sind oder gerade von hier kamen. */
	#bilder = $state.raw<Record<string, string>>({});
	verbunden = $state(true);

	#kette: Promise<unknown> = Promise.resolve();
	#holen_wartet = false;
	#nochmal: ReturnType<typeof setTimeout> | null = null;
	#zu = false;

	constructor(sicht: Aufnahmesicht) {
		this.rezeptId = sicht.rezeptId;
		this.#uebernehmen(sicht);
	}

	/** Was noch wartet und niemand wieder zurückgenommen hat. */
	readonly #noch = $derived.by(() => {
		const noch: Wartend[] = [];
		for (const w of this.#wartet)
			if (w.handlung.art === 'zurueck') noch.pop();
			else noch.push(w);
		return noch;
	});

	readonly gezeigt: Aufnahme = $derived.by(() => {
		let a = this.#stand;
		for (const w of this.#noch) {
			try {
				a = anwenden(a, w.handlung as Handlung, w.id, w.wann);
			} catch (f) {
				if (!(f instanceof AufnahmeFehler)) throw f;
			}
		}
		return a;
	});
	readonly dokument = $derived(this.gezeigt.dokument);
	readonly lage = $derived(this.gezeigt.lage);
	/** Gibt es etwas zurückzunehmen? */
	readonly zurueck = $derived(this.#noch.length > 0 || this.#sicht.zurueck !== null);
	get sicht() {
		return this.#sicht;
	}
	get wartet() {
		return this.#wartet.length;
	}

	bild(id: string): string {
		return this.#bilder[id] ?? pfad(`/rezepte/${this.rezeptId}/schrittbild/${id}`);
	}

	#uebernehmen(s: Aufnahmesicht) {
		this.#sicht = s;
		this.#stand = als_aufnahme(s, Date.now());
	}

	/** Meldet sich am Live-Kanal an und schickt, was noch im Gerät liegt. Gibt das Ende zurück, für `onMount`. */
	oeffnen(gewicht?: () => void): () => void {
		offene_aufnahmen.add(this.rezeptId);
		void wartende(this.rezeptId).then((da) => {
			const schon = new Set(this.#wartet.map((w) => w.id));
			this.#wartet = [...da.filter((w) => !schon.has(w.id)), ...this.#wartet];
			for (const w of da) if (w.foto) this.#bild_merken(w.id, new Blob([w.foto.daten], { type: w.foto.typ }));
			this.#schicken();
		});
		let quelle: EventSource | null = null;
		const kanal = () => {
			if (quelle || typeof EventSource === 'undefined') return;
			quelle = new EventSource(pfad('/live'));
			quelle.addEventListener('open', () => {
				this.holen();
				gewicht?.();
			});
			quelle.addEventListener('aufnahme', () => this.holen());
			if (gewicht) quelle.addEventListener('waage', gewicht);
		};
		// iOS kappt den Kanal im Hintergrund ohnehin, wie in lib/live.ts.
		const sichtbar = () => {
			if (document.visibilityState === 'hidden') {
				quelle?.close();
				quelle = null;
			} else kanal();
		};
		const online = () => this.#schicken();
		kanal();
		document.addEventListener('visibilitychange', sichtbar);
		window.addEventListener('online', online);
		return () => {
			this.#zu = true;
			quelle?.close();
			if (this.#nochmal) clearTimeout(this.#nochmal);
			document.removeEventListener('visibilitychange', sichtbar);
			window.removeEventListener('online', online);
			offene_aufnahmen.delete(this.rezeptId);
			for (const b of Object.values(this.#bilder)) URL.revokeObjectURL(b);
		};
	}

	/** Holt den Stand vom Server. Viele Signale kurz nacheinander sind eine Anfrage. */
	holen() {
		if (this.#holen_wartet || this.#zu) return;
		this.#holen_wartet = true;
		this.#einreihen(async () => {
			this.#holen_wartet = false;
			const e = await anfragen(stand_weg(this.rezeptId));
			if (e.art === 'gut') this.#antwort(e.antwort);
			else if (e.art === 'nein') await this.#weg(null);
			this.#verbunden(e.art !== 'netz');
		});
	}

	/** Eine Handlung: gilt sofort. Gibt false zurück, wenn sie gerade nicht geht. */
	tun(h: Handlung, id: string = crypto.randomUUID()): boolean {
		const wann = Date.now();
		try {
			anwenden(this.gezeigt, h, id, wann);
		} catch (f) {
			if (!(f instanceof AufnahmeFehler)) throw f;
			hinweis_zeigen({ text: f.message });
			return false;
		}
		this.#anhaengen({ rezeptId: this.rezeptId, id, wann, handlung: h });
		return true;
	}

	async foto(bild: Blob, schritt?: string) {
		const id = crypto.randomUUID();
		const daten = await bild.arrayBuffer();
		this.#bild_merken(id, bild);
		this.#anhaengen({ rezeptId: this.rezeptId, id, wann: Date.now(), handlung: { art: 'foto', bild: id, schritt }, foto: { daten, typ: bild.type || 'image/jpeg' } });
	}

	nimm_zurueck() {
		// Was noch nie unterwegs war, war nie da.
		const letzte = this.#wartet.at(-1);
		if (letzte && !letzte.versucht && letzte.handlung.art !== 'zurueck') {
			this.#wartet = this.#wartet.slice(0, -1);
			void this.#ablegen.then(() => vergessen(letzte));
			return;
		}
		if (!this.verbunden && this.#noch.length === 0) return keine_verbindung();
		this.#anhaengen({ rezeptId: this.rezeptId, id: crypto.randomUUID(), wann: Date.now(), handlung: { art: 'zurueck' } });
	}

	/** Fertig, übernehmen oder verwerfen. Erst geht, was noch wartet. Gibt false zurück, wenn es nicht ging. */
	async abschliessen(was: Record<string, unknown>): Promise<boolean> {
		this.#schicken();
		let gut = false;
		await this.#einreihen(async () => {
			if (this.#wartet.length > 0 && was.art !== 'verwerfen') return keine_verbindung('die Aufnahme');
			const e = await abschliessen(this.rezeptId, was);
			if (e.art === 'netz') return keine_verbindung('die Aufnahme');
			if (e.art === 'nein') return void hinweis_zeigen({ text: e.satz });
			for (const w of this.#wartet) await vergessen(w);
			this.#wartet = [];
			gut = true;
			this.#antwort(e.antwort);
		});
		return gut;
	}

	/* --- innen ---------------------------------------------------------- */

	/** Schreibt ins Gerät, der Reihe nach. */
	#ablegen: Promise<void> = Promise.resolve();

	#anhaengen(w: Wartend) {
		this.#wartet = [...this.#wartet, w];
		this.#ablegen = this.#ablegen.then(async () => {
			const { nr } = await merken(w);
			w.nr = nr;
		});
		this.#schicken();
	}

	#bild_merken(id: string, bild: Blob) {
		this.#bilder = { ...this.#bilder, [id]: URL.createObjectURL(bild) };
	}

	#einreihen(tun: () => Promise<unknown>): Promise<unknown> {
		this.#kette = this.#kette.then(() => (this.#zu ? undefined : tun())).catch(() => {});
		return this.#kette;
	}

	#schicken() {
		void this.#einreihen(async () => {
			while (this.#wartet.length > 0 && !this.#zu) {
				const w = this.#wartet[0];
				// Erst im Gerät, dann unterwegs: Geht die Seite dazwischen zu, holt es der nächste Besuch nach.
				await this.#ablegen;
				if (this.#wartet[0] !== w) continue;
				w.versucht = true;
				const e = await senden(w);
				if (e.art === 'netz') {
					this.#verbunden(false);
					return;
				}
				await vergessen(w);
				// Hat der Server es abgelehnt, hat auch das Zurücknehmen danach nichts zu tun.
				const mit = e.art === 'nein' && this.#wartet[1]?.handlung.art === 'zurueck' ? this.#wartet[1] : null;
				if (mit) await this.#ablegen.then(() => vergessen(mit));
				this.#wartet = this.#wartet.filter((x) => x !== w && x !== mit);
				if (e.art === 'nein') hinweis_zeigen({ text: e.satz });
				else {
					if (w.handlung.art === 'zurueck' && 'was' in e.antwort && e.antwort.was) hinweis_zeigen({ text: `Zurückgenommen: ${e.antwort.was}` });
					this.#antwort(e.antwort);
				}
				this.#verbunden(true);
			}
		});
	}

	#antwort(a: Aufnahmeantwort) {
		if ('ende' in a) void this.#weg(a.ende);
		else this.#uebernehmen(a.sicht);
	}

	#verbunden(ja: boolean) {
		this.verbunden = ja;
		if (this.#nochmal) clearTimeout(this.#nochmal);
		this.#nochmal = ja || this.#zu ? null : setTimeout(() => (this.#wartet.length > 0 ? this.#schicken() : this.holen()), NOCHMAL_MS);
	}

	/** Die Aufnahme ist zu Ende, vielleicht von jemand anderem. */
	async #weg(ziel: string | null) {
		if (this.#zu) return;
		this.#zu = true;
		await goto(pfad(ziel ? `/rezepte/${ziel}` : '/rezepte'), { replace: true, invalidateAll: true });
	}
}
