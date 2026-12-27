/**
 * Der Zustand des Rezepteditors (2026-12-23): das Dokument, sein Verlauf
 * und das laufende Sichern. Die Oberfläche (lib/components/editor/) liest
 * daraus und ruft `aendern()`; was über die Leitung geht und was im Gerät
 * bleibt, kommt als `Leitung` und `Ablage` hinein, damit sich alles ohne
 * Browser prüfen lässt.
 *
 * **Eine Bearbeitung** ist ein offener Editor: eine Person, ein Rezept,
 * eine eigene Kennung. Zu ihr gehören
 *
 * - die **Basis**: der letzte Stand des Servers, von dem sie ausgeht, mit
 *   seiner Version,
 * - das **Dokument**, wie es auf dem Schirm steht, das Titelbild
 *   eingeschlossen,
 * - ihre **Fotos**, bis der Server sie hat und das Dokument, das sie nennt,
 * - was **unterwegs** ist: abgeschickt, aber weder bestätigt noch
 *   widerlegt.
 *
 * **Im Gerät** liegt das alles zusammen, geschrieben gleich nach jeder
 * Änderung. Nur die Anfrage an den Server wartet, bis eine Pause im Tippen
 * ist. Weggeräumt wird es erst, wenn der Server einen Stand zurückgibt, der
 * alles enthält, und nichts mehr unterwegs ist.
 *
 * **Unterwegs:** Bleibt eine Antwort aus, kann die Anfrage angekommen sein
 * oder noch ankommen. Jede trägt deshalb eine Id, und der Server nennt in
 * jedem Stand die letzten, die er angenommen hat. Der nächste Versuch klärt
 * es in einem Zug: Kam die alte an, passt die Version nicht, und die Antwort
 * nennt sie. Kam sie nicht an, zählt der neue Versuch die Version weiter,
 * und die alte kann nichts mehr bewirken.
 *
 * **Nichts Eingegebenes verschwindet spurlos.** Kommt ein fremder Stand:
 *
 * - Andere Schritte geändert: Es gilt beides.
 * - Derselbe Schritt: Der fremde Stand gilt, und das Dokument, wie es in
 *   diesem Moment auf dem Schirm steht, wird eine Fassung. Ihre Fotos
 *   gehen vorher hoch, sonst nennte sie welche, die es nirgends gibt.
 *   Tippt jemand dabei weiter, kommt auch das hinein.
 * - Der **Verlauf** zieht mit um. Ein alter Stand, der einer fremden
 *   Änderung widerspricht, fällt heraus, mit allem davor: Rückgängig nimmt
 *   nur Eigenes zurück.
 *
 * **„Fertig“** veröffentlicht, was auf dem Schirm stand, mit allen Fotos.
 * Kam etwas Fremdes dazu, steht es danach da, und es braucht einen zweiten
 * Tipp.
 *
 * **Gelöscht:** Einen leeren Entwurf räumt jeder Tab beim Verlassen weg. Hat
 * dieser hier inzwischen etwas hineingeschrieben, legt er ihn wieder an.
 * Sonst bleibt alles stehen, bis jemand entscheidet (`wiederherstellen()`).
 *
 * Alles, was mit dem Server spricht, läuft nacheinander.
 */
import { createSubscriber } from 'svelte/reactivity';
import { geputzt, gleich, zusammenfuehren } from './rezept_abgleich';
import { geaendertes_bestaetigen } from './fraglich';
import { rezept_leer, saetze_nachziehen, schritt_aendern, zutat_setzen } from './rezept_bearbeiten';
import { alle_fotos, neuer_schritt, neues_dokument, type Rezeptdokument, type Zutatzeile } from './rezept_dokument';
import { Satzgedaechtnis } from './satz_gedaechtnis';
import { neue_id } from './uuid';

export type Stand = {
	version: number;
	entwurf: boolean;
	dokument: Rezeptdokument;
	/** Wer diesen Stand gesichert hat, wenn es jemand anderes war. */
	von?: string | null;
	/** Die letzten Sicherungen eines Editors, die angekommen sind, und welche Version sie ergaben. */
	sicherungen?: { id: string; version: number }[];
};
/** Warum etwas nicht hinauskam. */
export type Scheitern =
	/** Keine Antwort, oder keine von Styr. Ob es ankam, ist offen. */
	| { art: 'netz' }
	/** Die Sitzung gilt nicht mehr, oder jemand anderes ist angemeldet. */
	| { art: 'abgemeldet' }
	/** Styr sagt ausdrücklich, dass es das Rezept nicht mehr gibt. */
	| { art: 'fehlt' }
	/** Der Server nimmt es so nicht, mit einem Satz dazu. */
	| { art: 'abgelehnt'; fehler: string };
export type Antwort = { art: 'gesichert'; stand: Stand } | { art: 'veraltet'; stand: Stand } | Scheitern;
export type Foto = { bytes: ArrayBuffer; typ: string };

export type Sicherung = {
	/** Ihre eigene Id, siehe oben „Unterwegs“. */
	id: string;
	version: number;
	dokument: Rezeptdokument;
	fertig: boolean;
	/** Die Version zählt auch ohne Änderung weiter. */
	neue_version: boolean;
};
export interface Leitung {
	sichern(s: Sicherung): Promise<Antwort>;
	lesen(): Promise<{ art: 'stand'; stand: Stand } | Scheitern>;
	/** Den eigenen Stand als Fassung behalten. Dieselbe Id noch einmal ersetzt sie. */
	behalten(id: string, dokument: Rezeptdokument): Promise<{ art: 'gesichert' } | Scheitern>;
	hochladen(id: string, foto: Foto): Promise<{ art: 'gesichert' } | Scheitern>;
	/** Ein gelöschtes Rezept noch einmal als leeren Entwurf, unter derselben Id. Gibt es es schon wieder, kommt es zurück, wie es ist. */
	wieder_anlegen(): Promise<{ art: 'stand'; stand: Stand } | Scheitern>;
}

