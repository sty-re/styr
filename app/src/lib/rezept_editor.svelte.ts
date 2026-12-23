/**
 * Der Zustand des Rezepteditors (2026-12-23): das Dokument, sein Verlauf
 * und das laufende Sichern. Die Oberfläche (lib/components/editor/) liest
 * daraus und ruft `aendern()`; was über die Leitung geht und was im Gerät
 * bleibt, kommt als `Leitung` und `Ablage` hinein (lib/rezept_leitung.ts),
 * damit sich alles ohne Browser prüfen lässt.
 *
 * **Eine Bearbeitung** ist ein offener Editor: eine Person, ein Rezept,
 * eine eigene Kennung. Zu ihr gehören
 *
 * - die **Basis**: der letzte Stand des Servers, von dem sie ausgeht, mit
 *   seiner Version,
 * - das **Dokument**, wie es auf dem Schirm steht,
 * - ihre **Fotos**, die der Server noch nicht hat.
 *
 * Was davon nicht bestätigt ist, liegt im Gerät, unter dieser Bearbeitung.
 * Bestätigt ist es, wenn der Server einen Stand zurückgibt, der es enthält,
 * oder es als Fassung behalten hat, und alle Fotos oben sind. Erst dann
 * löscht die Bearbeitung ihre Ablage, und nur ihre eigene.
 *
 * **Nichts Eingegebenes verschwindet spurlos.** Kommt ein fremder Stand:
 *
 * - Andere Schritte geändert: Es gilt beides.
 * - Derselbe Schritt: Der fremde Stand gilt, und das Dokument, wie es in
 *   diesem Moment auf dem Schirm steht, wird eine Fassung, samt Fotos, die
 *   noch unterwegs sind. Tippt jemand dabei weiter, kommt auch das hinein.
 *   „Fertig“ bricht dann ab, sonst gälte ein Stand, den niemand gesehen hat.
 * - Der **Verlauf** zieht mit um. Ein alter Stand, der einer fremden
 *   Änderung widerspricht, fällt heraus, mit allem davor: Rückgängig nimmt
 *   nur Eigenes zurück.
 *
 * Alles, was mit dem Server spricht, läuft nacheinander.
 */
import { createSubscriber } from 'svelte/reactivity';
import { geputzt, gleich, zusammenfuehren } from './rezept_abgleich';
import { saetze_nachziehen, schritt_aendern } from './rezept_bearbeiten';
import type { Rezeptdokument } from './rezept_dokument';

export type Stand = { version: number; entwurf: boolean; dokument: Rezeptdokument; /** Wer diesen Stand gesichert hat, wenn es jemand anderes war. */ von?: string | null };
/** Warum etwas nicht hinauskam. `abgemeldet`: Die Sitzung gilt nicht mehr. */
export type Scheitern =
	| { art: 'netz' }
	| { art: 'abgemeldet' }
	/** Das Rezept gibt es nicht mehr. */
	| { art: 'fehlt' }
	/** Der Server nimmt es so nicht, mit einem Satz dazu. */
	| { art: 'abgelehnt'; fehler: string };
export type Antwort = { art: 'gesichert'; stand: Stand } | { art: 'veraltet'; stand: Stand } | Scheitern;

export interface Leitung {
	sichern(version: number, dokument: Rezeptdokument, fertig: boolean): Promise<Antwort>;
	lesen(): Promise<{ art: 'stand'; stand: Stand } | Scheitern>;
	/** Den eigenen Stand als Fassung behalten. Dieselbe Id noch einmal ersetzt sie. */
	behalten(id: string, dokument: Rezeptdokument): Promise<{ art: 'gesichert' } | Scheitern>;
	/** `id` null ist das Titelbild, `daten` null nimmt es weg. */
	hochladen(id: string | null, daten: Blob | null): Promise<{ art: 'gesichert' } | Scheitern>;
}

/** Was von einer Bearbeitung im Gerät liegt, solange es nicht oben ist. */
export type Gemerkt = Stand & {
	basis: Rezeptdokument;
	/** Unter dieser Id wird der Stand nach einem Streit eine Fassung. Bleibt gleich, bis es geklappt hat. */
	fassung: string;
};
/** Die Ablage **einer** Bearbeitung. */
export interface Ablage {
	/** false: kein Platz oder gesperrt. */
	schreiben(g: Gemerkt): boolean;
	loeschen(): void;
	foto_schreiben(id: string | null, daten: Blob | null): Promise<void>;
	foto_loeschen(id: string | null): Promise<void>;
	fotos(): Promise<{ id: string | null; daten: Blob | null }[]>;
}

