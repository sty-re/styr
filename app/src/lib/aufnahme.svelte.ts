/**
 * Eine Aufnahme am Telefon (docs/aufnehmen.md). Jede Handlung gilt sofort
 * hier und geht dann der Reihe nach zum Server. Gezeigt wird immer der
 * letzte Stand vom Server und darauf, was noch wartet: Ohne Netz läuft es
 * weiter, und mit Netz springt nichts.
 *
 * Eine offene Seite ist eine **Bearbeitung** wie im Rezepteditor. Was von
 * ihr noch nicht oben ist, steht in lib/aufnahme_schlange.ts.
 *
 * Alle Anfragen gehen durch eine Kette. So kann eine Antwort nie einen
 * älteren Stand bringen als die davor. Wege und Ablage kommen hinein, damit
 * sich alles ohne Browser prüfen lässt.
 */
import { anwenden, AufnahmeFehler, foto_schritt, type Aufnahme, type Handlung } from './aufnahme';
import { als_aufnahme, geltende, hat_inhalt, mit_wartendem, Schlange, ZU_SPAET, type Abgelehnt, type Aufnahmewege, type Ergebnis, type Handlungen, type Wartend } from './aufnahme_schlange';
import type { Ablage, Foto } from './rezept_editor.svelte';
import type { Aufnahmesicht } from './server/aufnahme';
import type { Aufnahmeantwort } from './server/aufnahme_weg';
import { neue_id } from './uuid';

const NOCHMAL_MS = 4000;

/**
 * `beendet`: Diese Person hat sich hier abgemeldet, vielleicht in einem
 * anderen Tab. `geloescht`: Das Rezept ist weg, und hier steht noch etwas,
 * das nie oben war.
 */
export type Verbindung = 'gesichert' | 'ohne_netz' | 'abgemeldet' | 'beendet' | 'geloescht';

export class Aufnahmeleitung {
	readonly rezeptId: string;
	#sicht = $state.raw<Aufnahmesicht>()!;
	#stand = $state.raw<Aufnahme>()!;
	#wartet = $state.raw<readonly Wartend[]>([]);
	#abgelehnt = $state.raw<readonly Abgelehnt[]>([]);
	/** Fotos, die noch unterwegs sind oder gerade von hier kamen. */
	#bilder = $state.raw<Record<string, string>>({});
	verbindung = $state<Verbindung>('gesichert');
	/** false: Das Gerät nimmt nichts an. Was nicht oben ist, hängt an der offenen Seite. */
	ablage_geht = $state(true);
	/** Liegt alles, was nicht oben ist, jetzt im Gerät? */
	gemerkt = $state(true);

	#wege: Aufnahmewege;
	#schlange: Schlange;
	#sagen: (text: string) => void;
	/** Die Aufnahme ist zu Ende. Weiter geht es beim Rezept mit dieser Id, oder bei allen. */
	#weiter: (rezept: string | null) => void;

	#kette: Promise<unknown> = Promise.resolve();
	#holen_wartet = false;
	#nochmal: ReturnType<typeof setTimeout> | null = null;
	#zu = false;
	#ende: { ziel: string | null } | null = null;
	/** Etwas kam erst nach dem Ende an. */
	#spaet = false;
	#gesagt = false;

