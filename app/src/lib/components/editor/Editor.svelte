<script lang="ts">
	/**
	 * Der Rezepteditor (2026-12-23): eine Seite je Schritt wie im
	 * Kochmodus, darüber der Streifen aller Schritte, ab dem Tablet links
	 * als Spalte. Am Telefon füllt er den Bildschirm.
	 *
	 * Hier steht, welche Seite und welches Blatt offen ist. Der Zustand des
	 * Rezepts selbst steckt in lib/rezept_editor.svelte.ts, gesichert wird
	 * dort von allein.
	 *
	 * Die Höhe folgt dem sichtbaren Ausschnitt: Kommt am iPhone die
	 * Tastatur, bleiben der Satz und die Knöpfe unten über ihr.
	 */
	import './editor.css';
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { bild_verkleinern } from '#lib/bild';
	import type { Bekanntes } from '#lib/eingabe';
	import { feld_beginnt, feld_geaendert, feld_kann } from '#lib/feld_verlauf';
	import { fragliche_seiten } from '#lib/fraglich';
	import { gesprochenes_anhaengen } from '#lib/gelesen';
	import { glaettbar, vorschlaege_annehmen } from '#lib/saetze_glaetten';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { teilschritte } from '#lib/kochschritte';
	import { halten } from '#lib/halten';
	import { Hinweise, type Angebote, type Art } from '#lib/ki_hinweise.svelte';
	import { hoeren } from '#lib/live';
	import { Mikrofon } from '#lib/mikrofon.svelte';
	import { nach_dem_tipp } from '#lib/nach_dem_tipp';
	import { keine_verbindung, offline } from '#lib/netz';
	import { host, ist_link } from '#lib/neues_rezept.svelte';
	import { pfad } from '#lib/pfad';
	import {
		ist_leer,
		rezept_leer,
		schritt_aendern,
		schritt_einfuegen,
		schritt_entfernen,
		schritt_teilen,
		schritt_verbinden,
		schritt_verdoppeln,
		schritt_verschieben,
		schritt_zurueckholen,
		stelle_von,
		verbindbar,
		zwei_fotos
	} from '#lib/rezept_bearbeiten';
	import { gleich } from '#lib/rezept_abgleich';
	import { HOECHSTENS, neuer_schritt } from '#lib/rezept_dokument';
	import { RezeptEditor, type Scheitern, type Stand } from '#lib/rezept_editor.svelte';
	import { ablage_fuer, bei_abmeldung, festhalten, leitung_fuer, nachholen, uebernehmen, verbindung_meldung, type Angebot } from '#lib/rezept_leitung';
	import { Vorleser, type Eingesetzt } from '#lib/vorleser.svelte';
	import { Waagenblick } from '#lib/waage.svelte';
	import type { Ablaufschritt } from '#lib/zeitplan';
	import Aktionsblatt from '../Aktionsblatt.svelte';
	import Eingabedialog from '../Eingabedialog.svelte';
	import Kontextmenue, { type Eintrag } from '../Kontextmenue.svelte';
	import Liegengeblieben from '../Liegengeblieben.svelte';
	import NichtVerlieren from '../NichtVerlieren.svelte';
	import Symbol from '../Symbol.svelte';
	import AnteilBlatt from './AnteilBlatt.svelte';
	import FassungenBlatt from './FassungenBlatt.svelte';
	import GlaettenBlatt from './GlaettenBlatt.svelte';
	import HitzeBlatt from './HitzeBlatt.svelte';
	import Leiste from './Leiste.svelte';
	import QuelleBlatt from './QuelleBlatt.svelte';
	import RezeptWahl, { type Rezeptkurz } from './RezeptWahl.svelte';
	import Satzfeld from './Satzfeld.svelte';
	import Schrittseite from './Schrittseite.svelte';
	import Seitenblatt from './Seitenblatt.svelte';
	import Sprechleiste from './Sprechleiste.svelte';
	import Titelseite from './Titelseite.svelte';
	import ZeitBlatt from './ZeitBlatt.svelte';
	import Zeitplan from './Zeitplan.svelte';
	import ZutatBlatt, { type Zutatwahl } from './ZutatBlatt.svelte';
	import { neue_id } from '#lib/uuid';

	let {
		id,
		stand,
		wer,
		aufnahme,
		rezepte,
		ablaeufe,
		nicht_einfuegen,
		bekannte,
		verben,
		waage,
		ki
	}: {
		id: string;
		stand: Stand;
		/** Wer angemeldet ist: Was im Gerät liegt, gehört dieser Person. */
		wer: string;
		/** Der Entwurf gehört zu einer Aufnahme beim Kochen: Von dort kommt man, dorthin geht es zurück. */
		aufnahme: boolean;
		rezepte: Rezeptkurz[];
		ablaeufe: Record<string, Ablaufschritt[]>;
		nicht_einfuegen: string[];
		bekannte: Bekanntes[];
		verben: string[];
		waage: boolean;
		/** Rezepte lesen lassen und Sprechen (docs/ki.md). null: nicht eingerichtet, dann ist nichts davon zu sehen. */
		ki: Angebote;
	} = $props();
	const lesen = $derived(ki.lesen !== null);
	const sprache = $derived(ki.sprache !== null);

	/* Der Editor wird einmal je Rezept gebaut; die Seite setzt bei einem anderen neu an ({#key}). */
	const sagen = (text: string) => hinweis_zeigen({ text }, 7000);
	const bearbeitung = untrack(() => ({ wer, rezept: id, id: neue_id() }));
	/** Alles, was dieser Editor den Server fragt, geht hier entlang. */
	const hinweise = untrack(() => new Hinweise(ki));
	const leitung = untrack(() => leitung_fuer(id, wer, hinweise));
	const editor = untrack(() => new RezeptEditor(stand, { leitung, ablage: ablage_fuer(bearbeitung), sagen, verkleinern: (b) => bild_verkleinern(b as File) }));
	const warum = (a: Scheitern) =>
		a.art === 'netz' ? 'Keine Verbindung. Später noch einmal versuchen.' : a.art === 'abgemeldet' ? 'Du bist nicht mehr angemeldet.' : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : a.fehler;
	const blick = untrack(() => (waage ? new Waagenblick() : null));
	const dok = $derived(editor.dok);

	/* --- Welche Seite -------------------------------------------------- */
	type Seite = { art: 'titel' } | { art: 'schritt'; id: string; /** Wohin er käme, solange es ihn nicht gibt. */ stelle: number };
	const neue_seite = (stelle: number): Seite => ({ art: 'schritt', id: neue_id(), stelle });
	const erste = (): Seite => (editor.dok.schritte[0] ? { art: 'schritt', id: editor.dok.schritte[0].id, stelle: 0 } : neue_seite(0));
	let seite = $state.raw<Seite>(untrack(erste));
	/** Ein leeres Rezept beginnt mit dem Namen über dem ersten Schritt. */
	let anfang = $state(untrack(() => editor.dok.schritte.length === 0 && editor.dok.zutaten.length === 0));
	let plan = $state(false);
	/* Sobald der erste Schritt steht, gehört der Name auf seine eigene Seite. Nicht mitten im Tippen, sonst springt der Satz. */
	function anfang_beenden() {
		if (anfang && editor.dok.schritte.length > 0 && !(document.activeElement instanceof HTMLTextAreaElement)) anfang = false;
	}
	$effect(() => {
		void editor.dok;
		untrack(anfang_beenden);
	});

	const schritt_id = $derived(seite.art === 'schritt' ? seite.id : null);
	const offener = $derived(dok.schritte.find((s) => s.id === schritt_id) ?? null);
	const stelle = $derived(seite.art !== 'schritt' ? -1 : offener ? stelle_von(dok, offener.id) : seite.stelle);
	const unbeschrieben = $derived(seite.art === 'schritt' && !offener?.text && !offener?.unterrezept);

	let schrittseite: Schrittseite | undefined = $state();
	let titelseite: Titelseite | undefined = $state();
	let namensfeld: Satzfeld | undefined = $state();
	let rolle: HTMLElement | undefined = $state();
	let ansage = $state('');
	const ansagen = (text: string) => (ansage = text);

	/** Zu einer Seite. Ein Schritt, in dem nichts steht, verschwindet dabei. */
	async function gehen(ziel: Seite, o: { cursor?: number; fokus?: boolean } = {}) {
		schrittseite?.uebernehmen();
		const von = offener;
		if (von && ist_leer(von) && (ziel.art !== 'schritt' || ziel.id !== von.id)) editor.aendern((d) => schritt_entfernen(d, von.id));
		if (ziel.art === 'schritt' && ziel.stelle > editor.dok.schritte.length) ziel = { ...ziel, stelle: editor.dok.schritte.length };
		seite = ziel;
		anfang = false;
		editor.gruppe_beenden();
		await tick();
		if (o.fokus || o.cursor !== undefined) schrittseite?.fokus(o.cursor);
		else rolle?.scrollTo(0, 0);
		if (seite.art === 'schritt') ansagen(`Schritt ${stelle + 1} von ${Math.max(stelle + 1, editor.dok.schritte.length)}`);
	}
	const zu_schritt = (i: number, o = {}) => {
		const s = editor.dok.schritte[i];
		return gehen(s ? { art: 'schritt', id: s.id, stelle: i } : neue_seite(i), o);
	};
	const waehlen = (was: string) =>
		gehen(was === 'titel' ? { art: 'titel' } : was === 'neu' ? neue_seite(editor.dok.schritte.length) : { art: 'schritt', id: was, stelle: Math.max(0, stelle_von(editor.dok, was)) });
	/** Nach dem Satz geht es mit einem neuen Schritt weiter, auch zwischen zweien. */
	const weiter_tippen = () => gehen(neue_seite(stelle + 1), { fokus: true });

	/* Rückgängig kann den gezeigten Schritt wegnehmen oder einen anderen ändern: Dann dorthin. */
	async function blaettern(richtung: 'zurueck' | 'vor') {
		// Mit der Maus kommt der Klick vor dem Verlassen des Feldes: Erst lesen, was darin steht, sonst fehlt es nach „Wiederholen“ an den Zeilen.
		schrittseite?.uebernehmen();
		const vorher = editor.dok;
		if (richtung === 'zurueck') editor.rueckgaengig();
		else editor.wiederholen();
		const nachher = editor.dok;
		if (nachher === vorher) return;
		if (!plan) {
			// Nach dem Sichern ist alles neu gebaut, auch was gleich blieb: Es zählt, was darin steht.
			const alt = new Map(vorher.schritte.map((s) => [s.id, s]));
			const anders = nachher.schritte.find((s) => !gleich(alt.get(s.id), s));
			const hier = schritt_id !== null && nachher.schritte.some((s) => s.id === schritt_id);
			const hier_geaendert = hier && !gleich(alt.get(schritt_id!), nachher.schritte.find((s) => s.id === schritt_id));
			if (nachher.titel !== vorher.titel || nachher.portionen !== vorher.portionen || !gleich(nachher.zutaten, vorher.zutaten)) {
				if (!anfang) seite = { art: 'titel' };
			} else if (anders && !hier_geaendert) seite = { art: 'schritt', id: anders.id, stelle: stelle_von(nachher, anders.id) };
			else if (!hier && seite.art === 'schritt') {
				const i = Math.min(seite.stelle, nachher.schritte.length - 1);
				if (i >= 0) seite = { art: 'schritt', id: nachher.schritte[i].id, stelle: i };
			}
		}
		// Ganz zurück am Anfang: Das leere Rezept beginnt wieder mit dem Namen.
		if (editor.entwurf && !plan && rezept_leer(nachher)) {
			seite = neue_seite(0);
			anfang = true;
		}
		await tick();
		schrittseite?.getauscht();
		feld_beginnt(document.activeElement);
		ansagen(richtung === 'zurueck' ? 'Rückgängig gemacht' : 'Wiederholt');
	}

	function kuerzel(e: KeyboardEvent) {
		if (!(e.metaKey || e.ctrlKey) || e.altKey || e.isComposing) return;
		const taste = e.key.toLowerCase();
		const richtung = taste === 'z' ? (e.shiftKey ? 'vor' : 'zurueck') : taste === 'y' && e.ctrlKey ? 'vor' : null;
		if (!richtung || feld_kann(e.target, richtung)) return;
		e.preventDefault();
		// Hinter einem offenen Blatt sähe niemand, was dabei verschwindet.
		if (!document.querySelector('dialog[open]')) void blaettern(richtung);
	}

	/* --- Blätter und Menüs --------------------------------------------- */
	let zutat = $state<Zutatwahl | null>(null);
	let zutatblatt: ZutatBlatt | undefined = $state();
	let zeit = $state<string | null>(null);
	let hitze = $state<string | null>(null);
	let anteil = $state<string | null>(null);
	let quelle = $state(false);
	let fassungen = $state(false);
	let rezeptwahl = $state<{ stelle: number; statt: string | null } | null>(null);
	let ueberschrift = $state<string | null>(null);
	let loeschen = $state(false);
	let menue = $state<{ anker: DOMRect; schritt: string | null } | null>(null);

	const titel_von = (r: string) => rezepte.find((x) => x.id === r)?.titel || 'Anderes Rezept';
	const einfuegbar = $derived(rezepte.filter((r) => !r.entwurf && !nicht_einfuegen.includes(r.id)));

	function rezept_einfuegen(r: string) {
		const w = rezeptwahl!;
		rezeptwahl = null;
		const neu = neuer_schritt({ unterrezept: { id: r, faktor: 1 } });
		editor.aendern((d) => {
			const i = w.statt === null ? -1 : stelle_von(d, w.statt);
			return schritt_einfuegen(i >= 0 && ist_leer(d.schritte[i]) ? schritt_entfernen(d, w.statt!) : d, neu, w.stelle);
		});
		void gehen({ art: 'schritt', id: neu.id, stelle: w.stelle });
	}

	/* Ein gerade eingesetztes Rezept bringt seine Zeiten nach. Ohne sie zählt es wie jeder Schritt ohne Zeit. */
	let nachgeladen = $state.raw<Record<string, Ablaufschritt[]>>({});
	const alle_ablaeufe = $derived({ ...ablaeufe, ...nachgeladen });
	$effect(() => {
		if (!plan) return;
		for (const r of new Set(dok.schritte.flatMap((s) => s.unterrezept?.id ?? []))) if (!untrack(() => alle_ablaeufe)[r]) void ablauf_holen(r);
	});
	async function ablauf_holen(r: string) {
		const a = await leitung.ablauf(r);
		// Ging es nicht, beim nächsten Öffnen des Zeitplans wieder.
		if (a.art === 'da') nachgeladen = { ...nachgeladen, [r]: a.schritte };
	}

	/* --- Verbinden ----------------------------------------------------- */
	/** Zwei Schritte mit je einem Foto sollen einer werden. */
	let zwei = $state<{ schritt: string; cursor: boolean } | null>(null);
	/** Hängt einen Schritt an den davor. `cursor`: Es geht im Satz weiter, wo der zweite beginnt. */
	function verbinden(sid: string, cursor: boolean, foto?: 'vorn' | 'hinten'): boolean {
		if (!verbindbar(editor.dok, sid)) return false;
		if (!foto && zwei_fotos(editor.dok, sid)) {
			zwei = { schritt: sid, cursor };
			return true;
		}
		const v = schritt_verbinden(editor.dok, sid, foto);
		if (!v) return false;
		editor.gruppe_beenden();
		editor.aendern(v.dokument);
		void gehen({ art: 'schritt', id: v.id, stelle: stelle_von(v.dokument, v.id) }, cursor ? { cursor: v.stelle } : {});
		return true;
	}
	const zwei_stelle = $derived(zwei ? stelle_von(dok, zwei.schritt) : -1);
	function foto_behalten(foto: 'vorn' | 'hinten') {
		const z = zwei!;
		zwei = null;
		verbinden(z.schritt, z.cursor, foto);
	}

	/** Wo sich ein Satz sinnvoll teilen lässt: am Cursor, sonst am ersten Satzende, Komma oder „und“. */
	function teilstelle(sid: string): number | null {
		const s = editor.dok.schritte.find((x) => x.id === sid);
		if (!s || s.unterrezept) return null;
		const mitte = (n: number | null) => n !== null && !!s.text.slice(0, n).trim() && !!s.text.slice(n).replace(/[\s.,;]/g, '');
		const cursor = sid === schritt_id ? (schrittseite?.cursor() ?? null) : null;
		if (mitte(cursor)) return cursor;
		const naht = s.text.search(/(?<=[.!?])\s+\S|,\s|;\s|\s(?:und|dann)\s/);
		return naht > 0 && mitte(naht) ? naht : null;
	}

	function schritt_loeschen(sid: string) {
		const i = stelle_von(editor.dok, sid);
		const weg = editor.dok.schritte[i];
		if (!weg) return;
		editor.aendern((d) => schritt_entfernen(d, sid));
		const danach = editor.dok;
		if (sid === schritt_id) void zu_schritt(Math.min(i, danach.schritte.length - 1));
		hinweis_zeigen({
			text: 'Schritt gelöscht',
			rueckgaengig: () => {
				if (editor.dok === danach) editor.rueckgaengig();
				// Oben schon zurückgenommen, oder es ging seither weiter.
				else editor.aendern((d) => schritt_zurueckholen(d, weg, i));
				void gehen({ art: 'schritt', id: sid, stelle: i });
			}
		});
	}

	const eintraege = $derived.by((): Eintrag[] => {
		if (!menue) return [];
		const zu = (f: () => void) => () => {
			menue = null;
			f();
		};
		const sid = menue.schritt;
		if (sid === null)
			return [
				...(dok.schritte.length > 0 ? [{ text: plan ? 'Schritte' : 'Zeitplan', tun: zu(plan ? plan_zu : plan_auf) }] : []),
				...(!aufnahme && !unberuehrt && (editor.entwurf || dok.schritte.length > 0) ? [{ text: 'Beim Kochen aufnehmen', tun: zu(() => void aufnehmen()) }] : []),
				{ text: 'Fassungen', tun: zu(() => (fassungen = true)) },
				...(lesen && glaettbar(dok).length > 0 ? [{ text: 'Sätze glätten', tun: zu(() => (glaetten = true)) }] : []),
				{ text: 'Als Variante sichern', tun: zu(() => void variante()) },
				{ text: 'Quelle und Beschreibung', tun: zu(() => (quelle = true)) },
				{ text: editor.entwurf ? 'Entwurf löschen' : 'Rezept löschen', zerstoerend: true, tun: zu(() => (loeschen = true)) }
			];
		const i = stelle_von(dok, sid);
		if (i < 0) return [];
		const teil = teilstelle(sid);
		return [
			...(teil === null
				? []
				: [
						{
							text: 'Teilen',
							tun: zu(() => {
								const t = schritt_teilen(editor.dok, sid, teil);
								if (!t) return;
								editor.aendern(t.dokument);
								void gehen({ art: 'schritt', id: t.id, stelle: i + 1 });
							})
						}
					]),
			...(verbindbar(dok, sid)
				? [
						{
							text: 'Mit dem vorigen verbinden',
							tun: zu(() => {
								schrittseite?.uebernehmen();
								verbinden(sid, false);
							})
						}
					]
				: []),
			{
				text: 'Duplizieren',
				tun: zu(() => {
					const v = schritt_verdoppeln(editor.dok, sid);
					if (!v) return;
					editor.aendern(v.dokument);
					void gehen({ art: 'schritt', id: v.id, stelle: i + 1 });
				})
			},
			{ text: 'Überschrift', wert: dok.schritte[i].abschnitt ?? undefined, tun: zu(() => (ueberschrift = sid)) },
			...(sprache && !dok.schritte[i].unterrezept ? [{ text: 'Weitersprechen', tun: zu(() => void sprechen({ id: sid, stelle: i })) }] : []),
			{ text: 'Anderes Rezept einfügen', tun: zu(() => (rezeptwahl = { stelle: i + 1, statt: null })) },
			...(i > 0 ? [{ text: 'Nach vorn', tun: zu(() => editor.aendern((d) => schritt_verschieben(d, i, i - 1))) }] : []),
			...(i < dok.schritte.length - 1 ? [{ text: 'Nach hinten', tun: zu(() => editor.aendern((d) => schritt_verschieben(d, i, i + 1))) }] : []),
			{ text: 'Löschen', zerstoerend: true, tun: zu(() => schritt_loeschen(sid)) }
		];
	});

	/* --- Zeitplan ------------------------------------------------------ */
	function plan_auf() {
		schrittseite?.uebernehmen();
		if (offener && ist_leer(offener)) editor.aendern((d) => schritt_entfernen(d, offener.id));
		if (!editor.dok.schritte.some((s) => s.id === schritt_id)) seite = erste();
		plan = true;
		anfang = false;
		void tick().then(() => rolle?.scrollTo(0, 0));
	}
	const plan_zu = () => (plan = false);

	/* --- Titelbild ----------------------------------------------------- */
	const titelbild = $derived(dok.bildId ? (editor.foto(dok.bildId)?.url ?? pfad(`/rezepte/${id}/schrittbild/${dok.bildId}`)) : null);

	/* Einfügen und Hineinziehen, am Rechner. */
	let darueber = $state(false);
	const bild_aus = (d: DataTransfer | null) => [...(d?.files ?? [])].find((f) => f.type.startsWith('image/'));
	function bild_nehmen(datei: File) {
		if (seite.art === 'titel') void titelseite?.foto_nehmen(datei);
		else void schrittseite?.foto_nehmen(datei);
	}
	function eingefuegt(e: ClipboardEvent) {
		// Text aus Word und Co. bringt oft ein Bild von sich mit. Gemeint ist der Text.
		const datei = e.clipboardData?.getData('text/plain') ? null : bild_aus(e.clipboardData);
		if (!datei || (plan && !schrittseite)) return;
		e.preventDefault();
		bild_nehmen(datei);
	}

	/* --- Lesen lassen und Sprechen (docs/ki.md) ------------------------- */
	const vorleser = untrack(() => new Vorleser(editor, leitung, { warum, sagen }));
	let seitenblatt: Seitenblatt | undefined = $state();
	let fotografiert = $state(false);
	let kamerawahl = $state<DOMRect | null>(null);
	let fotoknopf: HTMLButtonElement | undefined = $state();
	let glaetten = $state(false);
	/** Wohin etwas geht, sagt der Editor jeder Person, bevor es zum ersten Mal geht (lib/ki_hinweise.svelte.ts). */
	let vorher_sagen = $state.raw<{ nachricht: string; ja: string; nein?: string; antworten: (a: 'ja' | 'nein' | 'weg') => void } | null>(null);
	/** Sagt, wohin es geht, und wartet auf die Antwort. Bestätigt ist danach nur, was dastand. */
	async function erst_sagen(art: Art, ja: string, nein?: string): Promise<'ja' | 'nein' | 'weg'> {
		const frage = hinweise.frage(art);
		const antwort = await new Promise<'ja' | 'nein' | 'weg'>((antworten) => {
			vorher_sagen?.antworten('weg');
			vorher_sagen = { nachricht: frage.nachricht, ja, nein, antworten };
		});
		if (antwort === 'ja') frage.ja();
		return abgebaut ? 'weg' : antwort;
	}
	const antworten = (a: 'ja' | 'nein' | 'weg') => () => {
		const f = vorher_sagen;
		vorher_sagen = null;
		f?.antworten(a);
	};

	function foto_knopf(knopf: Element) {
		if (lesen && rezept_leer(editor.dok)) kamerawahl = knopf.getBoundingClientRect();
		else schrittseite?.foto_waehlen(knopf);
	}
	async function fotos_lesen(fotos: Blob[]) {
		fotografiert = false;
		hinweise.gesagt('lesen');
		const e = await vorleser.der_reihe_nach(() => vorleser.fotos(fotos));
		// Die Fotos sind noch da, und das Blatt sagt jetzt, an wen sie gehen.
		if (e === 'hinweis') return void (fotografiert = !abgebaut);
		if (!e) return;
		seitenblatt?.leeren();
		eingesetzt(e);
	}
	/** Ein ganzes Rezept als Text, eingefügt oder gesprochen. Es kommt hinter den Schritt, an dem man gerade ist. */
	const text_einlesen = (text: string) => void vorleser.der_reihe_nach(() => text_aufteilen(text, 'lesen'));
	/** Nur, wenn es dran ist (`der_reihe_nach()`). */
	async function text_aufteilen(text: string, art: Art) {
		const davor = seite.art === 'titel' ? (editor.dok.schritte.at(-1)?.id ?? null) : (offener?.id ?? editor.dok.schritte[seite.stelle - 1]?.id ?? null);
		let selbst = !lesen;
		while (!abgebaut) {
			if (!selbst && hinweise.muss(art)) {
				const a = await erst_sagen(art, 'Lesen lassen', 'Hier aufteilen');
				if (a === 'weg') return;
				selbst = a === 'nein';
			}
			const e = await vorleser.text(text, davor, { selbst, gesprochen: art === 'sprache' });
			if (e !== 'hinweis') return eingesetzt(e);
		}
	}
	/** Zeigt, was eben dazukam. Wer inzwischen selbst schreibt, bleibt, wo er ist. */
	function eingesetzt(e: Eingesetzt) {
		if (abgebaut) return;
		if (e.unberuehrt) {
			seite = e.erster ? { art: 'schritt', id: e.erster, stelle: stelle_von(editor.dok, e.erster) } : { art: 'titel' };
			anfang = false;
			plan = false;
			void tick().then(() => rolle?.scrollTo(0, 0));
		}
		const stellen = e.fraglich === 1 ? 'Eine Stelle war schlecht zu lesen. Sie ist markiert.' : `${e.fraglich} Stellen waren schlecht zu lesen. Sie sind markiert.`;
		if (e.fraglich > 0) hinweis_zeigen({ text: stellen }, 6000);
		else if (!e.unberuehrt) hinweis_zeigen({ text: 'Das Rezept ist gelesen und steht dabei.' }, 5000);
	}

	const mikrofon = new Mikrofon(sagen);
	/** An welchen Schritt das Gesprochene kommt: der, an dem es begann. */
	let ziel_schritt: { id: string; stelle: number } | null = null;
	let schreibt = $state.raw<AbortController | null>(null);
	const spricht = $derived(mikrofon.zustand !== 'aus' || schreibt !== null);
	/** Der Finger liegt auf dem Mikrofon. Der Knopf bleibt dann da (lib/halten.ts). */
	let haelt = $state(false);

	async function sprechen(an: { id: string; stelle: number }) {
		// Eine nach der anderen, sonst stünde das Spätere zuerst da.
		if (spricht) return sagen('Das Letzte wird noch aufgeschrieben.');
		schrittseite?.uebernehmen();
		if (hinweise.muss('sprache') && (await erst_sagen('sprache', 'Sprechen')) !== 'ja') return;
		ziel_schritt = an;
		const f = await mikrofon.beginnen();
		if (f) sagen(f);
	}
	const hier = () => (seite.art === 'schritt' ? { id: seite.id, stelle: seite.stelle } : null);
	/** Antippen beginnt, „Fertig“ hört auf. Wer gedrückt hält, hört mit dem Loslassen auf. */
	const am_mikrofon = halten({
		beginnen: () => {
			const an = hier();
			haelt = true;
			if (an) void sprechen(an);
		},
		loslassen: () => {
			haelt = false;
			const e = mikrofon.loslassen();
			if (e === 'da') void gesprochen();
			else if (e === 'zu_kurz') sagen('Zum Sprechen gedrückt halten, bis du fertig bist.');
		},
		abbrechen: () => {
			haelt = false;
			// Die Frage nach der Erlaubnis nimmt am Telefon den Finger weg. `loslassen` sagt danach, wie es weitergeht.
			if (mikrofon.zustand === 'fragt') mikrofon.loslassen();
			else mikrofon.abbrechen();
		}
	});
	async function gesprochen() {
		const an = ziel_schritt;
		const ton = await mikrofon.fertig();
		if (ton === 'weg' || !an) return;
		if (ton === 'stumm') return sagen('Darauf war nichts zu hören.');
		await aufschreiben(ton, an);
	}
	async function aufschreiben(ton: Blob, an: { id: string; stelle: number }) {
		const weg = (schreibt = new AbortController());
		const vorbei = () => weg.signal.aborted || abgebaut;
		const geschrieben = () => void (schreibt === weg && (schreibt = null));
		const war_leer = rezept_leer(editor.dok);
		// Liest gerade noch jemand das Vorige, wartet dieses hier. So steht es in der Reihenfolge, in der es gesagt ist.
		await vorleser
			.der_reihe_nach(async () => {
				while (!vorbei()) {
					const a = await leitung.verstehen(ton, weg.signal);
					if (vorbei()) return;
					if (a.art === 'hinweis') {
						// Das Gesprochene ist noch hier und geht erst, wenn die Person alle Empfänger kennt.
						if ((await erst_sagen('sprache', 'Aufschreiben')) !== 'ja') return;
						continue;
					}
					geschrieben();
					if (a.art !== 'da') return sagen(warum(a));
					// Mehr als ein Satz in ein leeres Rezept ist ein ganzes Rezept.
					if (rezept_leer(editor.dok) && teilschritte(a.text).length > 1) return text_aufteilen(a.text, 'sprache');
					editor.gruppe_beenden();
					// Wurde aus dem Vorigen ein ganzes Rezept, gibt es den leeren Schritt nicht mehr. Dann kommt es dahinter.
					const dahinter = war_leer && stelle_von(editor.dok, an.id) < 0;
					editor.aendern((d) => gesprochenes_anhaengen(d, an.id, dahinter ? d.schritte.length : an.stelle, a.text));
					editor.gruppe_beenden();
					await tick();
					schrittseite?.getauscht();
					return;
				}
			})
			.finally(geschrieben);
	}
	function sprechen_abbrechen() {
		mikrofon.abbrechen();
		schreibt?.abort();
		schreibt = null;
	}

	/* --- Kommen und Gehen ---------------------------------------------- */
	/** Statt eines Namens ein Link zu einem Rezept im Netz. Er ist kein Name, kommt nicht ins Dokument und zählt nur, solange noch nichts dasteht. */
	let link = $state<string | null>(null);
	/** Von wo es gerade geholt wird. */
	let holt = $state<string | null>(null);
	let abgebaut = false;
	$effect(() => {
		if (!rezept_leer(dok)) link = null;
	});

	function name_tippen(t: string) {
		link = editor.entwurf && ist_link(t) && rezept_leer({ ...editor.dok, titel: '' }) ? t : null;
		editor.aendern((d) => ({ ...d, titel: link === null ? t.slice(0, HOECHSTENS.titel) : '' }), 'titel');
	}
	async function name_verlassen() {
		editor.gruppe_beenden();
		if (link === null || holt || !rezept_leer(editor.dok)) return;
		const von = (holt = host(link.trim()));
		const a = await leitung.importieren(link.trim());
		holt = null;
		if (a.art !== 'da') hinweis_zeigen({ text: warum(a) }, 5000);
		// Wer inzwischen woanders ist oder selbst schreibt, bleibt dort.
		else if (abgebaut || !rezept_leer(editor.dok)) hinweis_zeigen({ text: `Das Rezept von ${von} ist da. Du findest es unter Rezepte.` }, 5000);
		else {
			link = null;
			await verlassen(`/rezepte/${a.id}${a.neu && !a.fehlt ? '?neu=import' : ''}`);
			if (a.fehlt) hinweis_zeigen({ text: a.fehlt }, 8000);
		}
	}

	let geht = false;
	/** Sichert und geht. Ein Entwurf, in dem nichts steht, bleibt nicht liegen. */
	async function verlassen(weg: string) {
		if (geht) return;
		geht = true;
		schrittseite?.uebernehmen();
		if (offener && ist_leer(offener)) editor.aendern((d) => schritt_entfernen(d, offener.id));
		await Promise.race([aufraeumen(), new Promise((r) => setTimeout(r, 2500))]);
		await goto(pfad(weg), { refreshAll: true });
		geht = false;
	}
	async function aufraeumen() {
		const leer = editor.entwurf && rezept_leer(editor.dok) && !titelbild;
		if ((await editor.sichern()) && leer) await leitung.loeschen(true);
	}
	const zurueck_weg = $derived(aufnahme ? `/rezepte/${id}/aufnehmen` : editor.entwurf ? '/rezepte' : `/rezepte/${id}`);

	/** Noch nichts geschrieben: Dann steht „Aufnehmen“ gleich oben. */
	const unberuehrt = $derived(editor.entwurf && !aufnahme && rezept_leer(dok) && !titelbild);
	/** Beim Kochen aufnehmen: ein Entwurf wächst dabei weiter, ein fertiges Rezept wird nachgekocht. */
	async function aufnehmen() {
		if (geht) return;
		schrittseite?.uebernehmen();
		if (offener && ist_leer(offener)) editor.aendern((d) => schritt_entfernen(d, offener.id));
		// Der leere Entwurf wird gleich gebraucht. Beim Hinausgehen räumt ihn sonst jemand weg.
		geht = true;
		if (await editor.alles_oben()) await goto(pfad(`/rezepte/aufnehmen?rezept=${id}`));
		else if (editor.zustand === 'ohne_netz') keine_verbindung();
		geht = false;
	}

	/** Auf Fragliches weist „Fertig“ einmal hin, dann gilt es. */
	let nachgesehen = false;
	async function fertig() {
		schrittseite?.uebernehmen();
		// Der Link im Namensfeld wird gerade geholt, oder jetzt.
		if (link !== null && rezept_leer(editor.dok)) return name_verlassen();
		if (aufnahme) {
			if (await editor.sichern()) return verlassen(zurueck_weg);
			return nicht_fertig();
		}
		if (editor.entwurf && rezept_leer(editor.dok) && !titelbild) return verlassen('/rezepte');
		if (offener && ist_leer(offener)) editor.aendern((d) => schritt_entfernen(d, offener.id));
		const [nachsehen] = editor.entwurf && !nachgesehen ? fragliche_seiten(editor.dok) : [];
		if (nachsehen) {
			nachgesehen = true;
			plan = false;
			await waehlen(nachsehen);
			return hinweis_zeigen({ text: 'Hier war etwas schlecht zu lesen. Stimmt alles, tippe noch einmal auf „Fertig“.' }, 7000);
		}
		if (!editor.dok.titel.trim()) {
			hinweis_zeigen({ text: 'Wie heißt das Rezept?' });
			plan = false;
			if (!anfang) await gehen({ art: 'titel' });
			(anfang ? namensfeld : titelseite)?.fokus();
			return;
		}
		// Ein Foto vom Telefon braucht manchmal ein paar Sekunden, bis es verkleinert und oben ist.
		const dauert = setTimeout(() => hinweis_zeigen({ text: 'Wird noch gesichert …' }), 1000);
		const ging = await editor.veroeffentlichen().finally(() => clearTimeout(dauert));
		if (ging) return verlassen(`/rezepte/${id}`);
		nicht_fertig();
	}
	function nicht_fertig() {
		if (editor.zustand === 'ohne_netz') hinweis_zeigen({ text: 'Ohne Verbindung wird es nicht fertig. Tippe noch einmal, sobald sie wieder da ist.' }, 6000);
		else if (editor.fehler) hinweis_zeigen({ text: editor.fehler }, 6000);
		// Sonst steht schon da, warum: abgemeldet, ein Foto hängt, oder jemand anderes hat etwas geändert.
	}

	async function variante() {
		if (!(await editor.alles_oben())) return keine_verbindung('Das Rezept');
		const a = await leitung.variante(editor.version);
		if (a.art === 'da') await goto(pfad(`/rezepte/${a.id}/bearbeiten?variante`));
		else hinweis_zeigen({ text: warum(a) });
	}

	async function rezept_weg() {
		loeschen = false;
		const a = await leitung.loeschen();
		if (a.art !== 'da' && a.art !== 'fehlt') return hinweis_zeigen({ text: warum(a) });
		geht = geloescht = true;
		await goto(pfad('/rezepte'), { refreshAll: true });
	}
	let geloescht = false;

	/* Solange weder der Server noch das Gerät die letzte Eingabe bestätigt hat, ginge sie mit der Seite verloren. */
	let trotzdem = $state(false);
	const ginge_verloren = () => !geloescht && editor.zustand !== 'beendet' && !editor.sauber && !editor.gemerkt;
	/* In einem anderen Tab abgemeldet: Auch hier steht dann nichts mehr. */
	$effect(() => {
		if (editor.zustand === 'beendet') location.assign(pfad('/anmelden'));
	});

	/* Ein fremder Stand hat ersetzt, woran gerade jemand tippt. Der Rest des Wortes landete sonst in dessen Satz. */
	let verdraengt = untrack(() => editor.verdraengt);
	$effect(() => {
		if (editor.verdraengt === verdraengt) return;
		verdraengt = editor.verdraengt;
		if (!(document.activeElement instanceof HTMLTextAreaElement)) return;
		schrittseite?.getauscht();
		document.activeElement.blur();
	});

	/* Über die Seitenleiste hinaus: Dann räumt das hier auf, ohne dass jemand wartet. */
	beforeNavigate(({ type }) => {
		// Dann fragt NichtVerlieren.svelte.
		if (ginge_verloren() && !trotzdem) return;
		// Ohne Netz hält das Layout den Wechsel an, der Editor bleibt offen.
		if (type === 'leave' || geht || geloescht || offline()) return;
		geht = true;
		schrittseite?.uebernehmen();
		void aufraeumen();
	});

	onMount(() => {
		const los = festhalten(bearbeitung, () => editor.merken());
		const ohne_abmeldung = bei_abmeldung(wer, () => editor.beenden());
		const zeit_da = () => {
			if (document.visibilityState === 'hidden') {
				schrittseite?.zwischendurch();
				editor.sofort_merken(zutatblatt?.offenes());
				void editor.sichern();
			} else if (editor.zustand === 'ohne_netz' || editor.zustand === 'abgemeldet') void editor.wieder_da();
			else void editor.holen();
			if (document.visibilityState === 'visible') {
				editor.offenes_vergessen();
				void nach_angeboten_sehen();
			}
		};
		const wieder_da = () => void editor.wieder_da();
		const weg = () => editor.sofort_merken(zutatblatt?.offenes());
		document.addEventListener('visibilitychange', zeit_da);
		window.addEventListener('online', wieder_da);
		window.addEventListener('pagehide', weg);
		// Vom letzten Mal lag vielleicht noch etwas im Gerät. Es geht hoch und kommt wie von einem anderen Gerät hier an.
		void nachholen(wer, sagen).then(async () => {
			if (abgebaut) return;
			const unberuehrt = rezept_leer(editor.dok) && !editor.kann_zurueck;
			await editor.holen();
			if (unberuehrt && !editor.kann_zurueck) von_vorn();
			await nach_angeboten_sehen();
		});
		if (blick) void blick.holen();

		// Schreibt jemand anderes am selben Rezept, kommt es hier an.
		const neues = () => {
			// Nicht mehr auf dem Weg hinaus: Dann ist es vielleicht gerade gelöscht.
			if (!geht && !geloescht) void editor.holen();
		};
		const auflegen = hoeren({ bereiche: { rezepte: neues } });

		return () => {
			auflegen();
			ohne_abmeldung();
			document.removeEventListener('visibilitychange', zeit_da);
			window.removeEventListener('online', wieder_da);
			window.removeEventListener('pagehide', weg);
			abgebaut = true;
			vorleser.abbrechen();
			sprechen_abbrechen();
			antworten('weg')();
			if (geloescht) {
				void editor.verwerfen().finally(los);
				return;
			}
			void editor.alles_oben().finally(async () => {
				const offen = !editor.sauber;
				await editor.schliessen();
				los();
				if (offen) void nachholen(wer, sagen);
			});
		};
	});

	/** Kam in ein leeres Rezept etwas hinein, zeigt es seinen ersten Schritt. */
	function von_vorn() {
		if (editor.dok.schritte.length === 0) return;
		seite = erste();
		anfang = false;
	}

	/* --- Liegen geblieben ---------------------------------------------- */
	let liegengeblieben: Liegengeblieben | undefined = $state();
	const nach_angeboten_sehen = () => liegengeblieben?.nachsehen();
	async function nehmen(a: Angebot) {
		schrittseite?.uebernehmen();
		const war_leer = rezept_leer(editor.dok);
		const e = await uebernehmen(a, editor, sagen);
		if (e === 'da' && war_leer) von_vorn();
		return e;
	}

	/* Ein neues Rezept beginnt mit dem Namen. Nur mit Tastatur: Am Telefon verdeckte ihre Einblendung die Verben. */
	onMount(() => {
		if (anfang && !editor.dok.titel && matchMedia('(pointer: fine)').matches) namensfeld?.fokus();
	});

	/* --- Tastatur am iPhone -------------------------------------------- */
	let sicht = $state<{ hoehe: number; oben: number } | null>(null);
	onMount(() => {
		const vv = window.visualViewport;
		if (!vv) return;
		const anpassen = () => {
			const offen = window.innerHeight - vv.height > 120;
			sicht = offen ? { hoehe: vv.height, oben: vv.offsetTop } : null;
			if (offen) requestAnimationFrame(() => rolle?.contains(document.activeElement) && document.activeElement?.scrollIntoView({ block: 'nearest' }));
		};
		vv.addEventListener('resize', anpassen);
		vv.addEventListener('scroll', anpassen);
		return () => {
			vv.removeEventListener('resize', anpassen);
			vv.removeEventListener('scroll', anpassen);
		};
	});

	const meldung = $derived(
		holt
			? `Rezept wird von ${holt} geholt …`
			: editor.zustand === 'ohne_netz' || editor.zustand === 'abgemeldet'
				? verbindung_meldung(editor.zustand, editor.ablage_geht)
				: editor.zustand === 'fehlt'
					? editor.eigenes
						? 'Das Rezept wurde gelöscht. Deine Änderungen als neues Rezept behalten?'
						: 'Das Rezept wurde gelöscht.'
					: editor.zustand === 'abgelehnt'
						? (editor.fehler ?? '')
						: ''
	);
