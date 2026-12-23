/**
 * Der Zustand des Rezepteditors (2026-12-23): das Dokument, sein Verlauf
 * und das laufende Sichern. Die Oberfläche (lib/components/editor/) liest
 * daraus und ruft `aendern()`; was über die Leitung geht und was im Gerät
 * bleibt, kommt als `Leitung` und `Ablage` hinein (lib/rezept_leitung.ts),
 * damit sich alles ohne Browser prüfen lässt.
 *
 * - **Verlauf:** Jede Änderung ist ein Schritt zurück. Änderungen mit
 *   derselben `gruppe` kurz hintereinander (Tippen, Plus und Minus) sind
 *   zusammen einer.
 * - **Sichern:** kurz nach der letzten Änderung, nie zwei Anfragen
 *   zugleich. Was der Server ergänzt (Lebensmittel, Einheit), zieht in
 *   das Dokument und in den ganzen Verlauf nach; sonst nähme Rückgängig
 *   auch das zurück.
 * - **Jemand war schneller (409):** Hat er andere Schritte geändert, gilt
 *   beides. Sonst gilt sein Stand, und der eigene liegt unter Fassungen.
 * - **Ohne Netz** bleibt der Stand im Gerät und geht hoch, sobald es
 *   wieder da ist, auch nach einem Neustart (`nachholen()`).
 * - **Fotos** bekommen ihre Id schon hier. Bis eins oben ist, nennt das
 *   gesendete Dokument es nicht.
 */
import { createSubscriber } from 'svelte/reactivity';
import { geputzt, gleich, zusammenfuehren } from './rezept_abgleich';
import { saetze_nachziehen, schritt_aendern } from './rezept_bearbeiten';
import type { Rezeptdokument } from './rezept_dokument';

export type Stand = { version: number; entwurf: boolean; dokument: Rezeptdokument; /** Wer diesen Stand gesichert hat, wenn es jemand anderes war. */ von?: string | null };
export type Antwort =
	| { art: 'gesichert' | 'veraltet'; stand: Stand }
	| { art: 'netz' }
	| { art: 'fehlt' }
	/** Der Server nimmt das Dokument so nicht, mit einem Satz dazu. */
	| { art: 'abgelehnt'; fehler: string };

export interface Leitung {
	sichern(version: number, dokument: Rezeptdokument, fertig: boolean): Promise<Antwort>;
	lesen(): Promise<Stand | null>;
	/** Den eigenen Stand als Fassung behalten. false: ging nicht. */
	behalten(dokument: Rezeptdokument): Promise<boolean>;
	/** `id` null ist das Titelbild. */
	hochladen(id: string | null, daten: Blob): Promise<'gesichert' | 'netz' | 'fehler'>;
}

/** Was im Gerät liegt, solange es nicht oben ist. */
export type Gemerkt = Stand & { basis: Rezeptdokument };
export interface Ablage {
	schreiben(g: Gemerkt): void;
	loeschen(): void;
	foto_schreiben(id: string | null, daten: Blob): Promise<void>;
	foto_loeschen(id: string | null): Promise<void>;
	fotos(): Promise<{ id: string | null; daten: Blob }[]>;
}