/** Was von einer Bearbeitung im Gerät liegt, solange es nicht oben ist. */
export type Gemerkt = {
	version: number;
	entwurf: boolean;
	dokument: Rezeptdokument;
	basis: Rezeptdokument;
	/** Unter dieser Id wird der Stand nach einem Streit eine Fassung. Bleibt gleich, bis es geklappt hat. */
	fassung: string;
	unterwegs: { id: string; dokument: Rezeptdokument }[];
	/** Eine Zutat, deren Name gerade getippt wurde, als die App in den Hintergrund ging. */
	offen?: Offenes;
};
type Offenes = { schritt: string | null; zutat: Zutatzeile };
/** Das Dokument mit dem, was noch im Feld stand. Die Seite dazu gibt es nicht mehr, also gilt es. */
const mit_offenem = ({ dokument, offen }: Gemerkt): Rezeptdokument => (offen ? zutat_setzen(dokument, offen.schritt, offen.zutat) : dokument);
/** Die Ablage **einer** Bearbeitung (lib/rezept_ablage.ts). */
export interface Ablage<S = Gemerkt> {
	/** Dokument und Fotos in einem Zug, fertig erst nach dem Abschluss. `null` räumt weg. `ohne`: Datensätze, die darin aufgingen. */
	schreiben(stand: S | null, fotos: ReadonlyMap<string, Foto>, ohne?: Iterable<string>): Promise<'da' | 'abgemeldet' | 'geht_nicht'>;
}

export type Lokalfoto = { url: string; zustand: 'laedt' | 'wartet' | 'fehler' | 'da' };
/** `bytes` fehlen einen Moment, bis das Bild gelesen ist. */
type Eintrag = Lokalfoto & { typ: string; bytes: ArrayBuffer | null };
/** `beendet`: Diese Person hat sich an diesem Gerät abgemeldet. Hier geschieht nichts mehr. */
export type Zustand = 'gesichert' | 'offen' | 'ohne_netz' | 'abgemeldet' | 'abgelehnt' | 'fehlt' | 'beendet';

export const SICHERN_NACH_MS = 700;
const GRUPPE_MS = 2500;
const HOECHSTENS_ZURUECK = 200;
/** Nach so langer Zeit der nächste Versuch, wenn das Netz weg war. */
const NOCHMAL_MS = [3000, 8000, 20_000];
/** So oft darf in einem Durchgang jemand dazwischenkommen. */
const RUNDEN = 10;
/** So lange wartet eine Anfrage höchstens darauf, dass sie im Gerät vermerkt ist. */
const VERMERK_MS = 1000;
/** Nimmt das Gerät nichts an, der nächste Versuch. */
const ABLAGE_NOCHMAL_MS = 5000;

/** Dasselbe Dokument, nur nennt es diese Fotos nicht. */
function ohne_fotos(d: Rezeptdokument, weg: ReadonlySet<string>): Rezeptdokument {
	if (weg.size === 0) return d;
	const da = (id: string | null) => (id && weg.has(id) ? null : id);
	return { ...d, bildId: da(d.bildId), schritte: d.schritte.map((s) => ({ ...s, bildId: da(s.bildId) })) };
}

/**
 * Setzt Fotos, die der Server nicht nimmt, aus `deins` wieder ein: Eine
 * Fassung kann sie nicht nennen, also bleiben sie hier, bis sie jemand
 * noch einmal hochlädt oder wegnimmt. Steht dort inzwischen ein anderes,
 * kommt ein eigener Schritt dafür dazu.
 */
function fotos_behalten(d: Rezeptdokument, basis: Rezeptdokument, deins: Rezeptdokument, ids: readonly string[]): Rezeptdokument {
	for (const id of ids) {
		if (alle_fotos(d).includes(id)) continue;
		if (deins.bildId === id && d.bildId === basis.bildId) {
			d = { ...d, bildId: id };
			continue;
		}
		const i = deins.schritte.findIndex((s) => s.bildId === id);
		const mein = deins.schritte[i];
		const da = mein && d.schritte.find((s) => s.id === mein.id);
		if (da && da.bildId === (basis.schritte.find((s) => s.id === da.id)?.bildId ?? null)) d = schritt_aendern(d, da.id, { bildId: id });
		else {
			const stelle = da ? d.schritte.indexOf(da) + 1 : d.schritte.length;
			d = { ...d, schritte: d.schritte.toSpliced(stelle, 0, neuer_schritt({ bildId: id })) };
		}
	}
	return d;
}

export class RezeptEditor {
	#abonnieren: () => void;
	#melden: () => void = () => {};

	#dok: Rezeptdokument;
	#entwurf: boolean;
	/** Der Stand des Servers, von dem alles ausgeht. */
	#basis: Rezeptdokument;
	#version: number;
	#sicherungen: { id: string }[];
	#unterwegs: { id: string; dokument: Rezeptdokument }[] = [];
	#fassung: string = neue_id();
	#zurueck: Rezeptdokument[] = [];
	#vor: Rezeptdokument[] = [];
	#gruppe: { name: string; bis: number } | null = null;
	/** Liest getippte Sätze und kennt die von vorhin. */
	readonly saetze = new Satzgedaechtnis();

	#zustand: Zustand = 'gesichert';
	#fehler: string | null = null;
	#uhr: ReturnType<typeof setTimeout> | undefined;
	#nochmal: ReturnType<typeof setTimeout> | undefined;
	#versuche = 0;
	#kette: Promise<unknown> = Promise.resolve();
	#zu = false;
	/** Wie oft Fremdes auf den Schirm kam, und von wem zuletzt. */
	#fremdes = 0;
	#von: string | null = null;
	/** Kam es dabei zum Streit? */
	#streit = false;
	/** Wie oft ein fremder Stand dabei Eigenes vom Schirm genommen hat. */
	#verdraengt = 0;
	/** Der Stand, bevor eine Fassung zurückkam. Er zieht mit um wie der Verlauf. */
	#vor_fassung: Rezeptdokument | null = null;
	#offen: Offenes | null = null;
	/** Wie viele Sicherungen der Server von hier angenommen hat. */
	#angenommen = 0;