	constructor(sicht: Aufnahmesicht, o: { wege: Aufnahmewege; ablage: Ablage<Handlungen> & { anhalten(grund: string): Promise<void> }; sagen: (text: string) => void; weiter: (rezept: string | null) => void }) {
		this.rezeptId = sicht.rezeptId;
		this.#wege = o.wege;
		this.#schlange = new Schlange({
			...o,
			basis: () => this.#stand,
			angekommen: (a, w) => this.#angekommen(a, w),
			beendet: () => this.beenden(),
			geaendert: () => {
				this.#wartet = this.#schlange.wartet;
				this.#abgelehnt = this.#schlange.abgelehnt;
				this.ablage_geht = this.#schlange.ablage_geht;
				this.gemerkt = this.#schlange.gemerkt;
			}
		});
		this.#sagen = o.sagen;
		this.#weiter = o.weiter;
		this.#uebernehmen(sicht);
	}

	/** Was noch wartet und niemand wieder zurückgenommen hat. */
	readonly #noch = $derived(geltende(this.#wartet));
	readonly gezeigt: Aufnahme = $derived(mit_wartendem({ handlungen: this.#wartet, abgelehnt: this.#abgelehnt, basis: this.#stand }));
	readonly dokument = $derived(this.gezeigt.dokument);
	readonly lage = $derived(this.gezeigt.lage);
	/** Gibt es etwas zurückzunehmen? */
	readonly zurueck = $derived(this.#noch.length > 0 || this.#sicht.zurueck !== null);
	get sicht() {
		return this.#sicht;
	}
	/** Beim Nachkochen nach dem Beenden: was anders war. null: Der Server hat noch nicht alles, was hier geschah. */
	get vergleich(): { abweichungen: Aufnahmesicht['abweichungen']; stand: string } | null {
		const { lage, abweichungen, abweichungen_stand: stand } = this.#sicht;
		return lage.phase === 'durchsehen' && stand !== null && this.#wartet.length === 0 ? { abweichungen, stand } : null;
	}
	/** Was noch nicht oben ist. */
	get wartet() {
		return this.#wartet;
	}
	/** Fotos, die der Server nicht nimmt. Sie bleiben hier, bis sie jemand noch einmal schickt oder wegnimmt. */
	get abgelehnt() {
		return this.#abgelehnt;
	}
	foto_nochmal(id: string) {
		this.#schlange.noch_einmal(id);
		void this.schicken();
	}
	foto_wegnehmen(id: string) {
		this.#schlange.weg({ id });
	}
	/** Das Foto, solange es nur hier ist. */
	bild(id: string): string | null {
		return this.#bilder[id] ?? null;
	}

	#uebernehmen(s: Aufnahmesicht) {
		this.#sicht = s;
		this.#stand = als_aufnahme(s, Date.now());
	}

	get #vorbei() {
		return this.verbindung === 'beendet' || this.verbindung === 'geloescht';
	}

	/* --- Handeln ------------------------------------------------------- */

	/** Eine Handlung: gilt sofort. Gibt false zurück, wenn sie gerade nicht geht. `id`: wenn spätere sie schon nennen. */
	tun(h: Handlung, id = neue_id()): boolean {
		if (this.#vorbei) return false;
		// Zwei Verben für dasselbe Gewicht sind eins. Dafür muss der Server wissen, welcher Schritt hier darauf wartete.
		const { jetzt } = this.lage;
		if (h.art === 'verb' && !h.schritt && jetzt?.beginn === null) h = { ...h, zu: jetzt.schritt };
		const wann = Date.now();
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

	/**
	 * Ein Foto gehört zu dem Schritt, der bei der Auswahl dran war, und steht
	 * sofort da. `kleiner` macht es fertig, das dauert am Telefon. Alles, was
	 * danach geschieht, auch „Beenden“ und „Fertig“, wartet hinter ihm. Wirft,
	 * wenn sich das Bild nicht lesen lässt.
	 */
	async foto(datei: Blob, kleiner: (datei: Blob) => Promise<Blob> = async (x) => x) {
		if (this.#vorbei) return;
		const [id, wann] = [neue_id(), Date.now()];
		const lesen = async (): Promise<Foto> => {
			const bild = await kleiner(datei);
			return { bytes: await bild.arrayBuffer(), typ: bild.type || 'image/jpeg' };
		};
		this.#bilder = { ...this.#bilder, [id]: URL.createObjectURL(datei) };
		const fertig = this.#schlange.dazu({ id, wann, handlung: { art: 'foto', bild: id, schritt: foto_schritt(this.gezeigt)?.id } }, lesen());
		void this.schicken();
		await fertig;
	}

	nimm_zurueck() {
		// Was noch nie unterwegs war, war nie da.
		const letzte = this.#wartet.at(-1);
		if (letzte && !letzte.versucht && letzte.handlung.art !== 'zurueck') return this.#schlange.weg(letzte);
		const ziel = this.#noch.at(-1)?.id ?? this.#sicht.zurueck?.id;
		if (!ziel) return;
		if (this.verbindung !== 'gesichert' && this.#noch.length === 0) return this.#sagen('Keine Verbindung. Zurücknehmen geht danach wieder.');
		this.#anhaengen({ id: neue_id(), wann: Date.now(), handlung: { art: 'zurueck', ziel } });
	}

	/** Fertig, übernehmen oder verwerfen. Erst geht, was noch wartet. Gibt false zurück, wenn es nicht ging. */
	async abschliessen(was: Record<string, unknown>): Promise<boolean> {
		// Ein Foto vom Telefon braucht manchmal ein paar Sekunden, bis es verkleinert und oben ist.
		const dauert = this.#wartet.length > 0 ? setTimeout(() => this.#sagen('Wird noch gesichert …'), 1000) : undefined;
		void this.schicken().then(() => clearTimeout(dauert));
		/** Auch das Verwerfen, wenn es an eine Bedingung geknüpft ist, sieht erst nach, was noch wartet. */
		const bedingt = was.art !== 'verwerfen' || was.nur_leer === true || was.nur_gleich === true;
		let gut = false;
		await this.#einreihen(async () => {
			if (this.#ende) return;
			if (this.#abgelehnt.length > 0 && bedingt) return this.#sagen('Ein Foto ließ sich nicht hochladen. Versuch es noch einmal oder nimm es weg.');
			const alles_oben = this.#wartet.length === 0 || !bedingt;
			const e: Ergebnis = alles_oben ? await this.#wege.abschliessen(was) : { art: this.verbindung === 'abgemeldet' ? 'abgemeldet' : 'netz' };
			if (e.art === 'abgelehnt') {
				this.#sagen(e.fehler);
				return this.holen();
			}
			if (e.art === 'netz' || e.art === 'abgemeldet') {
				this.#gescheitert(e.art);
				if (e.art === 'netz') this.#sagen('Keine Verbindung. Die Aufnahme ist unverändert.');
				return;
			}
			gut = e.art === 'fehlt' || 'ende' in e.antwort;
			if (gut && !bedingt) await this.#leeren();
			if (e.art === 'fehlt') return this.#geloescht();
			this.#antwort(e.antwort);
			if (!gut && was.nur_gleich) this.#sagen('Inzwischen hat sich etwas geändert.');
			// Was dazukam, während die Anfrage lief, geht erst noch hinaus.
			if (this.#ende && this.#wartet.length > 0) void this.schicken();
			else this.#weggehen();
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
			const e = await this.#wege.lesen();
			if (e.art === 'da') {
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
		void this.#schlange.dazu(w);
		void this.schicken();
	}

	#einreihen(tun: () => Promise<unknown>): Promise<unknown> {
		this.#kette = this.#kette.then(() => (this.#vorbei ? undefined : tun())).catch((f) => console.error('Styr: Aufnahme.', f));
		return this.#kette;
	}

	/** Schickt, was wartet. */
	schicken(): Promise<unknown> {
		return this.#einreihen(async () => {
			if (this.#wartet.length > 0) {
				const e = await this.#schlange.schicken();
				if (e?.art === 'netz' || e?.art === 'abgemeldet') return this.#gescheitert(e.art);
				if (e?.art === 'fehlt') return this.#geloescht();
				this.#verbunden();
			}
			this.#weggehen();
		});
	}

	#angekommen(a: Aufnahmeantwort, w: Wartend) {
		if (w.handlung.art === 'zurueck' && 'sicht' in a) this.#sagen(a.was ? `Zurückgenommen: ${a.was}` : 'Inzwischen hat sich etwas geändert. Nichts zurückgenommen.');
		this.#antwort(a);
		this.#verbunden();
	}
	#antwort(a: Aufnahmeantwort) {
		if ('ende' in a) {
			this.#ende = { ziel: a.ende };
			if (a.spaet) this.#spaet = true;
		} else this.#uebernehmen(a.sicht);
	}

	#gescheitert(art: 'netz' | 'abgemeldet') {
		if (this.#vorbei) return;
		this.verbindung = art === 'netz' ? 'ohne_netz' : 'abgemeldet';
		this.#uhr_aus();
		// Wer abgemeldet ist, bleibt es, bis jemand etwas tut.
		this.#nochmal = art === 'netz' && !this.#zu ? setTimeout(() => this.wieder_da(), NOCHMAL_MS) : null;
	}
	#verbunden() {
		if (this.#vorbei) return;
		this.verbindung = 'gesichert';
		this.#uhr_aus();
	}
	#uhr_aus() {
		if (this.#nochmal) clearTimeout(this.#nochmal);
		this.#nochmal = null;
	}
	/** Das Netz ist zurück, oder die Seite ist wieder zu sehen. */
	wieder_da() {
		if (this.#wartet.length > 0) void this.schicken();
		else this.holen();
	}

	#leeren(): Promise<unknown> {
		this.#schlange.weg(...this.#wartet, ...this.#abgelehnt);
		return this.#schlange.merken();
	}
	/** Das Rezept gibt es nicht mehr. Steht hier noch etwas Eigenes, entscheidet jemand, ob daraus ein neues wird. */
	async #geloescht() {
		if (hat_inhalt({ handlungen: this.#wartet, abgelehnt: this.#abgelehnt })) {
			this.verbindung = 'geloescht';
			return this.#uhr_aus();
		}
		await this.#leeren();
		this.#ende = { ziel: null };
		this.#weggehen();
	}
	/** Es soll kein neues werden. */
	async wegwerfen() {
		await this.#leeren();
		this.#ende = { ziel: null };
		this.#weggehen();
	}
	/** Was hier steht, samt Fotos, für ein neues Rezept (`aufnahme_behalten()` in lib/rezept_leitung.ts). Diese Seite tut danach nichts mehr. */
	async herausgeben(): Promise<{ stand: Handlungen; fotos: ReadonlyMap<string, Foto> }> {
		const { stand, fotos } = await this.#schlange.fertig_gelesen();
		this.#zu = true;
		this.#schlange.beenden();
		return { stand, fotos };
	}
	/** Die Aufnahme ist zu Ende, vielleicht von jemand anderem. */
	#weggehen() {
		if (!this.#ende || this.#zu) return;
		this.#zu = true;
		this.#gesagt = true;
		if (this.#spaet) this.#sagen(ZU_SPAET);
		this.#weiter(this.#ende.ziel);
	}

	/** Mit dem Abmelden ist auch hier Schluss: Es bleibt nichts stehen und nichts geht mehr hinaus. */
	beenden() {
		if (this.#zu) return;
		this.#zu = true;
		this.#uhr_aus();
		this.verbindung = 'beendet';
		this.#schlange.beenden();
		for (const b of Object.values(this.#bilder)) URL.revokeObjectURL(b);
		this.#bilder = {};
	}

	/** Ein anderer Tab hat genommen, was hier noch wartet. */
	neu_ablegen() {
		this.#schlange.neu_ablegen();
	}
	/** Für den Moment, in dem die Seite geht. */
	sofort_merken() {
		void this.#schlange.sofort_merken();
	}
	/** Die Seite geht. Was noch wartet, geht hinaus, solange das geht. true: Etwas liegt noch im Gerät. */
	async schliessen(): Promise<boolean> {
		this.#zu = true;
		this.#uhr_aus();
		if (this.#wartet.length > 0) await this.schicken();
		const offen = await this.#schlange.schliessen(this.verbindung === 'geloescht');
		if (this.#spaet && !this.#gesagt) this.#sagen(ZU_SPAET);
		for (const b of Object.values(this.#bilder)) URL.revokeObjectURL(b);
		return offen;
	}
}