export type Lokalfoto = { url: string; zustand: 'laedt' | 'wartet' | 'fehler' | 'da' };
export type Zustand = 'gesichert' | 'offen' | 'ohne_netz' | 'abgelehnt' | 'fehlt';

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
	#zurueck: Rezeptdokument[] = [];
	#vor: Rezeptdokument[] = [];
	#gruppe: { name: string; bis: number } | null = null;

	#zustand: Zustand = 'gesichert';
	#fehler: string | null = null;
	#uhr: ReturnType<typeof setTimeout> | undefined;
	#nochmal: ReturnType<typeof setTimeout> | undefined;
	#versuche = 0;
	#laeuft: Promise<boolean> | null = null;
	#zu = false;

	#fotos = new Map<string, Lokalfoto>();
	#daten = new Map<string, Blob>();
	#laedt_hoch: Promise<void> | null = null;

	#leitung: Leitung;
	#ablage: Ablage;
	/** Ein Satz für den Menschen, etwa nach einem Streit um denselben Schritt. */
	#sagen: (text: string) => void;

	constructor(stand: Stand, o: { leitung: Leitung; ablage: Ablage; gemerkt?: Gemerkt | null; sagen?: (text: string) => void }) {
		this.#leitung = o.leitung;
		this.#ablage = o.ablage;
		this.#sagen = o.sagen ?? (() => {});
		this.#dok = this.#basis = stand.dokument;
		this.#version = stand.version;
		this.#entwurf = stand.entwurf;
		this.#abonnieren = createSubscriber((melden) => {
			this.#melden = melden;
			return () => (this.#melden = () => {});
		});
		if (o.gemerkt) {
			// Vom letzten Mal, noch nicht oben. Den Rest macht das Sichern, auch wenn der Server inzwischen weiter ist.
			this.#dok = o.gemerkt.dokument;
			this.#basis = o.gemerkt.basis;
			this.#version = o.gemerkt.version;
			this.#zustand = 'offen';
		}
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
	/** Ist alles oben, auch die Fotos? */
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
		if (this.#zustand !== 'ohne_netz' && this.#zustand !== 'fehlt') this.#zustand = 'offen';
		this.#fehler = null;
		this.#melden();
		clearTimeout(this.#uhr);
		this.#uhr = setTimeout(() => void this.sichern(), SICHERN_NACH_MS);
	}

	/* --- Sichern ------------------------------------------------------- */

	#wartende() {
		return new Set([...this.#fotos].filter(([, f]) => f.zustand !== 'da').map(([id]) => id));
	}
	/** Das Dokument, wie es hinausgeht: ohne Fotos, die der Server noch nicht hat. */
	#zu_senden(): Rezeptdokument {
		const d = geputzt(this.#dok);
		const warten = this.#wartende();
		return warten.size === 0 ? d : { ...d, schritte: d.schritte.map((s) => (s.bildId && warten.has(s.bildId) ? { ...s, bildId: null } : s)) };
	}

	/** Im Gerät merken, was noch nicht oben ist. Sofort, für den Fall, dass die Seite gleich weg ist. */
	merken() {
		if (this.#zu) return;
		if (this.sauber) this.#ablage.loeschen();
		else this.#ablage.schreiben({ version: this.#version, entwurf: this.#entwurf, dokument: this.#dok, basis: this.#basis });
	}

	/** Sichert jetzt. Gibt zurück, ob danach alles oben ist. `fertig` macht aus dem Entwurf ein Rezept. */
	async sichern(fertig = false): Promise<boolean> {
		clearTimeout(this.#uhr);
		clearTimeout(this.#nochmal);
		// Läuft schon eins, warten und danach selbst nachsehen, was noch fehlt.
		while (this.#laeuft) await this.#laeuft;
		if (this.#zu) return false;
		this.#laeuft = this.#durchgang(fertig).finally(() => (this.#laeuft = null));
		return this.#laeuft;
	}

	async #durchgang(fertig: boolean): Promise<boolean> {
		for (let runde = 0; runde < 8; runde++) {
			const senden = this.#zu_senden();
			if (gleich(senden, this.#basis) && !(fertig && this.#entwurf)) {
				this.#versuche = 0;
				this.#setzen('gesichert');
				this.merken();
				return true;
			}
			this.merken();
			const a = await this.#leitung.sichern(this.#version, senden, fertig);
			if (a.art === 'gesichert') this.#nachziehen(senden, a.stand);
			else if (a.art === 'veraltet') {
				if (!(await this.#zusammen(senden, a.stand))) return this.#ohne_netz();
			} else if (a.art === 'netz') return this.#ohne_netz();
			else {
				this.#fehler = a.art === 'abgelehnt' ? a.fehler : 'Dieses Rezept gibt es nicht mehr.';
				this.#setzen(a.art);
				return false;
			}
		}
		return this.#ohne_netz();
	}

	#setzen(z: Zustand) {
		this.#zustand = z;
		this.#melden();
	}

	#ohne_netz(): false {
		this.#setzen('ohne_netz');
		this.merken();
		const warten = NOCHMAL_MS[Math.min(this.#versuche++, NOCHMAL_MS.length - 1)];
		clearTimeout(this.#nochmal);
		if (!this.#zu) this.#nochmal = setTimeout(() => void this.wieder_da(), warten);
		return false;
	}

	/** Alle Stände des Verlaufs gehen von `basis` aus. Was dort inzwischen anders ist, gilt auch für sie. */
	#umziehen(basis: Rezeptdokument, fremd: Rezeptdokument) {
		if (gleich(basis, fremd) && basis.schritte.every((s, i) => s === fremd.schritte[i])) return;
		const neu = (d: Rezeptdokument) => saetze_nachziehen(d, zusammenfuehren(basis, d, fremd).dokument);
		this.#dok = neu(this.#dok);
		this.#zurueck = this.#zurueck.map(neu);
		this.#vor = this.#vor.map(neu);
	}

	#nachziehen(gesendet: Rezeptdokument, stand: Stand) {
		this.#umziehen(gesendet, stand.dokument);
		this.#uebernehmen(stand);
	}

	#uebernehmen(stand: Stand) {
		this.#basis = stand.dokument;
		this.#version = stand.version;
		this.#entwurf = stand.entwurf;
		this.#melden();
	}

	/** Der Server ist weiter. false: Der eigene Stand ließ sich nicht behalten, später noch einmal. */
	async #zusammen(meins: Rezeptdokument, stand: Stand): Promise<boolean> {
		if (!zusammenfuehren(this.#basis, meins, stand.dokument).streit) {
			this.#nachziehen(this.#basis, stand);
			return true;
		}
		if (!(await this.#leitung.behalten(meins))) return false;
		this.#dok = stand.dokument;
		this.#zurueck = [];
		this.#vor = [];
		this.#gruppe = null;
		this.#uebernehmen(stand);
		this.#sagen(`${stand.von ? `${stand.von} hat` : 'Ein anderes Gerät hat'} gerade dasselbe geändert. Dein Stand liegt unter Fassungen.`);
		return true;
	}

	/** Nachsehen, ob jemand anderes gesichert hat. */
	async holen() {
		if (this.#laeuft || this.#zu) return;
		const stand = await this.#leitung.lesen();
		if (!stand || this.#laeuft || this.#zu || stand.version <= this.#version) return;
		if (gleich(this.#zu_senden(), this.#basis)) this.#nachziehen(this.#basis, stand);
		else void this.sichern();
	}

	/**
	 * Was vom letzten Mal im Gerät lag, hochbringen. Erst nachsehen: Oft kam
	 * es noch an, nur die Antwort nicht mehr. `neu`: Es fehlte wirklich etwas.
	 */
	async aufholen(): Promise<{ oben: boolean; neu: boolean }> {
		const stand = await this.#leitung.lesen();
		if (stand && stand.version > this.#version && !(await this.#zusammen(this.#zu_senden(), stand))) return { oben: this.#ohne_netz(), neu: false };
		const vorher = this.#version;
		return { oben: await this.sichern(), neu: this.#version !== vorher };
	}

	/** Eine Fassung gilt wieder, oder sonst ein Stand vom Server. Rückgängig führt zurück. */
	ersetzen(stand: Stand) {
		this.#zurueck.push(this.#dok);
		this.#vor = [];
		this.#gruppe = null;
		this.#dok = stand.dokument;
		this.#uebernehmen(stand);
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
		for (const f of this.#fotos.values()) URL.revokeObjectURL(f.url);
	}

	/* --- Fotos --------------------------------------------------------- */

	/** Ein Foto an den Schritt, sofort zu sehen. Hoch geht es im Hintergrund. */
	foto_setzen(schrittId: string, daten: Blob) {
		const id = crypto.randomUUID();
		this.#foto_merken(id, daten);
		this.aendern((d) => schritt_aendern(d, schrittId, { bildId: id }));
	}

	titelbild_setzen(daten: Blob) {
		this.#foto_merken(null, daten);
		this.#melden();
	}

	#foto_merken(id: string | null, daten: Blob) {
		const schluessel = id ?? TITELBILD;
		const alt = this.#fotos.get(schluessel);
		if (alt) URL.revokeObjectURL(alt.url);
		this.#fotos.set(schluessel, { url: URL.createObjectURL(daten), zustand: 'laedt' });
		this.#daten.set(schluessel, daten);
		void this.#ablage.foto_schreiben(id, daten).catch(() => {});
		void this.#fotos_hochladen();
	}

	/** Fotos vom letzten Mal, die es nicht nach oben geschafft haben. */
	async fotos_nachholen() {
		for (const { id, daten } of await this.#ablage.fotos().catch(() => [])) {
			const schluessel = id ?? TITELBILD;
			if (this.#fotos.has(schluessel)) continue;
			this.#fotos.set(schluessel, { url: URL.createObjectURL(daten), zustand: 'laedt' });
			this.#daten.set(schluessel, daten);
		}
		this.#melden();
		await this.#fotos_hochladen();
	}

	foto_nochmal(id: string | null) {
		const f = this.#fotos.get(id ?? TITELBILD);
		if (!f) return;
		this.#fotos.set(id ?? TITELBILD, { ...f, zustand: 'laedt' });
		this.#melden();
		void this.#fotos_hochladen();
	}

	titelbild_vergessen() {
		const f = this.#fotos.get(TITELBILD);
		if (f) URL.revokeObjectURL(f.url);
		this.#fotos.delete(TITELBILD);
		this.#daten.delete(TITELBILD);
		void this.#ablage.foto_loeschen(null).catch(() => {});
		this.#melden();
	}

	/** Eins nach dem anderen. Ein Foto, das nicht geht, hält die übrigen nicht auf. */
	#fotos_hochladen(): Promise<void> {
		this.#laedt_hoch ??= (async () => {
			const versucht = new Set<Blob>();
			for (;;) {
				const naechstes = [...this.#fotos].find(([k, f]) => (f.zustand === 'laedt' || f.zustand === 'wartet') && !versucht.has(this.#daten.get(k)!));
				if (!naechstes || this.#zu) break;
				const [schluessel] = naechstes;
				const daten = this.#daten.get(schluessel)!;
				versucht.add(daten);
				const id = schluessel === TITELBILD ? null : schluessel;
				const a = await this.#leitung.hochladen(id, daten);
				const f = this.#fotos.get(schluessel);
				// Inzwischen durch ein anderes ersetzt oder entfernt.
				if (!f || this.#daten.get(schluessel) !== daten) continue;
				this.#fotos.set(schluessel, { ...f, zustand: a === 'gesichert' ? 'da' : a === 'netz' ? 'wartet' : 'fehler' });
				this.#melden();
				if (a === 'gesichert') {
					this.#daten.delete(schluessel);
					void this.#ablage.foto_loeschen(id).catch(() => {});
					if (id) void this.sichern();
				} else if (a === 'netz') void this.sichern().then((ok) => ok && this.#ohne_netz());
			}
		})().finally(() => (this.#laedt_hoch = null));
		return this.#laedt_hoch;
	}
}
