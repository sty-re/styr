/**
 * Was im Gerät liegt, solange es nicht am Server ist, und wem es gehört
 * (2026-12-23). Gemeinsam für den Rezepteditor (lib/rezept_leitung.ts) und
 * das Aufnehmen beim Kochen (lib/aufnahme_schlange.ts).
 *
 * Abgelegt wird je **Bearbeitung**: eine Person, ein Rezept, eine offene
 * Seite. Zwei Tabs fassen die Ablage des anderen nicht an, zwei Personen an
 * einem Gerät ebenso. Ob es eine Bearbeitung noch gibt, sagt eine Sperre
 * des Browsers (Web Locks), die ihre Seite hält: Sie fällt auch, wenn der
 * Tab abstürzt. Dann gehört, was sie zurückließ, dem Nachholen.
 */
import { am_netz, offline } from './netz';
import { pfad } from './pfad';

export type Bearbeitung = { wer: string; rezept: string; id: string };

/* --- Anfragen --------------------------------------------------------- */

/** Warum etwas nicht hinauskam. `abgemeldet`: Die Sitzung gilt nicht mehr. */
export type Scheitern =
	| { art: 'netz' }
	| { art: 'abgemeldet' }
	/** Das Rezept gibt es nicht mehr. */
	| { art: 'fehlt' }
	/** Der Server nimmt es so nicht, mit einem Satz dazu. */
	| { art: 'abgelehnt'; fehler: string };

const GEDULD_MS = 15_000;

/** `wer` geht mit: Ist inzwischen jemand anderes angemeldet, nimmt der Server nichts an. */
export function anfragen_fuer(wer: string, bereich: string) {
	const adresse = pfad(bereich);
	/**
	 * Eine Anfrage und ihre Antwort als JSON. Zählt nur, wenn sie von Styr
	 * selbst kommt: Eine Umleitung zur Anmeldung, die Seite eines Proxys oder
	 * sonst etwas mit Status 200 bestätigt nichts.
	 */
	const fragen = async (weg: string, init: RequestInit = {}, geduld = GEDULD_MS): Promise<{ status: number; inhalt: unknown } | Scheitern> => {
		if (offline()) return { art: 'netz' };
		try {
			const a = await fetch(`${adresse}${weg}`, {
				signal: AbortSignal.timeout(geduld),
				...init,
				headers: { accept: 'application/json', 'x-styr-person': wer, ...init.headers }
			});
			const ist_json = a.headers.get('content-type')?.startsWith('application/json') ?? false;
			if (a.status === 401 || (a.redirected && !ist_json)) return { art: 'abgemeldet' };
			if (a.status === 404) return { art: 'fehlt' };
			if (a.status === 413) return { art: 'abgelehnt', fehler: 'Das ist zu groß.' };
			// Ein Server, der gerade neu startet, oder etwas dazwischen, das nicht Styr ist.
			if (a.status >= 500 || !ist_json) return { art: 'netz' };
			const inhalt = await a.json();
			if (a.ok || a.status === 409) return { status: a.status, inhalt };
			const satz = inhalt?.fehler ?? inhalt?.message;
			return { art: 'abgelehnt', fehler: typeof satz === 'string' ? satz : 'Das ließ sich nicht sichern.' };
		} catch (f) {
			// Abgebrochen, zu langsam oder eine halbe Antwort: Es ist offen, ob es ankam. Noch einmal schadet nie.
			if (am_netz(f) || f instanceof SyntaxError || f instanceof DOMException) return { art: 'netz' };
			throw f;
		}
	};
	return fragen;
}

/* --- Ablage ------------------------------------------------------------ */

/** Ein Fach in IndexedDB. Die Schlüssel sind Wege: `<datenbank>/<person>/<rezept>/<bearbeitung>/…`. */
export function fach(name: string, laden: string) {
	let datenbank: Promise<IDBDatabase> | null = null;
	const oeffnen = () =>
		(datenbank ??= new Promise<IDBDatabase>((fertig, fehler) => {
			const a = indexedDB.open(name, 1);
			a.onupgradeneeded = () => a.result.createObjectStore(laden);
			a.onsuccess = () => fertig(a.result);
			a.onerror = () => fehler(a.error);
		}).catch((f) => {
			datenbank = null;
			throw f;
		}));
	return {
		async tun<T>(art: IDBTransactionMode, tun: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
			const s = (await oeffnen()).transaction(laden, art).objectStore(laden);
			return new Promise((fertig, fehler) => {
				const a = tun(s);
				a.onsuccess = () => fertig(a.result);
				a.onerror = () => fehler(a.error);
			});
		},
		/** Alle Schlüssel, die mit diesem Weg beginnen. */
		darunter: (weg: string) => IDBKeyRange.bound(`${weg}/`, `${weg}/\uffff`)
	};
}

/** Wann sich diese Person hier zuletzt abgemeldet hat. Eine Seite, die noch offen steht, legt danach nichts mehr ab. */
const abgemeldet_marke = (wer: string) => `styr-editor-abgemeldet/${wer}`;
export function abgemeldet_seit(wer: string, seit: number): boolean {
	try {
		return Number(localStorage.getItem(abgemeldet_marke(wer)) ?? 0) >= seit;
	} catch {
		return false;
	}
}
export function abmelden_merken(wer: string) {
	try {
		localStorage.setItem(abgemeldet_marke(wer), String(Date.now()));
	} catch {
		// kein Speicher
	}
}

/* --- Wem gehört eine Bearbeitung? -------------------------------------- */

/** In diesem Tab offen, für Browser ohne Web Locks. */
const hier_offen = new Set<string>();
const sperre = (id: string) => `styr-editor/${id}`;
const sperren = () => (typeof navigator === 'undefined' ? undefined : navigator.locks);

/** Hält die Bearbeitung für diesen Tab fest, bis zum Aufruf der Antwort. */
export function festhalten({ id }: Bearbeitung): () => void {
	hier_offen.add(id);
	let los = () => {};
	const zu_ende = new Promise<void>((fertig) => (los = fertig));
	void sperren()?.request(sperre(id), () => zu_ende);
	return () => {
		hier_offen.delete(id);
		los();
	};
}

/** Auf diese Bearbeitungen in anderen Tabs wartet dieser schon. */
const wartet = new Set<string>();

/**
 * Tut etwas mit einer Bearbeitung, die niemand mehr offen hat. Hat ein
 * anderer Tab sie noch, kommt `spaeter`, sobald er zugeht: Beim Neuladen
 * hält die alte Seite ihre Sperre noch einen Moment.
 */
export async function verwaist({ id }: Bearbeitung, tun: () => Promise<void>, spaeter: () => void) {
	if (hier_offen.has(id)) return;
	hier_offen.add(id);
	try {
		const s = sperren();
		if (!s) return await tun();
		const frei = await s.request(sperre(id), { ifAvailable: true }, async (haelt) => {
			if (haelt) await tun();
			return !!haelt;
		});
		if (frei || wartet.has(id)) return;
		wartet.add(id);
		void s.request(sperre(id), () => void wartet.delete(id)).then(spaeter);
	} finally {
		hier_offen.delete(id);
	}
}
