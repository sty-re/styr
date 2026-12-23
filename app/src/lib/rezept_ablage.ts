/**
 * Was vom Rezepteditor und vom Aufnehmen im Gerät liegt, solange der
 * Server es nicht bestätigt hat (2026-12-23). **Ein** Ort: IndexedDB. Ein
 * Datensatz ist eine Bearbeitung mit ihrem Dokument
 * (lib/rezept_editor.svelte.ts) oder ihren Handlungen
 * (lib/aufnahme_schlange.ts), dazu ihre Fotos. Beides wird in einer Transaktion geschrieben und gilt erst,
 * wenn die abgeschlossen ist.
 *
 * Alles, was sich in die Quere kommen kann, entscheidet sich in derselben
 * Transaktion:
 *
 * - **Abmelden** hinterlässt eine Marke je Person. Jeder Schreibvorgang
 *   liest sie zuerst. Einer, der noch lief, legt danach nichts mehr ab.
 * - **Besitz:** Jeder Datensatz trägt ein Los. Wer ihn übernimmt, tauscht
 *   es aus, und das gelingt nur einem. Schreibt der alte Besitzer noch,
 *   merkt er es und legt seinen Stand unter neuer Kennung ab.
 * - **Stempel:** Jedes Schreiben gibt dem Datensatz einen neuen. Wer etwas
 *   übernimmt oder verwirft, nennt den, den er gesehen hat. Ging es
 *   inzwischen weiter, geschieht nichts.
 *
 * Nichts hier wartet ewig. Hält ein alter Tab die Datenbank fest, sagt
 * jeder Aufruf nach kurzer Zeit, dass es nicht geht.
 */
import type { Handlungen } from './aufnahme_schlange';
import type { Ablage, Foto, Gemerkt } from './rezept_editor.svelte';
import { neue_id } from './uuid';

const NAME = 'styr-editor';
const FASSUNG = 2;
/** So lange darf das Öffnen dauern, und so lange ein Schreibvorgang. */
const OEFFNEN_MS = 2000;
const SCHREIBEN_MS = 5000;
const LAEDEN = ['bearbeitungen', 'fotos', 'abmeldungen'] as const;

export type Datensatz<S = Gemerkt> = {
	id: string;
	wer: string;
	rezept: string;
	/** Das Los des Besitzers. */
	besitz: string;
	/** Bei jedem Schreiben ein neuer. */
	stempel: string;
	/** Wann zuletzt daran geschrieben wurde. */
	wann: number;
	stand: S;
	/** Der Server nimmt es so nicht. Von selbst geht es nicht mehr hoch, der Editor bietet es an. */
	angehalten: string | null;
};
export type Irgendeiner = Datensatz<Gemerkt> | Datensatz<Handlungen>;
export const ist_aufnahme = (d: Irgendeiner): d is Datensatz<Handlungen> => 'handlungen' in d.stand;
/** Ein übernommener Datensatz, und womit es an ihm weitergeht. */
export type Uebernommen<S = Gemerkt> = { datensatz: Datensatz<S>; fotos: Map<string, Foto>; ablage: EineAblage<S> };
type Fotosatz = { schluessel: string; wer: string; id: string } & Foto;

/** `abgemeldet`: Diese Person hat sich hier inzwischen abgemeldet. `geht_nicht`: gesperrt oder kein Platz. */
export type Ablageergebnis = 'da' | 'abgemeldet' | 'geht_nicht';

const fotos_von = (id: string) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
const ergebnis = <T>(a: IDBRequest<T>): Promise<T> =>
	new Promise((gut, schlecht) => {
		a.onsuccess = () => gut(a.result);
		a.onerror = () => schlecht(a.error);
	});

class Abgemeldet extends Error {}

/** Wer nach `ms` keine Antwort hat, bekommt einen Fehler. Die Arbeit selbst läuft weiter. */
function hoechstens<T>(ms: number, arbeit: Promise<T>): Promise<T> {
	let uhr: ReturnType<typeof setTimeout>;
	return Promise.race([arbeit, new Promise<never>((_, schlecht) => (uhr = setTimeout(() => schlecht(new Error('Die Ablage antwortet nicht.')), ms)))]).finally(() => clearTimeout(uhr));
}

