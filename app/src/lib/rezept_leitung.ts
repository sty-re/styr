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
 * (`angebote()`), ebenso, was der Server abgelehnt hat.
 *
 * **Beim Abmelden** geht alles von dieser Person (`vergessen()`), wie der
 * Zwischenspeicher der Einkaufsliste. Vorher fragt die Seite, wenn noch
 * etwas offen ist.
 */
import { Schlange, ZU_SPAET, type Aufnahmewege, type Ergebnis, type Handlungen } from './aufnahme_schlange';
import { am_netz, offline } from './netz';
import { pfad } from './pfad';
import { Ablagen, ist_aufnahme, type Datensatz } from './rezept_ablage';
import type { Anlass, Fassungsinhalt, Rezeptdokument } from './rezept_dokument';
import { RezeptEditor, type Ablage, type Antwort, type Gemerkt, type Leitung, type Scheitern, type Sicherung, type Stand, type Zustand } from './rezept_editor.svelte';
import type { Aufnahmeantwort } from './server/aufnahme_weg';
import type { Ablaufschritt } from './zeitplan';

const GEDULD_MS = 15_000;
const FOTO_GEDULD_MS = 60_000;
/** Eine fremde Webseite samt Fotos zu holen dauert. */
const IMPORT_GEDULD_MS = 60_000;
const NOCHMAL_MS = 30_000;

export type Fassungszeile = { id: string; nr: number; name: string | null; anlass: Anlass; angelegtAm: string; von: string | null };
type Mit<T> = ({ art: 'da' } & T) | Scheitern;
/** Was der Editor sonst noch fragt, über das laufende Sichern hinaus. */
export interface Editorleitung extends Leitung {
	/** `nur_leer`: bloß einen Entwurf, in dem noch nichts steht. */
	loeschen(nur_leer?: boolean): Promise<Mit<object>>;
	variante(): Promise<Mit<{ id: string }>>;
	fassungen(): Promise<Mit<{ liste: Fassungszeile[] }>>;
	fassung(id: string): Promise<Mit<{ inhalt: Fassungsinhalt }>>;
	benennen(id: string, name: string): Promise<Mit<object>>;
	/** Eine Fassung gilt wieder. */
	zurueckholen(id: string, version: number): Promise<Antwort>;
	/** Die Schritte eines anderen Rezepts, für den Zeitplan. */
	ablauf(rezept: string): Promise<Mit<{ schritte: Ablaufschritt[] }>>;
	/** Holt ein Rezept von einer Webseite. `neu`: Es kam eben dazu. */
	importieren(link: string): Promise<Mit<{ id: string; neu: boolean }>>;
}

export type Bearbeitung = { wer: string; rezept: string; id: string };
/** Etwas, das nicht hochkam und um das sich jemand kümmern muss. */
export type Angebot = { id: string; wann: number; /** Warum der Server es nicht nahm. */ grund: string | null };

/** Was diese Seite vom Browser braucht. In den Tests ist es einer aus Pappe. */
export type Browser = {
	indexedDB: () => IDBFactory | undefined;
	/** Fehlt ohne sichere Verbindung (http). */
	locks: () => Pick<LockManager, 'request' | 'query'> | undefined;
	fetch: typeof fetch;
	jetzt: () => number;
};

const ist_stand = (x: unknown): x is Stand => {
	const s = x as Stand | null;
	return !!s && Number.isInteger(s.version) && typeof s.entwurf === 'boolean' && Array.isArray(s.dokument?.schritte);
};
const ist_antwort = (x: any): x is Aufnahmeantwort =>
	!!x && (Array.isArray(x.sicht?.dokument?.schritte) || x.ende === null || typeof x.ende === 'string');
/** Was dasteht, solange nichts hinausgeht. */
export const verbindung_meldung = (zustand: Zustand, ablage_geht: boolean) =>
	`${zustand === 'abgemeldet' ? 'Du bist nicht mehr angemeldet' : 'Ohne Verbindung'}. ${ablage_geht ? 'Dein Stand bleibt auf diesem Gerät.' : 'Dein Stand steht nur auf dieser Seite, lass sie offen.'}`;
const sperre = (id: string) => `styr-editor/${id}`;