	/** Welche Änderung zuletzt geschah, und welche im Gerät liegt. */
	#aenderung = 0;
	#abgelegt = 0;
	#schreibt: Promise<void> | null = null;
	#ablage_geht = true;
	/** Lag beim letzten Mal alles da, auch die Bytes jedes Fotos? */
	#ganz = true;
	/** Fremde Datensätze, die hier aufgegangen sind und mit dem nächsten Schreiben gehen. */
	#aufgegangen = new Set<string>();

	#fotos = new Map<string, Eintrag>();
	#laedt_hoch: Promise<void> | null = null;
	/** Bilder, die noch verkleinert und gelesen werden. */
	#liest = new Set<Promise<void>>();
	/** Woran das letzte Foto hing. */
	#foto_grund: Scheitern = { art: 'netz' };

	#leitung: Leitung;
	#ablage: Ablage;
	#verkleinern: (bild: Blob) => Promise<Blob>;
	#ablage_uhr: ReturnType<typeof setTimeout> | undefined;
	/** Ein Satz für den Menschen, etwa nach einem Streit um denselben Schritt. */
	#sagen: (text: string) => void;

	/** Mit `gemerkt` geht es dort weiter, wo diese Bearbeitung aufgehört hat. */
	constructor(
		stand: Stand,
		o: { leitung: Leitung; ablage: Ablage; gemerkt?: { stand: Gemerkt; fotos: ReadonlyMap<string, Foto> } | null; sagen?: (text: string) => void; /** Macht aus dem Foto, wie es gewählt wurde, eins zum Hochladen. */ verkleinern?: (bild: Blob) => Promise<Blob> }
	) {
		this.#leitung = o.leitung;
		this.#ablage = o.ablage;
		this.#sagen = o.sagen ?? (() => {});
		this.#verkleinern = o.verkleinern ?? (async (b) => b);
		const g = o.gemerkt?.stand;
		this.#dok = g ? mit_offenem(g) : stand.dokument;
		this.#basis = g?.basis ?? stand.dokument;
		this.#version = (g ?? stand).version;
		this.#entwurf = (g ?? stand).entwurf;
		this.#sicherungen = g ? [] : (stand.sicherungen ?? []);
		if (g) {
			this.#fassung = g.fassung;
			this.#unterwegs = g.unterwegs;
			this.#zustand = 'offen';
		}
		if (o.gemerkt) this.#fotos_aufnehmen(o.gemerkt.fotos);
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
	/** Liegt alles, was nicht oben ist, jetzt im Gerät? Gleich nach einer Änderung einen Moment lang nicht. */
	get gemerkt() {
		this.#abonnieren();
		return this.sauber || (this.#ganz && this.#abgelegt === this.#aenderung);
	}
	/** false: Das Gerät nimmt nichts an. Was nicht oben ist, hängt an der offenen Seite. */
	get ablage_geht() {
		this.#abonnieren();
		return this.#ablage_geht;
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
	/** Ein Foto, das der Server noch nicht hat oder das eben erst dazukam. */
	foto(id: string | null): Lokalfoto | null {
		this.#abonnieren();
		return (id && this.#fotos.get(id)) || null;
	}
	/** Ist alles bestätigt, auch die Fotos, und nichts mehr unterwegs? */
	get sauber() {
		return this.#unterwegs.length === 0 && this.#nicht_oben().length === 0 && gleich(geputzt(this.#dok), this.#basis);
	}
	/** Steht hier etwas, das der Server nie bestätigt hat? */
	get eigenes() {
		this.#abonnieren();
		return this.#nicht_oben().length > 0 || !gleich(geputzt(this.#dok), this.#basis);
	}
	/** Am Server war es zuletzt ein leerer Entwurf. So einen räumt jeder Tab weg, das ist kein Löschen. */
	#war_leer() {
		return this.#entwurf && rezept_leer(this.#basis);
	}
	/** Liegt ein Stand von hier unter Fassungen, weil jemand anderes dasselbe geändert hat? */
	get streit() {
		return this.#streit;
	}
	/** Zählt weiter, wenn ein fremder Stand Eigenes vom Schirm genommen hat. Wer gerade tippt, schriebe sonst in dessen Satz weiter. */
	get verdraengt() {
		this.#abonnieren();
		return this.#verdraengt;
	}
	/** Was der Server nicht annimmt und deshalb hier hängen bleibt. */
	get haengt(): string | null {
		if (this.#zustand === 'abgelehnt') return this.#fehler;
		const id = [...this.#fotos].find(([id, f]) => f.zustand === 'fehler' && alle_fotos(this.#dok).includes(id))?.[0];
		return id ? `${this.#foto_name(id)} ließ sich nicht hochladen.` : null;
	}

	/* --- Ändern -------------------------------------------------------- */

	aendern(wie: Rezeptdokument | ((d: Rezeptdokument) => Rezeptdokument), gruppe?: string) {
		// Was jemand ändert, hat er angesehen: Es ist nicht mehr fraglich.
		const neu = geaendertes_bestaetigen(this.#dok, typeof wie === 'function' ? wie(this.#dok) : wie);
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

	/** Gehört noch zur letzten Änderung, „Rückgängig“ nimmt beides in einem Zug. */
	ergaenzen(neu: Rezeptdokument) {
		if (this.#zurueck.length === 0) return this.aendern(neu);
		if (gleich(neu, this.#dok)) return;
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
		this.merken();
		clearTimeout(this.#uhr);
		this.#uhr = setTimeout(() => void this.sichern(), SICHERN_NACH_MS);
	}

	/* --- Im Gerät ------------------------------------------------------ */

	/** Hält fest, was nicht bestätigt ist, oder räumt es weg, wenn alles oben ist. Immer nur eins zugleich, am Ende das Neueste. */
	merken() {
		this.#aenderung++;
		this.#melden();
		if (this.#zu) return;
		this.#schreibt ??= (async () => {
			while (this.#abgelegt !== this.#aenderung) {
				const nr = this.#aenderung;
				const e = await this.#ablegen();
				if (e === 'abgemeldet') this.beenden();
				if (this.#zu) break;
				[this.#abgelegt, this.#ganz] = [nr, e === 'da'];
				const geht = e !== 'nein';
				if (this.#ablage_geht === geht && nr !== this.#aenderung) continue;
				this.#ablage_geht = geht;
				this.#melden();
			}
			// Gleich hier: Was von jetzt an kommt, beginnt einen neuen Lauf.
			this.#schreibt = null;
			clearTimeout(this.#ablage_uhr);
			if (!this.#ablage_geht && !this.#zu && !this.sauber) this.#ablage_uhr = setTimeout(() => this.merken(), ABLAGE_NOCHMAL_MS);
		})();
	}

	/** Schreibt sofort, ohne auf einen laufenden Schreibvorgang zu warten: für den Moment, in dem die Seite geht. `offen`: was noch in einem Feld steht. Es kommt nur ins Gerät. */
	sofort_merken(offen: Offenes | null = null) {
		this.#offen = offen;
		if (!this.#zu) void this.#ablegen();
	}
	/** Die Seite ist wieder da, und mit ihr das Feld. */
	offenes_vergessen() {
		if (!this.#offen) return;
		this.#offen = null;
		this.merken();
	}

	/** `halb`: Ein Foto wird noch gelesen, der Rest liegt da. */
	async #ablegen(): Promise<'da' | 'halb' | 'nein' | 'abgemeldet'> {
		const sauber = this.sauber && !this.#offen;
		// Alles oben: Der Speicher der Seite braucht die Bilder auch nicht mehr. Ein abgelehntes schon, Wiederholen kann es zurückholen.
		if (sauber) for (const f of this.#fotos.values()) if (f.zustand === 'da') f.bytes = null;
		const fotos = new Map<string, Foto>();
		/** Noch nicht gelesen. Das abgelegte Dokument nennt nur Fotos, die mit ihm daliegen oder oben sind. */
		const ohne_bytes = new Set<string>();
		if (!sauber)
			for (const [id, f] of this.#fotos)
				if (f.bytes) fotos.set(id, { bytes: f.bytes, typ: f.typ });
				else if (f.zustand !== 'da') ohne_bytes.add(id);
		const dokument = ohne_fotos(this.#dok, ohne_bytes);
		const aufgegangen = [...this.#aufgegangen];
		const e = await this.#ablage.schreiben(
			sauber
				? null
				: { version: this.#version, entwurf: this.#entwurf, dokument, basis: this.#basis, fassung: this.#fassung, unterwegs: this.#unterwegs, ...(this.#offen ? { offen: this.#offen } : {}) },
			fotos,
			aufgegangen
		);
		if (e !== 'da') return e === 'abgemeldet' ? e : 'nein';
		for (const id of aufgegangen) this.#aufgegangen.delete(id);
		return [...ohne_bytes].some((id) => this.#fotos.get(id)?.zustand !== 'fehler') ? 'halb' : 'da';
	}

	/* --- Sichern ------------------------------------------------------- */

	/** Alles mit dem Server der Reihe nach. */
	#nacheinander<T>(tun: () => Promise<T>): Promise<T> {
		const lauf = this.#kette.then(tun);
		this.#kette = lauf.catch(() => {});
		return lauf;
	}
	#uhren_aus() {
		clearTimeout(this.#uhr);
		clearTimeout(this.#nochmal);
		if (this.#zu) clearTimeout(this.#ablage_uhr);
	}

	/** Sichert jetzt. Gibt zurück, ob danach das Dokument oben ist. */
	sichern(): Promise<boolean> {
		this.#uhren_aus();
		return this.#nacheinander(() => this.#durchgang());
	}

	/** Sichert und wartet auch auf die Fotos. */
	async alles_oben(): Promise<boolean> {
		let oben = false;
		// Zweimal: Musste das Dokument erst wieder angelegt werden, gehen die Fotos danach.
		for (let runde = 0; runde < 2 && !this.#zu; runde++) {
			await Promise.all(this.#liest);
			await this.#fotos_hochladen();
			oben = await this.sichern();
			if (!oben || this.sauber) break;
		}
		return oben && this.sauber;
	}

	/**
	 * Macht aus dem Entwurf ein Rezept, genau so, wie es jetzt auf dem
	 * Schirm steht. false: Es ging nicht, oder es kam etwas Fremdes dazu,
	 * das erst jemand sehen soll.
	 */
	async veroeffentlichen(): Promise<boolean> {
		if (!this.#entwurf) return this.alles_oben();
		this.#uhren_aus();
		const fremdes = this.#fremdes;
		await Promise.all(this.#liest);
		await this.#fotos_hochladen();
		if (this.#nicht_oben().length > 0 && this.#foto_grund.art === 'fehlt' && this.#war_leer()) await this.alles_oben();
		return this.#nacheinander(async () => {
			for (let runde = 0; runde < RUNDEN && !this.#zu; runde++) {
				if (this.#fremdes !== fremdes) {
					this.#sagen(`${this.#von ?? 'Ein anderes Gerät'} hat inzwischen etwas geändert. Sieh es dir an und tippe noch einmal auf „Fertig“.`);
					this.#uhr = setTimeout(() => void this.sichern(), SICHERN_NACH_MS);
					return false;
				}
				const offen = this.#nicht_oben()[0];
				if (offen) {
					const { zustand } = this.#fotos.get(offen)!;
					if (zustand === 'wartet') return this.#gescheitert(this.#foto_grund);
					this.#sagen(`${this.#foto_name(offen)} ${zustand === 'laedt' ? 'lädt noch hoch. Tippe gleich noch einmal auf „Fertig“.' : 'ließ sich nicht hochladen. Versuch es noch einmal oder nimm es weg.'}`);
					return false;
				}
				const senden = this.#zu_senden();
				if (!this.#entwurf && this.#unterwegs.length === 0 && gleich(senden, this.#basis)) {
					this.#fertig_gesichert();
					return true;
				}
				if (!(await this.#absenden(senden, this.#entwurf))) return false;
			}
			return false;
		});
	}

	/** Das Dokument, wie es hinausgeht. Wo ein Foto noch nicht oben ist, bleibt beim Server solange das alte. */
	#zu_senden(): Rezeptdokument {
		const d = geputzt(this.#dok);
		const warten = new Set(this.#nicht_oben());
		if (warten.size === 0) return d;
		const alte = new Map(this.#basis.schritte.map((s) => [s.id, s.bildId]));
		return {
			...d,
			bildId: d.bildId && warten.has(d.bildId) ? this.#basis.bildId : d.bildId,
			schritte: d.schritte.map((s) => (s.bildId && warten.has(s.bildId) ? { ...s, bildId: alte.get(s.id) ?? null } : s))
		};
	}

	async #durchgang(): Promise<boolean> {
		for (let runde = 0; runde < RUNDEN && !this.#zu; runde++) {
			const senden = this.#zu_senden();
			if (this.#unterwegs.length === 0 && gleich(senden, this.#basis)) {
				// Nur ein Foto wartet, und der leere Entwurf ist aufgeräumt: Ohne Text ginge nichts hinaus, das ihn wieder anlegt.
				if (this.#foto_grund.art === 'fehlt' && this.#war_leer() && this.#foto_wartet()) {
					const e = await this.#wieder_anlegen();
					if (e) return this.#gescheitert(e);
					continue;
				}
				this.#fertig_gesichert();
				return true;
			}
			if (!(await this.#absenden(senden, false))) return false;
		}
		return this.#zu ? false : this.#gescheitert({ art: 'netz' });
	}

	#foto_wartet = () => [...this.#fotos.values()].some((f) => f.zustand === 'wartet');
	/** Der Text ist oben. Wartet noch ein Foto, geht es damit weiter. */
	#fertig_gesichert() {
		if (this.#foto_wartet()) {
			this.#gescheitert(this.#foto_grund);
			return;
		}
		this.#versuche = 0;
		this.#zustand = 'gesichert';
		this.merken();
	}

	/** Eine Anfrage. false: gescheitert. Bleibt die Antwort aus, bleibt sie unterwegs. */
	async #absenden(dokument: Rezeptdokument, fertig: boolean): Promise<boolean> {
		const id = neue_id();
		const neue_version = this.#unterwegs.length > 0;
		// Erst im Gerät, dann hinaus: Stürzt der Tab dazwischen ab, weiß der nächste, dass sie ankommen konnte.
		this.#unterwegs = [...this.#unterwegs, { id, dokument }];
		this.merken();
		// Ist die Ablage blockiert, geht es trotzdem hinaus: Der Server ist dann die einzige Sicherung.
		await Promise.race([this.#schreibt, new Promise((r) => setTimeout(r, VERMERK_MS))]);
		if (this.#zu) return false;
		const a = await this.#leitung.sichern({ id, version: this.#version, dokument, fertig, neue_version });
		if (this.#zu) return false;
		// Eben ging es: Was das letzte Foto aufhielt, gilt nicht mehr.
		if (a.art === 'gesichert' || a.art === 'veraltet') this.#foto_grund = { art: 'netz' };
		if (a.art === 'gesichert') {
			this.#angenommen++;
			this.#eigener_stand(dokument, a.stand);
			return true;
		}
		if (a.art === 'veraltet') {
			const e = await this.#neuer_stand(a.stand);
			return e === null || this.#gescheitert(e);
		}
		// Ohne Antwort ist alles offen. Alles andere hat der Server gesagt, bevor er etwas tat.
		if (a.art !== 'netz') this.#unterwegs = this.#unterwegs.filter((u) => u.id !== id);
		if (a.art === 'fehlt' && this.#war_leer()) {
			const e = await this.#wieder_anlegen();
			return e === null || this.#gescheitert(e);
		}
		return this.#gescheitert(a);
	}

	/** Das Rezept gibt es nicht mehr: Unter derselben Id beginnt es neu, und alles von hier kommt hinein. null: ist angelegt. */
	async #wieder_anlegen(): Promise<Scheitern | null> {
		const a = await this.#leitung.wieder_anlegen();
		if (this.#zu) return { art: 'netz' };
		if (a.art !== 'stand') return a;
		this.#unterwegs = [];
		[this.#basis, this.#version, this.#entwurf] = [neues_dokument(), 0, true];
		this.#foto_grund = { art: 'netz' };
		// Mit dem Rezept sind auch seine Fotos weg. Was noch hier ist, geht wieder hoch.
		for (const [id, f] of this.#fotos) if (f.bytes) this.#fotos.set(id, { ...f, zustand: 'laedt' });
		const e = await this.#neuer_stand(a.stand);
		if (!e) void this.#fotos_hochladen();
		return e;
	}

	/** Behält ein gelöschtes Rezept, so wie es hier steht, als neuen Entwurf. */
	wiederherstellen(): Promise<boolean> {
		this.#uhren_aus();
		return this.#nacheinander(async () => {
			const e = await this.#wieder_anlegen();
			if (e) return this.#gescheitert(e);
			return this.#durchgang();
		});
	}

	#gescheitert(a: Scheitern): false {
		if (this.#zu) return false;
		if (a.art === 'fehlt' && this.#war_leer()) {
			// Nur aufgeräumt. Steht hier etwas, legt das nächste Sichern den Entwurf wieder an.
			this.#zustand = this.sauber ? 'gesichert' : 'offen';
			this.merken();
			clearTimeout(this.#uhr);
			if (!this.sauber) this.#uhr = setTimeout(() => void this.sichern());
			return false;
		}
		this.#fehler = a.art === 'abgelehnt' ? a.fehler : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : null;
		this.#zustand = a.art === 'netz' ? 'ohne_netz' : a.art;
		this.merken();
		clearTimeout(this.#nochmal);
		// Auch abgemeldet: Vielleicht meldet sich dieselbe Person in einem anderen Tab wieder an.
		if (a.art === 'netz' || a.art === 'abgemeldet') {
			const warten = a.art === 'abgemeldet' ? NOCHMAL_MS.at(-1) : NOCHMAL_MS[Math.min(this.#versuche++, NOCHMAL_MS.length - 1)];
			this.#nochmal = setTimeout(() => void this.wieder_da(), warten);
		}
		return false;
	}

	/* --- Ein Stand vom Server ------------------------------------------ */

	#uebernehmen(stand: Stand) {
		this.#basis = stand.dokument;
		this.#version = stand.version;
		this.#entwurf = stand.entwurf;
		this.#sicherungen = stand.sicherungen ?? [];
		this.#unterwegs = [];
	}

	/** Der Server hat genau das angenommen, was hier hinausging, und vielleicht etwas ergänzt. */
	#eigener_stand(gesendet: Rezeptdokument, stand: Stand) {
		const da = new Set(alle_fotos(stand.dokument));
		// Ein Foto, das der Server nicht mehr hat, geht noch einmal hoch.
		const fehlt = new Set(alle_fotos(gesendet).filter((id) => !da.has(id) && this.#fotos.get(id)?.bytes));
		for (const id of fehlt) this.#fotos.set(id, { ...this.#fotos.get(id)!, zustand: 'laedt' });
		const alte = new Map(gesendet.schritte.map((s) => [s.id, s.bildId]));
		const behalten = (da: string | null, war: string | null | undefined) => (war && fehlt.has(war) ? war : da);
		const nach: Rezeptdokument =
			fehlt.size === 0
				? stand.dokument
				: {
						...stand.dokument,
						bildId: behalten(stand.dokument.bildId, gesendet.bildId),
						schritte: stand.dokument.schritte.map((s) => ({ ...s, bildId: behalten(s.bildId, alte.get(s.id)) }))
					};
		this.#umziehen(gesendet, nach, false);
		this.#uebernehmen(stand);
		this.merken();
		if (fehlt.size > 0) void this.#fotos_hochladen();
	}

	/** Der Server ist weiter. Entweder war es doch diese Bearbeitung, oder jemand anderes. null: ist eingearbeitet. */
	async #neuer_stand(stand: Stand): Promise<Scheitern | null> {
		if (stand.version <= this.#version) return null;
		const nummern = new Map((stand.sicherungen ?? []).map((s) => [s.id, s.version]));
		const meine = this.#unterwegs.findLast((u) => nummern.has(u.id));
		if (meine && nummern.get(meine.id) === stand.version) {
			this.#eigener_stand(meine.dokument, stand);
			return null;
		}
		// Kam die eigene an und dann noch etwas Fremdes, gehen beide von der eigenen aus.
		return this.#fremder_stand(meine?.dokument ?? this.#basis, stand);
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
		const davor = this.#vor_fassung && zieh(this.#vor_fassung);
		this.#vor_fassung = davor && !(fremd && davor.streit) ? davor.dokument : null;
	}

	/** Jemand anderes hat gesichert. Siehe oben: beides, oder der eigene Stand wird eine Fassung. */
	async #fremder_stand(basis: Rezeptdokument, stand: Stand): Promise<Scheitern | null> {
		const meins = geputzt(this.#dok);
		const e = zusammenfuehren(basis, meins, stand.dokument);
		if (!e.streit) {
			const vorher = this.#dok;
			this.#dok = meins;
			this.#umziehen(basis, stand.dokument, true);
			this.#uebernehmen(stand);
			this.#war_fremd(vorher, stand);
			this.merken();
			return null;
		}
		for (let behalten = meins; ; ) {
			const a = await this.#behalten(this.#fassung, behalten);
			if (a) return a;
			// Solange die Anfrage lief, ging das Tippen weiter.
			const jetzt = geputzt(this.#dok);
			const vorher = this.#dok;
			const rest = gleich(jetzt, behalten) ? { dokument: stand.dokument, streit: false } : zusammenfuehren(behalten, jetzt, stand.dokument);
			if (!rest.streit) {
				this.#dok = rest.dokument;
				this.#war_fremd(vorher, stand);
				this.#dok = fotos_behalten(this.#dok, basis, behalten, this.#abgelehnte(behalten));
				break;
			}
			behalten = jetzt;
		}
		this.#verlauf_umziehen((d) => zusammenfuehren(basis, geputzt(d), stand.dokument), true);
		this.#gruppe = null;
		this.#streit = true;
		this.#verdraengt++;
		this.#fassung = neue_id();
		this.#uebernehmen(stand);
		this.merken();
		this.#sagen(`${stand.von ? `${stand.von} hat` : 'Ein anderes Gerät hat'} gerade dasselbe geändert. Dein Stand liegt unter Fassungen.`);
		return null;
	}
	/** Legt ein Dokument als Fassung ab, erst seine Fotos, dann den Text. null: ist oben. Was der Server nicht nimmt, nennt sie auch nicht. */
	async #behalten(id: string, d: Rezeptdokument): Promise<Scheitern | null> {
		await Promise.all(this.#liest);
		if (this.#zu) return { art: 'netz' };
		const seine = new Set(alle_fotos(d));
		// Wurde das Rezept inzwischen gelöscht und neu angelegt, sind auch Fotos weg, die schon oben waren. Der Server
		// ließe sie in der Fassung stillschweigend aus. Hat er sie doch noch, ändert ein zweites Mal nichts.
		for (const id of seine) {
			const f = this.#fotos.get(id);
			if (f?.bytes && f.zustand === 'da') this.#fotos.set(id, { ...f, zustand: 'laedt' });
		}
		await this.#fotos_hochladen();
		if (this.#zu) return { art: 'netz' };
		const nicht_oben = new Set([...this.#fotos].filter(([x, f]) => seine.has(x) && f.zustand !== 'da').map(([x]) => x));
		if ([...nicht_oben].some((x) => this.#fotos.get(x)!.zustand === 'wartet')) return this.#foto_grund;
		const a = await this.#leitung.behalten(id, ohne_fotos(d, nicht_oben));
		if (this.#zu) return { art: 'netz' };
		return a.art === 'gesichert' ? null : a;
	}
	/** Fotos in diesem Dokument, die der Server nicht nimmt. */
	#abgelehnte = (d: Rezeptdokument) => alle_fotos(d).filter((id) => this.#fotos.get(id)?.zustand === 'fehler');
	#war_fremd(vorher: Rezeptdokument, stand: Stand) {
		if (gleich(geputzt(vorher), geputzt(this.#dok))) return;
		this.#fremdes++;
		this.#von = stand.von ?? null;
	}

	/** Nachsehen, ob jemand anderes gesichert hat. */
	holen(): Promise<void> {
		return this.#nacheinander(async () => {
			if (this.#zu) return;
			const a = await this.#leitung.lesen();
			if (this.#zu || a.art === 'netz' || a.art === 'abgelehnt') return;
			if (a.art !== 'stand') return void this.#gescheitert(a);
			this.#foto_grund = { art: 'netz' };
			if (a.stand.version <= this.#version) {
				// Neu ist nichts, aber die Verbindung ist da.
				if (!this.sauber) await this.#durchgang();
				return;
			}
			const e = await this.#neuer_stand(a.stand);
			if (e) this.#gescheitert(e);
			else await this.#durchgang();
		});
	}

	/** Was von einer früheren Bearbeitung im Gerät lag, hochbringen. `neu`: Es fehlte oben wirklich etwas. */
	async aufholen(): Promise<{ oben: boolean; neu: boolean }> {
		// Oft kam es noch an, nur die Antwort nicht mehr: beim Neuladen gleich nach dem Tippen.
		await this.holen();
		const oben = await this.alles_oben();
		return { oben, neu: this.#angenommen > 0 };
	}

	/**
	 * Nimmt herein, was eine andere Bearbeitung nicht hochgebracht hat, als
	 * wäre es eben hier geschehen: Rückgängig nimmt es wieder zurück. Ihr
	 * Datensatz `id` geht im selben Zug, in dem es hier abgelegt ist.
	 * Widerspricht es dem, was jetzt dasteht, wird es eine Fassung. false:
	 * Dafür fehlt gerade die Verbindung.
	 */
	async hereinnehmen(id: string, g: Gemerkt, fotos: ReadonlyMap<string, Foto>): Promise<boolean> {
		await this.holen();
		return this.#nacheinander(async () => {
			const angekommen = g.unterwegs.findLast((u) => this.#sicherungen.some((s) => s.id === u.id));
			const basis = angekommen?.dokument ?? g.basis;
			const deins = geputzt(mit_offenem(g));
			const e = zusammenfuehren(basis, deins, geputzt(this.#dok));
			const neue = [...fotos.keys()].filter((x) => !this.#fotos.has(x));
			this.#fotos_aufnehmen(fotos);
			if (e.streit) {
				// Eine eigene Id: Lebt der andere Tab noch, benutzt er seine selbst, und eine Fassung überschriebe die andere.
				if (await this.#behalten(neue_id(), deins)) {
					// Es bleibt alles, wo es war.
					for (const x of neue) this.#fotos.delete(x);
					return false;
				}
				this.#sagen('Diese Änderungen passen nicht zu dem, was jetzt dasteht. Sie liegen unter Fassungen.');
			}
			this.#aufgegangen.add(id);
			this.gruppe_beenden();
			if (e.streit) {
				this.aendern((d) => fotos_behalten(d, basis, deins, this.#abgelehnte(deins)));
				this.merken();
			} else {
				this.aendern(e.dokument);
				// Auch wenn alles schon dastand, muss der Datensatz weg.
				this.merken();
			}
			void this.#fotos_hochladen();
			return true;
		});
	}

	/** Eine Fassung gilt wieder, oder sonst ein Stand vom Server. Rückgängig führt zurück. */
	ersetzen(stand: Stand) {
		this.#vor_fassung = this.#dok;
		this.#zurueck.push(this.#dok);
		this.#vor = [];
		this.#gruppe = null;
		this.#dok = stand.dokument;
		this.#uebernehmen(stand);
		this.merken();
	}

	/** Nimmt genau das zurück, auch wenn danach schon jemand getippt hat. `rueckgaengig()` nähme dann nur das Getippte. */
	fassung_zuruecknehmen = () => {
		const davor = this.#vor_fassung;
		this.#vor_fassung = null;
		this.gruppe_beenden();
		if (davor) this.aendern(davor);
	};

	async wieder_da() {
		await this.#fotos_hochladen();
		await this.sichern();
	}

	/** Die Seite geht. Was nicht oben ist, liegt danach im Gerät. */
	async schliessen(): Promise<void> {
		if (this.#zu) return;
		const zuletzt = this.#ablegen();
		this.#zu = true;
		this.#uhren_aus();
		await zuletzt;
		for (const f of this.#fotos.values()) URL.revokeObjectURL(f.url);
	}

	/** Diese Person hat sich an diesem Gerät abgemeldet, vielleicht in einem anderen Tab. Ab jetzt wird nichts mehr abgelegt und nichts mehr geschickt. */
	beenden() {
		if (this.#zu) return;
		this.#zu = true;
		this.#uhren_aus();
		this.#zustand = 'beendet';
		this.#melden();
	}

	/** Das Rezept ist gelöscht, mit Absicht: Auch im Gerät bleibt nichts davon. */
	async verwerfen(): Promise<void> {
		this.#zu = true;
		this.#uhren_aus();
		await this.#ablage.schreiben(null, new Map());
	}

	/* --- Fotos --------------------------------------------------------- */

	/** Fotos, die der Server noch nicht hat. Ein abgelehntes zählt nur, solange es jemand sieht. */
	#nicht_oben(): string[] {
		const gezeigt = new Set(alle_fotos(this.#dok));
		return [...this.#fotos].filter(([id, f]) => f.zustand !== 'da' && (f.zustand !== 'fehler' || gezeigt.has(id))).map(([id]) => id);
	}

	#foto_name(id: string): string {
		if (this.#dok.bildId === id) return 'Das Titelbild';
		const nr = this.#dok.schritte.findIndex((s) => s.bildId === id) + 1;
		return nr > 0 ? `Das Foto zu Schritt ${nr}` : 'Ein Foto';
	}

	#fotos_aufnehmen(fotos: ReadonlyMap<string, Foto>) {
		for (const [id, { bytes, typ }] of fotos)
			if (!this.#fotos.has(id)) this.#fotos.set(id, { url: URL.createObjectURL(new Blob([bytes], { type: typ })), zustand: 'laedt', typ, bytes });
	}

	/**
	 * Ein Foto an den Schritt, `null` ist das Titelbild. Es hängt sofort
	 * dort und ist gleich zu sehen. Verkleinern und Hochladen folgen, und
	 * „Fertig“ wartet auf beides.
	 */
	foto_setzen(schrittId: string | null, wie_gewaehlt: Blob) {
		const id = neue_id();
		this.#fotos.set(id, { url: URL.createObjectURL(wie_gewaehlt), zustand: 'laedt', typ: wie_gewaehlt.type || 'image/jpeg', bytes: null });
		this.aendern((d) => (schrittId === null ? { ...d, bildId: id } : schritt_aendern(d, schrittId, { bildId: id })));
		const liest: Promise<void> = this.#verkleinern(wie_gewaehlt)
			.then(async (daten) => ({ bytes: await daten.arrayBuffer(), typ: daten.type || 'image/jpeg' }))
			.then(
				(foto) => {
					this.#fotos.set(id, { ...this.#fotos.get(id)!, ...foto });
					this.#liest.delete(liest);
					this.merken();
					void this.#fotos_hochladen();
				},
				() => {
					this.#liest.delete(liest);
					this.#foto_vergessen(id);
					this.#sagen('Dieses Bild lässt sich nicht lesen.');
				}
			);
		this.#liest.add(liest);
	}
	/** Ein Bild, das keins ist, war nie da, auch nicht für Rückgängig. */
	#foto_vergessen(id: string) {
		const weg = new Set([id]);
		this.#fotos.delete(id);
		this.#dok = ohne_fotos(this.#dok, weg);
		this.#zurueck = this.#zurueck.map((d) => ohne_fotos(d, weg));
		this.#vor = this.#vor.map((d) => ohne_fotos(d, weg));
		if (this.#zurueck.length > 0 && gleich(this.#zurueck.at(-1), this.#dok)) this.#zurueck.pop();
		this.#anstossen();
	}

	foto_nochmal(id: string | null) {
		if (!id || !this.#fotos.get(id)?.bytes) return;
		this.#foto_zustand(id, 'laedt');
		void this.#fotos_hochladen();
	}
	#foto_zustand(id: string, zustand: Lokalfoto['zustand']) {
		this.#fotos.set(id, { ...this.#fotos.get(id)!, zustand });
		this.#melden();
	}

	/** Eins nach dem anderen. Ein Foto, das nicht geht, hält die übrigen nicht auf. */
	#fotos_hochladen(): Promise<void> {
		this.#laedt_hoch ??= (async () => {
			await null;
			/** In diesem Durchgang ohne Erfolg dran gewesen. Eins, das oben war und wieder fehlt, darf noch einmal. */
			const versucht = new Set<string>();
			for (;;) {
				const naechstes = [...this.#fotos].find(([id, f]) => f.bytes && (f.zustand === 'laedt' || f.zustand === 'wartet') && !versucht.has(id));
				if (!naechstes || this.#zu) break;
				const [id, { bytes, typ }] = naechstes;
				versucht.add(id);
				const a = await this.#leitung.hochladen(id, { bytes: bytes!, typ });
				if (this.#zu) break;
				this.#foto_zustand(id, a.art === 'gesichert' ? 'da' : a.art === 'abgelehnt' ? 'fehler' : 'wartet');
				if (a.art === 'gesichert') {
					versucht.delete(id);
					void this.sichern();
				} else if (a.art === 'abgelehnt') this.#sagen(`${this.#foto_name(id)} ließ sich nicht hochladen: ${a.fehler}`);
				else {
					this.#foto_grund = a;
					// Die übrigen brauchen es gar nicht erst zu versuchen.
					for (const [x, f] of this.#fotos) if (f.zustand === 'laedt' && f.bytes) this.#foto_zustand(x, 'wartet');
					void this.#nacheinander(async () => this.#gescheitert(a));
					break;
				}
			}
			// Gleich hier: Ein Foto, das von jetzt an kommt, beginnt einen neuen Durchgang.
			this.#laedt_hoch = null;
		})();
		return this.#laedt_hoch;
	}
}
