/**
 * Die Leitung des Rezepteditors und des Aufnehmens beim Kochen
 * (2026-12-23): **alles**, was sie an den Server schicken, und die Bearbeitungen, die im Gerät liegen geblieben
 * sind. Was eine Bearbeitung ist, steht in lib/rezept_editor.svelte.ts, wie
 * sie abgelegt wird, in lib/rezept_ablage.ts.
 *
 * **Eine Antwort zählt nur, wenn sie von Styr ist.** Jede Anfrage nennt
 * ihre Person (`x-styr-person`), jede Antwort darauf trägt das Kennzeichen
 * `x-styr` (hooks.server.ts). Ist inzwischen jemand anderes angemeldet,
 * nimmt der Server nichts an. Ein 404 von einem Proxy, eine Anmeldeseite
 * oder ein Fehler 500 heißen alle dasselbe: Es ist offen, also behalten.
 * „Gelöscht“ ist eine eigene Antwort, die das Rezept nennt.
 *
 * **Liegen geblieben:** Mit Web Locks hält jeder offene Editor eine Sperre,
 * die auch fällt, wenn sein Tab abstürzt. Was niemand mehr hält, geht von
 * selbst hoch (`nachholen()`). Ohne Web Locks, etwa über http, kann es
 * jemandem gehören, der noch tippt. Dann bietet der Editor es nur an
 * (`angebote()`), ebenso, was der Server abgelehnt hat. Zu einem Rezept,
 * das inzwischen gelöscht ist, gibt es keinen Editor mehr: Das steht in der
 * Übersicht zur Wahl (`verwaiste()`, `behalten()`).
 *
 * **Beim Abmelden** geht alles von dieser Person (`vergessen()`), wie der
 * Zwischenspeicher der Einkaufsliste. Vorher fragt die Seite, wenn noch
 * etwas offen ist. Editoren in anderen Tabs erfahren es sofort und hören auf
 * (`bei_abmeldung()`).
 */
import { als_aufnahme, als_gemerkt, Schlange, ZU_SPAET, type Aufnahmewege, type Ergebnis, type Handlungen } from './aufnahme_schlange';
import type { Gelesen } from './gelesen';
import type { Art, Hinweise } from './ki_hinweise.svelte';
import type { Vorschlag } from './saetze_glaetten';
import { am_netz, offline } from './netz';
import { pfad } from './pfad';
import { Ablagen, ist_aufnahme, type Datensatz, type EineAblage, type Irgendeiner, type Uebernommen } from './rezept_ablage';
import { rezept_leer } from './rezept_bearbeiten';
import type { Anlass, Fassungsinhalt, Rezeptdokument } from './rezept_dokument';
import { RezeptEditor, type Antwort, type Foto, type Gemerkt, type Leitung, type Scheitern, type Sicherung, type Stand } from './rezept_editor.svelte';
import type { Aufnahmeantwort } from './server/aufnahme_weg';
import { bis_sichtbar } from './sichtbar';
import { neue_id } from './uuid';
import type { Ablaufschritt } from './zeitplan';

const GEDULD_MS = 15_000;
const FOTO_GEDULD_MS = 60_000;
/** Eine fremde Webseite samt Fotos zu holen dauert. */
const IMPORT_GEDULD_MS = 60_000;
/** Ein Modell auf eigener Hardware braucht Minuten. Solange der Server noch daran ist, wartet der Editor. */
const LESEN_GEDULD_MS = 310_000;
const NOCHMAL_MS = 30_000;

