/**
 * Ein Browser aus Pappe für den Rezepteditor: IndexedDB, Web Locks und
 * `fetch`, dazu ein Server, der sich verhält wie der echte. Mehrere Tabs
 * teilen sich eine Datenbank und die Sperren, wie im richtigen Browser.
 *
 * Nachgebaut ist, worauf es ankommt: Schreibende Transaktionen laufen
 * nacheinander, alles oder nichts, gültig erst mit `complete`. Reicht der
 * Platz nicht, bricht die ganze Transaktion ab. **Ein Tab kann abstürzen:**
 * Dann erfährt er nichts mehr, was nicht abgeschlossen ist, geht verloren,
 * und seine Sperren fallen.
 */
import { abschluss, anwenden, AufnahmeFehler, benennen_id, doppeltes_benennen, doppeltes_gewicht, lage_richten, neue_lage, OHNE_INHALT, SCHON_EINGETRAGEN, type Aufnahme, type Aufnahmelage, type Handlung } from '#lib/aufnahme';
import { nachtrag_einfuegen } from '#lib/aufnahme_schlange';
import { abweichungen_uebernehmen, gemessenes_einsetzen, vergleich_stand, vergleichen, type Vorlage } from '#lib/aufnahme_vergleich';
import { zusammenfuehren } from '#lib/rezept_abgleich';
import { rezept_leer } from '#lib/rezept_bearbeiten';
import { alle_fotos, alle_zutaten, neues_dokument, type Rezeptdokument } from '#lib/rezept_dokument';
import type { Stand } from '#lib/rezept_editor.svelte';
import { seite_im } from '#lib/rezept_leitung';

export const kopie = <T>(x: T): T => structuredClone(x);
const spaeter = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

/* --- IndexedDB ------------------------------------------------------------ */

type Laden = { schluessel: string; inhalt: Map<string, unknown> };
export class Bereich {
	constructor(
		readonly von: string,
		readonly bis: string
	) {}
	static bound = (von: string, bis: string) => new Bereich(von, bis);
}
const trifft = (wo: string | Bereich, k: string) => (typeof wo === 'string' ? k === wo : k >= wo.von && k <= wo.bis);
const groesse = (x: unknown): number =>
	x instanceof ArrayBuffer ? x.byteLength : x && typeof x === 'object' ? Object.values(x).reduce((s: number, y) => s + groesse(y), 0) : String(x).length;