export class Ablagen {
	#idb: () => IDBFactory | undefined;
	#jetzt: () => number;
	#offen: Promise<IDBDatabase> | null = null;

	constructor(idb: () => IDBFactory | undefined, jetzt: () => number = Date.now) {
		this.#idb = idb;
		this.#jetzt = jetzt;
	}

	/** Ein Tab mit einer älteren Fassung lässt die Datenbank nicht los. */
	#blockiert = false;

	#oeffnen(): Promise<IDBDatabase> {
		this.#offen ??= new Promise<IDBDatabase>((gut, schlecht) => {
			const idb = this.#idb();
			if (!idb) throw new Error('Dieser Browser hat keine Ablage.');
			const a = idb.open(NAME, FASSUNG);
			a.onblocked = () => (this.#blockiert = true);
			a.onupgradeneeded = () => {
				for (const alt of [...a.result.objectStoreNames]) a.result.deleteObjectStore(alt);
				a.result.createObjectStore('bearbeitungen', { keyPath: 'id' });
				a.result.createObjectStore('fotos', { keyPath: 'schluessel' });
				a.result.createObjectStore('abmeldungen', { keyPath: 'wer' });
			};
			a.onsuccess = () => {
				this.#blockiert = false;
				const vergessen = () => (this.#offen = null);
				a.result.onclose = vergessen;
				// Eine neuere Styr-Seite will die Datenbank umbauen.
				a.result.onversionchange = () => {
					a.result.close();
					vergessen();
				};
				gut(a.result);
			};
			a.onerror = () => schlecht(a.error);
		}).catch((f) => {
			this.#offen = null;
			throw f;
		});
		// Blockiert bleibt die Anfrage stehen und gelingt, sobald der alte Tab zugeht. Bis dahin wartet niemand darauf.
		return hoechstens(this.#blockiert ? 0 : OEFFNEN_MS, this.#offen);
	}