export type Fassungszeile = { id: string; nr: number; name: string | null; anlass: Anlass; angelegtAm: string; von: string | null };
type Mit<T> = ({ art: 'da' } & T) | Scheitern;
/** Was der Editor sonst noch fragt, über das laufende Sichern hinaus. */
export interface Editorleitung extends Leitung, Lesewege {
	/** `nur_leer`: bloß einen Entwurf, in dem noch nichts steht. */
	loeschen(nur_leer?: boolean): Promise<Mit<object>>;
	/** `version`: von welchem Stand. Ging nur die Antwort verloren, gibt ein zweiter Versuch am selben Stand dieselbe Variante. */
	variante(version: number): Promise<Mit<{ id: string }>>;
	fassungen(): Promise<Mit<{ liste: Fassungszeile[] }>>;
	fassung(id: string): Promise<Mit<{ inhalt: Fassungsinhalt }>>;
	benennen(id: string, name: string): Promise<Mit<object>>;
	/** Eine Fassung gilt wieder. */
	zurueckholen(id: string, version: number): Promise<Antwort>;
	/** Die Schritte eines anderen Rezepts, für den Zeitplan. */
	ablauf(rezept: string): Promise<Mit<{ schritte: Ablaufschritt[] }>>;
	/** Holt ein Rezept von einer Webseite. `neu`: Es kam eben dazu. */
	importieren(link: string): Promise<Mit<{ id: string; neu: boolean; /** Was nicht mehr hineinpasste, in einem Satz. */ fehlt: string | null }>>;
}
/** `hinweis`: Es ging nichts hinaus. Eingerichtet sind andere Empfänger, als die Person kennt (lib/ki_hinweise.svelte.ts). */
export type Gelesenes<T> = Mit<T> | { art: 'hinweis' };
/** Lesen lassen und Sprechen (docs/ki.md), für Editor und Aufnahme. */
export interface Lesewege {
	/** Lässt Fotos oder Text lesen. `signal` bricht ab, auch beim Anbieter. `gesprochen`: Der Text kommt vom Mikrofon. */
	vorlesen(was: { fotos: Blob[] } | { text: string; gesprochen?: boolean }, signal: AbortSignal): Promise<Gelesenes<{ rezept: Gelesen }>>;
	/** Vorschläge für klarere Sätze. */
	glaetten(dokument: Rezeptdokument, signal: AbortSignal): Promise<Gelesenes<{ vorschlaege: Vorschlag[] }>>;
	/** Hält den Stand vor dem Glätten als Fassung fest. */
	festhalten(dokument: Rezeptdokument): Promise<Mit<object>>;
	/** Schreibt eine Aufnahme auf. */
	verstehen(aufnahme: Blob, signal: AbortSignal): Promise<Gelesenes<{ text: string }>>;
	/** Zerlegt beim Aufnehmen Gesagtes in kurze Stücke, wo der eigene Leser unsicher ist. */
	zerlegen(text: string, signal: AbortSignal): Promise<Gelesenes<{ teile: string[] }>>;
}

export type Bearbeitung = { wer: string; rezept: string; id: string };
/** Etwas, das nicht hochkam und um das sich jemand kümmern muss. */
export type Angebot = { id: string; /** Welchen Stand es zeigt. Ging es seither weiter, gilt es nicht mehr. */ stempel: string; rezept: string; titel: string; wann: number; /** Warum der Server es nicht nahm. */ grund: string | null };

/** `geloescht`: Dazu steht in der Übersicht eine Frage, dort braucht es den Satz nicht. */
export type Sagen = (text: string, art?: 'geloescht') => void;

/** Was diese Seite vom Browser braucht. In den Tests ist es einer aus Pappe. */
export type Browser = {
	indexedDB: () => IDBFactory | undefined;
	/** Fehlt ohne sichere Verbindung (http). */
	locks: () => Pick<LockManager, 'request' | 'query'> | undefined;
	/** Zu den anderen Tabs. */
	kanal: () => Pick<BroadcastChannel, 'postMessage' | 'onmessage'> | undefined;
	fetch: typeof fetch;
	jetzt: () => number;
	/** Wartet, bis die Seite zu sehen ist. */
	sichtbar?: (signal: AbortSignal) => Promise<void>;
};

const ist_stand = (x: unknown): x is Stand => {
	const s = x as Stand | null;
	return !!s && Number.isInteger(s.version) && typeof s.entwurf === 'boolean' && Array.isArray(s.dokument?.schritte);
};
const ist_antwort = (x: any): x is Aufnahmeantwort =>
	!!x && (Array.isArray(x.sicht?.dokument?.schritte) || x.ende === null || typeof x.ende === 'string');
/** Was dasteht, solange nichts hinausgeht. */
export const verbindung_meldung = (zustand: 'ohne_netz' | 'abgemeldet', ablage_geht: boolean) =>
	`${zustand === 'abgemeldet' ? 'Du bist nicht mehr angemeldet' : 'Ohne Verbindung'}. ${ablage_geht ? 'Dein Stand bleibt auf diesem Gerät.' : 'Dein Stand steht nur auf dieser Seite, lass sie offen.'}`;
const mit = (method: string, koerper: object): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) });
const sperre = (id: string) => `styr-editor/${id}`;

