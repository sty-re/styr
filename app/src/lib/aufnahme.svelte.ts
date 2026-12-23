/**
 * Eine Aufnahme am Telefon (docs/aufnehmen.md). Jede Handlung gilt sofort
 * hier und geht dann der Reihe nach zum Server. Gezeigt wird immer der
 * letzte Stand vom Server und darauf, was noch wartet: Ohne Netz läuft es
 * weiter, und mit Netz springt nichts.
 *
 * Eine offene Seite ist eine **Bearbeitung** wie im Rezepteditor, mit einer
 * eigenen Schlange im Gerät (lib/aufnahme_schlange.ts). Sie schickt nur, was
 * auf ihr geschah. Was sie zurücklässt, holt `nachholen()` nach.
 *
 * Alle Anfragen gehen durch eine Kette. So kann eine Antwort nie einen
 * älteren Stand bringen als die davor. Leitung und Schlange kommen hinein,
 * damit sich alles ohne Browser prüfen lässt.
 */
import { anwenden, AufnahmeFehler, type Aufnahme, type Handlung } from './aufnahme';
import { ZU_SPAET, type Aufnahmeleitung_, type Ergebnis, type Schlange, type Wartend } from './aufnahme_schlange';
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

export type Verbindung = 'da' | 'ohne_netz' | 'abgemeldet';

export class Aufnahmeleitung {
	readonly rezeptId: string;
	#sicht = $state.raw<Aufnahmesicht>()!;
	#stand = $state.raw<Aufnahme>()!;
	#wartet = $state.raw<Wartend[]>([]);
	/** Fotos, die noch unterwegs sind oder gerade von hier kamen. */
	#bilder = $state.raw<Record<string, string>>({});
	verbindung = $state<Verbindung>('da');
	/** false: Was wartet, passt nicht ins Gerät und hängt an der offenen Seite. */
	gemerkt = $state(true);

	#leitung: Aufnahmeleitung_;
	#schlange: Schlange;
	#sagen: (text: string) => void;
	/** Die Aufnahme ist zu Ende. Weiter geht es beim Rezept mit dieser Id, oder bei allen. */
	#weiter: (rezept: string | null) => void;

	#kette: Promise<unknown> = Promise.resolve();
	/** Schreibt ins Gerät, der Reihe nach. */
	#ablegen: Promise<unknown> = Promise.resolve();
	#holen_wartet = false;
	#nochmal: ReturnType<typeof setTimeout> | null = null;
	#zu = false;
	#ende: { ziel: string | null } | null = null;
	/** Etwas kam erst nach dem Ende an. */
	#spaet = false;
	#gesagt = false;

	constructor(sicht: Aufnahmesicht, o: { leitung: Aufnahmeleitung_; schlange: Schlange; sagen: (text: string) => void; weiter: (rezept: string | null) => void }) {
		this.rezeptId = sicht.rezeptId;
		this.#leitung = o.leitung;
		this.#schlange = o.schlange;
		this.#sagen = o.sagen;
		this.#weiter = o.weiter;
		this.#uebernehmen(sicht);
	}

	/** Was noch wartet und niemand wieder zurückgenommen hat. */
	readonly #noch = $derived.by(() => {
		const noch: Wartend[] = [];
		for (const w of this.#wartet)
			if (w.handlung.art !== 'zurueck') noch.push(w);
			else if (noch.at(-1)?.id === w.handlung.ziel) noch.pop();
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
	/** Das Foto, solange es nur hier ist. */
	bild(id: string): string | null {
		return this.#bilder[id] ?? null;
	}

	#uebernehmen(s: Aufnahmesicht) {
		this.#sicht = s;
		this.#stand = als_aufnahme(s, Date.now());
	}

	/* --- Handeln ------------------------------------------------------- */

	/** Eine Handlung: gilt sofort. Gibt false zurück, wenn sie gerade nicht geht. */
	tun(h: Handlung): boolean {
		const [id, wann] = [crypto.randomUUID(), Date.now()];
		try {
			anwenden(this.gezeigt, h, id, wann);
		} catch (f) {
			if (!(f instanceof AufnahmeFehler)) throw f;
			this.#sagen(f.message);
			return false;
		}
		this.#anhaengen({ id, wann, handlung: h });
		return true;
	}