/** `url` null: Das Titelbild soll weg. */
export type Lokalfoto = { url: string | null; zustand: 'laedt' | 'wartet' | 'fehler' | 'da' };
export type Zustand = 'gesichert' | 'offen' | 'ohne_netz' | 'abgemeldet' | 'abgelehnt' | 'fehlt';

export const SICHERN_NACH_MS = 700;
const GRUPPE_MS = 2500;
const HOECHSTENS_ZURUECK = 200;
/** Nach so langer Zeit der nächste Versuch, wenn das Netz weg war. */
const NOCHMAL_MS = [3000, 8000, 20_000];
const TITELBILD = 'titelbild';

export class RezeptEditor {
	#abonnieren: () => void;
	#melden: () => void = () => {};

	#dok: Rezeptdokument;
	#entwurf: boolean;
	/** Der Stand des Servers, von dem alles ausgeht. */
	#basis: Rezeptdokument;
	#version: number;
	#fassung: string = crypto.randomUUID();
	#zurueck: Rezeptdokument[] = [];
	#vor: Rezeptdokument[] = [];
	#gruppe: { name: string; bis: number } | null = null;

	#zustand: Zustand = 'gesichert';
	#fehler: string | null = null;
	/** Liegt der offene Stand wirklich im Gerät? */
	#gemerkt = true;
	#uhr: ReturnType<typeof setTimeout> | undefined;
	#nochmal: ReturnType<typeof setTimeout> | undefined;
	#versuche = 0;
	/** Wie oft schon ein fremder Stand den eigenen abgelöst hat. */
	#streite = 0;
	#kette: Promise<unknown> = Promise.resolve();
	#zu = false;

	#fotos = new Map<string, Lokalfoto>();
	#daten = new Map<string, Blob | null>();
	#laedt_hoch: Promise<void> | null = null;
	/** Woran das letzte Foto hing. */
	#foto_grund: Scheitern = { art: 'netz' };

	#leitung: Leitung;
	#ablage: Ablage;
	/** Ein Satz für den Menschen, etwa nach einem Streit um denselben Schritt. */
	#sagen: (text: string) => void;

	/** Mit `gemerkt` geht es dort weiter, wo diese Bearbeitung aufgehört hat. */
	constructor(stand: Stand, o: { leitung: Leitung; ablage: Ablage; gemerkt?: Gemerkt | null; sagen?: (text: string) => void }) {
		this.#leitung = o.leitung;
		this.#ablage = o.ablage;
		this.#sagen = o.sagen ?? (() => {});
		const von = o.gemerkt ?? { ...stand, basis: stand.dokument, fassung: this.#fassung };
		this.#dok = von.dokument;
		this.#basis = von.basis;
		this.#version = von.version;
		this.#entwurf = von.entwurf;
		this.#fassung = von.fassung;
		if (o.gemerkt) this.#zustand = 'offen';
		this.#abonnieren = createSubscriber((melden) => {
			this.#melden = melden;
			return () => (this.#melden = () => {});
		});
	}

	/* --- Lesen --------------------------------------------------------- */

