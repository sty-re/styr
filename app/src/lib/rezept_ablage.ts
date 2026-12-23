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
 */
import type { Handlungen } from './aufnahme_schlange';
import type { Ablage, Foto, Gemerkt } from './rezept_editor.svelte';

const NAME = 'styr-editor';
const FASSUNG = 2;
const LAEDEN = ['bearbeitungen', 'fotos', 'abmeldungen'] as const;

export type Datensatz<S = Gemerkt> = {
	id: string;
	wer: string;
	rezept: string;
	/** Das Los des Besitzers. */
	besitz: string;
	/** Wann zuletzt daran geschrieben wurde. */
	wann: number;
	stand: S;
	/** Der Server nimmt es so nicht. Von selbst geht es nicht mehr hoch, der Editor bietet es an. */
	angehalten: string | null;
};
type Irgendeiner = Datensatz<Gemerkt> | Datensatz<Handlungen>;
export const ist_aufnahme = (d: Irgendeiner): d is Datensatz<Handlungen> => 'handlungen' in d.stand;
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

export class Ablagen {
	#idb: () => IDBFactory | undefined;
	#jetzt: () => number;
	#offen: Promise<IDBDatabase> | null = null;

	constructor(idb: () => IDBFactory | undefined, jetzt: () => number = Date.now) {
		this.#idb = idb;
		this.#jetzt = jetzt;
	}

	#oeffnen(): Promise<IDBDatabase> {
		return (this.#offen ??= new Promise<IDBDatabase>((gut, schlecht) => {
			const idb = this.#idb();
			if (!idb) throw new Error('Dieser Browser hat keine Ablage.');
			const a = idb.open(NAME, FASSUNG);
			a.onupgradeneeded = () => {
				for (const alt of [...a.result.objectStoreNames]) a.result.deleteObjectStore(alt);
				a.result.createObjectStore('bearbeitungen', { keyPath: 'id' });
				a.result.createObjectStore('fotos', { keyPath: 'schluessel' });
				a.result.createObjectStore('abmeldungen', { keyPath: 'wer' });
			};
			a.onsuccess = () => {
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
		}));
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
		return new EineAblage((tun) => this.#tun('readwrite', tun), this.#jetzt, b, crypto.randomUUID(), umbenannt);
	}

	/** Alle Datensätze dieser Person, ohne Fotos. */
	async alle(wer: string): Promise<Irgendeiner[]> {
		const alle = await this.#tun('readonly', (laden) => ergebnis(laden('bearbeitungen').getAll() as IDBRequest<Irgendeiner[]>));
		return alle.filter((d) => d.wer === wer);
	}

	/**
	 * Übernimmt einen Datensatz, den `alle()` gezeigt hat. null: Jemand
	 * anderes war schneller, oder es gibt ihn nicht mehr.
	 */
	async uebernehmen<S>(gesehen: Datensatz<S>): Promise<{ datensatz: Datensatz<S>; fotos: Map<string, Foto>; ablage: EineAblage<S> } | null> {
		const besitz = crypto.randomUUID();
		const da = await this.#tun('readwrite', async (laden) => {
			const d = (await ergebnis(laden('bearbeitungen').get(gesehen.id))) as Datensatz<S> | undefined;
			if (!d || d.besitz !== gesehen.besitz) return null;
			const datensatz = { ...d, besitz };
			await ergebnis(laden('bearbeitungen').put(datensatz));
			const fotos = (await ergebnis(laden('fotos').getAll(fotos_von(d.id)))) as Fotosatz[];
			return { datensatz, fotos: new Map(fotos.map(({ id, bytes, typ }) => [id, { bytes, typ }])) };
		});
		if (!da) return null;
		return { ...da, ablage: new EineAblage((tun) => this.#tun('readwrite', tun), this.#jetzt, da.datensatz, besitz, undefined, da.fotos.keys()) };
	}

	/** Weg damit, wenn es noch so ist, wie `alle()` es gezeigt hat. */
	verwerfen(gesehen: Irgendeiner): Promise<boolean> {
		return this.#tun('readwrite', async (laden) => {
			const d = (await ergebnis(laden('bearbeitungen').get(gesehen.id))) as Datensatz | undefined;
			if (d?.besitz !== gesehen.besitz) return false;
			await ergebnis(laden('bearbeitungen').delete(d.id));
			await ergebnis(laden('fotos').delete(fotos_von(d.id)));
			return true;
		});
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
			return !this.#idb();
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
			const nachher = await this.#tun(async (laden) => {
				const marke = (await ergebnis(laden('abmeldungen').get(wer))) as { wann: number } | undefined;
				if (marke && marke.wann >= this.#seit) throw new Abgemeldet();
				let id = this.#b.id;
				let abgelegt = this.#fotos;
				if (this.#da) {
					const da = (await ergebnis(laden('bearbeitungen').get(id))) as Datensatz | undefined;
					if (da?.besitz !== this.#besitz) [id, abgelegt] = [crypto.randomUUID(), new Set()];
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
				const satz: Datensatz<S> = { id, wer, rezept, besitz: this.#besitz, wann: this.#jetzt(), stand, angehalten: null };
				await ergebnis(laden('bearbeitungen').put(satz));
				for (const [foto, { bytes, typ }] of fotos)
					if (!abgelegt.has(foto)) await ergebnis(laden('fotos').put({ schluessel: `${id}/${foto}`, wer, id: foto, bytes, typ } satisfies Fotosatz));
				for (const foto of abgelegt) if (!fotos.has(foto)) await ergebnis(laden('fotos').delete(`${id}/${foto}`));
				return { id, abgelegt: new Set(fotos.keys()), da: true };
			});
			this.#fotos = nachher.abgelegt;
			this.#da = nachher.da;
			if (nachher.id !== this.#b.id) {
				this.#b.id = nachher.id;
				this.#umbenannt?.(nachher.id);
			}
			return 'da';
		} catch (f) {
			return f instanceof Abgemeldet ? 'abgemeldet' : 'geht_nicht';
		}
	}

	/** Von selbst geht dieser Datensatz nicht mehr hoch, siehe `Datensatz.angehalten`. */
	async anhalten(grund: string): Promise<void> {
		await this.#tun(async (laden) => {
			const da = (await ergebnis(laden('bearbeitungen').get(this.#b.id))) as Datensatz | undefined;
			if (da?.besitz === this.#besitz) await ergebnis(laden('bearbeitungen').put({ ...da, angehalten: grund }));
		}).catch(() => {});
	}
}