	async foto(bild: Blob, schritt?: string) {
		const [id, wann] = [crypto.randomUUID(), Date.now()];
		const daten = await bild.arrayBuffer();
		this.#bilder = { ...this.#bilder, [id]: URL.createObjectURL(bild) };
		this.#anhaengen({ id, wann, handlung: { art: 'foto', bild: id, schritt }, foto: { daten, typ: bild.type || 'image/jpeg' } });
	}

	nimm_zurueck() {
		// Was noch nie unterwegs war, war nie da.
		const letzte = this.#wartet.at(-1);
		if (letzte && !letzte.versucht && letzte.handlung.art !== 'zurueck') {
			this.#wartet = this.#wartet.slice(0, -1);
			this.#ablegen = this.#ablegen.then(() => this.#schlange.vergessen(letzte));
			return;
		}
		const ziel = this.#noch.at(-1)?.id ?? this.#sicht.zurueck?.id;
		if (!ziel) return;
		if (this.verbindung !== 'da' && this.#noch.length === 0) return this.#sagen('Keine Verbindung. Zurücknehmen geht danach wieder.');
		this.#anhaengen({ id: crypto.randomUUID(), wann: Date.now(), handlung: { art: 'zurueck', ziel } });
	}

	/** Fertig, übernehmen oder verwerfen. Erst geht, was noch wartet. Gibt false zurück, wenn es nicht ging. */
	async abschliessen(was: Record<string, unknown>): Promise<boolean> {
		void this.schicken();
		let gut = false;
		await this.#einreihen(async () => {
			if (this.#ende) return;
			const alles_oben = this.#wartet.length === 0 || (was.art === 'verwerfen' && !was.nur_leer);
			const e: Ergebnis = alles_oben ? await this.#leitung.abschliessen(was) : { art: this.verbindung === 'abgemeldet' ? 'abgemeldet' : 'netz' };
			if (e.art === 'abgelehnt') return this.#sagen(e.fehler);
			if (e.art === 'netz' || e.art === 'abgemeldet') {
				this.#gescheitert(e.art);
				if (e.art === 'netz') this.#sagen('Keine Verbindung. Die Aufnahme ist unverändert.');
				return;
			}
			gut = e.art === 'fehlt' || 'ende' in e.antwort;
			if (gut) await this.#leeren();
			if (e.art === 'fehlt') this.#ende = { ziel: null };
			else this.#antwort(e.antwort);
			this.#weggehen();
		});
		return gut;
	}

	/** Schickt, was noch wartet, bevor es woanders weitergeht. false: Es ging nicht alles hinauf. */
	async alles_oben(): Promise<boolean> {
		await this.schicken();
		return this.#wartet.length === 0;
	}

	/* --- Server -------------------------------------------------------- */