	get dok() {
		this.#abonnieren();
		return this.#dok;
	}
	get entwurf() {
		this.#abonnieren();
		return this.#entwurf;
	}
	get zustand() {
		this.#abonnieren();
		return this.#zustand;
	}
	/** Warum der Server ablehnt. */
	get fehler() {
		this.#abonnieren();
		return this.#fehler;
	}
	/** false: Der offene Stand passt nicht ins Gerät und hängt an der offenen Seite. */
	get gemerkt() {
		this.#abonnieren();
		return this.#gemerkt;
	}
	get kann_zurueck() {
		this.#abonnieren();
		return this.#zurueck.length > 0;
	}
	get kann_vor() {
		this.#abonnieren();
		return this.#vor.length > 0;
	}
	get version() {
		return this.#version;
	}
	foto(id: string | null): Lokalfoto | null {
		this.#abonnieren();
		return this.#fotos.get(id ?? TITELBILD) ?? null;
	}
	/** Ein Foto, das der Server nicht nimmt. */
	get foto_abgelehnt() {
		return [...this.#fotos.values()].some((f) => f.zustand === 'fehler');
	}
	/** Ist alles bestätigt, auch die Fotos? */
	get sauber() {
		return this.#wartende().size === 0 && gleich(this.#zu_senden(), this.#basis);
	}

	/* --- Ändern -------------------------------------------------------- */

	aendern(wie: Rezeptdokument | ((d: Rezeptdokument) => Rezeptdokument), gruppe?: string) {
		const neu = typeof wie === 'function' ? wie(this.#dok) : wie;
		if (neu === this.#dok || gleich(neu, this.#dok)) return;
		const jetzt = Date.now();
		const dieselbe = gruppe !== undefined && this.#gruppe?.name === gruppe && jetzt < this.#gruppe.bis && this.#zurueck.length > 0;
		if (!dieselbe) {
			this.#zurueck.push(this.#dok);
			if (this.#zurueck.length > HOECHSTENS_ZURUECK) this.#zurueck.shift();
		} else if (gleich(neu, this.#zurueck.at(-1))) {
			// Das Feld selbst hat alles zurückgenommen. Dann ist auch hier nichts mehr zurückzunehmen.
			this.#zurueck.pop();
		}
		this.#gruppe = gruppe === undefined ? null : { name: gruppe, bis: jetzt + GRUPPE_MS };
		this.#vor = [];
		this.#dok = neu;
		this.#anstossen();
	}

	/** Die nächste Änderung ist wieder ein eigener Schritt, etwa nach dem Verlassen eines Felds. */
	gruppe_beenden() {
		this.#gruppe = null;
	}

	rueckgaengig = () => this.#blaettern(this.#zurueck, this.#vor);
	wiederholen = () => this.#blaettern(this.#vor, this.#zurueck);
	#blaettern(von: Rezeptdokument[], nach: Rezeptdokument[]) {
		const ziel = von.pop();
		if (!ziel) return;
		nach.push(this.#dok);
		this.#gruppe = null;
		this.#dok = ziel;
		this.#anstossen();
	}

	#anstossen() {
		if (this.#zustand === 'gesichert' || this.#zustand === 'abgelehnt') this.#zustand = 'offen';
		this.#fehler = null;
		this.#melden();
		clearTimeout(this.#uhr);
		this.#uhr = setTimeout(() => void this.sichern(), SICHERN_NACH_MS);
	}

	/* --- Im Gerät ------------------------------------------------------ */

	#wartende() {
		return new Set([...this.#fotos].filter(([, f]) => f.zustand !== 'da').map(([id]) => id));
	}
	/** Das Dokument, wie es hinausgeht: ohne Fotos, die der Server noch nicht hat. */
	#zu_senden(): Rezeptdokument {
		const d = geputzt(this.#dok);
		const warten = this.#wartende();
		return warten.size === 0 ? d : { ...d, schritte: d.schritte.map((s) => (s.bildId && warten.has(s.bildId) ? { ...s, bildId: null } : s)) };
	}

	/** Hält im Gerät fest, was nicht bestätigt ist, oder räumt es weg, wenn alles oben ist. */
	merken() {
		if (this.#zu) return;
		const vorher = this.#gemerkt;
		if (this.sauber) {
			this.#ablage.loeschen();
			this.#gemerkt = true;
		} else
			this.#gemerkt = this.#ablage.schreiben({
				version: this.#version,
				entwurf: this.#entwurf,
				dokument: this.#dok,
				basis: this.#basis,
				fassung: this.#fassung
			});
		if (vorher !== this.#gemerkt) this.#melden();
	}

	/* --- Sichern ------------------------------------------------------- */

	/** Alles mit dem Server der Reihe nach. */
	#nacheinander<T>(tun: () => Promise<T>): Promise<T> {
		const lauf = this.#kette.then(tun);
		this.#kette = lauf.catch(() => {});
		return lauf;
	}

	/**
	 * Sichert jetzt. Gibt zurück, ob danach alles oben ist. `fertig` macht
	 * aus dem Entwurf ein Rezept; kam dabei ein Streit dazwischen, bleibt es
	 * ein Entwurf und die Antwort ist false.
	 */
	sichern(fertig = false): Promise<boolean> {
		clearTimeout(this.#uhr);
		clearTimeout(this.#nochmal);
		// Gemeint ist, was jetzt auf dem Schirm steht. Auch ein Streit in einer Anfrage, die noch davor läuft, bricht „Fertig“ ab.
		const streite = this.#streite;
		return this.#nacheinander(async () => (fertig && this.#streite !== streite ? false : this.#durchgang(fertig)));
	}

	/** Sichert und wartet auch auf die Fotos. */
	async alles_oben(): Promise<boolean> {
		await this.#fotos_hochladen();
		return (await this.sichern()) && this.sauber;
	}

	async #durchgang(fertig: boolean): Promise<boolean> {
		for (let runde = 0; runde < 8 && !this.#zu; runde++) {
			const senden = this.#zu_senden();
			if (gleich(senden, this.#basis) && !(fertig && this.#entwurf)) {
				// Der Text ist oben. Wartet noch ein Foto, geht es damit weiter.
				if ([...this.#fotos.values()].some((f) => f.zustand === 'wartet')) this.#gescheitert(this.#foto_grund);
				else {
					this.#versuche = 0;
					this.#setzen('gesichert');
					this.merken();
				}
				return true;
			}
			this.merken();
			const a = await this.#leitung.sichern(this.#version, senden, fertig);
			if (a.art === 'gesichert') {
				this.#umziehen(senden, a.stand.dokument, false);
				this.#uebernehmen(a.stand);
				this.merken();
			} else if (a.art === 'veraltet') {
				const e = await this.#fremder_stand(a.stand);
				if (e.art === 'streit' && fertig) return false;
				if (e.art !== 'beides' && e.art !== 'streit') return this.#gescheitert(e);
			} else return this.#gescheitert(a);
		}
		return this.#zu ? false : this.#gescheitert({ art: 'netz' });
	}

	#setzen(z: Zustand) {
		if (this.#zustand === z) return;
		this.#zustand = z;
		this.#melden();
	}

	#gescheitert(a: Scheitern): false {
		this.#fehler = a.art === 'abgelehnt' ? a.fehler : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : null;
		this.#zustand = a.art === 'netz' ? 'ohne_netz' : a.art;
		this.#melden();
		this.merken();
		clearTimeout(this.#nochmal);
		if (a.art === 'netz' && !this.#zu) {
			const warten = NOCHMAL_MS[Math.min(this.#versuche++, NOCHMAL_MS.length - 1)];
			this.#nochmal = setTimeout(() => void this.wieder_da(), warten);
		}
		return false;
	}

	#uebernehmen(stand: Stand) {
		this.#basis = stand.dokument;
		this.#version = stand.version;
		this.#entwurf = stand.entwurf;
		this.#melden();
	}

	/**
	 * Der Server ist jetzt bei `nach` statt bei `von`: Dokument und Verlauf
	 * ziehen mit. Hat der Server nur Eigenes ergänzt, gewinnt überall der
	 * eigene Stand. Bei `fremd` bricht der Verlauf an der ersten Stelle ab,
	 * die einer fremden Änderung widerspricht.
	 */
	#umziehen(von: Rezeptdokument, nach: Rezeptdokument, fremd: boolean) {
		const zieh = (d: Rezeptdokument) => {
			const e = zusammenfuehren(von, d, nach);
			return { dokument: saetze_nachziehen(d, e.dokument), streit: e.streit };
		};
		this.#dok = zieh(this.#dok).dokument;
		this.#verlauf_umziehen(zieh, fremd);
	}

	#verlauf_umziehen(zieh: (d: Rezeptdokument) => { dokument: Rezeptdokument; streit: boolean }, fremd: boolean) {
		const stapel = (alt: Rezeptdokument[]) => {
			const neu: Rezeptdokument[] = [];
			let danach = this.#dok;
			for (const d of alt.toReversed()) {
				const e = zieh(d);
				if (fremd && e.streit) break;
				// Was jetzt gleich aussieht, wäre ein Rückgängig, das nichts tut.
				if (!gleich(e.dokument, danach)) neu.push((danach = e.dokument));
			}
			return neu.toReversed();
		};
		this.#zurueck = stapel(this.#zurueck);
		this.#vor = stapel(this.#vor);
	}

	/** Jemand anderes hat gesichert. Siehe oben: beides, oder der eigene Stand wird eine Fassung. */
	async #fremder_stand(stand: Stand): Promise<{ art: 'beides' } | { art: 'streit' } | Scheitern> {
		const meins = geputzt(this.#dok);
		if (!zusammenfuehren(this.#basis, meins, stand.dokument).streit) {
			this.#dok = meins;
			this.#umziehen(this.#basis, stand.dokument, true);
			this.#uebernehmen(stand);
			this.merken();
			return { art: 'beides' };
		}
		// Vor der Anfrage im Gerät, mit der Id der Fassung: Bricht es hier ab, holt das Nachholen genau das nach.
		this.merken();
		for (let behalten = meins; ; ) {
			const a = await this.#leitung.behalten(this.#fassung, behalten);
			if (a.art !== 'gesichert') return a;
			// Solange die Anfrage lief, ging das Tippen weiter.
			const jetzt = geputzt(this.#dok);
			if (gleich(jetzt, behalten)) {
				this.#dok = stand.dokument;
				break;
			}
			const rest = zusammenfuehren(behalten, jetzt, stand.dokument);
			if (!rest.streit) {
				this.#dok = rest.dokument;
				break;
			}
			behalten = jetzt;
			this.merken();
		}
		const basis = this.#basis;
		this.#verlauf_umziehen((d) => zusammenfuehren(basis, geputzt(d), stand.dokument), true);
		this.#gruppe = null;
		this.#streite++;
		this.#fassung = crypto.randomUUID();
		this.#uebernehmen(stand);
		this.merken();
		this.#sagen(`${stand.von ? `${stand.von} hat` : 'Ein anderes Gerät hat'} gerade dasselbe geändert. Dein Stand liegt unter Fassungen.`);
		return { art: 'streit' };
	}

	/** Nachsehen, ob jemand anderes gesichert hat. */
	holen(): Promise<void> {
		return this.#nacheinander(async () => {
			if (this.#zu) return;
			const a = await this.#leitung.lesen();
			if (a.art !== 'stand' || this.#zu || a.stand.version <= this.#version) return;
			const e = await this.#fremder_stand(a.stand);
			if (e.art !== 'beides' && e.art !== 'streit') this.#gescheitert(e);
			else await this.#durchgang(false);
		});
	}

	/**
	 * Was von einer früheren Bearbeitung im Gerät lag, hochbringen. Erst
	 * nachsehen: Oft kam es noch an, nur die Antwort nicht mehr. `neu`: Es
	 * fehlte wirklich etwas.
	 */
	aufholen(): Promise<{ oben: boolean; neu: boolean }> {
		return this.#nacheinander(async () => {
			const a = await this.#leitung.lesen();
			if (a.art !== 'stand') return { oben: this.#gescheitert(a), neu: false };
			let streit = false;
			if (a.stand.version > this.#version) {
				const e = await this.#fremder_stand(a.stand);
				if (e.art !== 'beides' && e.art !== 'streit') return { oben: this.#gescheitert(e), neu: false };
				streit = e.art === 'streit';
			}
			const vorher = this.#version;
			const oben = await this.#durchgang(false);
			// Nach einem Streit steht schon ein Satz da.
			return { oben, neu: !streit && this.#version !== vorher };
		});
	}

	/** Eine Fassung gilt wieder, oder sonst ein Stand vom Server. Rückgängig führt zurück. */
	ersetzen(stand: Stand) {
		this.#zurueck.push(this.#dok);
		this.#vor = [];
		this.#gruppe = null;
		this.#dok = stand.dokument;
		this.#uebernehmen(stand);
		this.merken();
	}

	async wieder_da() {
		await this.#fotos_hochladen();
		await this.sichern();
	}

	/** Die Seite geht. Was nicht oben ist, liegt im Gerät. */
	schliessen() {
		clearTimeout(this.#uhr);
		clearTimeout(this.#nochmal);
		this.merken();
		this.#zu = true;
		for (const f of this.#fotos.values()) if (f.url) URL.revokeObjectURL(f.url);
	}

	/** Das Rezept ist gelöscht, mit Absicht: Auch im Gerät bleibt nichts davon. */
	verwerfen() {
		const fotos = [...this.#fotos.keys()];
		this.schliessen();
		this.#ablage.loeschen();
		for (const k of fotos) void this.#ablage.foto_loeschen(k === TITELBILD ? null : k).catch(() => {});
	}

	/* --- Fotos --------------------------------------------------------- */

	/** Ein Foto an den Schritt, sofort zu sehen. Hoch geht es im Hintergrund. */
	foto_setzen(schrittId: string, daten: Blob) {
		const id = crypto.randomUUID();
		this.#foto_merken(id, daten);
		this.aendern((d) => schritt_aendern(d, schrittId, { bildId: id }));
		this.merken();
	}

	/** null nimmt es weg. */
	titelbild_setzen(daten: Blob | null) {
		this.#foto_merken(null, daten);
		this.merken();
		this.#melden();
	}

	#foto_merken(id: string | null, daten: Blob | null) {
		const schluessel = id ?? TITELBILD;
		this.#foto_zeigen(schluessel, daten);
		void this.#ablage.foto_schreiben(id, daten).catch(() => {});
		void this.#fotos_hochladen();
	}
	#foto_zeigen(schluessel: string, daten: Blob | null) {
		const alt = this.#fotos.get(schluessel);
		if (alt?.url) URL.revokeObjectURL(alt.url);
		this.#fotos.set(schluessel, { url: daten && URL.createObjectURL(daten), zustand: 'laedt' });
		this.#daten.set(schluessel, daten);
	}

	/**
	 * Fotos dieser Bearbeitung vom letzten Mal, die es nicht nach oben
	 * geschafft haben. Vor `aufholen()`: Sonst hielte der Server ein Foto,
	 * das er noch nicht kennt, für gelöscht. Hoch gehen sie mit `wieder_da()`.
	 */
	async fotos_laden() {
		for (const { id, daten } of await this.#ablage.fotos().catch(() => [])) {
			const schluessel = id ?? TITELBILD;
			if (!this.#fotos.has(schluessel)) this.#foto_zeigen(schluessel, daten);
		}
		this.#melden();
	}

	foto_nochmal(id: string | null) {
		const f = this.#fotos.get(id ?? TITELBILD);
		if (!f) return;
		this.#fotos.set(id ?? TITELBILD, { ...f, zustand: 'laedt' });
		this.#melden();
		void this.#fotos_hochladen();
	}

	/** Eins nach dem anderen. Ein Foto, das nicht geht, hält die übrigen nicht auf. */
	#fotos_hochladen(): Promise<void> {
		this.#laedt_hoch ??= (async () => {
			/** In diesem Durchgang schon versucht, mit genau diesen Daten. */
			const versucht = new Map<string, Blob | null>();
			for (;;) {
				const naechstes = [...this.#fotos].find(
					([k, f]) => (f.zustand === 'laedt' || f.zustand === 'wartet') && !(versucht.has(k) && versucht.get(k) === this.#daten.get(k))
				);
				if (!naechstes || this.#zu) break;
				const [schluessel] = naechstes;
				const daten = this.#daten.get(schluessel) ?? null;
				versucht.set(schluessel, daten);
				const id = schluessel === TITELBILD ? null : schluessel;
				const a = await this.#leitung.hochladen(id, daten);
				const f = this.#fotos.get(schluessel);
				// Inzwischen durch ein anderes ersetzt: Das ist als Nächstes dran.
				if (!f || this.#daten.get(schluessel) !== daten || this.#zu) continue;
				this.#fotos.set(schluessel, { ...f, zustand: a.art === 'gesichert' ? 'da' : a.art === 'abgelehnt' ? 'fehler' : 'wartet' });
				this.#melden();
				if (a.art === 'gesichert') {
					this.#daten.delete(schluessel);
					// Erst das Dokument, das es nennt, dann die Ablage: Dazwischen darf die Seite zugehen.
					if (id) void this.sichern();
					else this.merken();
					void this.#ablage.foto_loeschen(id).catch(() => {});
				} else if (a.art !== 'abgelehnt') {
					this.#foto_grund = a;
					await this.#nacheinander(async () => this.#gescheitert(a));
					break;
				}
			}
		})().finally(() => (this.#laedt_hoch = null));
		return this.#laedt_hoch;
	}
}