	/** Alles oder nichts. Fertig erst, wenn der Browser den Abschluss meldet. */
	async #tun<T>(art: IDBTransactionMode, tun: (laden: (name: (typeof LAEDEN)[number]) => IDBObjectStore) => Promise<T>): Promise<T> {
		const db = await this.#oeffnen();
		return new Promise<T>((gut, schlecht) => {
			const tx = db.transaction([...LAEDEN], art);
			let wert: T;
			let fehler: unknown;
			tx.oncomplete = () => gut(wert);
			tx.onabort = () => schlecht(fehler ?? tx.error ?? new Error('Abgebrochen.'));
			tun((name) => tx.objectStore(name)).then(
				(w) => (wert = w),
				(f) => {
					fehler ??= f;
					try {
						tx.abort();
					} catch {
						// schon abgebrochen
					}
				}
			);
		});
	}

	/** Die Ablage für eine neue Bearbeitung. `umbenannt`: Jemand hat ihren Datensatz übernommen, sie heißt jetzt anders. */
	fuer<S = Gemerkt>(b: { id: string; wer: string; rezept: string }, umbenannt?: (neu: string) => void): EineAblage<S> {
		return new EineAblage((tun) => this.#tun('readwrite', tun), this.#jetzt, b, neue_id(), umbenannt);
	}

	/** Alle Datensätze dieser Person, ohne Fotos. */
	async alle(wer: string): Promise<Irgendeiner[]> {
		const alle = await this.#tun('readonly', (laden) => ergebnis(laden('bearbeitungen').getAll() as IDBRequest<Irgendeiner[]>));
		return alle.filter((d) => d.wer === wer);
	}

	/**
	 * Übernimmt einen Datensatz, so wie `alle()` ihn gezeigt hat. null:
	 * Jemand anderes war schneller, oder es ging daran weiter.
	 */
	async uebernehmen(gesehen: Pick<Datensatz, 'id' | 'stempel'>): Promise<Uebernommen | Uebernommen<Handlungen> | null> {
		const besitz = neue_id();
		const da = await this.#tun('readwrite', async (laden) => {
			const d = (await ergebnis(laden('bearbeitungen').get(gesehen.id))) as Datensatz | undefined;
			if (!d || d.stempel !== gesehen.stempel) return null;
			// Eine eigene Id für die nächste Fassung: Lebt der andere Editor noch, überschriebe sonst eine die andere.
			const datensatz = { ...d, besitz, stempel: neue_id(), stand: ist_aufnahme(d) ? d.stand : { ...d.stand, fassung: neue_id() } };
			await ergebnis(laden('bearbeitungen').put(datensatz));
			const fotos = (await ergebnis(laden('fotos').getAll(fotos_von(d.id)))) as Fotosatz[];
			return { datensatz, fotos: new Map(fotos.map(({ id, bytes, typ }) => [id, { bytes, typ }])) };
		});
		if (!da) return null;
		return { ...da, ablage: new EineAblage<any>((tun) => this.#tun('readwrite', tun), this.#jetzt, da.datensatz, besitz, undefined, da.fotos.keys()) };
	}

	/** Weg damit, wenn es noch so ist, wie `alle()` es gezeigt hat. */
	verwerfen(gesehen: Pick<Datensatz, 'id' | 'stempel'>): Promise<boolean> {
		return this.#tun('readwrite', async (laden) => {
			const d = (await ergebnis(laden('bearbeitungen').get(gesehen.id))) as Datensatz | undefined;
			if (d?.stempel !== gesehen.stempel) return false;
			await ergebnis(laden('bearbeitungen').delete(d.id));
			await ergebnis(laden('fotos').delete(fotos_von(d.id)));
			return true;
		});
	}

	/** Hat dieser Browser gar keine Ablage? Schon das Nachsehen kann gesperrt sein, dann weiß es niemand. */
	#gibt_es_nicht(): boolean {
		try {
			return !this.#idb();
		} catch {
			return false;
		}
	}

	/** Löscht alles von dieser Person und hinterlässt die Marke. false: Es ging nicht. */
	async vergessen(wer: string): Promise<boolean> {
		const loeschen = async (laden: (name: (typeof LAEDEN)[number]) => IDBObjectStore) => {
			for (const d of (await ergebnis(laden('bearbeitungen').getAll())) as Datensatz[]) {
				if (d.wer !== wer) continue;
				await ergebnis(laden('bearbeitungen').delete(d.id));
				await ergebnis(laden('fotos').delete(fotos_von(d.id)));
			}
		};
		const mit_marke = () =>
			this.#tun('readwrite', async (laden) => {
				await loeschen(laden);
				await ergebnis(laden('abmeldungen').put({ wer, wann: this.#jetzt() }));
			});
		try {
			await mit_marke();
			return true;
		} catch {
			// Vielleicht fehlte nur für die Marke der Platz. Erst löschen, dann ist welcher da.
		}
		try {
			await this.#tun('readwrite', loeschen);
		} catch {
			return this.#gibt_es_nicht();
		}
		// Passt die Marke auch jetzt nicht, kann ein offener Editor ebenso wenig noch etwas ablegen.
		await mit_marke().catch(() => {});
		return true;
	}
}

/** Die Ablage **einer** Bearbeitung. */
export class EineAblage<S = Gemerkt> implements Ablage<S> {
	#tun: <T>(tun: (laden: (name: (typeof LAEDEN)[number]) => IDBObjectStore) => Promise<T>) => Promise<T>;
	#jetzt: () => number;
	#b: { id: string; wer: string; rezept: string };
	#besitz: string;
	/** Seit wann diese Bearbeitung läuft. Eine Abmeldung danach beendet sie. */
	#seit: number;
	#umbenannt?: (neu: string) => void;
	/** Liegt unter dieser Kennung schon etwas? */
	#da: boolean;
	/** Wurde je etwas abgelegt? Sonst gibt es auch nichts wegzuräumen. */
	#benutzt: boolean;
	/** Fotos, die schon abgelegt sind. Ihre Bytes ändern sich nie. */
	#fotos: Set<string>;