</script>

<svelte:head><title>{plan ? 'Zeitplan: ' : ''}{dok.titel || 'Neues Rezept'}{plan ? '' : ' bearbeiten'} – Styr</title></svelte:head>
<svelte:window onkeydown={kuerzel} onpaste={eingefuegt} />
<svelte:document onfocusin={(e) => feld_beginnt(e.target)} onfocusout={() => nach_dem_tipp(anfang_beenden)} oninput={feld_geaendert} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="editor"
	class:tastatur={sicht !== null}
	class:plan
	class:darueber
	style:height={sicht ? `${sicht.hoehe}px` : undefined}
	style:top={sicht ? `${sicht.oben}px` : undefined}
	ondragover={(e) => {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		darueber = true;
	}}
	ondragleave={(e) => {
		if (!(e.currentTarget as Element).contains(e.relatedTarget as Node | null)) darueber = false;
	}}
	ondrop={(e) => {
		darueber = false;
		const datei = bild_aus(e.dataTransfer);
		if (!datei) return;
		e.preventDefault();
		bild_nehmen(datei);
	}}
>
	{#if !plan && !(anfang && dok.schritte.length === 0)}
		<div class="spalte">
			<Leiste
				{editor}
				rezeptId={id}
				{titelbild}
				aktiv={seite.art === 'titel' ? 'titel' : offener ? offener.id : 'neu'}
				{titel_von}
				onwahl={waehlen}
				onmenue={(schritt, anker) => (menue = { schritt, anker })}
				onansage={ansagen}
			/>
		</div>
	{/if}

	<header>
		<button type="button" class="kopfknopf zurueck" onclick={() => (plan ? plan_zu() : verlassen(zurueck_weg))}>
			<Symbol name="winkel-links" groesse="1.35em" />
			<span class="nur-vorlesen">Zurück:</span>
			<span class="wohin">{plan ? 'Schritte' : aufnahme ? 'Aufnahme' : editor.entwurf ? 'Rezepte' : dok.titel || 'Rezept'}</span>
		</button>
		<div class="rechts">
			{#if !unberuehrt || editor.kann_zurueck}
				<button type="button" class="kopfknopf" onclick={() => blaettern('zurueck')} disabled={!editor.kann_zurueck} aria-label="Rückgängig"><Symbol name="zurueck" groesse="1.45em" /></button>
			{/if}
			{#if !unberuehrt || editor.kann_vor}
				<!-- Schon vorher da: Käme er erst nach dem Zurücknehmen, läge er genau unter dem Finger, und der nächste Tipp stellte alles wieder her. -->
				<button type="button" class="kopfknopf" onclick={() => blaettern('vor')} disabled={!editor.kann_vor} aria-label="Wiederholen"><Symbol name="vor" groesse="1.45em" /></button>
			{/if}
			<button type="button" class="kopfknopf" onclick={(e) => (menue = { schritt: null, anker: e.currentTarget.getBoundingClientRect() })} aria-label="Mehr"><Symbol name="mehr" groesse="1.45em" /></button>
			{#if unberuehrt}
				<button type="button" class="kopfknopf aufnehmen" onclick={aufnehmen}>Aufnehmen</button>
			{/if}
			<button type="button" class="kopfknopf fett" onclick={fertig}>Fertig</button>
		</div>
	</header>

	<div class="rolle" bind:this={rolle}>
		{#if !plan}<h1 class="nur-vorlesen">{dok.titel || 'Neues Rezept'} bearbeiten</h1>{/if}
		<p class="meldung" role="status">
			{meldung}
			{#if editor.zustand === 'abgemeldet'}
				<a href={pfad(`/anmelden?weiter=${encodeURIComponent(`/rezepte/${id}/bearbeiten`)}`)} data-sveltekit-reload target={editor.ablage_geht ? undefined : '_blank'}>Anmelden</a>
			{/if}
		</p>
		{#if editor.zustand === 'fehlt' && editor.eigenes}
			<div class="behalten"><button type="button" class="ed-aktion" onclick={() => editor.wiederherstellen()}>Behalten</button></div>
		{/if}
		{#if vorleser.laeuft}
			<div class="liest">
				<p role="status">Das Rezept wird gelesen …</p>
				<button type="button" class="ed-aktion" onclick={() => vorleser.abbrechen()}>Abbrechen</button>
			</div>
		{/if}
		<Liegengeblieben bind:this={liegengeblieben} {wer} rezept={id} {nehmen} />
		<div class="inhalt">
			{#snippet schritt()}
				{#if seite.art === 'schritt'}
					<Schrittseite
						bind:this={schrittseite}
						{editor}
						rezeptId={id}
						id={seite.id}
						stelle={seite.stelle}
						{verben}
						{titel_von}
						wiegbar={(blick?.sicht?.verbunden ?? 0) > 0}
						oben={anfang && !plan ? name : undefined}
						onzutat={(w) => (zutat = w)}
						onzeit={(s) => (zeit = s)}
						onhitze={(s) => (hitze = s)}
						onanteil={(s) => (anteil = s)}
						onrezept={() => (rezeptwahl = { stelle: Math.max(0, stelle), statt: schritt_id })}
						onmenue={(s, anker) => (menue = { schritt: s, anker })}
						onweiter={weiter_tippen}
						onverbinden={(s) => verbinden(s, true)}
						oneinfuegen={text_einlesen}
						onsprung={(s, cursor) => gehen({ art: 'schritt', id: s, stelle: stelle_von(editor.dok, s) }, { cursor })}
					/>
				{/if}
			{/snippet}
			{#snippet name()}
				<div class="name">
					<Satzfeld
						bind:this={namensfeld}
						gross
						wert={link ?? dok.titel}
						beschriftung="Name des Rezepts"
						platzhalter="Name oder Link"
						hoechstens={HOECHSTENS.text}
						oninput={name_tippen}
						onverlassen={name_verlassen}
						onenter={() => schrittseite?.fokus()}
						oneinfuegen={text_einlesen}
					/>
				</div>
			{/snippet}
			{#if plan}
				<Zeitplan
					{editor}
					gewaehlt={schritt_id}
					{titel_von}
					ablaeufe={alle_ablaeufe}
					onwahl={(s) => (s === schritt_id ? (zeit = s) : (seite = { art: 'schritt', id: s, stelle: stelle_von(dok, s) }))}
					onzeit={(s) => (zeit = s)}
					onansage={ansagen}
					detail={schritt}
				/>
			{:else if seite.art === 'titel'}
				<Titelseite bind:this={titelseite} {editor} {titelbild} onbild={(daten) => editor.foto_setzen(null, daten)} onbildweg={() => editor.aendern((d) => ({ ...d, bildId: null }))} onzutat={(w) => (zutat = w)} onweiter={() => zu_schritt(0)} />
			{:else}
				{@render schritt()}
			{/if}
		</div>
	</div>

	{#if spricht}
		<Sprechleiste {mikrofon} onfertig={gesprochen} onabbrechen={sprechen_abbrechen} />
	{/if}
	{#if spricht && !haelt}
		<!-- Dort steht die Sprechleiste. -->
	{:else if plan}
		<footer class="nur-telefon">
			<button
				type="button"
				class="ed-voll ganz"
				onclick={() => {
					plan = false;
					void waehlen('neu');
				}}>Schritt hinzufügen</button
			>
		</footer>
	{:else if unbeschrieben}
		<footer class="schreiben" class:unterm-finger={spricht}>
			<button bind:this={fotoknopf} type="button" class="rund" aria-label="Foto" onclick={(e) => foto_knopf(e.currentTarget)}><Symbol name="foto" groesse="1.6rem" /></button>
			{#if sprache}
				<button
					type="button"
					class="rund mikrofon"
					aria-label="Sprechen"
					use:am_mikrofon
					onclick={() => {
						const an = hier();
						if (an) void sprechen(an);
					}}><Symbol name="mikrofon" groesse="1.6rem" /></button
				>
			{/if}
			<button type="button" class="tippen" onclick={() => schrittseite?.fokus()}>oder schreiben</button>
		</footer>
	{:else}
		<footer class="nur-telefon">
			{#if seite.art === 'schritt'}
				<button type="button" class="ed-aktion" onclick={() => (stelle > 0 ? zu_schritt(stelle - 1) : waehlen('titel'))}>Zurück</button>
			{/if}
			<button type="button" class="ed-voll" onclick={() => zu_schritt(stelle + 1)}>Nächster Schritt</button>
		</footer>
	{/if}
	<p class="nur-vorlesen" role="status">{ansage}</p>
</div>

<ZutatBlatt bind:this={zutatblatt} {editor} wahl={zutat} {bekannte} {blick} onschliessen={() => (zutat = null)} />
<ZeitBlatt
	{editor}
	schritt={zeit}
	{plan}
	onschliessen={() => (zeit = null)}
	onoeffnen={plan
		? (s) => {
				zeit = null;
				plan = false;
				void waehlen(s);
			}
		: undefined}
/>
<HitzeBlatt {editor} schritt={hitze} onschliessen={() => (hitze = null)} />
<AnteilBlatt
	{editor}
	schritt={anteil}
	portionen={rezepte.find((r) => r.id === dok.schritte.find((s) => s.id === anteil)?.unterrezept?.id)?.portionen ?? 1}
	onschliessen={() => (anteil = null)}
/>
<QuelleBlatt {editor} offen={quelle} onschliessen={() => (quelle = false)} />
<FassungenBlatt {editor} {leitung} offen={fassungen} {titel_von} onschliessen={() => (fassungen = false)} />
{#if lesen}
	<Kontextmenue
		offen={kamerawahl !== null}
		anker={kamerawahl}
		eintraege={[
			{ text: 'Rezept abfotografieren', tun: () => ((kamerawahl = null), (fotografiert = true)) },
			{
				text: 'Foto fürs Rezept',
				tun: () => {
					kamerawahl = null;
					void tick().then(() => fotoknopf && schrittseite?.foto_waehlen(fotoknopf));
				}
			}
		]}
		onschliessen={() => (kamerawahl = null)}
	/>
	<Seitenblatt bind:this={seitenblatt} offen={fotografiert} hinweis={hinweise.muss('lesen') ? hinweise.lesen_satz('Die Fotos') : null} onlesen={fotos_lesen} onschliessen={() => (fotografiert = false)} />
	<GlaettenBlatt
		dokument={dok}
		wege={leitung}
		festhalten={leitung.festhalten}
		onnehmen={(v) => {
			editor.gruppe_beenden();
			editor.aendern((d) => vorschlaege_annehmen(d, v));
			editor.gruppe_beenden();
		}}
		offen={glaetten}
		hinweis={hinweise.muss('lesen') ? hinweise.lesen_satz('Die Sätze') : null}
		{warum}
		ongesehen={() => hinweise.gesagt('lesen')}
		onschliessen={() => (glaetten = false)}
	/>
{/if}
<Aktionsblatt
	offen={vorher_sagen !== null}
	nachricht={vorher_sagen?.nachricht}
	aktionen={vorher_sagen ? [{ text: vorher_sagen.ja, tun: antworten('ja') }, ...(vorher_sagen.nein ? [{ text: vorher_sagen.nein, tun: antworten('nein') }] : [])] : []}
	onabbrechen={antworten('weg')}
/>
<RezeptWahl offen={rezeptwahl !== null} rezepte={einfuegbar} onwahl={rezept_einfuegen} onschliessen={() => (rezeptwahl = null)} />
<Eingabedialog
	offen={ueberschrift !== null}
	titel="Überschrift"
	platzhalter="Béchamel"
	wert={dok.schritte.find((s) => s.id === ueberschrift)?.abschnitt ?? ''}
	onsichern={(t) => {
		const s = ueberschrift!;
		ueberschrift = null;
		editor.aendern((d) => schritt_aendern(d, s, { abschnitt: t.slice(0, HOECHSTENS.titel) || null }));
	}}
	onschliessen={() => (ueberschrift = null)}
/>
<Kontextmenue offen={menue !== null} anker={menue?.anker ?? null} titel={menue?.schritt ? `Schritt ${stelle_von(dok, menue.schritt) + 1}` : undefined} {eintraege} onschliessen={() => (menue = null)} />
<Aktionsblatt
	offen={zwei !== null}
	nachricht="Ein Schritt hat nur ein Foto. Welches bleibt?"
	aktionen={[
		{ text: `Das von Schritt ${zwei_stelle}`, tun: () => foto_behalten('vorn') },
		{ text: `Das von Schritt ${zwei_stelle + 1}`, tun: () => foto_behalten('hinten') }
	]}
	onabbrechen={() => (zwei = null)}
/>
<NichtVerlieren {ginge_verloren} kommt_noch={() => editor.ablage_geht} bind:trotzdem />
<Aktionsblatt
	offen={loeschen}
	nachricht={dok.titel ? `„${dok.titel}“ löschen? Das lässt sich nicht zurücknehmen.` : 'Entwurf löschen? Das lässt sich nicht zurücknehmen.'}
	aktionen={[{ text: 'Löschen', zerstoerend: true, tun: rezept_weg }]}
	onabbrechen={() => (loeschen = false)}
/>

<style>
	.editor {
		--grund: var(--flaeche);
		position: fixed;
		inset: 0;
		z-index: 30;
		height: 100dvh;
		display: grid;
		grid-template: 'kopf' auto 'spalte' auto 'rolle' 1fr 'fuss' auto / minmax(0, 1fr);
		background: var(--grund);
		color: var(--text);
	}

	/* Dunkel liegt der Editor wie der Kochmodus auf dem tiefsten Grund. */
	@media (prefers-color-scheme: dark) {
		.editor {
			--grund: var(--flaeche-tief);
		}
	}

	.darueber::after {
		content: '';
		position: absolute;
		inset: var(--raum-2);
		border: 3px solid var(--akzent);
		border-radius: var(--radius-innen);
		pointer-events: none;
	}

	header {
		grid-area: kopf;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-2);
		min-width: 0;
		padding: max(var(--raum-2), env(safe-area-inset-top)) max(var(--raum-2), env(safe-area-inset-right)) 0 max(var(--raum-2), env(safe-area-inset-left));
	}

	.rechts {
		flex: none;
		display: flex;
		align-items: center;
	}

	.kopfknopf {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 46px;
		min-height: 46px;
		padding: 0 var(--raum-1);
		border: none;
		border-radius: var(--radius-rund);
		background: none;
		color: var(--akzent);
		font: inherit;
		/* Wie die Leisten in iOS: Ab einer Größe wächst sie nicht mehr mit, sonst schöben die Knöpfe „Zurück“ und „Fertig“ aus dem Bild. */
		font-size: min(1.06rem, 26px);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.kopfknopf.fett {
		padding: 0 var(--raum-2);
		font-weight: 700;
	}

	/* Solange der Finger darauf liegt, bleibt der Knopf, nur nicht zu sehen. */
	.unterm-finger {
		position: absolute;
		opacity: 0;
	}

	.aufnehmen {
		gap: var(--raum-2);
		padding: 0 var(--raum-2);
	}

	/* Der rote Punkt einer Aufnahme. */
	.aufnehmen::before {
		content: '';
		width: 11px;
		height: 11px;
		border-radius: 50%;
		background: var(--schwere-kritisch-flaeche);
	}

	.kopfknopf:active:not(:disabled) {
		opacity: 0.5;
	}

	.kopfknopf:disabled {
		color: var(--text-dritt);
		opacity: 0.6;
		cursor: default;
	}

	.zurueck {
		flex: 0 1 auto;
		min-width: 0;
		justify-content: flex-start;
	}

	.wohin {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.spalte {
		grid-area: spalte;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.rolle {
		grid-area: rolle;
		min-height: 0;
		overflow: hidden auto;
		overscroll-behavior: contain;
		padding: var(--raum-1) max(var(--seitenrand), env(safe-area-inset-right)) var(--raum-5) max(var(--seitenrand), env(safe-area-inset-left));
		scroll-padding: var(--raum-4) 0;
	}

	.inhalt {
		container-type: inline-size;
	}

	.behalten {
		margin-bottom: var(--raum-4);
		border-bottom: 0.5px solid var(--linie-stark);
	}

	.liest {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		max-width: 40rem;
		margin-bottom: var(--raum-4);
		border-bottom: 0.5px solid var(--linie-stark);
		font-size: 1.12rem;
	}

	.mikrofon {
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	.meldung a {
		color: var(--akzent);
		font-weight: 600;
	}

	.meldung:not(:empty) {
		padding-bottom: var(--raum-3);
		font-size: var(--hinweis);
		color: var(--schwere-warnung);
	}

	.name {
		padding: var(--raum-1) 0 var(--raum-5);
	}

	footer {
		grid-area: fuss;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		padding: var(--raum-2) max(var(--seitenrand), env(safe-area-inset-right)) max(var(--raum-4), env(safe-area-inset-bottom)) max(var(--seitenrand), env(safe-area-inset-left));
	}

	.tastatur footer {
		padding-bottom: var(--raum-2);
	}

	footer .ed-voll {
		margin-left: auto;
	}

	.ganz {
		flex: 1;
	}

	.rund {
		display: grid;
		place-items: center;
		flex: none;
		width: 56px;
		height: 56px;
		border: none;
		border-radius: 50%;
		background: var(--ruhend);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.tippen {
		flex: 1;
		min-height: 52px;
		padding: 0;
		border: none;
		border-bottom: 0.5px solid var(--linie-stark);
		border-radius: 0;
		background: none;
		color: var(--text-zweit);
		font: inherit;
		font-size: 1.2rem;
		text-align: left;
		cursor: text;
	}

	@media (width < 768px), (height < 500px) {
		/* Beim Tippen zählt der Satz: Der Streifen macht der Tastatur Platz. */
		.tastatur .spalte {
			display: none;
		}
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.editor {
			left: var(--seitenleiste-platz, 0px);
			z-index: 5;
			grid-template: 'spalte kopf' auto 'spalte rolle' 1fr 'spalte fuss' auto / auto minmax(0, 1fr);
		}

		.spalte {
			min-height: 0;
		}

		.spalte :global(.leiste) {
			flex: 1;
			min-height: 0;
		}

		header {
			padding: max(var(--raum-3), env(safe-area-inset-top)) var(--raum-5) var(--raum-2) var(--raum-4);
		}

		.rechts {
			gap: var(--raum-1);
		}

		.rolle {
			padding: var(--raum-3) var(--raum-5) var(--raum-6);
		}

		.nur-telefon {
			display: none;
		}

		.schreiben {
			justify-content: flex-start;
			padding: var(--raum-3) var(--raum-5) var(--raum-5);
		}

		.tippen {
			max-width: 26rem;
		}
	}

	@media (min-width: 1100px) and (min-height: 500px) {
		header {
			padding-inline: var(--raum-5) var(--raum-6);
		}

		.rolle {
			padding-inline: var(--raum-6);
		}

		.schreiben {
			padding-inline: var(--raum-6);
		}
	}
</style>