/** Alles für eine geladene Seite. Ein Tab hat genau eine. */
export function seite_im(browser: Browser) {
	const ablagen = new Ablagen(browser.indexedDB, browser.jetzt);

	/* --- Leitung ------------------------------------------------------- */

	/** Eine Anfrage zu Rezept `id` und ihre Antwort. `offen`: Ein 404 ist hier kein Nein, sondern irgendetwas auf dem Weg. */
	const fragen_fuer =
		(id: string, wer: string) =>
		async (weg: string, init: RequestInit = {}, { geduld = GEDULD_MS, offen = false } = {}): Promise<{ status: number; inhalt: any } | Scheitern> => {
			if (offline()) return { art: 'netz' };
			try {
				const a = await browser.fetch(pfad(weg), {
					signal: AbortSignal.timeout(geduld),
					cache: 'no-store',
					...init,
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
	const mit = (method: string, koerper: object): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) });

	/** `wer` geht mit: Ist inzwischen jemand anderes angemeldet, nimmt der Server nichts an. */
	function leitung_fuer(id: string, wer: string): Editorleitung {
		const fragen = fragen_fuer(id, wer);
		const hier = (weg: string) => `/rezepte/${id}${weg}`;
		const kern = { offen: true };
		/** Antwortet Styr etwas anderes als erwartet, ist es offen. */
		const nur_wenn = <T extends object>(a: { status: number; inhalt: any } | Scheitern, wie: (x: any) => T | null): ({ art: 'da' } & T) | Scheitern => {
			if ('art' in a) return a;
			const gut = wie(a.inhalt);
			return gut ? { art: 'da', ...gut } : { art: 'netz' };
		};
		const erfolg = (a: { status: number; inhalt: any } | Scheitern): { art: 'gesichert' } | Scheitern =>
			'art' in a ? a : a.inhalt?.erfolg === true ? { art: 'gesichert' } : { art: 'netz' };
		const getan = (a: { status: number; inhalt: any } | Scheitern) => nur_wenn(a, (x) => (x?.erfolg === true ? {} : null));
		const stand = (a: { status: number; inhalt: any } | Scheitern): Antwort =>
			'art' in a ? a : ist_stand(a.inhalt) ? { art: a.status === 409 ? 'veraltet' : 'gesichert', stand: a.inhalt } : { art: 'netz' };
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
			loeschen: async (nur_leer = false) => getan(await fragen(hier(`/dokument${nur_leer ? '?leer' : ''}`), { method: 'DELETE', keepalive: true }, kern)),
			variante: async () => nur_wenn(await fragen(hier('/variante'), mit('POST', {}), kern), (x) => (typeof x?.id === 'string' ? { id: x.id } : null)),
			fassungen: async () => nur_wenn(await fragen(hier('/fassungen')), (x) => (Array.isArray(x) ? { liste: x } : null)),
			fassung: async (f) => nur_wenn(await fragen(hier(`/fassungen/${f}`)), (x) => (Array.isArray(x?.schritte) ? { inhalt: x } : null)),
			benennen: async (f, name) => getan(await fragen(hier(`/fassungen/${f}`), mit('PATCH', { name }))),
			zurueckholen: async (f, version) => stand(await fragen(hier(`/fassungen/${f}`), mit('POST', { version }))),
			ablauf: async (rezept) => nur_wenn(await fragen(`/rezepte/${rezept}/ablauf`), (x) => (Array.isArray(x) ? { schritte: x } : null)),
			importieren: async (link) =>
				nur_wenn(await fragen('/rezepte/neu', mit('POST', { link }), { geduld: IMPORT_GEDULD_MS }), (x) => (typeof x?.id === 'string' ? { id: x.id, neu: x.neu === true } : null))
		};
	}

	/** Dasselbe für eine Aufnahme (lib/aufnahme.svelte.ts). */
	function aufnahmewege_fuer({ rezept, wer, id: von }: Bearbeitung): Aufnahmewege {
		const fragen = fragen_fuer(rezept, wer);
		const kern = { offen: true };
		const antwort = (a: { status: number; inhalt: any } | Scheitern): Ergebnis => {
			if ('art' in a) return a;
			if (ist_antwort(a.inhalt)) return { art: 'da', antwort: a.inhalt };
			return a.status === 409 && typeof a.inhalt?.fehler === 'string' ? { art: 'abgelehnt', fehler: a.inhalt.fehler } : { art: 'netz' };
		};
		const hier = `/rezepte/${rezept}/aufnehmen`;
		const post = async (n: object) => antwort(await fragen(`${hier}/stand`, mit('POST', { von, ...n }), kern));
		return {
			lesen: async () => antwort(await fragen(`${hier}/stand`, {}, kern)),
			async senden(w, foto) {
				const her_ms = Math.max(0, browser.jetzt() - w.wann);
				const h = w.handlung;
				if (!foto || h.art !== 'foto') return post({ id: w.id, her_ms, ...h });
				const q = new URLSearchParams({ id: w.id, von, her_ms: String(her_ms), ...(h.schritt ? { schritt: h.schritt } : {}) });
				return antwort(await fragen(`${hier}/foto?${q}`, { method: 'POST', headers: { 'content-type': foto.typ }, body: foto.bytes }, { geduld: FOTO_GEDULD_MS, offen: true }));
			},
			abschliessen: (was) => post({ id: crypto.randomUUID(), ...was }),
			async namen(frage, signal) {
				const a = await fragen(`${hier}/namen?${new URLSearchParams(frage)}`, { signal });
				return 'art' in a || !Array.isArray(a.inhalt?.namen) ? [] : a.inhalt.namen;
			}
		};
	}

	/** Beginnt eine Aufnahme, ohne `rezept` eine neue. Dieselbe `id` noch einmal beginnt nichts Neues. */
	async function aufnahme_beginnen(wer: string, n: { id: string; rezept?: string }): Promise<Mit<{ rezept: string }>> {
		const a = await fragen_fuer(n.rezept ?? '', wer)('/rezepte/aufnehmen', mit('POST', n));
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

	const ablage_fuer = <S = Gemerkt>(b: Bearbeitung): Ablage<S> =>
		ablagen.fuer<S>(b, (neu) => {
			heisst.set(b.id, neu);
			if (hier_offen.has(b.id)) hier_offen.add(neu);
			else hier_geschlossen.add(neu);
		});

	/** Hält die Bearbeitung für diesen Tab fest, bis zum Aufruf der Antwort. */
	function festhalten({ id, rezept }: Bearbeitung): () => void {
		hier_offen.add(id);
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
			los();
		};
	}

	/** Tut etwas mit einem Datensatz, den niemand mehr offen hat. Hat ihn noch ein anderer Tab, kommt `spaeter`, sobald der zugeht. */
	async function verwaist({ id }: { id: string }, tun: () => Promise<void>, spaeter: () => void) {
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
	const name = (d: Datensatz | Datensatz<Handlungen>) => (ist_aufnahme(d) ? 'Eine Aufnahme' : d.stand.dokument.titel ? `„${d.stand.dokument.titel}“` : 'Ein Rezept ohne Namen');

	/**
	 * Bringt hoch, was frühere Bearbeitungen dieser Person im Gerät gelassen
	 * haben: beim Start, beim Öffnen und Schließen des Editors und wenn das
	 * Netz wiederkommt. Antwortet der Server nicht, kommt der nächste
	 * Versuch von selbst.
	 */
	function nachholen(wer: string, sagen: (text: string) => void): Promise<void> {
		clearTimeout(uhr);
		if (offline()) return Promise.resolve();
		laeuft = laeuft
			.then(async () => {
				let nochmal = false;
				const alle = (await ablagen.alle(wer).catch(() => [])).filter((d) => !d.angehalten);
				for (const d of alle)
					await verwaist(
						d,
						async () => void (nochmal = (ist_aufnahme(d) ? (await aufnahme_nachholen(d, sagen)) === 'netz' : await eine_nachholen(d, sagen)) || nochmal),
						() => void nachholen(wer, sagen)
					);
				// Ohne Sperren weiß niemand, ob daran noch jemand tippt. Einmal je Seite steht es wenigstens da.
				const fremd = browser.locks() ? undefined : alle.find((d) => !rezepte_offen.has(d.rezept) && !hier_geschlossen.has(d.id));
				if (fremd && !gesagt) {
					gesagt = true;
					sagen(`${name(fremd)}: Auf diesem Gerät liegen Änderungen, die noch nicht gesichert sind. Beim ${ist_aufnahme(fremd) ? 'Aufnehmen' : 'Bearbeiten'} kannst du sie übernehmen.`);
				}
				clearTimeout(uhr);
				if (nochmal) uhr = setTimeout(() => void nachholen(wer, sagen), NOCHMAL_MS);
			})
			.catch((f) => console.error('Styr: Nachholen ging nicht.', f));
		return laeuft;
	}

	/** true: Es lag an der Verbindung, später noch einmal. */
	async function eine_nachholen(gesehen: Datensatz, sagen: (text: string) => void): Promise<boolean> {
		const da = await ablagen.uebernehmen(gesehen).catch(() => null);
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
			await editor.verwerfen();
			sagen(`${name(datensatz)} wurde inzwischen gelöscht. Deine letzten Änderungen daran sind damit weg.`);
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

	/**
	 * Schickt die Handlungen, die eine Aufnahme zurückließ. Mit dem Rest
	 * geht es beim nächsten Mal weiter. `weg`: Jemand anderes war schneller.
	 */
	async function aufnahme_nachholen(gesehen: Datensatz<Handlungen>, sagen: (text: string) => void): Promise<'da' | 'weg' | 'netz' | 'abgemeldet'> {
		const da = await ablagen.uebernehmen(gesehen).catch(() => null);
		if (!da) return 'weg';
		let spaet = false;
		const schlange = new Schlange({
			wege: aufnahmewege_fuer(da.datensatz),
			ablage: da.ablage,
			gemerkt: { stand: da.datensatz.stand, fotos: da.fotos },
			sagen,
			angekommen: (a) => 'ende' in a && a.spaet && (spaet = true)
		});
		const e = await schlange.schicken();
		if (spaet) sagen(ZU_SPAET);
		if (e?.art === 'fehlt') {
			await da.ablage.schreiben(null, new Map());
			sagen('Eine Aufnahme wurde inzwischen gelöscht. Was zuletzt auf diesem Gerät dazukam, ist damit weg.');
		}
		return e?.art === 'netz' || e?.art === 'abgemeldet' ? e.art : 'da';
	}

	/* --- Anbieten -------------------------------------------------------- */

	/** Was zu diesem Rezept im Gerät liegt und nicht von selbst hochgeht, das Älteste zuerst. Ein Dokument nimmt nur der Editor. */
	async function angebote(wer: string, rezept: string, nur_aufnahmen = false): Promise<Angebot[]> {
		const locks = browser.locks();
		const gehalten = new Set(locks ? (await locks.query()).held?.map((s) => s.name) : []);
		return (await ablagen.alle(wer).catch(() => []))
			.filter((d) => d.rezept === rezept && (!nur_aufnahmen || ist_aufnahme(d)) && !hier_offen.has(d.id) && !gehalten.has(sperre(d.id)) && (!locks || d.angehalten !== null))
			.sort((a, b) => a.wann - b.wann)
			.map((d) => ({ id: d.id, wann: d.wann, grund: d.angehalten }));
	}

	const finden = async (wer: string, id: string) => (await ablagen.alle(wer)).find((d) => d.id === id);

	/**
	 * Nimmt ein Angebot in den offenen Editor. Nur ein Tab bekommt es.
	 * `weg`: Es gibt es nicht mehr. `netz`: Es widerspricht dem Stand, und
	 * für die Fassung fehlt die Verbindung. Es liegt weiter da. Handlungen
	 * einer Aufnahme gehen an den Server und kommen von dort.
	 */
	async function uebernehmen(wer: string, id: string, editor: RezeptEditor | null, sagen: (text: string) => void = () => {}): Promise<'da' | 'weg' | 'netz'> {
		const gesehen = await finden(wer, id);
		if (!gesehen) return 'weg';
		if (ist_aufnahme(gesehen)) {
			const e = await aufnahme_nachholen(gesehen, sagen);
			await editor?.holen();
			return e === 'abgemeldet' ? 'netz' : e;
		}
		const da = editor && (await ablagen.uebernehmen(gesehen));
		if (!da) return 'weg';
		return (await editor.hereinnehmen(id, da.datensatz.stand, da.fotos)) ? 'da' : 'netz';
	}
	async function verwerfen(wer: string, id: string): Promise<void> {
		const gesehen = await finden(wer, id);
		if (gesehen) await ablagen.verwerfen(gesehen);
	}

	/* --- Abmelden --------------------------------------------------------- */

	return {
		leitung_fuer,
		aufnahmewege_fuer,
		aufnahme_beginnen,
		ablage_fuer,
		festhalten,
		nachholen,
		angebote,
		uebernehmen,
		verwerfen,
		/** Liegt von dieser Person noch etwas im Gerät, das nicht oben ist? */
		ungesichert: async (wer: string): Promise<boolean> => (await ablagen.alle(wer).catch(() => [])).length > 0,
		/** Löscht alles von dieser Person aus dem Gerät. false: Es ging nicht. */
		vergessen: (wer: string): Promise<boolean> => ablagen.vergessen(wer)
	};
}

export const { leitung_fuer, aufnahmewege_fuer, aufnahme_beginnen, ablage_fuer, festhalten, nachholen, angebote, uebernehmen, verwerfen, ungesichert, vergessen } = seite_im({
	indexedDB: () => (typeof indexedDB === 'undefined' ? undefined : indexedDB),
	locks: () => (typeof navigator === 'undefined' ? undefined : navigator.locks),
	fetch: (adresse, init) => fetch(adresse, init),
	jetzt: () => Date.now()
});