	constructor(
		tun: <T>(tun: (laden: (name: (typeof LAEDEN)[number]) => IDBObjectStore) => Promise<T>) => Promise<T>,
		jetzt: () => number,
		b: { id: string; wer: string; rezept: string },
		besitz: string,
		umbenannt?: (neu: string) => void,
		fotos?: Iterable<string>
	) {
		this.#tun = tun;
		this.#jetzt = jetzt;
		this.#b = { id: b.id, wer: b.wer, rezept: b.rezept };
		this.#besitz = besitz;
		this.#seit = jetzt();
		this.#umbenannt = umbenannt;
		this.#da = this.#benutzt = fotos !== undefined;
		this.#fotos = new Set(fotos);
	}

	/**
	 * Hält den Stand samt Fotos fest, `null` räumt beides weg. `ohne`:
	 * Datensätze, die in diesem aufgegangen sind, gehen im selben Zug.
	 */
	async schreiben(stand: S | null, fotos: ReadonlyMap<string, Foto>, ohne: Iterable<string> = []): Promise<Ablageergebnis> {
		const mit_weg = [...ohne];
		if (stand === null && !this.#benutzt && mit_weg.length === 0) return 'da';
		this.#benutzt = true;
		const { wer, rezept } = this.#b;
		try {
			await hoechstens(SCHREIBEN_MS, this.#tun(async (laden) => {
				const marke = (await ergebnis(laden('abmeldungen').get(wer))) as { wann: number } | undefined;
				if (marke && marke.wann >= this.#seit) throw new Abgemeldet();
				let id = this.#b.id;
				let abgelegt = this.#fotos;
				if (this.#da) {
					const da = (await ergebnis(laden('bearbeitungen').get(id))) as Datensatz | undefined;
					if (da?.besitz !== this.#besitz) [id, abgelegt] = [neue_id(), new Set()];
				}
				for (const weg of mit_weg) {
					await ergebnis(laden('bearbeitungen').delete(weg));
					await ergebnis(laden('fotos').delete(fotos_von(weg)));
				}
				if (stand === null) {
					await ergebnis(laden('bearbeitungen').delete(id));
					await ergebnis(laden('fotos').delete(fotos_von(id)));
					return { id, abgelegt: new Set<string>(), da: false };
				}
				const satz: Datensatz<S> = { id, wer, rezept, besitz: this.#besitz, stempel: neue_id(), wann: this.#jetzt(), stand, angehalten: null };
				await ergebnis(laden('bearbeitungen').put(satz));
				for (const [foto, { bytes, typ }] of fotos)
					if (!abgelegt.has(foto)) await ergebnis(laden('fotos').put({ schluessel: `${id}/${foto}`, wer, id: foto, bytes, typ } satisfies Fotosatz));
				for (const foto of abgelegt) if (!fotos.has(foto)) await ergebnis(laden('fotos').delete(`${id}/${foto}`));
				return { id, abgelegt: new Set(fotos.keys()), da: true };
			}).then((nachher) => {
				// Auch wenn niemand mehr darauf wartet: Geschehen ist es.
				this.#fotos = nachher.abgelegt;
				this.#da = nachher.da;
				if (nachher.id !== this.#b.id) {
					this.#b.id = nachher.id;
					this.#umbenannt?.(nachher.id);
				}
			}));
			return 'da';
		} catch (f) {
			return f instanceof Abgemeldet ? 'abgemeldet' : 'geht_nicht';
		}
	}

	/** Von selbst geht dieser Datensatz nicht mehr hoch, siehe `Datensatz.angehalten`. */
	async anhalten(grund: string): Promise<void> {
		await this.#tun(async (laden) => {
			const da = (await ergebnis(laden('bearbeitungen').get(this.#b.id))) as Datensatz | undefined;
			if (da?.besitz === this.#besitz) await ergebnis(laden('bearbeitungen').put({ ...da, angehalten: grund, stempel: neue_id() }));
		}).catch(() => {});
	}
}