/** Alles für eine geladene Seite. Ein Tab hat genau eine. */
export function seite_im(browser: Browser) {
	const ablagen = new Ablagen(browser.indexedDB, browser.jetzt);
	const kanal = browser.kanal();

	/* --- Leitung ------------------------------------------------------- */

	/** `wer` geht mit: Ist inzwischen jemand anderes angemeldet, nimmt der Server nichts an. Ohne `id` geht es um kein bestimmtes Rezept. */
	function fragen_fuer(wer: string, id: string | null) {
		/** Eine Anfrage und ihre Antwort. `offen`: Ein 404 ist hier kein Nein, sondern irgendetwas auf dem Weg. */
		const fragen = async (weg: string, init: RequestInit = {}, { geduld = GEDULD_MS, offen = false } = {}): Promise<{ status: number; inhalt: any } | Scheitern> => {
			if (offline()) return { art: 'netz' };
			const zeit = AbortSignal.timeout(geduld);
			try {
				const a = await browser.fetch(pfad(weg), {
					cache: 'no-store',
					...init,
					signal: init.signal ? AbortSignal.any([init.signal, zeit]) : zeit,
					headers: { accept: 'application/json', 'x-styr-person': wer, ...init.headers }
				});
				const von_styr = a.headers.get('x-styr') === '1';
				if (a.status === 401 || (a.redirected && !von_styr)) return { art: 'abgemeldet' };
				// Zu groß ist es auch, wenn der Proxy davor das sagt.
				if (a.status === 413) return { art: 'abgelehnt', fehler: 'Das ist zu groß.' };
				if (!von_styr || a.status >= 500 || a.status === 408 || a.status === 429) return { art: 'netz' };
				const inhalt = await a.json();
				if (a.status === 410) return inhalt?.art === 'rezept_weg' && inhalt.rezept === id ? { art: 'fehlt' } : { art: 'netz' };
				if (a.ok || a.status === 409) return { status: a.status, inhalt };
				if (a.status === 404 && offen) return { art: 'netz' };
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

	/** Antwortet Styr etwas anderes als erwartet, ist es offen. */
	const nur_wenn = <T extends object>(a: { status: number; inhalt: any } | Scheitern, wie: (x: any) => T | null): ({ art: 'da' } & T) | Scheitern => {
		if ('art' in a) return a;
		const gut = wie(a.inhalt);
		return gut ? { art: 'da', ...gut } : { art: 'netz' };
	};

	/** Lesen lassen und Sprechen, für den Editor und die Aufnahme. */
	function lesewege_fuer(id: string, wer: string, hinweise?: Hinweise): Lesewege {
		const fragen = fragen_fuer(wer, id);
		/** Was lange dauert, antwortet immer mit 200 und sagt im Körper, wenn es nicht ging (lib/server/langsam.ts). */
		const langsam = async <T extends object>(art: Art, weg: string, init: RequestInit, wie: (x: any) => T | null): Promise<Gelesenes<T>> => {
			const abgebrochen = () => init.signal?.aborted === true;
			for (let noch = 1; ; noch--) {
				// Im Hintergrund beginnt nichts, auch kein zweiter Versuch und keine Folge.
				if (init.signal) await browser.sichtbar?.(init.signal);
				if (abgebrochen()) return { art: 'netz' };
				// Was die Person noch nicht kennt, geht nicht hinaus, gleich wer hier vergaß zu fragen.
				if (hinweise?.muss(art)) return { art: 'hinweis' };
				const headers = { ...(init.headers as Record<string, string>), 'x-styr-ziel': hinweise?.ziel(art) ?? '' };
				const a = await fragen(weg, { method: 'POST', ...init, headers }, { geduld: LESEN_GEDULD_MS });
				if ('art' in a) return a;
				if (a.status === 409 && a.inhalt?.hinweis) {
					hinweise?.neue(a.inhalt.hinweis);
					// Kennt die Person die neuen Empfänger schon, muss sie niemand noch einmal fragen.
					if (hinweise && noch > 0 && hinweise.ziel(art) && !hinweise.muss(art)) continue;
					return { art: 'hinweis' };
				}
				return typeof a.inhalt?.fehler === 'string' ? { art: 'abgelehnt', fehler: a.inhalt.fehler } : nur_wenn(a, wie);
			}
		};
		return {
			async vorlesen(was, signal) {
				let init: RequestInit;
				if ('text' in was) init = mit('POST', { text: was.text });
				else {
					const formular = new FormData();
					was.fotos.forEach((f, i) => formular.append('foto', f, `seite-${i + 1}.jpg`));
					init = { body: formular };
				}
				return langsam('text' in was && was.gesprochen ? 'sprache' : 'lesen', '/rezepte/lesen', { ...init, signal }, (x) =>
					Array.isArray(x?.rezept?.schritte) && Array.isArray(x.rezept.zutaten) ? { rezept: x.rezept } : null
				);
			},
			glaetten: (dokument, signal) =>
				langsam('lesen', '/rezepte/glaetten', { ...mit('POST', { dokument }), signal }, (x) => (Array.isArray(x?.vorschlaege) ? { vorschlaege: x.vorschlaege } : null)),
			festhalten: async (dokument) =>
				nur_wenn(await fragen(`/rezepte/${id}/fassungen`, mit('POST', { id: neue_id(), dokument, grund: 'glaetten' }), { offen: true }), (x) => (x?.erfolg === true ? {} : null)),
			verstehen: (aufnahme, signal) =>
				langsam('sprache', '/rezepte/sprache', { headers: { 'content-type': aufnahme.type || 'audio/webm' }, body: aufnahme, signal }, (x) => (typeof x?.text === 'string' ? { text: x.text } : null)),
			zerlegen: (text, signal) =>
				langsam('sprache', '/rezepte/sprache/zerlegen', { ...mit('POST', { text }), signal }, (x) =>
					Array.isArray(x?.teile) && x.teile.every((t: unknown) => typeof t === 'string') ? { teile: x.teile } : null
				)
		};
	}

	function leitung_fuer(id: string, wer: string, hinweise?: Hinweise): Editorleitung {
		const fragen = fragen_fuer(wer, id);
		const hier = (weg: string) => `/rezepte/${id}${weg}`;
		const kern = { offen: true };
		const erfolg = (a: { status: number; inhalt: any } | Scheitern): { art: 'gesichert' } | Scheitern =>
			'art' in a ? a : a.inhalt?.erfolg === true ? { art: 'gesichert' } : { art: 'netz' };
		const getan = (a: { status: number; inhalt: any } | Scheitern) => nur_wenn(a, (x) => (x?.erfolg === true ? {} : null));
		const stand = (a: { status: number; inhalt: any } | Scheitern): Antwort =>
			'art' in a ? a : ist_stand(a.inhalt) ? { art: a.status === 409 ? 'veraltet' : 'gesichert', stand: a.inhalt } : { art: 'netz' };
		let letzte_variante = { version: -1, id: '' };
		return {
			sichern: async (s: Sicherung) => stand(await fragen(hier('/dokument'), mit('PUT', s), kern)),
			async lesen() {
				const a = await fragen(hier('/dokument'), {}, kern);
				if ('art' in a) return a;
				return ist_stand(a.inhalt) ? { art: 'stand', stand: a.inhalt } : { art: 'netz' };
			},
			behalten: async (fassung: string, dokument: Rezeptdokument) => erfolg(await fragen(hier('/fassungen'), mit('POST', { id: fassung, dokument }), kern)),
			hochladen: async (foto, { bytes, typ }) =>
				erfolg(await fragen(hier(`/schrittbild?id=${foto}`), { method: 'POST', headers: { 'content-type': typ }, body: bytes }, { geduld: FOTO_GEDULD_MS, offen: true })),
			async wieder_anlegen() {
				const a = await fragen('/rezepte/neu', mit('POST', { id }), kern);
				if ('art' in a) return a;
				return ist_stand(a.inhalt) ? { art: 'stand', stand: a.inhalt } : { art: 'netz' };
			},
			loeschen: async (nur_leer = false) => getan(await fragen(hier(`/dokument${nur_leer ? '?leer' : ''}`), { method: 'DELETE', keepalive: true }, kern)),
			async variante(version) {
				if (letzte_variante.version !== version) letzte_variante = { version, id: neue_id() };
				const a = nur_wenn(await fragen(hier('/variante'), mit('POST', { id: letzte_variante.id }), kern), (x) => (typeof x?.id === 'string' ? { id: x.id as string } : null));
				// Angekommen: Das nächste Mal ist es eine neue.
				if (a.art === 'da') letzte_variante = { version: -1, id: '' };
				return a;
			},
			fassungen: async () => nur_wenn(await fragen(hier('/fassungen')), (x) => (Array.isArray(x) ? { liste: x } : null)),
			fassung: async (f) => nur_wenn(await fragen(hier(`/fassungen/${f}`)), (x) => (Array.isArray(x?.schritte) ? { inhalt: x } : null)),
			benennen: async (f, name) => getan(await fragen(hier(`/fassungen/${f}`), mit('PATCH', { name }))),
			zurueckholen: async (f, version) => stand(await fragen(hier(`/fassungen/${f}`), mit('POST', { version }))),
			ablauf: async (rezept) => nur_wenn(await fragen(`/rezepte/${rezept}/ablauf`), (x) => (Array.isArray(x) ? { schritte: x } : null)),
			importieren: async (link) =>
				nur_wenn(await fragen('/rezepte/neu', mit('POST', { link }), { geduld: IMPORT_GEDULD_MS }), (x) =>
					typeof x?.id === 'string' ? { id: x.id, neu: x.neu === true, fehlt: typeof x.fehlt === 'string' ? x.fehlt : null } : null
				),
			...lesewege_fuer(id, wer, hinweise)
		};
	}

	/** Unter dieser Id entsteht das nächste leere Rezept. Sie gilt, bis eine Antwort da ist: Ging nur die verloren, bleibt es auch beim zweiten Versuch bei einem Entwurf. */
	let naechstes = neue_id();
	/** Legt einen leeren Entwurf an und gibt seine Id zurück. */
	async function neues_rezept(wer: string): Promise<Mit<{ id: string }>> {
		const id = naechstes;
		const a = await fragen_fuer(wer, id)('/rezepte/neu', mit('POST', { id }));
		if ('art' in a) return a;
		if (!ist_stand(a.inhalt)) return { art: 'netz' };
		naechstes = neue_id();
		// Der von vorhin kam doch an, und jemand hat ihn inzwischen benutzt.
		return rezept_leer(a.inhalt.dokument) ? { art: 'da', id } : neues_rezept(wer);
	}

	/** Dasselbe für eine Aufnahme (lib/aufnahme.svelte.ts). */
	function aufnahmewege_fuer({ rezept, wer }: Pick<Bearbeitung, 'rezept' | 'wer'>): Aufnahmewege {
		const fragen = fragen_fuer(wer, rezept);
		const kern = { offen: true };
		const antwort = (a: { status: number; inhalt: any } | Scheitern): Ergebnis => {
			if ('art' in a) return a;
			const da = ist_antwort(a.inhalt) ? a.inhalt : undefined;
			if (a.status === 409 && typeof a.inhalt?.fehler === 'string') return { art: 'abgelehnt', fehler: a.inhalt.fehler, antwort: da };
			return da ? { art: 'da', antwort: da } : { art: 'netz' };
		};
		const hier = `/rezepte/${rezept}/aufnehmen`;
		const post = async (n: object) => antwort(await fragen(`${hier}/stand`, mit('POST', n), kern));
		return {
			lesen: async () => antwort(await fragen(`${hier}/stand`, {}, kern)),
			async senden(w, foto) {
				const her_ms = Math.max(0, browser.jetzt() - w.wann);
				const h = w.handlung;
				if (!foto || h.art !== 'foto') return post({ id: w.id, her_ms, ...h });
				const q = new URLSearchParams({ id: w.id, her_ms: String(her_ms), ...(h.schritt ? { schritt: h.schritt } : {}) });
				return antwort(await fragen(`${hier}/foto?${q}`, { method: 'POST', headers: { 'content-type': foto.typ }, body: foto.bytes }, { geduld: FOTO_GEDULD_MS, offen: true }));
			},
			nachtragen: (n) => post({ id: neue_id(), art: 'nachtrag', ...n }),
			abschliessen: (was) => post({ id: neue_id(), ...was }),
			async namen(frage, signal) {
				const a = await fragen(`${hier}/namen?${new URLSearchParams(frage)}`, { signal });
				return 'art' in a || !Array.isArray(a.inhalt?.namen) ? [] : a.inhalt.namen;
			}
		};
	}

	/** Beginnt eine Aufnahme, ohne `rezept` eine neue. Dieselbe `id` noch einmal beginnt nichts Neues. */
	async function aufnahme_beginnen(wer: string, n: { id: string; rezept?: string }): Promise<Mit<{ rezept: string }>> {
		const a = await fragen_fuer(wer, n.rezept ?? null)('/rezepte/aufnehmen', mit('POST', n));
		if ('art' in a) return a;
		if (typeof a.inhalt?.rezept === 'string') return { art: 'da', rezept: a.inhalt.rezept };
		return typeof a.inhalt?.fehler === 'string' ? { art: 'abgelehnt', fehler: a.inhalt.fehler } : { art: 'netz' };
	}

	/* --- Wem gehört eine Bearbeitung? ----------------------------------- */

	/** In diesem Tab offen oder gerade in Arbeit. */
	const hier_offen = new Set<string>();
	/** Rezepte, deren Editor hier offen ist. Der bietet selbst an, was liegt. */
	const rezepte_offen = new Set<string>();
	/** Von diesem Tab geschlossen: Die gehören niemandem mehr, das ist auch ohne Sperre sicher. */
	const hier_geschlossen = new Set<string>();
	/** Auf diese Bearbeitungen in anderen Tabs wartet dieser schon. */
	const wartet = new Set<string>();
	/** Ihre heutige Kennung, falls jemand ihren Datensatz übernommen hat. */
	const heisst = new Map<string, string>();

	const ablage_fuer = <S = Gemerkt>(b: Bearbeitung): EineAblage<S> =>
		ablagen.fuer<S>(b, (neu) => {
			heisst.set(b.id, neu);
			if (hier_offen.has(b.id)) hier_offen.add(neu);
			else hier_geschlossen.add(neu);
		});

	/** Was zu tun ist, wenn ein anderer Tab den Datensatz einer Bearbeitung nimmt oder verwirft, die hier noch offen ist. */
	const wenn_genommen = new Map<string, () => void>();

	/**
	 * Hält die Bearbeitung für diesen Tab fest, bis zum Aufruf der Antwort.
	 * Ohne Web Locks kann ein anderer Tab sie trotzdem nehmen. Dann ruft es
	 * `genommen`, damit der Editor seinen Stand neu ablegt.
	 */
	function festhalten({ id, rezept }: Bearbeitung, genommen?: () => void): () => void {
		hier_offen.add(id);
		if (genommen) wenn_genommen.set(id, genommen);
		rezepte_offen.add(rezept);
		let los = () => {};
		const zu_ende = new Promise<void>((fertig) => (los = fertig));
		void browser.locks()?.request(sperre(id), () => zu_ende);
		return () => {
			for (const x of [id, heisst.get(id)]) {
				if (!x) continue;
				hier_offen.delete(x);
				hier_geschlossen.add(x);
			}
			rezepte_offen.delete(rezept);
			wenn_genommen.delete(id);
			los();
		};
	}

	/** Tut etwas mit einem Datensatz, den niemand mehr offen hat. Hat ihn noch ein anderer Tab, kommt `spaeter`, sobald der zugeht. */
	async function verwaist({ id }: Irgendeiner, tun: () => Promise<void>, spaeter: () => void) {
		if (hier_offen.has(id)) return;
		const locks = browser.locks();
		if (!locks && !hier_geschlossen.has(id)) return;
		hier_offen.add(id);
		try {
			if (!locks) return await tun();
			const frei = await locks.request(sperre(id), { ifAvailable: true }, async (da) => {
				if (da) await tun();
				return !!da;
			});
			if (frei || wartet.has(id)) return;
			wartet.add(id);
			void locks.request(sperre(id), () => void wartet.delete(id)).then(spaeter);
		} finally {
			hier_offen.delete(id);
		}
	}

	/* --- Nachholen ------------------------------------------------------ */

	let laeuft: Promise<void> = Promise.resolve();
	let uhr: ReturnType<typeof setTimeout> | undefined;
	let gesagt = false;
	const titel = (d: Irgendeiner) => (ist_aufnahme(d) ? d.stand.basis.dokument : d.stand.dokument).titel;
	const name = (d: Irgendeiner) => (titel(d) ? `„${titel(d)}“` : ist_aufnahme(d) ? 'Eine Aufnahme' : 'Ein Rezept ohne Namen');

	/**
	 * Bringt hoch, was frühere Bearbeitungen dieser Person im Gerät gelassen
	 * haben: beim Start, beim Öffnen und Schließen des Editors und wenn das
	 * Netz wiederkommt. Antwortet der Server nicht, kommt der nächste
	 * Versuch von selbst.
	 */
	function nachholen(wer: string, sagen: Sagen): Promise<void> {
		clearTimeout(uhr);
		if (offline()) return Promise.resolve();
		laeuft = laeuft
			.then(async () => {
				let nochmal = false;
				const alle = (await ablagen.alle(wer).catch(() => [])).filter((d) => !d.angehalten);
				for (const d of alle)
					await verwaist(
						d,
						async () => void (nochmal = (await (ist_aufnahme(d) ? aufnahme_nachholen(d, sagen) : eine_nachholen(d, sagen))) || nochmal),
						() => void nachholen(wer, sagen)
					);
				// Ohne Sperren weiß niemand, ob daran noch jemand tippt. Einmal je Seite steht es wenigstens da.
				const fremd = browser.locks() ? undefined : alle.find((d) => !rezepte_offen.has(d.rezept) && !hier_geschlossen.has(d.id));
				if (fremd && !gesagt) {
					gesagt = true;
					sagen(`${name(fremd)}: Auf diesem Gerät liegen Änderungen, die noch nicht gesichert sind. Beim ${ist_aufnahme(fremd) ? 'Aufnehmen oder ' : ''}Bearbeiten kannst du sie übernehmen.`);
				}
				clearTimeout(uhr);
				if (nochmal) uhr = setTimeout(() => void nachholen(wer, sagen), NOCHMAL_MS);
			})
			.catch((f) => console.error('Styr: Nachholen ging nicht.', f));
		return laeuft;
	}

	/** true: Es lag an der Verbindung, später noch einmal. */
	async function eine_nachholen(gesehen: Datensatz, sagen: Sagen): Promise<boolean> {
		const da = (await ablagen.uebernehmen(gesehen).catch(() => null)) as Uebernommen | null;
		if (!da) return false;
		const { datensatz, fotos, ablage } = da;
		const editor = new RezeptEditor(datensatz.stand, {
			leitung: leitung_fuer(datensatz.rezept, datensatz.wer),
			ablage,
			gemerkt: { stand: datensatz.stand, fotos },
			// Welches Foto abgelehnt wurde, steht unten im Satz.
			sagen: () => {}
		});
		const { neu } = await editor.aufholen();
		const { zustand, sauber, streit } = editor;
		// Erst wenn alles andere oben ist, bleibt nur das Abgelehnte. Vorher geht es beim nächsten Versuch weiter.
		const haengt = zustand === 'abgelehnt' || zustand === 'gesichert' ? editor.haengt : null;
		if (zustand === 'fehlt') {
			if (!editor.eigenes) {
				await editor.verwerfen();
				return false;
			}
			await editor.schliessen();
			await ablage.anhalten('Das Rezept wurde gelöscht.');
			sagen(`${name(datensatz)} wurde gelöscht. Unter Rezepte kannst du deine Änderungen als neues Rezept behalten.`, 'geloescht');
			return false;
		}
		await editor.schliessen();
		if (streit) sagen(`${name(datensatz)}: Jemand hat dasselbe geändert. Dein Stand liegt unter Fassungen.`);
		if (haengt) {
			await ablage.anhalten(haengt);
			sagen(`${name(datensatz)}: ${haengt} Es liegt noch auf diesem Gerät, beim Bearbeiten kannst du es übernehmen.`);
		} else if (sauber && neu && !streit) sagen(`${name(datensatz)} ist jetzt gesichert.`);
		return !sauber && !haengt && zustand !== 'abgemeldet';
	}

	/** Dasselbe für das, was eine Aufnahme zurückließ. */
	async function aufnahme_nachholen(gesehen: Datensatz<Handlungen>, sagen: Sagen): Promise<boolean> {
		const da = (await ablagen.uebernehmen(gesehen).catch(() => null)) as Uebernommen<Handlungen> | null;
		return !!da && (await handlungen_schicken(da, sagen)) === 'netz';
	}
	/** Schickt Handlungen, die ihre Seite zurückließ. Der Rest bleibt liegen. */
	async function handlungen_schicken({ datensatz, fotos, ablage }: Uebernommen<Handlungen>, sagen: Sagen): Promise<'da' | 'netz' | 'abgemeldet' | 'geloescht'> {
		let spaet = false;
		let { basis } = datensatz.stand;
		const schlange = new Schlange({
			wege: aufnahmewege_fuer(datensatz),
			ablage,
			basis: () => basis,
			gemerkt: { stand: datensatz.stand, fotos },
			sagen: (text) => sagen(`${name(datensatz)}: ${text}`),
			angekommen: (a) => {
				if ('sicht' in a) basis = als_aufnahme(a.sicht, browser.jetzt());
				else if (a.spaet) spaet = true;
			}
		});
		const e = await schlange.schicken();
		const haengt = schlange.abgelehnt[0]?.grund;
		const eigenes = schlange.wartet.length + schlange.abgelehnt.length > 0;
		await schlange.schliessen(e?.art === 'fehlt');
		if (spaet) sagen(ZU_SPAET);
		if (e?.art === 'fehlt') {
			if (eigenes && schlange.wartet.length + schlange.abgelehnt.length > 0) sagen(`${name(datensatz)} wurde gelöscht. Unter Rezepte kannst du deine Änderungen als neues Rezept behalten.`, 'geloescht');
			return 'geloescht';
		}
		if (e) return e.art === 'abgemeldet' ? 'abgemeldet' : 'netz';
		if (haengt) sagen(`${name(datensatz)}: Ein Foto ließ sich nicht hochladen. ${haengt} Es liegt noch auf diesem Gerät, beim Aufnehmen oder Bearbeiten kannst du es übernehmen.`);
		return 'da';
	}

	/* --- Anbieten -------------------------------------------------------- */

	/** Datensätze dieser Person, die kein Tab mehr offen hat, das Älteste zuerst. */
	async function herrenlose(wer: string): Promise<Irgendeiner[]> {
		const gehalten = new Set((await browser.locks()?.query())?.held?.map((s) => s.name));
		return (await ablagen.alle(wer).catch(() => [])).filter((d) => !hier_offen.has(d.id) && !gehalten.has(sperre(d.id))).sort((a, b) => a.wann - b.wann);
	}
	const anbieten = (d: Irgendeiner): Angebot => ({ id: d.id, stempel: d.stempel, rezept: d.rezept, titel: titel(d), wann: d.wann, grund: d.angehalten });

	/** Was zu diesem Rezept im Gerät liegt und nicht von selbst hochgeht. Ein Dokument nimmt nur der Editor. */
	const angebote = async (wer: string, rezept: string, nur_aufnahmen = false): Promise<Angebot[]> =>
		(await herrenlose(wer)).filter((d) => d.rezept === rezept && (!nur_aufnahmen || ist_aufnahme(d)) && (!browser.locks() || d.angehalten !== null)).map(anbieten);

	/** Was zu keinem dieser Rezepte gehört: Seins ist gelöscht. */
	const verwaiste = async (wer: string, rezepte: ReadonlySet<string>): Promise<Angebot[]> =>
		(await herrenlose(wer)).filter((d) => !rezepte.has(d.rezept) && !rezepte_offen.has(d.rezept) && (!browser.locks() || d.angehalten !== null)).map(anbieten);

	/**
	 * Nimmt ein Angebot in den offenen Editor. Nur ein Tab bekommt es.
	 * `weg`: Es gibt es so nicht mehr, jemand hat es genommen oder daran
	 * weitergeschrieben. `netz`: Es widerspricht dem Stand, und für die
	 * Fassung fehlt die Verbindung. Es liegt weiter da. Handlungen einer
	 * Aufnahme gehen an den Server und kommen von dort, auch ohne Editor.
	 */
	async function uebernehmen(a: Angebot, editor: RezeptEditor | null, sagen: Sagen = () => {}): Promise<'da' | 'weg' | 'netz'> {
		const da = await ablagen.uebernehmen(a).catch(() => null);
		if (!da) return 'weg';
		kanal?.postMessage({ genommen: a.id });
		if (ist_aufnahme(da.datensatz)) {
			hier_offen.add(a.id);
			const e = await handlungen_schicken(da as Uebernommen<Handlungen>, sagen).finally(() => hier_offen.delete(a.id));
			await editor?.holen();
			return e === 'netz' || e === 'abgemeldet' ? 'netz' : 'da';
		}
		return editor && (await editor.hereinnehmen(a.id, da.datensatz.stand as Gemerkt, da.fotos)) ? 'da' : 'netz';
	}
	/** false: Es gibt es so nicht mehr, siehe oben. Dann ist auch nichts verworfen. */
	async function verwerfen(a: Angebot): Promise<boolean> {
		const ging = await ablagen.verwerfen(a).catch(() => false);
		if (ging) kanal?.postMessage({ genommen: a.id });
		return ging;
	}

	/** Macht aus dem Angebot zu einem gelöschten Rezept wieder einen Entwurf, unter derselben Id. */
	async function behalten(a: Angebot): Promise<'da' | 'weg' | 'netz'> {
		const da = await ablagen.uebernehmen(a).catch(() => null);
		if (!da) return 'weg';
		const { datensatz, fotos } = da;
		const stand = ist_aufnahme(datensatz) ? als_gemerkt(datensatz.stand, fotos) : datensatz.stand;
		return (await neu_beginnen(datensatz, stand, fotos, da.ablage as EineAblage)) ? 'da' : 'netz';
	}
	/** Dasselbe für eine Aufnahme, die hier noch offen ist. Ihre Seite legt danach nichts mehr ab. */
	const aufnahme_behalten = (b: Bearbeitung, stand: Handlungen, fotos: ReadonlyMap<string, Foto>): Promise<boolean> =>
		neu_beginnen(b, als_gemerkt(stand, fotos), fotos, ablage_fuer(b));

	async function neu_beginnen({ id, rezept, wer }: Bearbeitung, stand: Gemerkt, fotos: ReadonlyMap<string, Foto>, ablage: EineAblage): Promise<boolean> {
		hier_offen.add(id);
		const editor = new RezeptEditor(stand, { leitung: leitung_fuer(rezept, wer), ablage, gemerkt: { stand, fotos } });
		const ging = await editor.wiederherstellen();
		if (ging) await editor.alles_oben();
		await editor.schliessen();
		hier_offen.delete(id);
		hier_geschlossen.add(id);
		return ging;
	}

	/* --- Abmelden --------------------------------------------------------- */

	const bei_ende = new Map<() => void, string>();
	const beenden = (wer: string) => {
		for (const [tun, w] of bei_ende) if (w === wer) tun();
	};
	if (kanal)
		kanal.onmessage = ({ data }: MessageEvent) => {
			if (typeof data?.abgemeldet === 'string') beenden(data.abgemeldet);
			for (const [id, tun] of wenn_genommen) if (data?.genommen === id || data?.genommen === heisst.get(id)) tun();
		};
	/** Ruft `tun`, sobald sich diese Person in irgendeinem Tab abmeldet, bis zum Aufruf der Antwort. */
	function bei_abmeldung(wer: string, tun: () => void): () => void {
		bei_ende.set(tun, wer);
		return () => void bei_ende.delete(tun);
	}
	/** Löscht alles von dieser Person aus dem Gerät und beendet ihre offenen Editoren. false: Das Löschen ging nicht. */
	async function vergessen(wer: string): Promise<boolean> {
		const ging = await ablagen.vergessen(wer);
		beenden(wer);
		kanal?.postMessage({ abgemeldet: wer });
		return ging;
	}

	return {
		leitung_fuer,
		lesewege_fuer,
		aufnahmewege_fuer,
		aufnahme_beginnen,
		aufnahme_behalten,
		neues_rezept,
		verwaiste,
		behalten,
		bei_abmeldung,
		vergessen,
		ablage_fuer,
		festhalten,
		nachholen,
		angebote,
		uebernehmen,
		verwerfen,
		/** Liegt von dieser Person noch etwas im Gerät, das nicht oben ist? */
		ungesichert: async (wer: string): Promise<boolean> => (await ablagen.alle(wer).catch(() => [])).length > 0
	};
}

export const { leitung_fuer, lesewege_fuer, aufnahmewege_fuer, aufnahme_beginnen, aufnahme_behalten, ablage_fuer, neues_rezept, festhalten, nachholen, angebote, verwaiste, uebernehmen, verwerfen, behalten, ungesichert, vergessen, bei_abmeldung } = seite_im({
	indexedDB: () => (typeof indexedDB === 'undefined' ? undefined : indexedDB),
	kanal: () => (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('styr-editor')),
	locks: () => (typeof navigator === 'undefined' ? undefined : navigator.locks),
	fetch: (adresse, init) => fetch(adresse, init),
	jetzt: () => Date.now(),
	sichtbar: (signal) => bis_sichtbar(signal)
});