	/** Holt den Stand. Viele Signale kurz nacheinander sind eine Anfrage. */
	holen() {
		if (this.#holen_wartet || this.#zu) return;
		this.#holen_wartet = true;
		void this.#einreihen(async () => {
			this.#holen_wartet = false;
			if (this.#ende) return;
			const e = await this.#leitung.lesen();
			if (e.art === 'gut') {
				this.#antwort(e.antwort);
				this.#verbunden();
				// Zu Ende, und hier wartet noch etwas: Das geht erst noch hinaus.
				if (this.#ende && this.#wartet.length > 0) void this.schicken();
				else this.#weggehen();
			} else if (e.art === 'fehlt') await this.#geloescht();
			else if (e.art !== 'abgelehnt') this.#gescheitert(e.art);
		});
	}

	#anhaengen(w: Wartend) {
		this.#wartet = [...this.#wartet, w];
		this.#ablegen = this.#ablegen.then(async () => {
			this.gemerkt = await this.#schlange.merken(w);
		});
		void this.schicken();
	}

	#einreihen(tun: () => Promise<unknown>): Promise<unknown> {
		this.#kette = this.#kette.then(tun).catch((f) => console.error('Styr: Aufnahme.', f));
		return this.#kette;
	}

	/** Schickt, was wartet. */
	schicken(): Promise<unknown> {
		return this.#einreihen(async () => {
			while (this.#wartet.length > 0) {
				// Erst im Gerät, dann unterwegs: Geht die Seite dazwischen zu, holt es der nächste Besuch nach.
				await this.#ablegen;
				const w = this.#wartet[0];
				if (!w) break;
				w.versucht = true;
				const e = await this.#leitung.senden(w);
				if (e.art === 'netz' || e.art === 'abgemeldet') return this.#gescheitert(e.art);
				if (e.art === 'fehlt') return this.#geloescht();
				await this.#schlange.vergessen(w);
				// Hat der Server es abgelehnt, hat auch das Zurücknehmen danach nichts zu tun.
				const danach = this.#wartet[1];
				const mit = e.art === 'abgelehnt' && danach?.handlung.art === 'zurueck' && danach.handlung.ziel === w.id ? danach : null;
				if (mit) await this.#ablegen.then(() => this.#schlange.vergessen(mit));
				this.#wartet = this.#wartet.filter((x) => x !== w && x !== mit);
				if (e.art === 'abgelehnt') this.#sagen(e.fehler);
				else {
					if (w.handlung.art === 'zurueck' && 'sicht' in e.antwort)
						this.#sagen(e.antwort.was ? `Zurückgenommen: ${e.antwort.was}` : 'Inzwischen hat sich etwas geändert. Nichts zurückgenommen.');
					this.#antwort(e.antwort);
				}
				this.#verbunden();
			}
			this.#weggehen();
		});
	}

	#antwort(a: Aufnahmeantwort) {
		if ('ende' in a) {
			this.#ende = { ziel: a.ende };
			if (a.spaet) this.#spaet = true;
		} else this.#uebernehmen(a.sicht);
	}

	#gescheitert(art: 'netz' | 'abgemeldet') {
		this.verbindung = art === 'netz' ? 'ohne_netz' : 'abgemeldet';
		if (this.#nochmal) clearTimeout(this.#nochmal);
		// Wer abgemeldet ist, bleibt es, bis jemand etwas tut.
		this.#nochmal = art === 'netz' && !this.#zu ? setTimeout(() => this.wieder_da(), NOCHMAL_MS) : null;
	}
	#verbunden() {
		this.verbindung = 'da';
		if (this.#nochmal) clearTimeout(this.#nochmal);
		this.#nochmal = null;
	}
	/** Das Netz ist zurück, oder die Seite ist wieder zu sehen. */
	wieder_da() {
		if (this.#wartet.length > 0) void this.schicken();
		else this.holen();
	}

	async #leeren() {
		await this.#ablegen;
		for (const w of this.#wartet) await this.#schlange.vergessen(w);
		this.#wartet = [];
	}
	async #geloescht() {
		if (this.#wartet.length > 0) this.#sagen('Diese Aufnahme wurde inzwischen gelöscht.');
		await this.#leeren();
		this.#ende = { ziel: null };
		this.#weggehen();
	}
	/** Die Aufnahme ist zu Ende, vielleicht von jemand anderem. */
	#weggehen() {
		if (!this.#ende || this.#zu) return;
		this.#zu = true;
		this.#gesagt = true;
		if (this.#spaet) this.#sagen(ZU_SPAET);
		this.#weiter(this.#ende.ziel);
	}

	/** Die Seite geht. Was noch wartet, geht hinaus, solange das geht. true: Etwas liegt noch im Gerät. */
	async schliessen(): Promise<boolean> {
		this.#zu = true;
		if (this.#nochmal) clearTimeout(this.#nochmal);
		if (this.#wartet.length > 0) await this.schicken();
		if (this.#spaet && !this.#gesagt) this.#sagen(ZU_SPAET);
		for (const b of Object.values(this.#bilder)) URL.revokeObjectURL(b);
		return this.#wartet.length > 0;
	}
}