export class Datenbank {
	laeden = new Map<string, Laden>();
	/** Bytes, die hineinpassen. */
	platz = Infinity;
	gesperrt = false;
	/** Lesen geht, jedes Schreiben bricht ab. */
	nur_lesen = false;
	/** Ein Tab mit einer älteren Fassung hält sie fest: Wer sie neu öffnet, kommt nicht hinein, bis der zugeht (`loslassen()`). */
	blockiert = false;
	#davor: (() => void)[] = [];
	loslassen() {
		this.blockiert = false;
		for (const f of this.#davor.splice(0)) f();
	}
	/** Wie lange ein Abschluss dauert. */
	dauer = () => 1;
	#kette: Promise<unknown> = Promise.resolve();

	alles<T = any>(laden: string): T[] {
		return [...(this.laeden.get(laden)?.inhalt.values() ?? [])] as T[];
	}

	fuer(tab: { tot: boolean }): IDBFactory {
		const anfrage = (tun: (a: any) => void) => {
			const a: any = { onsuccess: null, onerror: null, result: undefined, error: null };
			queueMicrotask(() => !tab.tot && tun(a));
			return a;
		};
		const db: any = {
			get objectStoreNames() {
				return [];
			},
			createObjectStore: (name: string, { keyPath }: { keyPath: string }) => void this.laeden.set(name, { schluessel: keyPath, inhalt: new Map() }),
			close() {},
			transaction: (_: string[], art: string) => this.#transaktion(tab, art === 'readwrite')
		};
		return {
			open: () =>
				anfrage((a) => {
					if (this.gesperrt) {
						a.error = new DOMException('gesperrt', 'InvalidStateError');
						return a.onerror?.();
					}
					const auf = () => {
						if (tab.tot) return;
						a.result = db;
						if (this.laeden.size === 0) a.onupgradeneeded?.();
						a.onsuccess?.();
					};
					if (!this.blockiert) return auf();
					this.#davor.push(auf);
					a.onblocked?.();
				})
		} as unknown as IDBFactory;
	}

	#transaktion(tab: { tot: boolean }, schreibt: boolean) {
		const tx: any = { oncomplete: null, onabort: null, error: null };
		/** Was diese Transaktion ändert, bis zum Abschluss nur hier. `undefined`: gelöscht. */
		const neu = new Map<string, Map<string, unknown>>();
		const reihe: (() => void)[] = [];
		let abgebrochen = false;
		const sicht = (name: string) => new Map([...this.laeden.get(name)!.inhalt, ...(neu.get(name) ?? [])]);
		const setzen = (name: string, k: string, v: unknown) => {
			if (!neu.has(name)) neu.set(name, new Map());
			neu.get(name)!.set(k, v);
		};
		const anfrage = (tun: () => unknown) => {
			const a: any = { onsuccess: null, onerror: null, result: undefined, error: null };
			reihe.push(() => {
				if (abgebrochen) return;
				a.result = tun();
				a.onsuccess?.();
			});
			return a;
		};
		tx.abort = () => (abgebrochen = true);
		tx.objectStore = (name: string) => {
			const { schluessel } = this.laeden.get(name)!;
			const finden = (wo?: string | Bereich) => [...sicht(name)].filter(([k, v]) => v !== undefined && (wo === undefined || trifft(wo, k))).map(([, v]) => kopie(v));
			return {
				get: (k: string) => anfrage(() => finden(k)[0]),
				getAll: (wo?: Bereich) => anfrage(() => finden(wo)),
				put: (v: any) => {
					// Der Browser kopiert beim Aufruf, nicht erst beim Schreiben.
					const wert = kopie(v);
					return anfrage(() => setzen(name, wert[schluessel], wert));
				},
				delete: (wo: string | Bereich) => anfrage(() => [...sicht(name).keys()].filter((k) => trifft(wo, k)).forEach((k) => setzen(name, k, undefined)))
			};
		};
		const lauf = async () => {
			for (;;) {
				// So lange Anfragen kommen, ist die Transaktion offen. Danach schließt sie der Browser.
				for (let still = 0; still < 20 && reihe.length === 0; still++) await Promise.resolve();
				const naechste = reihe.shift();
				if (!naechste || tab.tot) break;
				naechste();
				await Promise.resolve();
			}
			if (schreibt && !tab.tot && !abgebrochen) await spaeter(this.dauer());
			// Stürzt der Tab vor dem Abschluss ab, ist nichts davon geschehen.
			if (tab.tot) return;
			if (!abgebrochen && neu.size > 0) {
				const danach = new Map([...this.laeden].map(([n, l]) => [n, new Map([...sicht(n)].filter(([, v]) => v !== undefined))]));
				const vorher = [...this.laeden.values()].reduce((s, l) => s + groesse([...l.inhalt.values()]), 0);
				const nachher = [...danach.values()].reduce((s, l) => s + groesse([...l.values()]), 0);
				if (this.nur_lesen || (nachher > this.platz && nachher > vorher)) {
					abgebrochen = true;
					tx.error = new DOMException('voll', 'QuotaExceededError');
				} else for (const [n, l] of danach) this.laeden.get(n)!.inhalt = l;
			}
			await Promise.resolve();
			if (abgebrochen) tx.onabort?.();
			else tx.oncomplete?.();
		};
		if (schreibt) this.#kette = this.#kette.then(lauf, lauf);
		else void this.#kette.then(lauf, lauf);
		return tx;
	}
}

/* --- Web Locks -------------------------------------------------------------- */

export class Sperren {
	#gehalten = new Map<string, { tab: { tot: boolean }; frei: () => void }>();
	#warten: { name: string; tab: { tot: boolean }; dran: () => void }[] = [];

	fuer(tab: { tot: boolean }) {
		const nehmen = async (name: string, tun: (s: unknown) => unknown) => {
			let frei = () => {};
			this.#gehalten.set(name, { tab, frei: () => frei() });
			const zu = new Promise<void>((r) => (frei = r));
			void zu.then(() => this.#weiter(name));
			try {
				return await tun({ name });
			} finally {
				if (!tab.tot) this.#gehalten.get(name)?.frei();
			}
		};
		return {
			request: async (name: string, a: any, b?: any) => {
				const tun = b ?? a;
				await Promise.resolve();
				if (this.#gehalten.has(name)) {
					if (b && a.ifAvailable) return tun(null);
					await new Promise<void>((dran) => this.#warten.push({ name, tab, dran }));
				}
				return nehmen(name, tun);
			},
			query: async () => ({ held: [...this.#gehalten.keys()].map((name) => ({ name })), pending: [] })
		} as unknown as Pick<LockManager, 'request' | 'query'>;
	}
	#weiter(name: string) {
		this.#gehalten.delete(name);
		this.#warten = this.#warten.filter((w) => !w.tab.tot);
		const i = this.#warten.findIndex((w) => w.name === name);
		if (i >= 0) this.#warten.splice(i, 1)[0].dran();
	}
	/** Ein abgestürzter Tab hält nichts mehr. */
	fallen(tab: { tot: boolean }) {
		for (const s of [...this.#gehalten.values()]) if (s.tab === tab) s.frei();
	}
}

/* --- Server ------------------------------------------------------------------ */

/** Was hinter der Leitung antwortet. */
export interface Annahme {
	annehmen(weg: string, init: RequestInit, wer: string): Response | Promise<Response>;
}
const json = (x: unknown, status = 200, von_styr = true) =>
	new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json', ...(von_styr ? { 'x-styr': '1' } : {}) } });
export const seite_html = (status = 200) => new Response('<html>', { status, headers: { 'content-type': 'text/html' } });

/** Ein Rezept auf dem Server. Er prüft Version und Person, kennt nur Fotos, die er hat, und zählt mit, was ankam. */
export class Server implements Annahme {
	stand: Required<Stand>;
	/** Leere Entwürfe, die mit „+“ entstanden sind. */
	entwuerfe = new Set<string>();
	/** Unter welcher Id jemand eine Variante wollte, der Reihe nach. */
	varianten: string[] = [];
	/** Wer zuletzt gesichert hat. */
	geaendert_von: string | null = null;
	fassungen = new Map<string, { dokument: Rezeptdokument; wer: string }>();
	fotos = new Map<string, { bytes: ArrayBuffer; wer: string }>();
	geloescht = false;
	/** Stand in diesem Entwurf je etwas? Wenn nicht, ist Löschen bloß Aufräumen. */
	je_etwas: boolean;
	/** Was ihn erreicht hat, in der Reihenfolge. */
	anfragen: { was: string; wer: string }[] = [];
	/** Bei jedem Entwurf, der ein Rezept wird: was veröffentlicht wurde. */
	veroeffentlicht: { wer: string; sicherung: string; dokument: Rezeptdokument }[] = [];
	/** Meldet jede angenommene Sicherung mit der Version, die sie ergab. */
	bei_annahme = (_sicherung: string, _version: number) => {};
	/** Läuft an diesem Entwurf eine Aufnahme beim Kochen? */
	aufnahme: Aufnahmelage | null = null;
	/** Jede Handlung, die zählte, in dieser Reihenfolge. Ohne `vorher` lässt sie sich nicht (mehr) zurücknehmen. */
	handlungen: { id: string; was: string; gewogen?: number; vorher?: Aufnahme; nachher?: Rezeptdokument }[] = [];
	/** Dieselben von früher, als es das Rezept schon einmal gab. */
	fruehere: Server['handlungen'][] = [];
	/** Rückgängig, zu dem es nichts mehr zurückzunehmen gab, und „Beenden“ nach dem Ende. */
	ohne_wirkung = new Set<string>();
	/** Kam einzeln erst nach dem Ende. Eingetragen ist es nicht, das Gerät schickt es noch einmal zusammen mit dem Rest. */
	danach = new Set<string>();
	/** Nachkochen: das Rezept, von dem dieser Entwurf die Kopie ist, mit seinen Fassungen. */
	original: { id: string; version: number; dokument: Rezeptdokument; vorlage: Vorlage; fassungen: Rezeptdokument[] } | null = null;
	/** Übernommen oder verworfen: wo es weitergeht, und was bis dahin zählte. */
	vorbei: { ziel: string | null; ids: Set<string> } | null = null;
	/** Meldet jedes gelungene Übernehmen und Verwerfen, bevor der Entwurf weg ist. `mit` null: verworfen, weil nichts anders war. */
	bei_ende = (_a: Aufnahme, _vorher: Rezeptdokument, _nachher: Rezeptdokument, _mit: Set<string> | null) => {};
	/** Meldet, was eine Handlung am Rezept geändert hat. */
	bei_handlung = (_vorher: Rezeptdokument, _nachher: Rezeptdokument) => {};
	/** Meldet jeden Nachtrag, bevor etwas geschieht. */
	bei_nachtrag = (_n: { dokument: Rezeptdokument; ids: string[] }) => {};
	#zuletzt_aufnahme = false;
	/** Fotos, die er nicht nimmt. */
	nimmt_nicht = (_: string) => false;

	constructor(
		readonly rezept: string,
		dokument: Rezeptdokument,
		entwurf = false
	) {
		this.je_etwas = !rezept_leer(dokument);
		this.stand = { version: 1, entwurf, dokument: kopie(dokument), von: null, sicherungen: [] };
	}

	antwort(wer: string, status = 200) {
		return json({ ...this.stand, von: this.geaendert_von === wer ? null : this.geaendert_von }, status);
	}

	sichern(n: { id?: string; version: number; dokument: Rezeptdokument; fertig?: boolean; neue_version?: boolean }, wer: string): 'veraltet' | 'gesichert' {
		if (n.version !== this.stand.version) return 'veraltet';
		const d = this.#mit_fotos(n.dokument);
		// Lebensmittel zuordnen, mit dem Namen, den es schon hat.
		for (const z of alle_zutaten(d)) if (!z.lebensmittelId) Object.assign(z, { lebensmittelId: crypto.randomUUID(), name: z.name === 'Zwiebel' ? 'Zwiebeln' : z.name });
		const entwurf = this.stand.entwurf && !n.fertig;
		if (JSON.stringify(d) === JSON.stringify(this.stand.dokument) && entwurf === this.stand.entwurf && !n.neue_version) return 'gesichert';
		if (this.stand.entwurf && !entwurf) this.veroeffentlicht.push({ wer, sicherung: n.id ?? '', dokument: kopie(d) });
		const version = this.stand.version + 1;
		this.#zuletzt_aufnahme = false;
		this.stand = { version, entwurf, dokument: d, von: null, sicherungen: n.id ? [...this.stand.sicherungen, { id: n.id, version }].slice(-20) : this.stand.sicherungen };
		this.geaendert_von = wer;
		this.je_etwas ||= !rezept_leer(d) || !entwurf;
		if (n.id) this.bei_annahme(n.id, version);
		return 'gesichert';
	}

	/** Ein Foto, das er nicht hat, nennt er auch nicht. */
	#mit_fotos(dokument: Rezeptdokument): Rezeptdokument {
		const d = kopie(dokument);
		const da = (b: string | null) => (b && this.fotos.has(b) ? b : null);
		d.bildId = da(d.bildId);
		for (const s of d.schritte) s.bildId = da(s.bildId);
		return d;
	}

	/* Aufnehmen: dieselben Regeln wie lib/server/aufnahme.ts, mit derselben Funktion `anwenden()`. */

	#aufnahme_sichern(a: Aufnahme, wer: string, fertig = false) {
		const vorher = kopie(this.stand.dokument);
		// Hat zuletzt jemand im Editor geschrieben, bleibt dessen Stand als Fassung.
		if (!this.#zuletzt_aufnahme && this.geaendert_von) this.fassungen.set(crypto.randomUUID(), { dokument: vorher, wer: this.geaendert_von });
		this.sichern({ version: this.stand.version, dokument: a.dokument, fertig }, wer);
		this.#zuletzt_aufnahme = true;
		this.aufnahme = fertig ? null : lage_richten(this.stand.dokument, a.lage);
		this.bei_handlung(vorher, this.stand.dokument);
	}
	#handeln(n: any, wer: string): { was?: string | null; spaet?: boolean } {
		const wann = Date.now() - n.her_ms;
		const a = { dokument: kopie(this.stand.dokument), lage: this.aufnahme! };
		if (n.art === 'fertig') {
			if (this.aufnahme) this.#aufnahme_sichern({ ...a, dokument: abschluss(this.original ? gemessenes_einsetzen(a.dokument, this.original.vorlage.dokument, a.lage) : a.dokument) }, wer, true);
			return {};
		}
		if (n.art === 'uebernehmen' || n.art === 'verwerfen') return this.#beenden(n, a);
		if (n.art === 'nachtrag') return this.#nachtragen(n, wer);
		const schon = this.handlungen.find((h) => h.id === n.id);
		if (schon) return { was: schon.was, spaet: schon.was === 'zu spät' };
		if (n.art === 'zurueck') {
			const h = this.aufnahme && this.handlungen.findLast((x) => x.vorher);
			const e = h && zusammenfuehren(h.nachher!, h.vorher!.dokument, a.dokument);
			if (!h || (h.id !== n.ziel && h.id !== benennen_id(n.ziel)) || !e || e.streit) {
				this.ohne_wirkung.add(n.id);
				return { was: null };
			}
			this.handlungen.push({ id: n.id, was: h.was });
			this.#aufnahme_sichern({ dokument: e.dokument, lage: { ...h.vorher!.lage, tara: h.gewogen ? { nr: a.lage.tara.nr + 1, g: -h.gewogen } : a.lage.tara, gewogen: { ...a.lage.gewogen, ...h.vorher!.lage.gewogen }, statt: { ...a.lage.statt, ...h.vorher!.lage.statt } } }, wer);
			delete h.vorher;
			return { was: h.was };
		}
		const { id, her_ms: _, ...h } = n;
		if (this.aufnahme) {
			if (h.art === 'wiegen' && h.tara_nr !== undefined && h.tara_nr !== a.lage.tara.nr) {
				const vorher = doppeltes_gewicht(a, h, id);
				this.aufnahme = vorher.lage;
				const n = this.handlungen.some((x) => x.id === benennen_id(id)) ? null : doppeltes_benennen(vorher, h, id, wann);
				if (n) {
					this.#aufnahme_sichern(n, wer);
					this.handlungen.push({ id: benennen_id(id), was: n.was, vorher: kopie(vorher), nachher: kopie(this.stand.dokument) });
				}
				throw new AufnahmeFehler(SCHON_EINGETRAGEN);
			}
			const neu = anwenden(a, h as Handlung, id, wann);
			this.#aufnahme_sichern(neu, wer);
			this.handlungen.push({ id, was: neu.was, gewogen: h.art === 'wiegen' ? h.g : undefined, vorher: kopie(a), nachher: kopie(this.stand.dokument) });
			return {};
		}
		(OHNE_INHALT.includes(h.art) ? this.ohne_wirkung : this.danach).add(id);
		return {};
	}
	/** Wie `aufnahme_nachtragen()`. */
	#nachtragen(n: { dokument: Rezeptdokument; basis: Rezeptdokument; ids: string[]; fassung: string }, wer: string) {
		if (this.aufnahme) return {};
		this.bei_nachtrag(n);
		const offen = n.ids.filter((id) => !this.handlungen.some((h) => h.id === id));
		if (offen.length === 0) return { spaet: this.handlungen.some((h) => h.was === 'zu spät' && n.ids.includes(h.id)) };
		const { entwurf } = this.stand;
		const e = entwurf ? nachtrag_einfuegen(n, kopie(this.stand.dokument)) : null;
		this.bei_handlung(n.basis, n.dokument);
		if (e) {
			this.#aufnahme_sichern({ dokument: e.dokument, lage: neue_lage('neu') }, wer);
			this.aufnahme = null;
		}
		if (!e || e.streit) {
			const schon = this.fassungen.get(n.fassung);
			if (schon) this.bei_handlung(schon.dokument, n.dokument);
			this.fassungen.set(n.fassung, { dokument: this.#mit_fotos(n.dokument), wer });
		}
		for (const id of offen) this.handlungen.push({ id, was: e ? 'nachgetragen' : 'zu spät' });
		return { spaet: !e || e.streit };
	}
	/** Wie `vergleich()`. */
	#vergleich(a: Aufnahme) {
		const o = this.original;
		if (!o || a.lage.phase !== 'durchsehen') return null;
		const zeilen = vergleichen(o.dokument, a, o.vorlage);
		return { zeilen, stand: vergleich_stand(o.version, this.stand.version, zeilen) };
	}
	/** Wie `aufnahme_uebernehmen()` und `aufnahme_verwerfen()`. */
	#beenden(n: { art: string; mit?: string[]; stand?: string; nur_leer?: boolean; nur_gleich?: boolean }, a: Aufnahme) {
		if (!this.aufnahme) return {};
		const v = this.#vergleich(a);
		const o = this.original!;
		if (n.art === 'uebernehmen') {
			if (!v || n.stand !== v.stand) throw new AufnahmeFehler('Inzwischen hat sich etwas geändert.');
			const fotos = new Map(alle_fotos(a.dokument).map((id) => [id, a.lage.herkunft[id] ?? `kopie:${id}`]));
			const vorher = o.dokument;
			o.fassungen.push(vorher);
			o.dokument = abweichungen_uebernehmen(vorher, a, o.vorlage, new Set(n.mit), fotos);
			o.version++;
			this.bei_ende(a, vorher, o.dokument, new Set(n.mit));
		} else if (n.nur_gleich) {
			if (!v || v.zeilen.length > 0) return {};
			this.bei_ende(a, o.dokument, o.dokument, null);
		}
		const ids = new Set(this.handlungen.map((h) => h.id));
		this.loeschen();
		this.vorbei = { ziel: o?.id ?? null, ids };
		return {};
	}
	#aufnehmen(url: URL, init: RequestInit, wer: string): Response {
		let mehr = {};
		if (init.method === 'POST') {
			let n;
			if (url.pathname.endsWith('/foto')) {
				const q = Object.fromEntries(url.searchParams) as Record<string, string>;
				if (this.nimmt_nicht(q.id)) return json({ message: 'Das ist kein Bild.' }, 415);
				if (!this.fotos.has(q.id)) this.fotos.set(q.id, { bytes: kopie(init.body as ArrayBuffer), wer });
				n = { ...q, art: 'foto', bild: q.id, her_ms: Number(q.her_ms) };
			} else n = JSON.parse(String(init.body));
			try {
				mehr = this.#handeln(n, wer);
			} catch (f) {
				if (f instanceof AufnahmeFehler) return json({ fehler: f.message, ...(f.message === SCHON_EINGETRAGEN && this.aufnahme ? { sicht: this.sicht() } : {}) }, 409);
				throw f;
			}
		}
		return json(this.aufnahme ? { sicht: this.sicht(), ...mehr } : { ende: this.geloescht ? this.vorbei!.ziel : this.rezept, ...mehr });
	}
	/** Beginnt eine Aufnahme in diesem Entwurf. */
	aufnehmen() {
		const { version, dokument } = this.stand;
		this.sichern({ version, dokument: { ...dokument, schritte: dokument.schritte.map((s) => ({ ...s, dauer_gemessen_s: 0 })) } }, this.geaendert_von ?? '');
		this.aufnahme = neue_lage('neu');
	}
	/** Wie `aufnahme_sicht()`. */
	sicht(): any {
		const { jetzt: j, nebenbei, ...lage } = this.aufnahme!;
		const lauf = (x: { schritt: string; beginn: number | null }) => ({ schritt: x.schritt, gelaufen_ms: x.beginn === null ? null : Date.now() - x.beginn });
		const h = this.handlungen.findLast((x) => x.vorher);
		const v = this.#vergleich({ dokument: this.stand.dokument, lage: this.aufnahme! });
		const geht = h && !zusammenfuehren(h.nachher!, h.vorher!.dokument, this.stand.dokument).streit;
		return kopie({
			rezeptId: this.rezept, version: this.stand.version, dokument: this.stand.dokument, lage, jetzt: j && lauf(j), nebenbei: nebenbei.map(lauf),
			zurueck: geht ? { id: h.id, was: h.was } : null, vorschlaege: [], verben: [], abweichungen: v?.zeilen ?? [], abweichungen_stand: v?.stand ?? null
		});
	}

	/** Übernommen oder verworfen: Was schon zählte, und was nichts einträgt, ist damit erledigt. Alles andere behält das Gerät. */
	#weiss_noch(url: URL, init: RequestInit): boolean {
		if (!this.vorbei || !url.pathname.includes('/aufnehmen/')) return false;
		if (init.method !== 'POST') return true;
		const n = url.pathname.endsWith('/foto') ? { art: 'foto', id: url.searchParams.get('id')! } : JSON.parse(String(init.body));
		if (OHNE_INHALT.includes(n.art)) this.ohne_wirkung.add(n.id);
		return ['uebernehmen', 'verwerfen', 'fertig', ...OHNE_INHALT].includes(n.art) || (n.art === 'nachtrag' ? n.ids : [n.id]).every((id: string) => this.vorbei!.ids.has(id));
	}

	/** Mit dem Rezept gehen seine Fotos und Fassungen. */
	loeschen() {
		this.geloescht = true;
		this.fotos.clear();
		this.fassungen.clear();
		this.aufnahme = null;
		this.fruehere.push(this.handlungen);
		this.handlungen = [];
	}
	wieder_anlegen() {
		this.geloescht = this.je_etwas = false;
		this.stand = { version: Math.floor(Date.now() / 1000), entwurf: true, dokument: neues_dokument(), von: null, sicherungen: [] };
		this.geaendert_von = null;
	}

	/** Jemand anderes sichert. */
	fremd(wie: (d: Rezeptdokument) => Rezeptdokument, wer = 'Clara') {
		this.sichern({ version: this.stand.version, dokument: wie(kopie(this.stand.dokument)) }, wer);
	}

	annehmen(weg: string, init: RequestInit, wer: string): Response {
		const url = new URL(weg, 'http://styr.test');
		const was = url.pathname.split('/').at(-1)!;
		const method = init.method ?? 'GET';
		this.anfragen.push({ was: `${method} ${was}`, wer });
		if (was === 'neu') {
			const { id } = JSON.parse(String(init.body));
			// Ein anderes als seins: ein leerer Entwurf, unter einer Id nur einmal.
			if (id !== this.rezept) return this.entwuerfe.add(id), json({ version: 1, entwurf: true, dokument: neues_dokument(), von: null, sicherungen: [] }, 201);
			if (this.geloescht) this.wieder_anlegen();
			return this.antwort(wer, 201);
		}
		if (this.geloescht && !this.#weiss_noch(url, init)) return json({ art: 'rezept_weg', rezept: this.rezept }, 410);
		if (this.geloescht) return json({ ende: this.vorbei!.ziel });
		if (url.pathname.includes('/aufnehmen/')) return this.#aufnehmen(url, init, wer);
		if (was === 'dokument') {
			if (method === 'GET') return this.antwort(wer);
			if (method === 'DELETE') {
				if (!url.searchParams.has('leer')) this.loeschen();
				else if (this.stand.entwurf && rezept_leer(this.stand.dokument) && this.fotos.size + this.fassungen.size === 0) this.loeschen();
				return json({ erfolg: true });
			}
			const n = JSON.parse(String(init.body));
			return this.antwort(wer, this.sichern(n, wer) === 'veraltet' ? 409 : 200);
		}
		if (was === 'variante') {
			const { id } = JSON.parse(String(init.body));
			this.varianten.push(id);
			return json({ id }, 201);
		}
		if (was === 'fassungen') {
			const n = JSON.parse(String(init.body));
			this.fassungen.set(n.id, { dokument: this.#mit_fotos(n.dokument), wer });
			return json({ erfolg: true });
		}
		if (was === 'schrittbild') {
			const id = url.searchParams.get('id')!;
			if (this.nimmt_nicht(id)) return json({ message: 'Das ist kein Bild.' }, 415);
			if (!this.fotos.has(id)) this.fotos.set(id, { bytes: kopie(init.body as ArrayBuffer), wer });
			return json({ erfolg: true });
		}
		return json({ message: 'Not Found' }, 404);
	}

	/** Alle Dokumente, in denen etwas stehen kann. */
	get staende(): Rezeptdokument[] {
		if (this.geloescht) return [];
		return [this.stand.dokument, ...[...this.fassungen.values()].map((f) => f.dokument)];
	}
	/** Fotos, die irgendwo genannt sind, aber keine Bytes haben. */
	get ohne_bytes(): string[] {
		return this.staende.flatMap(alle_fotos).filter((id) => !this.fotos.has(id));
	}
}

/* --- Tab ---------------------------------------------------------------------- */

/** Was sich Tabs eines Geräts teilen. */
export type Geraet<S extends Annahme = Server> = {
	db: Datenbank;
	sperren: Sperren | null;
	server: S;
	/** Womit sich die Tabs verständigen. */
	kanaele: { tab: { tot: boolean }; onmessage: ((e: any) => void) | null }[];
	/** Wer in diesem Browser angemeldet ist, gleich in welchem Tab. null: niemand. */
	angemeldet: string | null;
};
export const geraet = <S extends Annahme>(server: S, { mit_locks = true, angemeldet = 'anna' }: { mit_locks?: boolean; angemeldet?: string | null } = {}): Geraet<S> => ({
	db: new Datenbank(),
	sperren: mit_locks ? new Sperren() : null,
	server,
	kanaele: [],
	angemeldet
});

/** Eine geladene Seite. `netz`, `hin` und `zurueck` gelten nur für sie. */
export class Tab<S extends Annahme = Server> {
	tot = false;
	netz = true;
	hin = 0;
	zurueck = 0;
	/** Kommt an, aber die Antwort geht verloren. */
	antwort_weg = false;
	/** Statt des Servers antwortet das, etwa ein Proxy. */
	statt: ((weg: string, init: RequestInit) => Response | null) | null = null;
	readonly seite: ReturnType<typeof seite_im>;

	constructor(readonly geraet: Geraet<S>) {
		this.seite = seite_im({
			indexedDB: () => geraet.db.fuer(this),
			locks: () => geraet.sperren?.fuer(this),
			kanal: () => {
				const hier: any = {
					tab: this,
					onmessage: null,
					postMessage: (data: unknown) => {
						for (const k of geraet.kanaele) if (k !== hier && !k.tab.tot) k.onmessage?.({ data });
					}
				};
				geraet.kanaele.push(hier);
				return hier;
			},
			fetch: (weg, init) => this.#fetch(String(weg), init ?? {}),
			jetzt: () => Date.now()
		});
	}

	async #fetch(weg: string, init: RequestInit): Promise<Response> {
		const nie = new Promise<never>(() => {});
		const kaputt = () => {
			throw new TypeError('fetch failed');
		};
		await spaeter(this.hin);
		if (this.tot) return nie;
		if (!this.netz) return kaputt();
		const antwort = this.statt?.(weg, init) ?? (await this.#zum_server(weg, init));
		const weg_damit = this.antwort_weg;
		await spaeter(this.zurueck);
		if (this.tot) return nie;
		return !this.netz || weg_damit ? kaputt() : antwort;
	}
	#zum_server(weg: string, init: RequestInit): Response | Promise<Response> {
		const wer = new Headers(init.headers).get('x-styr-person') ?? '';
		const { angemeldet } = this.geraet;
		// Wie hooks.server.ts: Die Sitzung und die genannte Person müssen zusammenpassen.
		if (angemeldet === null || wer !== angemeldet) return json({ fehler: 'Bitte anmelden.' }, 401);
		// Gehandelt wird immer als die Person der Sitzung.
		return this.geraet.server.annehmen(weg, init, angemeldet);
	}

	/** Der Tab ist von einem Moment zum anderen weg. */
	abstuerzen() {
		this.tot = true;
		this.geraet.sperren?.fallen(this);
	}
}
