<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { goto } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { einheit_fuer, menge_genau, menge_zeigen, zahl_genau } from '#lib/menge';
	import {
		ort_name as ort_name_in,
		abschnitt_name as abschnitt_name_in,
		abschnitt_rang as abschnitt_rang_in,
		abschnitte_bilden,
		abschnitt_suess,
		abschnitt_von,
		ort_raten as ort_raten_in,
		SONSTIGES,
		zustand_bestimmen,
		braucht_nachschub
	} from '#lib/orte';
	import { anteil_text, datum_kurz, haltbarkeit_text, stufe, type Haltbar } from '#lib/haltbarkeit';
	// Der Tageszaehler sitzt bei den Terminen: Haltbarkeit und
	// Faelligkeit zaehlen gleich.
	import { tage_bis } from '#lib/termine';
	import { eingabe_zerlegen, name_aufraeumen } from '#lib/eingabe';
	import { kategorie_raten } from '#lib/kategorie-raten';
	import { kategorien, ohne_nachschub } from '#lib/kategorien';
	import { cookie_pfad, pfad } from '#lib/pfad';
	import Seite from '#lib/components/Seite.svelte';
	import Abschnittskopf from '#lib/components/Abschnittskopf.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Wischzeile from '#lib/components/Wischzeile.svelte';
	import { geloescht_melden, zuruecknehmen } from '#lib/rueckgaengig';
	import { NEU, aktion_rufen, blatt_sichern, keine_verbindung, netz_sicher, neu_laden, unten_zeigen, zur_anmeldung } from '#lib/netz';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { langer_druck } from '#lib/druck';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import Kontextmenue, { type Eintrag } from '#lib/components/Kontextmenue.svelte';
	import { onDestroy, onMount, tick } from 'svelte';
	import { live_verbinden } from '#lib/live';
	import { zahl_zeigen } from '#lib/menge';
	import { packung_zeigen } from '#lib/produktname';
	import type { ProduktAnzeige, ScanErgebnis } from '#lib/server/station';
	import KameraScan, { type KameraScanDaten } from '#lib/components/KameraScan.svelte';
	import Umbenennen from '#lib/components/Umbenennen.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import Eingabedialog from '#lib/components/Eingabedialog.svelte';
	import CodeBearbeiten from '#lib/components/CodeBearbeiten.svelte';
	import ProduktFoto from '#lib/components/ProduktFoto.svelte';
	import { Waagenblick, gramm_zeigen } from '#lib/waage.svelte';
	import { ziel_gramm } from '#lib/kochseiten';
	import type { PageData, ActionData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/* Lagerorte kommen vom Server (Einstellungen › Lagerorte). */
	const orte = $derived(data.orte);
	const abschnitte = $derived(abschnitte_bilden(data.orte));
	const ort_name = (s: string | null) => ort_name_in(data.orte, s);
	const ort_raten = (kategorie: string) => ort_raten_in(data.orte, kategorie);
	const abschnitt_name = (s: string) => abschnitt_name_in(abschnitte, s);
	const abschnitt_rang = (s: string) => abschnitt_rang_in(abschnitte, s);

	/* Live-Abgleich (2026-12-06, styr-intern #72): Scans an der Station und
	   Änderungen am anderen iPhone erscheinen ohne Ziehen. */
	onMount(() => {
		if (data.waagen > 0) void blick.holen();
		return live_verbinden('vorrat', { waage: () => void blick.holen() });
	});

	/* --- Küchenwaage (2026-12-18, docs/waage.md) ----------------------
	   „Mit der Waage wiegen“ im Blatt einer Zeile in g oder kg legt einen
	   Auftrag an; die Waage zeigt den Namen und schickt ihr Gewicht, das
	   hier live steht. „Übernehmen“ (oder der Knopf an der Waage) macht
	   das Gewicht ohne Leergewicht zum neuen Bestand. Ein Gewicht, das
	   ohne Auftrag von der Waage kommt, steht oben bereit, bis jemand
	   eine Zeile dafür wählt. */
	const blick = new Waagenblick();
	type Wiegen = { zeile: Eintrag_; auftrag: string | null; angebot: { id: string; g: number } | null };
	let wiegen = $state<Wiegen | null>(null);
	const w_gezeigt = zuletzt(() => wiegen);
	let w_leer = $state('');
	let w_fehler = $state<string | null>(null);
	let w_waehlen = $state(false);
	const wiegbar = (e: { einheit: string }) => ziel_gramm(1, e.einheit) !== null;
	const w_angebot = $derived(blick.sicht?.angebot ?? null);
	/** Der Auftrag dieses Blatts ist am Server vorbei: abgelaufen, abgebrochen oder an der Waage übernommen. */
	const w_ende = $derived.by(() => {
		const a = wiegen?.auftrag;
		const s = blick.sicht;
		if (!a || !s || s.auftrag?.id === a) return null;
		return s.auftrag_ende?.id === a ? s.auftrag_ende : { id: a, art: 'abgelaufen' as const, buchung: null };
	});
	const w_brutto = $derived(
		wiegen?.angebot ? wiegen.angebot.g : wiegen?.auftrag && !w_ende ? (blick.sicht?.gewicht?.g ?? null) : null
	);
	const w_leer_g = $derived(Number(w_leer.replace(',', '.').trim() || '0'));
	const w_netto = $derived(w_brutto === null || !Number.isFinite(w_leer_g) ? null : Math.max(0, w_brutto - w_leer_g));

	/** Eine Formular-Aktion dieser Seite ohne Formular; gibt die Daten zurück oder null. */
	async function waage_senden(aktion: string, felder: Record<string, string>, was: string) {
		const r = await aktion_rufen(`?/${aktion}`, felder);
		if (r.art === 'ok') return r.daten;
		if (r.art === 'abgemeldet') zur_anmeldung();
		else if (r.art === 'netz') keine_verbindung(was);
		else {
			const text = r.fehler ?? 'Das hat nicht geklappt.';
			// Ist das Blatt noch nicht oder nicht mehr da, läse es dort niemand.
			if (wiegen) w_fehler = text;
			else hinweis_zeigen({ text });
		}
		return null;
	}

	async function wiegen_starten(e: Eintrag_) {
		w_fehler = null;
		w_leer = '';
		const r = await waage_senden('waage_auftrag', { id: e.id }, `„${e.name}“`);
		if (!r || typeof r.auftrag !== 'string') return;
		wiegen = { zeile: e, auftrag: r.auftrag, angebot: null };
		await blick.holen();
	}

	function angebot_waehlen(e: Eintrag_) {
		if (!w_angebot) return;
		w_waehlen = false;
		w_fehler = null;
		w_leer = '';
		wiegen = { zeile: e, auftrag: null, angebot: { id: w_angebot.id, g: w_angebot.g } };
	}

	function wiegen_zu() {
		const a = wiegen?.auftrag;
		wiegen = null;
		if (a && !w_ende) void waage_senden('waage_abbrechen', { auftrag: a }, 'die Waage');
	}

	function leergewicht_senden() {
		const a = wiegen?.auftrag;
		if (a && Number.isFinite(w_leer_g)) void waage_senden('waage_leergewicht', { auftrag: a, g: String(w_leer_g) }, 'das Leergewicht');
	}

	function uebernommen_melden(z: Eintrag_, nachher: number | null, buchung: string | null) {
		const was = `„${z.name}“`;
		hinweis_zeigen({
			text: nachher === null ? `${was} übernommen` : `${was}: ${menge_zeigen(nachher, z.einheit)}`,
			rueckgaengig: buchung ? zuruecknehmen('charge_zurueck', { buchung }, was, '/vorrat') : undefined
		});
	}

	async function uebernehmen() {
		const w = wiegen;
		if (!w || w_brutto === null || w_netto === null) return;
		const r = await waage_senden(
			'waage_uebernehmen',
			{ id: w.zeile.id, g: String(w_brutto), leer: String(w_leer_g), auftrag: w.auftrag ?? '', angebot: w.angebot?.id ?? '' },
			`„${w.zeile.name}“`
		);
		if (!r) return;
		// Die Waage sichert nur das Gewicht. Was jemand darunter noch bearbeitet, bleibt offen.
		wiegen = null;
		if (!vorrat_geaendert) blatt = null;
		uebernommen_melden(w.zeile, typeof r.nachher === 'number' ? r.nachher : null, typeof r.buchung === 'string' ? r.buchung : null);
		await neu_laden();
	}

	/* Der Knopf an der Waage war schneller: Blatt zu, gebucht ist es schon. */
	$effect(() => {
		const ende = w_ende;
		if (ende?.art !== 'uebernommen' || !wiegen) return;
		const z = wiegen.zeile;
		wiegen = null;
		if (!vorrat_geaendert) blatt = null;
		uebernommen_melden(z, null, ende.buchung);
	});

	/* --- Eingang der Scanstation (styr-intern #71) -------------------------
	   „Später zuordnen“ an der Station legt den Scan hierher. Ein Tipp
	   öffnet das Zuordnen als Blatt; Zuordnen bucht nach, was beim
	   Einräumen gescannt wurde. */
	let e_blatt = $state<ProduktAnzeige | null>(null);
	let e_scans = $state(0);
	let e_wahl = $state<string>('');
	let e_name = $state('');
	let e_je_scan = $state('');
	let e_ort = $state(SONSTIGES);
	let e_fehler = $state<string | null>(null);
	let e_verwerfen: HTMLFormElement | undefined = $state();
	/** Kommt das Blatt von der Kamera, bucht Zuordnen gleich den Scan (styr-intern #76). */
	let e_kamera = $state<KameraScanDaten | null>(null);

	/* --- Kamera (styr-intern #76) ------------------------------------------
	   Scannen am iPhone, für Küche und Tiefkühler. Ein unbekannter Code
	   öffnet dasselbe Zuordnen-Blatt wie der Eingang; Zuordnen schickt
	   dann an die Station (`zuordnen`), die den Scan gleich bucht. */
	let kamera_offen = $state(false);
	/**
	 * Strichcode-Knopf: Entnehmen; „Scannen“ aus der Suche ohne Treffer:
	 * Einräumen (2026-12-07). Ein eigenes „+“ daneben gab es nur einen
	 * Vormittag lang – zwei Knöpfe für dieselbe Kamera waren zu viel.
	 */
	let kamera_start = $state<'aus' | 'ein'>('aus');
	function kamera_oeffnen(r: 'aus' | 'ein') {
		kamera_start = r;
		kamera_offen = true;
	}

	/* Seit 2026-12-06 bleibt das Scan-Blatt offen und die Kamera an; das
	   Zuordnen-Blatt legt sich darüber (`pause` hält nur die Erkennung an).
	   Vorher startete die Kamera nach jedem neuen Code neu. */
	function kamera_unbekannt(p: ProduktAnzeige, scan: KameraScanDaten) {
		zuordnen_zeigen(p, 1);
		e_kamera = scan;
		e_richtung_gewaehlt = null;
	}

	/* Richtung des Scans, der das Zuordnen ausgelöst hat (2026-12-06).
	   Ein Entnehmen ging bei einem neuen Lebensmittel immer ins Leere
	   („keins mehr da, nichts gebucht“). Ist nichts davon im Vorrat,
	   schlägt das Blatt deshalb Einräumen vor; man kann umschalten. */
	let e_richtung_gewaehlt = $state<'aus' | 'ein' | null>(null);
	const e_vorrat_da = $derived.by(() => {
		const name = e_name.trim().toLowerCase();
		return data.bestand.some((b) => b.menge > 0 && (name ? b.name.toLowerCase() === name : b.lebensmittelId === e_wahl));
	});
	const e_richtung = $derived<'aus' | 'ein'>(
		e_richtung_gewaehlt ?? (e_kamera?.richtung === 'aus' && !e_vorrat_da ? 'ein' : (e_kamera?.richtung ?? 'aus'))
	);

	let kamera: ReturnType<typeof KameraScan> | undefined = $state();

	/** Antwort der Station nach dem Zuordnen aus der Kamera: Das Ergebnis zeigt wieder das Kamera-Blatt. Ist es schon zu, steht die Buchung unten. */
	function kamera_gebucht(e: ScanErgebnis | null) {
		if (kamera_offen && kamera) return kamera.ergebnis_zeigen(e);
		if (e?.art !== 'gebucht') return;
		const { id, name, richtung } = e.buchung;
		hinweis_zeigen({
			text: `„${name}“ ${richtung === 'ein' ? 'eingeräumt' : 'entnommen'}`,
			rueckgaengig: zuruecknehmen('rueckgaengig', { buchung: id }, `„${name}“`, '/vorrat/station')
		});
	}

	/** „Später zuordnen“ aus der Kamera: Der Scan wartet im Eingang. */
	async function kamera_spaeter() {
		if (!e_blatt || !e_kamera) return;
		const { code } = e_blatt;
		const r = await aktion_rufen(pfad('/vorrat/station?/spaeter'), {
			produkt: e_blatt.id,
			richtung: e_kamera.richtung,
			schluessel: e_kamera.schluessel,
			zeit: e_kamera.zeit,
			geraet: 'kamera'
		});
		if (r.art === 'abgemeldet') return zur_anmeldung();
		if (r.art === 'netz') return keine_verbindung('Der Scan', 'ist nicht im Eingang');
		if (r.art === 'nein') return void (e_fehler = r.fehler ?? 'Das hat nicht geklappt.');
		e_blatt = null;
		kamera?.ergebnis_zeigen({ art: 'eingang', code }); // Der Scanner bleibt offen und sagt, wo der Scan ist.
		await neu_laden();
	}

	function zuordnen_zeigen(p: ProduktAnzeige, scans: number) {
		e_blatt = p;
		e_scans = scans;
		e_wahl = p.vorschlaege[0]?.id ?? '';
		e_name = e_wahl ? '' : p.neuerName;
		e_je_scan = menge_genau(p.menge, p.einheit);
		e_ort = p.ort;
		e_fehler = null;
		e_kamera = null;
	}

	async function eingang_oeffnen(produktId: string, scans: number) {
		const r = await aktion_rufen<{ produkt?: ProduktAnzeige }>('?/eingang_oeffnen', { produkt: produktId });
		if (r.art === 'ok' && r.daten.produkt) return zuordnen_zeigen(r.daten.produkt, scans);
		if (r.art === 'abgemeldet') return zur_anmeldung();
		if (r.art === 'netz') return keine_verbindung('Der Eingang');
		// Vermutlich hat ihn inzwischen jemand zugeordnet.
		hinweis_zeigen({ text: (r.art === 'nein' && r.fehler) || 'Das hat nicht geklappt.' });
		await neu_laden();
	}
	/** Fürs Blatt: bleibt stehen, bis es hinausgefahren ist. `e_kamera` setzt erst `zuordnen_zeigen` zurück. */
	const e_gezeigt = zuletzt(() => e_blatt);
	const e_zu = () => (e_blatt = null);

	/* --- Codes eines Lebensmittels (styr-intern #68) ----------------------- */
	let codeblatt: Formblatt;
	let code_offen = $state<string | null>(null);
	const code = $derived(data.codes.find((c) => c.id === code_offen));
	const code_gezeigt = zuletzt(() => code);
	const codes_von = (lebensmittelId: string) => data.codes.filter((c) => c.lebensmittelId === lebensmittelId);
	const vor = (iso: string) => {
		const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
		if (min < 1) return 'gerade eben';
		if (min < 60) return `vor ${min} Min.`;
		const std = Math.round(min / 60);
		if (std < 24) return `vor ${std} Std.`;
		return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
	};

	/* --- Blatt „Ohne Code“ (2026-12-07) -------------------------------
	   Bis dahin stand oben eine Eingabezeile „Was ist da?“. Hinzufügen
	   geht seither vor allem über den Scanner („+“ im Kopf); was keinen
	   Strichcode hat (Brot, Eier, Obst, Selbstgemachtes), kommt über
	   dieses Blatt – aus dem Scanner oder aus der Suche ohne Treffer.
	   Es schickt an dieselbe Aktion `hinzufuegen` wie früher die Zeile. */
	let oc_offen = $state(false);
	let eingabe = $state('');
	let oc_fehler = $state<string | null>(null);
	/** Gleich einen Hauscode anlegen, damit die Station es auch kann (2026-12-07). */
	let oc_hauscode = $state(false);
	function ohne_code(name = '') {
		eingabe = name;
		oc_fehler = null;
		oc_hauscode = false;
		oc_offen = true;
	}
	const oc_zu = () => (oc_offen = false);

	/* --- Hauscode anlegen aus „Vorrat ändern“ (2026-12-07) ------------
	   Der Dialog fragt, was ein Scan zählt; vorbelegt mit einer Einheit
	   der Vorratszeile (bei Gramm und Milliliter 500, sonst 1). */
	let hc_fuer = $state<{ lebensmittelId: string; ort: string | null; wert: string } | null>(null);
	let hc_fehler = $state<string | null>(null);
	let hc_beschaeftigt = $state(false);
	function hauscode_fragen(e: Eintrag_) {
		const viel = e.einheit === 'g' || e.einheit === 'ml' ? 500 : 1;
		hc_fehler = null;
		hc_fuer = { lebensmittelId: e.lebensmittelId, ort: e.ort, wert: `${viel} ${einheit_fuer(viel, e.einheit ?? 'Stück')}` };
	}
	async function hauscode_sichern(je_scan: string) {
		if (!hc_fuer) return;
		hc_beschaeftigt = true;
		const r = await aktion_rufen('?/hauscode_neu', { lebensmittel: hc_fuer.lebensmittelId, je_scan, ort: hc_fuer.ort ?? '' });
		hc_beschaeftigt = false;
		if (r.art === 'abgemeldet') return zur_anmeldung();
		if (r.art !== 'ok') return void (hc_fehler = r.art === 'netz' ? 'Keine Verbindung. Bitte noch einmal versuchen.' : (r.fehler ?? 'Das hat nicht geklappt.'));
		hc_fuer = null;
		hinweis_zeigen({ text: 'Hauscode angelegt – drucken unter „Hauscodes“.' });
		await neu_laden();
	}

	/* --- Suche (2026-12-07) --------------------------------------------
	   Wie bei den Rezepten: Teilstring im Namen, groß und klein und
	   Akzente gleich. Beim Suchen zeigt jeder Ort mit Treffern seine
	   Zeilen, auch wenn er zugeklappt ist – gemerkt wird das nicht. */
	let suche = $state('');
	const norm = (t: string) => t.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');
	const gesucht = $derived(norm(suche.trim()));

	/**
	 * Der Ort denkt mit: Styr liest aus dem Namen die Kategorie und
	 * schlägt bei Tiefkühlkost die Truhe vor, sonst die Vorauswahl.
	 *
	 * Sobald man den Ort selbst wählt, gilt die Wahl und
	 * bleibt auch für die nächsten Einträge stehen – wer die Truhe
	 * füllt, soll nicht bei jeder Zeile neu umstellen müssen. Eine
	 * Auswahl, die sich beim Tippen gegen eine bewusste Entscheidung
	 * wieder verschiebt, wäre schlimmer als gar kein Vorschlag.
	 */
	let ort_gewaehlt: string | null = $state(null);
	const ort_vorschlag = $derived(
		ort_raten(kategorie_raten(name_aufraeumen(eingabe_zerlegen(eingabe).name)))
	);
	const ort_neu = $derived(ort_gewaehlt ?? ort_vorschlag);
	let eingabefeld: HTMLInputElement | undefined = $state();
	/**
	 * Die Wischgeste und der Knopf dahinter senden dasselbe versteckte
	 * Formular ab wie ein gewöhnlicher Klick – die Serveraktion bleibt
	 * unverändert, und ohne JavaScript fehlt schlicht die Geste, nicht
	 * die Funktion.
	 */
	let loeschformulare: Record<string, HTMLFormElement | undefined> = $state({});
	let listenformulare: Record<string, HTMLFormElement | undefined> = $state({});
	const entfernen = (id: string) => loeschformulare[id]?.requestSubmit();
	const auf_die_liste = (id: string) => listenformulare[id]?.requestSubmit();

	/**
	 * Eine Angabe je Zeile (styr-intern #84): die früheste Packung mit Datum, mit ihrer
	 * Art. Betrifft das Datum nur einen Teil, steht „2 von 6 · “ davor.
	 * Die Chargen kommen in Entnahme-Reihenfolge, die mit Datum zuerst.
	 */
	const aufbereitet = $derived(
		data.bestand.map((b) => {
			const datum = b.haltbarBis ? new Date(b.haltbarBis) : null;
			const tage = tage_bis(datum);
			const erste = b.chargen.find((c) => c.haltbarBis);
			const haltbar: Haltbar | null = erste?.haltbarBis
				? { bis: erste.haltbarBis, art: erste.datumArt, nurMonat: erste.nurMonat }
				: b.haltbarBis
					? { bis: b.haltbarBis, art: null, nurMonat: false }
					: null;
			const text = haltbarkeit_text(haltbar);
			const teil = erste
				? b.chargen.filter((c) => c.haltbarBis?.slice(0, 10) === erste.haltbarBis?.slice(0, 10)).reduce((s, c) => s + c.menge, 0)
				: b.menge;
			return {
				...b,
				datum,
				tage,
				stufe: stufe(haltbar),
				haltbarText: text ? anteil_text(teil, b.menge, zahl_zeigen) + text : null,
				...zustand_bestimmen(b.menge, b.mindestmenge)
			};
		})
	);

	const sichtbar = $derived(gesucht ? aufbereitet.filter((e) => norm(e.name).includes(gesucht)) : aufbereitet);

	const gruppen = $derived(
		Object.entries(
			sichtbar.reduce<Record<string, typeof aufbereitet>>((acc, e) => {
				(acc[abschnitt_von(e.ort, e.kategorie)] ??= []).push(e);
				return acc;
			}, {})
		).sort(([a], [b]) => abschnitt_rang(a) - abschnitt_rang(b))
	);

	/** Was Aufmerksamkeit braucht: knapp, alle oder bald über. */
	const braucht = (e: (typeof aufbereitet)[number]) => braucht_nachschub(e.zustand, e.tage, e.kategorie);
	const achtung_in = (liste: typeof aufbereitet) => liste.filter(braucht).length;
	const achtung = $derived(achtung_in(aufbereitet));

	/**
	 * Wer mehrmals auf „+“ tippt, füllt vielleicht auf, was oben fehlte.
	 * Verschwände es dort gleich, rückte alles hoch, und der nächste Tipp träfe
	 * die Ware darunter (2026-12-27). Also bleibt der Abschnitt stehen, bis eine
	 * Weile niemand mehr getippt hat.
	 */
	let steht = $state.raw<string[] | null>(null);
	let steht_uhr: ReturnType<typeof setTimeout> | undefined;
	function stehen_lassen(knopf: HTMLElement) {
		steht ??= nachschub.map((e) => e.id);
		clearTimeout(steht_uhr);
		steht_uhr = setTimeout(async () => {
			const davor = knopf.getBoundingClientRect().top;
			steht = null;
			await tick();
			// Und auch dann bleibt er unter dem Finger, soweit sich die Seite rollen lässt.
			if (knopf.isConnected) window.scrollBy({ top: knopf.getBoundingClientRect().top - davor, behavior: 'instant' });
		}, 4000);
	}
	onDestroy(() => clearTimeout(steht_uhr));

	/* --- Braucht Nachschub (2026-12-13) --------------------------------
	   Gesammelt oben, vorher über alle Orte verteilt. Zuerst, was alle
	   ist, sonst nach Namen. Was auf die Liste kommt, bleibt stehen und
	   sagt das, damit unter dem Finger nichts wegrückt. */
	const nachschub = $derived(
		steht
			? steht.flatMap((id) => aufbereitet.find((e) => e.id === id) ?? [])
			: aufbereitet.filter(braucht).sort((a, b) => Number(b.zustand === 'leer') - Number(a.zustand === 'leer'))
	);
	/** Je Lebensmittel nur einmal: Zwei Orte ergeben einen Posten. */
	const nachschub_offen = $derived([
		...new Map(nachschub.filter((e) => braucht(e) && !e.stehtAufDerListe).map((e) => [e.lebensmittelId, e])).values()
	]);

	/**
	 * „alle“, „geht zur Neige · noch 6 Tage“, „läuft heute ab“. Liegt
	 * dasselbe noch an einem anderen Ort, steht der Ort dabei: „alle“
	 * stimmt dann nur dort.
	 */
	function grund(e: (typeof aufbereitet)[number]): string {
		const mehrfach = aufbereitet.some((a) => a.id !== e.id && a.lebensmittelId === e.lebensmittelId);
		return [e.wort, e.zustand === 'leer' ? null : e.haltbarText, mehrfach ? ort_name(e.ort) : null]
			.filter((t) => t !== null && t !== '')
			.join(' · ');
	}

	/* --- Orte zuklappen (2026-12-04) ---------------------------------
	   Tippen auf die Überschrift klappt einen Ort zu oder auf, langes
	   Drücken (am Mac Rechtsklick) zeigt nur diesen Ort – „was ist in
	   der Truhe?“ mit einem Griff. Zugeklappt zeigt die Überschrift die
	   Anzahl und was Aufmerksamkeit braucht, damit „knapp“ nicht
	   unsichtbar wird. Gemerkt wird je Gerät im Cookie, den der Server
	   liest – so erscheint die Seite gleich richtig. */
	// Nur der Startwert kommt vom Server, danach führt die Seite.
	// svelte-ignore state_referenced_locally
	let zu = $state<string[]>(data.zu);

	function zu_merken() {
		const sicher = location.protocol === 'https:' ? '; secure' : '';
		document.cookie = `styr_vorrat_zu=${zu.join(',')}; path=${cookie_pfad('/vorrat')}; max-age=31536000; samesite=lax${sicher}`;
	}

	function umklappen(ort: string) {
		zu = zu.includes(ort) ? zu.filter((o) => o !== ort) : [...zu, ort];
		zu_merken();
	}

	/** Nur diesen Ort zeigen – oder, wenn er schon allein offen ist, wieder alle. */
	function nur(ort: string) {
		const andere = gruppen.map(([o]) => o).filter((o) => o !== ort);
		const schon_allein = !zu.includes(ort) && andere.every((o) => zu.includes(o));
		zu = schon_allein ? [] : andere;
		zu_merken();
	}


	/** Sinnvolle Schrittweite: Gramm und Milliliter springen größer. */
	function schritt_fuer(einheit: string | null) {
		if (einheit === 'g' || einheit === 'ml') return 100;
		return 1;
	}


	/* --- Ändern als Blatt (2026-12-05) -----------------------------
	   Vorher stand unter jeder Zeile „Ändern“ und klappte ein Formular
	   in die Liste. Jetzt öffnet ein Tipp auf den Namen ein kleines
	   Blatt, langes Drücken ein Kontextmenü mit denselben Wegen
	   (context-menus.md: nichts nur im Menü). */
	type Eintrag_ = (typeof aufbereitet)[number];
	let blatt = $state<Eintrag_ | null>(null);
	let vorratsblatt: Formblatt;
	let packungsblatt: Formblatt;
	let eingangsblatt: Formblatt;
	let ohnecodeblatt: Formblatt;

	function hauscode_link(e: MouseEvent, formular: Formblatt) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
		e.preventDefault();
		formular.weg(() => goto(pfad('/vorrat/codes/hauscodes')));
	}
	let b_mindest = $state('');
	let b_ort = $state(SONSTIGES);
	let b_kategorie = $state('sonstiges');
	/** Was der Server am Blatt auszusetzen hat ("Bitte eine Zahl eintragen."). */
	let b_fehler = $state<string | null>(null);
	let loesch_im_blatt: HTMLFormElement | undefined = $state();

	const mindest_text = (e: Eintrag_) => (e.mindestmenge == null ? '' : String(e.mindestmenge).replace('.', ','));
	function aendern(e: Eintrag_) {
		blatt = e;
		b_fehler = null;
		b_mindest = mindest_text(e);
		b_ort = e.ort ?? 'sonstiges';
		b_kategorie = e.kategorie;
	}
	/**
	 * Sagt dem Server, was jemand geändert hat, der Rest bleibt dort, wie er ist.
	 * Sonst überschriebe das Blatt, was inzwischen jemand anderes geändert hat.
	 * Die übrigen Werte gehen trotzdem mit: Eine Fassung von Styr vor dem
	 * 2026-12-27 leert, was fehlt.
	 */
	const aenderungen = $derived(blatt ? {
		mindestmenge: b_mindest.trim() !== mindest_text(blatt),
		ort: b_ort !== (blatt.ort ?? 'sonstiges'),
		kategorie: b_kategorie !== blatt.kategorie
	} : {});
	const vorrat_geaendert = $derived(Object.values(aenderungen).some(Boolean));
	function geaendertes_nennen(d: FormData) {
		d.set('geaendert', Object.entries(aenderungen).filter(([, ja]) => ja).map(([feld]) => feld).join(' '));
	}
	/** Fürs Blatt: bleibt stehen, bis es hinausgefahren ist. */
	const b_gezeigt = zuletzt(() => blatt);
	const blatt_zu = () => (blatt = null);

	/* --- Packungen im Blatt (2026-12-18, styr-intern #84) -------------------------
	   Jede Charge der Zeile als Zeile im Blatt. Tippen öffnet ein kleines
	   Blatt darüber (Art, Datum, nur der Monat, Menge), Wischen löscht mit
	   Rückgängig. Gelöscht wird über `buchen()` auf genau diese Charge,
	   Rückgängig nimmt die Buchung zurück und legt sie wieder an. */
	type Packung = PageData['bestand'][number]['chargen'][number];
	let packung = $state<{ zeile: Eintrag_; c: Packung } | null>(null);
	const p_gezeigt = zuletzt(() => packung);
	let p_art = $state<'mhd' | 'verbrauch'>('mhd');
	let p_datum = $state('');
	let p_monat = $state(false);
	let p_menge = $state('');
	/** Die Menge, die im Blatt stand. Nur wenn jemand sie ändert, geht sie mit, zusammen mit dieser: Hat inzwischen jemand etwas herausgenommen, sagt Styr es. */
	let p_menge_da = $state(0);
	let p_fehler = $state<string | null>(null);
	const packung_zu = () => (packung = null);

	function packung_oeffnen(z: Eintrag_, c: Packung) {
		packung = { zeile: z, c };
		p_art = c.datumArt ?? 'mhd';
		p_datum = c.haltbarBis?.slice(0, 10) ?? '';
		p_monat = c.nurMonat;
		p_menge = zahl_genau(c.menge);
		p_menge_da = c.menge;
		p_fehler = null;
	}

	function menge_nur_geaendert(d: FormData) {
		if (packung && p_menge.trim() === zahl_genau(packung.c.menge)) d.delete('menge');
		else d.set('menge_vorher', String(p_menge_da));
	}

	const packung_text = (z: Eintrag_, c: Packung) =>
		`${menge_zeigen(c.menge, z.einheit)} ${c.haltbarBis ? datum_kurz({ bis: c.haltbarBis, art: c.datumArt, nurMonat: c.nurMonat }) : 'ohne Datum'}`;

	/** Zweimal getippt: Der zweite fände sie nicht mehr, und sein Fehler nähme das „Rückgängig“ des ersten weg. */
	let packung_geht: string | null = null;
	async function packung_loeschen(z: Eintrag_, c: Packung) {
		if (packung_geht === c.id) return;
		const was = `„${z.name}“`;
		packung_geht = c.id;
		try {
			const r = await aktion_rufen('?/charge_loeschen', { id: c.id, vorrat: z.id });
			if (r.art === 'abgemeldet') return zur_anmeldung();
			if (r.art === 'netz') return keine_verbindung(was);
			if (r.art === 'nein') return hinweis_zeigen({ text: r.fehler ?? 'Das hat nicht geklappt.' });
			packung = null;
			const { buchung } = r.daten;
			hinweis_zeigen({
				text: `${packung_text(z, c)} gelöscht`,
				rueckgaengig: typeof buchung === 'string' ? zuruecknehmen('charge_zurueck', { buchung }, was, '/vorrat') : undefined
			});
			await neu_laden();
		} finally {
			// Mit „Rückgängig“ kommt dieselbe Packung wieder, und dann soll man sie auch wieder löschen können.
			packung_geht = null;
		}
	}

	/* Umbenennen aus dem Blatt (2026-12-06). Nach dem Zusammenführen kann
	   die Zeile weg sein (zusammengelegt); dann geht das Blatt zu. */
	let umbenennen = $state<{ id: string; name: string } | null>(null);
	function umbenannt() {
		umbenennen = null;
		if (!blatt) return;
		const id = blatt.id;
		const neu = aufbereitet.find((e) => e.id === id);
		blatt = neu ?? null;
	}

	let menue = $state<{ e: Eintrag_; anker: DOMRect } | null>(null);
	const menue_eintraege = $derived.by((): Eintrag[] => {
		if (!menue) return [];
		const e = menue.e;
		const liste: Eintrag[] = [
			{
				text: 'Ändern',
				tun: () => {
					menue = null;
					aendern(e);
				}
			}
		];
		if (!e.stehtAufDerListe)
			liste.push({
				text: 'Auf die Liste',
				tun: () => {
					menue = null;
					auf_die_liste(e.id);
				}
			});
		liste.push({
			text: 'Löschen',
			zerstoerend: true,
			tun: () => {
				menue = null;
				entfernen(e.id);
			}
		});
		return liste;
	});
</script>

<svelte:head><title>Vorrat – Styr</title></svelte:head>

<Seite>
	<Seitenkopf
		titel="Vorrat"
		unterzeile={data.bestand.length === 0
			? undefined
			: achtung > 0
				? `${achtung} ${achtung === 1 ? 'Sache braucht' : 'Sachen brauchen'} Aufmerksamkeit`
				: `${data.bestand.length} ${data.bestand.length === 1 ? 'Sache' : 'Sachen'} im Haus`}
	>
		{#snippet aktion()}
			<button type="button" class="kopfknopf-rund" aria-label="Scannen" title="Scannen" onclick={() => kamera_oeffnen('aus')}>
				<Symbol name="strichcode" groesse="1.5em" />
			</button>
		{/snippet}
	</Seitenkopf>

	{#if data.bestand.length > 0}
		<label class="suchfeld">
			<Symbol name="suche" groesse="1.15em" />
			<span class="nur-vorlesen">Vorrat durchsuchen</span>
			<input type="search" bind:value={suche} placeholder="Suchen" autocomplete="off" enterkeyhint="search" />
		</label>
	{/if}

	{#if gesucht && sichtbar.length === 0}
		<p class="keine-treffer">Nichts mit „{suche.trim()}“ im Vorrat.</p>
		<div class="karte treffer-aktionen">
			<button type="button" class="treffer-zeile" onclick={() => ohne_code(suche.trim())}>
				<span>„{suche.trim()}“ ohne Code eintragen</span>
				<Symbol name="winkel-rechts" groesse="0.85em" />
			</button>
			<button type="button" class="treffer-zeile" onclick={() => kamera_oeffnen('ein')}>
				<span>Scannen</span>
				<Symbol name="strichcode" groesse="1.2em" />
			</button>
		</div>
	{/if}

	{#if w_angebot && !gesucht && !wiegen}
		<div class="karte treffer-aktionen">
			<button type="button" class="treffer-zeile" onclick={() => (w_waehlen = true)}>
				<span>Auf der Waage: {gramm_zeigen(w_angebot.g)}</span>
				<Symbol name="winkel-rechts" groesse="0.85em" />
			</button>
		</div>
	{/if}

	{#if data.eingang.length > 0 && !gesucht}
		<section aria-labelledby="eingang-titel">
			<h2 id="eingang-titel" class="eingang-titel">Eingang · gescannt, noch nicht zugeordnet</h2>
			<ul class="zeilen">
				{#each data.eingang as e (e.produktId)}
					<li>
						<button type="button" class="eingang-zeile trennt" onclick={() => eingang_oeffnen(e.produktId, e.scans)}>
							<ProduktFoto produktId={e.produktId} foto={e.foto} groesse={40} />
							<span class="text">
								<span class="name">{e.bezeichnung ?? `Code ${e.code}`}</span>
								<span class="haltbar">{e.scans} {e.scans === 1 ? 'Scan' : 'Scans'} · {vor(e.zuletzt)}{#if e.marke} · {e.marke}{/if}</span>
							</span>
							<span class="zuordnen-wort">Zuordnen</span>
						</button>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.bestand.length === 0}
		<div class="leerzustand">
			<Symbol name="vorrat" groesse="2.4em" />
			<p class="leer-titel">Der Vorrat ist noch leer</p>
			<p class="leer-text">
				Mit dem Strichcode oben scannst du ein, was ins Haus kommt. Was keinen Strichcode hat,
				trägst du dort unter „Ohne Code“ ein – <span class="menge">6</span> Eier,
				<span class="menge">500 g</span> Hack. Wenn du bei einer Sache eine
				Mindestmenge hinterlegst, sagt Styr dir, wenn sie zur Neige geht.
			</p>
		</div>
	{/if}

	{#if nachschub.length > 0 && !gesucht}
		<section aria-labelledby="nachschub-titel">
			<Abschnittskopf id="nachschub-titel" titel="Braucht Nachschub">
				{#if nachschub_offen.length > 0}
					<form method="POST" action="?/alle_auf_die_liste" use:enhance={netz_sicher('die Einkaufsliste')}>
						{#each nachschub_offen as e (e.id)}<input type="hidden" name="id" value={e.id} />{/each}
						<button type="submit">
							{nachschub_offen.length}
							<span class="sachen" class:lang={nachschub_offen.length > 9}>{nachschub_offen.length === 1 ? 'Sache' : 'Sachen'}</span>
							auf die Liste
						</button>
					</form>
				{/if}
			</Abschnittskopf>
			<ul class="zeilen nachschub">
				{#each nachschub as e (e.id)}
					<li class="trennt" use:langer_druck={(rechteck) => (menue = { e, anker: rechteck })}>
						<div class="was">
							<button type="button" class="text kern" onclick={() => aendern(e)}>
								<span class="name">{e.name}</span>
								<span class="grund" class:dringend={e.zustand === 'leer' || e.stufe === 'abgelaufen'}>{grund(e) || '\u00a0'}</span>
								<span class="nur-vorlesen">, ändern</span>
							</button>
							<span class="menge">{menge_zeigen(e.menge, e.einheit)}</span>
						</div>
						{#if e.stehtAufDerListe}
							<span class="steht-drauf">auf der Liste</span>
						{:else}
							<form
								method="POST"
								action="?/auf_die_liste"
								use:enhance={netz_sicher(`„${e.name}“`, undefined, 'steht noch nicht auf der Liste')}
							>
								<input type="hidden" name="id" value={e.id} />
								<button type="submit" class="dazu" aria-label="{e.name} auf die Einkaufsliste setzen" title="Auf die Liste">
									<Symbol name="plus" groesse="1.1em" />
								</button>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#each gruppen as [ort, eintraege] (ort)}
		{@const ist_zu = zu.includes(ort) && !gesucht}
		{@const warnung = achtung_in(eintraege)}
		<section>
			<h2>
				<button
					type="button"
					class="ortkopf treffziel"
					aria-expanded={!ist_zu}
					aria-controls="ort-{ort}"
					onclick={() => !gesucht && umklappen(ort)}
					use:langer_druck={() => !gesucht && nur(ort)}
				>
					<span class="ortname">{abschnitt_name(ort)}</span>
					{#if ist_zu}
						<span class="zusammenfassung">
							{eintraege.length}
							{#if warnung > 0}<span class="warnung">· {warnung} {warnung === 1 ? 'braucht' : 'brauchen'} Aufmerksamkeit</span>{/if}
						</span>
					{/if}
					{#if !gesucht}<span class="pfeil" class:zu={ist_zu}><Symbol name="winkel-unten" groesse="19px" /></span>{/if}
				</button>
			</h2>
			<ul class="zeilen" id="ort-{ort}" hidden={ist_zu}>
				{#each eintraege as e (e.id)}
					<!-- Unter „Süßigkeiten“ steht der Ort an der Zeile. -->
					{@const wo = ort === abschnitt_suess.schluessel && e.ort ? ort_name(e.ort) : null}
					<li
						class:knapp={e.zustand === 'knapp'}
						class:leer-zeile={e.zustand === 'leer'}
						use:langer_druck={(rechteck) => (menue = { e, anker: rechteck })}
					>
						<Wischzeile
							links={e.stehtAufDerListe
								? null
								: {
									beschriftung: 'Auf die Liste',
									vorlesen: `${e.name} auf die Einkaufsliste setzen`,
									ausfuehren: () => auf_die_liste(e.id)
								}}
							rechts={{
								beschriftung: 'Löschen',
								vorlesen: `${e.name} aus dem Vorrat entfernen`,
								zerstoerend: true,
								ausfuehren: () => entfernen(e.id)
							}}
						>
							<div class="zeile trennt">
								<!-- Tipp auf den Namen: ändern (Blatt). -->
								<!-- Ohne aria-label: Der Name kommt aus dem sichtbaren Inhalt,
								     samt „geht zur Neige“ und Haltbarkeit (styr-intern #38). -->
								<button type="button" class="text kern" onclick={() => aendern(e)}>
									<span class="titel">
										<span class="name">{e.name}</span>
										{#if e.zustand === 'knapp' || e.zustand === 'leer'}
											<span class="marke {e.zustand}">{e.wort}</span>
										{/if}
										{#if e.stehtAufDerListe}
											<span class="marke liste">auf der Liste</span>
										{/if}
									</span>

									{#if e.zustand !== 'unbekannt' && e.mindestmenge}
										<!--
											Der Füllstand. Trägt Farbe UND Länge UND Wort –
											color.md verlangt, dass Farbe nie allein
											informiert. Dasselbe Motiv wie im Tab-Symbol.
										-->
										<span
											class="balken"
											role="meter"
											aria-valuenow={e.menge}
											aria-valuemin="0"
											aria-valuemax={e.mindestmenge * 2}
											aria-label="Füllstand {e.name}"
										>
											<span class="fuellung {e.zustand}" style="width: {e.anteil * 100}%"></span>
										</span>
									{/if}

									{#if wo || e.haltbarText}
										<span class="haltbar">
											{#if wo}{wo}{/if}{#if wo && e.haltbarText}{' · '}{/if}{#if e.haltbarText}<span class="frist" class:ueber={e.stufe === 'abgelaufen'} class:bald={e.stufe === 'bald' || e.stufe === 'ueber'}>{e.haltbarText}</span>{/if}
										</span>
									{/if}
									<span class="nur-vorlesen">, ändern</span>
								</button>

								<!-- Menge als eigene Spalte, rechtsbündig direkt vor dem
								     Stepper: So stehen die Mengen aller Zeilen untereinander
								     ("Mengen in einer Spalte", oberflaeche.md). Der Stepper
								     ist ein Stück wie der von iOS (steppers.md), nicht zwei
								     lose Kreise links und rechts der Zahl. -->
								<div class="steuerung">
									<span class="menge">{menge_zeigen(e.menge, e.einheit)}</span>

									<div class="stepper">
										<form method="POST" action="?/aendern" use:enhance={netz_sicher(`„${e.name}“`)}>
											<input type="hidden" name="id" value={e.id} />
											<input type="hidden" name="schritt" value={-schritt_fuer(e.einheit)} />
											<button type="submit" aria-label="Weniger {e.name}" disabled={e.menge <= 0} onclick={(k) => stehen_lassen(k.currentTarget)}>
												<Symbol name="minus" groesse="18px" />
											</button>
										</form>
										<span class="trenner" aria-hidden="true"></span>
										<form method="POST" action="?/aendern" use:enhance={netz_sicher(`„${e.name}“`)}>
											<input type="hidden" name="id" value={e.id} />
											<input type="hidden" name="schritt" value={schritt_fuer(e.einheit)} />
											<button type="submit" aria-label="Mehr {e.name}" onclick={(k) => stehen_lassen(k.currentTarget)}>
												<Symbol name="plus" groesse="18px" />
											</button>
										</form>
									</div>
								</div>
							</div>
						</Wischzeile>

						<form
							method="POST"
							action="?/entfernen"
							class="versteckt"
							bind:this={loeschformulare[e.id]}
							use:enhance={geloescht_melden(`„${e.name}“ aus dem Vorrat entfernt`, `„${e.name}“`)}
						>
							<input type="hidden" name="id" value={e.id} />
						</form>

						<form
							method="POST"
							action="?/auf_die_liste"
							class="versteckt"
							bind:this={listenformulare[e.id]}
							use:enhance={netz_sicher(`„${e.name}“`, undefined, 'steht noch nicht auf der Liste')}
						>
							<input type="hidden" name="id" value={e.id} />
						</form>

					</li>
				{/each}
			</ul>
		</section>
	{/each}
</Seite>

<Kontextmenue
	offen={menue !== null}
	anker={menue?.anker ?? null}
	titel={menue?.e.name}
	eintraege={menue_eintraege}
	onschliessen={() => (menue = null)}
/>

<!-- --- Blatt: Vorrat ändern (2026-12-05) --- -->
<Formblatt bind:this={vorratsblatt} fragt ruht="unveraendert" offen={blatt !== null} titel={b_gezeigt.wert?.name ?? ''} klein onschliessen={blatt_zu} onweg={b_gezeigt.leeren}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="vorratsformular" class="kopfknopf fett">Sichern</button>
	{/snippet}

	{#if b_gezeigt.wert}
		{@const b = b_gezeigt.wert}
		<form
			id="vorratsformular"
			method="POST"
			action="?/bearbeiten"
			use:enhance={blatt_sichern(
				() => `„${b.name}“`,
				{
					im_blatt: ({ result }) => {
						// Ein Fehler gehört ins Blatt, nicht unter das Feld oben (styr-intern #21).
						b_fehler = result.type === 'failure' ? String((result.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.') : null;
						if (result.type === 'success') blatt = null;
					}
				},
				undefined,
				{ vorher: geaendertes_nennen }
			)}
		>
			<input type="hidden" name="id" value={b.id} />
			<div class="blatt-karte">
				<button
					type="button"
					class="blatt-zeile blatt-knopfzeile name-zeile"
					onclick={() => (umbenennen = { id: b.lebensmittelId, name: b.name })}
				>
					<span>Name</span>
					<span class="name-wert">{b.name}<Symbol name="winkel-rechts" groesse="0.85em" /></span>
				</button>
				<label class="blatt-zeile">
					<span>Mindestmenge</span>
					<input
						class="blatt-feld"
						name="mindestmenge"
						type="text"
						inputmode="decimal"
						bind:value={b_mindest}
						placeholder="keine"
					/>
				</label>
				<label class="blatt-zeile">
					<span>Ort</span>
					<select name="ort" bind:value={b_ort}>
						{#each orte as o (o.schluessel)}
							<option value={o.schluessel}>{o.name}</option>
						{/each}
					</select>
				</label>
				<label class="blatt-zeile">
					<span>Kategorie</span>
					<select name="kategorie" bind:value={b_kategorie}>
						{#each kategorien as k (k.schluessel)}
							<option value={k.schluessel}>{k.name}</option>
						{/each}
					</select>
				</label>
			</div>
			{#if b_fehler}
				<p class="blatt-fussnote blatt-fehler" role="alert">{b_fehler}</p>
			{:else if ohne_nachschub(b_kategorie)}
				<p class="blatt-fussnote">Süßigkeiten stehen nie unter „Braucht Nachschub“.</p>
			{:else if b.einheit}
				<p class="blatt-fussnote">Mindestmenge in {einheit_fuer(2, b.einheit)}.</p>
			{/if}
		</form>

		{#if data.waagen > 0 && wiegbar(b)}
			<div class="blatt-karte" style="margin-top: var(--raum-5)">
				<button type="button" class="blatt-zeile blatt-knopfzeile wiegen-zeile" onclick={() => wiegen_starten(b)}>
					<span>Mit der Waage wiegen</span>
					<Symbol name="winkel-rechts" groesse="0.85em" />
				</button>
			</div>
		{/if}

		<!-- Haltbarkeit je Packung (styr-intern #84), in Entnahme-Reihenfolge. Die Liste
		     kommt frisch aus den Daten, nicht aus dem Stand beim Öffnen. -->
		{@const packungen = data.bestand.find((x) => x.id === b.id)?.chargen ?? []}
		{#if packungen.length > 0}
			{@const gesamt = packungen.reduce((s, c) => s + c.menge, 0)}
			<p class="blatt-ueberschrift">Haltbarkeit · {menge_zeigen(gesamt, b.einheit)}</p>
			<div class="blatt-karte packungen">
				{#each packungen as c (c.id)}
					{@const h = c.haltbarBis ? { bis: c.haltbarBis, art: c.datumArt, nurMonat: c.nurMonat } : null}
					{@const s = stufe(h)}
					<Wischzeile
						rechts={{
							beschriftung: 'Löschen',
							vorlesen: `${menge_zeigen(c.menge, b.einheit)} ${h ? datum_kurz(h) : 'ohne Datum'} löschen`,
							zerstoerend: true,
							ausfuehren: () => packung_loeschen(b, c)
						}}
					>
						<button type="button" class="blatt-zeile blatt-knopfzeile packung trennt" onclick={() => packung_oeffnen(b, c)}>
							<span class="packung-was">
								<span>{menge_zeigen(c.menge, b.einheit)}</span>
								{#if c.los || c.serie}<span class="packung-los">{c.serie ? `Nr. ${c.serie}` : `Los ${c.los}`}</span>{/if}
							</span>
							{#if h}
								<span class="packung-datum">
									<span>{datum_kurz(h)}</span>
									{#if haltbarkeit_text(h)}<span class="packung-frist" class:bald={s === 'bald' || s === 'ueber'} class:ueber={s === 'abgelaufen'}>{haltbarkeit_text(h)}</span>{/if}
								</span>
							{:else}
								<span class="packung-nachtragen">Datum nachtragen</span>
							{/if}
							<Symbol name="winkel-rechts" groesse="0.85em" />
						</button>
					</Wischzeile>
				{/each}
			</div>
			<p class="blatt-fussnote">
				{packungen.length > 1 ? 'Entnommen wird von oben nach unten. ' : ''}Zum Löschen nach links wischen.
			</p>
		{/if}

		{@const codes = codes_von(b.lebensmittelId)}
		<p class="blatt-ueberschrift">Codes zum Scannen</p>
		<div class="blatt-karte">
			{#each codes as c (c.id)}
				<button type="button" class="blatt-zeile code-zeile" aria-haspopup="dialog" onclick={() => (code_offen = c.id)}>
					<ProduktFoto produktId={c.id} foto={c.foto} groesse={36} />
					<span class="code-text">
						<span>{c.bezeichnung ?? 'Ohne Namen'}</span>
						<span class="code-nr">{c.haus ? `Hauscode ${c.code}` : c.code}</span>
					</span>
					<span class="code-menge">{menge_zeigen(c.menge, c.einheit)} je Scan</span>
				</button>
			{/each}
			<!-- Mehrere Hauscodes je Lebensmittel sind gewollt: Eier gibt es
			     zu 6 und zu 12 (2026-12-07). -->
			<button type="button" class="blatt-zeile blatt-knopfzeile hauscode-zeile" onclick={() => hauscode_fragen(b)}>
				<span>{codes.some((c) => c.haus) ? 'Weiteren Hauscode anlegen' : 'Hauscode anlegen'}</span>
				<Symbol name="plus" groesse="1em" />
			</button>
		</div>
		<p class="blatt-fussnote">
			{#if codes.length > 0}Eine falsche Zuordnung hier ändern. Gelöscht gilt der Code an der Station wieder als unbekannt; alte Buchungen bleiben.{/if}
			Ohne Strichcode auf der Packung hilft ein <a href={pfad('/vorrat/codes/hauscodes')} onclick={(e) => hauscode_link(e, vorratsblatt)}>Hauscode</a> zum Ausdrucken.
		</p>

		<div class="blatt-karte" style="margin-top: var(--raum-5)">
			<button
				type="button"
				class="blatt-zeile blatt-knopfzeile blatt-rot"
				onclick={() => vorratsblatt.weg(() => loesch_im_blatt?.requestSubmit())}
			>
				Aus dem Vorrat entfernen
			</button>
		</div>
		<form
			method="POST"
			action="?/entfernen"
			hidden
			bind:this={loesch_im_blatt}
			use:enhance={geloescht_melden(
				`„${b.name}“ aus dem Vorrat entfernt`,
				`„${b.name}“`,
				'wiederherstellen',
				() => (blatt = null)
			)}
		>
			<input type="hidden" name="id" value={b.id} />
		</form>
	{/if}
</Formblatt>

<!-- Code und Vorrat werden getrennt gesichert. Änderungen am Vorrat bleiben im unteren Blatt stehen. -->
<Formblatt bind:this={codeblatt} offen={!!code} titel={code_gezeigt.wert?.bezeichnung || 'Code'} klein fragt ruht="unveraendert" onschliessen={() => (code_offen = null)} onweg={code_gezeigt.leeren}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="codeformular" class="kopfknopf fett">Sichern</button>
	{/snippet}
	{#if code_gezeigt.wert}
		<div class="blatt-karte">
			<CodeBearbeiten vor_loeschen={(loeschen) => codeblatt.weg(loeschen)} c={code_gezeigt.wert} platzhalter={b_gezeigt.wert?.name ?? ''} liste="vorrat-bekannte" onfertig={() => (code_offen = null)} />
		</div>
	{/if}
</Formblatt>

<!-- --- Blatt: eine Packung (2026-12-18, styr-intern #84) --- -->
<Formblatt bind:this={packungsblatt} fragt ruht="unveraendert"
	offen={packung !== null}
	titel={p_gezeigt.wert ? menge_zeigen(p_gezeigt.wert.c.menge, p_gezeigt.wert.zeile.einheit) : ''}
	klein
	onschliessen={packung_zu}
	onweg={p_gezeigt.leeren}
>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="packungsformular" class="kopfknopf fett">Sichern</button>
	{/snippet}

	{#if p_gezeigt.wert}
		{@const z = p_gezeigt.wert.zeile}
		{@const c = p_gezeigt.wert.c}
		<form
			id="packungsformular"
			method="POST"
			action="?/charge_sichern"
			use:enhance={blatt_sichern(
				() => `„${z.name}“`,
				{
					im_blatt: ({ result }) => {
						p_fehler = null;
						if (result.type === 'success') packung = null;
						if (result.type !== 'failure') return;
						const f = result.data as { fehler?: string; menge?: number } | undefined;
						p_fehler = f?.fehler ?? 'Das hat nicht geklappt.';
						// Jetzt weiß er es. Noch einmal „Sichern“ gilt.
						if (typeof f?.menge === 'number') p_menge_da = f.menge;
					}
				},
				undefined,
				{ vorher: menge_nur_geaendert }
			)}
		>
			<input type="hidden" name="id" value={c.id} />
			<input type="hidden" name="vorrat" value={z.id} />
			<input type="hidden" name="art" value={p_art} />
			<input type="hidden" name="nur_monat" value={p_monat ? '1' : ''} />
			<div class="segmente" role="radiogroup" aria-label="Art des Datums">
				<button type="button" role="radio" aria-checked={p_art === 'mhd'} class:an={p_art === 'mhd'} onclick={() => (p_art = 'mhd')}>Mindestens haltbar</button>
				<button type="button" role="radio" aria-checked={p_art === 'verbrauch'} class:an={p_art === 'verbrauch'} onclick={() => (p_art = 'verbrauch')}>Zu verbrauchen</button>
			</div>
			<div class="blatt-karte" style="margin-top: var(--raum-3)">
				<label class="blatt-zeile">
					<span>bis</span>
					<input name="datum" type="date" bind:value={p_datum} />
				</label>
				<Schalter text="Nur der Monat" bind:checked={p_monat} />
				<label class="blatt-zeile">
					<span>Menge</span>
					<input class="blatt-feld" name="menge" type="text" inputmode="decimal" bind:value={p_menge} />
				</label>
			</div>
			{#if p_fehler}
				<p class="blatt-fussnote blatt-fehler" role="alert">{p_fehler}</p>
			{:else}
				<p class="blatt-fussnote">
					{p_monat ? 'Gilt bis zum Monatsende. ' : ''}Menge in {einheit_fuer(2, z.einheit)}: Mehr oder weniger wird gebucht wie Plus und Minus an der Zeile.{#if c.serie}{' '}Nr. {c.serie} bleibt.{:else if c.los}{' '}Los {c.los} bleibt.{/if}
				</p>
			{/if}
		</form>
		<div class="blatt-karte" style="margin-top: var(--raum-5)">
			<button type="button" class="blatt-zeile blatt-knopfzeile blatt-rot" onclick={() => packungsblatt.weg(() => packung_loeschen(z, c))}>Packung löschen</button>
		</div>
	{/if}
</Formblatt>

<Eingabedialog
	offen={hc_fuer !== null}
	titel="Hauscode"
	text="Was zählt ein Scan an der Station?"
	wert={hc_fuer?.wert ?? ''}
	platzhalter="1 Stück"
	aktion="Anlegen"
	fehler={hc_fehler}
	beschaeftigt={hc_beschaeftigt}
	pflicht
	onsichern={hauscode_sichern}
	onschliessen={() => (hc_fuer = null)}
/>

<Umbenennen lebensmittel={umbenennen} onfertig={umbenannt} onschliessen={() => (umbenennen = null)} />

<datalist id="vorrat-bekannte">
	{#each data.bekannte as n (n)}<option value={n}></option>{/each}
</datalist>

<!-- --- Blatt: Scannen mit der Kamera (2026-12-06, styr-intern #76) --- -->
<Formblatt offen={kamera_offen} titel="Scannen" onschliessen={() => (kamera_offen = false)}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={() => (kamera_offen = false)}>Fertig</button>
	{/snippet}
	<KameraScan bind:this={kamera} aktiv={kamera_offen} pause={e_blatt !== null || oc_offen} richtung_start={kamera_start} onunbekannt={kamera_unbekannt} />
	<div class="blatt-karte ohne-code-karte">
		<button type="button" class="blatt-zeile blatt-knopfzeile ohne-code-zeile" onclick={() => ohne_code()}>
			<span>Ohne Code eintragen</span>
			<Symbol name="winkel-rechts" groesse="0.85em" />
		</button>
	</div>
	<p class="blatt-fussnote">Für Brot, Eier, Obst und Selbstgemachtes.</p>
	<p class="blatt-fussnote kamera-fuss">
		{#if data.stationen}<a href={pfad('/vorrat/station')}>Scanstation</a> · <a href={pfad('/vorrat/station/karte')}>Befehlskarte und Prüfbogen</a> · {/if}<a href={pfad('/vorrat/codes')}>Alle Codes</a> · <a href={pfad('/vorrat/codes/hauscodes')}>Hauscodes</a>
	</p>
</Formblatt>

<!-- --- Blatt: Ohne Code eintragen (2026-12-07) --- -->
<!-- `ruht` fehlt hier und beim Zuordnen: Was vorbelegt ist, lässt sich gleich sichern. -->
<Formblatt bind:this={ohnecodeblatt} fragt offen={oc_offen} titel="Ohne Code" klein tippen onschliessen={oc_zu}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="ohnecodeformular" class="kopfknopf fett" disabled={!eingabe.trim()}>Sichern</button>
	{/snippet}

	<form
		id="ohnecodeformular"
		method="POST"
		action="?/hinzufuegen"
		use:enhance={blatt_sichern(
			() => `„${eingabe.trim()}“`,
			{
				im_blatt: ({ result }) => {
					// Der Fehler („Wie viel?“) gehört ins Blatt; das Feld bleibt
					// stehen, damit nur die Zahl dazu muss.
					if (result.type === 'failure') {
						oc_fehler = String((result.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.');
						eingabefeld?.focus();
						return;
					}
					oc_fehler = null;
					if (result.type !== 'success') return;
					oc_hauscode = false;
					oc_offen = false;
					eingabe = '';
					suche = '';
				},
				melden: ({ result, formData }) => {
					const ort = String(formData.get('ort'));
					const antwort = (result.type === 'success' ? result.data : undefined) as { hauscode?: string | null; abschnitt?: string } | undefined;
					const haus = antwort?.hauscode;
					// Auch nach „Abbrechen“: Stünde die Suche noch da, trüge man es leicht ein zweites Mal ein.
					if (suche.trim() === String(formData.get('eingabe')).trim()) suche = '';
					const abschnitt = antwort?.abschnitt ?? ort;
					hinweis_zeigen({ text: `„${String(formData.get('eingabe')).trim()}“ eingetragen · ${ort_name(ort)}${haus ? ` · Hauscode ${haus}` : ''}` });
					// Landet etwas in einem zugeklappten Abschnitt, geht er auf – sonst
					// sähe es aus, als wäre nichts passiert.
					if (zu.includes(abschnitt)) umklappen(abschnitt);
				}
			},
			NEU
		)}
	>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Was</span>
				<input
					class="blatt-feld"
					name="eingabe"
					bind:this={eingabefeld}
					bind:value={eingabe}
					list="vorrat-bekannte"
					placeholder="6 Eier"
					autocomplete="off"
					autocapitalize="sentences"
					enterkeyhint="done"
					maxlength="200"
				/>
			</label>
			<label class="blatt-zeile">
				<span>Ort</span>
				<select name="ort" value={ort_neu} onchange={(e) => (ort_gewaehlt = e.currentTarget.value)}>
					{#each orte as o (o.schluessel)}
						<option value={o.schluessel}>{o.name}</option>
					{/each}
				</select>
			</label>
		</div>
		{#if oc_fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{oc_fehler}</p>
		{:else}
			<p class="blatt-fussnote">Mit Menge: „6 Eier“, „500 g Hack“. Der Ort folgt dem Namen, Tiefkühlkost kommt in den Tiefkühler.</p>
		{/if}
		<input type="hidden" name="hauscode" value={oc_hauscode ? '1' : ''} />
		<div class="blatt-karte" style="margin-top: var(--raum-4)">
			<Schalter text="Hauscode anlegen" bind:checked={oc_hauscode} />
		</div>
		<p class="blatt-fussnote">Ein eigener Strichcode zum Ausdrucken; ein Scan an der Station zählt dann, was du hier einträgst. <a href={pfad('/vorrat/codes/hauscodes')} onclick={(e) => hauscode_link(e, ohnecodeblatt)}>Hauscodes</a></p>
	</form>
</Formblatt>

<!-- --- Blatt: Code aus dem Eingang zuordnen (2026-12-06) --- -->
<Formblatt bind:this={eingangsblatt} fragt offen={e_blatt !== null} titel="Zuordnen" klein tippen={!e_wahl && !e_name} onschliessen={e_zu} onweg={e_gezeigt.leeren}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="eingangsformular" class="kopfknopf fett" disabled={!e_wahl && !e_name.trim()}>Sichern</button>
	{/snippet}

	{#if e_gezeigt.wert}
		{@const p = e_gezeigt.wert}
		<div class="eingang-kopf mit-foto">
			<ProduktFoto produktId={p.id} bind:foto={e_gezeigt.wert.foto} groesse={72} aenderbar quelle_zeigen ongeaendert={neu_laden} />
			<p class="blatt-fussnote">
				<strong>{p.bezeichnung ?? 'Unbekannter Code'}</strong>{#if p.packung}{`, ${packung_zeigen(p.packung)}`}{/if}<br />
				Code {p.code}{#if p.marke}{` · ${p.marke}`}{/if} ·
				{#if e_kamera}gerade gescannt{:else}{e_scans} {e_scans === 1 ? 'Scan wartet' : 'Scans warten'}{/if}
			</p>
		</div>
		<form
			id="eingangsformular"
			method="POST"
			action={e_kamera ? pfad('/vorrat/station?/zuordnen') : '?/eingang_zuordnen'}
			use:enhance={blatt_sichern('Der Eingang', {
				im_blatt: ({ result, formData }) => {
					// Die Kamera dahinter ist schnell: Vielleicht steht schon der nächste Code da.
					if (e_blatt?.id !== formData.get('produkt')) return void unten_zeigen(result);
					if (result.type === 'failure') e_fehler = String((result.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.');
					else if (result.type === 'success') e_blatt = null;
				},
				melden: ({ result, formData }) => {
					if (result.type === 'success' && formData.get('geraet') === 'kamera') kamera_gebucht((result.data?.ergebnis as ScanErgebnis | null) ?? null);
				}
			})}
		>
			{#if e_kamera}
				<input type="hidden" name="neuer_name" value={e_name.trim()} />
				<input type="hidden" name="schluessel" value={e_kamera.schluessel} />
				<input type="hidden" name="richtung" value={e_richtung} />
				<input type="hidden" name="zeit" value={e_kamera.zeit} />
				<input type="hidden" name="faktor" value={String(e_kamera.faktor ?? 1)} />
				<input type="hidden" name="geraet" value="kamera" />
				{#if e_kamera.gs1}<input type="hidden" name="gs1" value={e_kamera.gs1} />{/if}
			{/if}
			<input type="hidden" name="produkt" value={p.id} />
			<input type="hidden" name="lebensmittel" value={e_name.trim() ? '' : e_wahl} />
			{#if p.vorschlaege.length > 0}
				<div class="chips" role="radiogroup" aria-label="Vorschläge">
					{#each p.vorschlaege as v (v.id)}
						<button type="button" role="radio" aria-checked={e_wahl === v.id && !e_name.trim()} class="chip treffziel" class:wahl={e_wahl === v.id && !e_name.trim()} onclick={() => { e_wahl = v.id; e_name = ''; }}>{v.name}</button>
					{/each}
				</div>
			{/if}
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>{p.vorschlaege.length > 0 ? 'Oder' : 'Lebensmittel'}</span>
					<input class="blatt-feld" name="name" list="vorrat-bekannte" bind:value={e_name} placeholder={p.neuerName || 'Name'} autocomplete="off" />
				</label>
				<label class="blatt-zeile">
					<span>Ein Scan zählt</span>
					<input class="blatt-feld" name="je_scan" bind:value={e_je_scan} placeholder="1 Packung" autocomplete="off" />
				</label>
				<label class="blatt-zeile">
					<span>Ort, wenn neu</span>
					<select name="ort" bind:value={e_ort}>
						{#each orte as o (o.schluessel)}
							<option value={o.schluessel}>{o.name}</option>
						{/each}
					</select>
				</label>
				{#if e_kamera}
					<div class="blatt-zeile scan-richtung-zeile">
						<span id="scan-richtung-titel">Dieser Scan</span>
						<div class="segmente scan-richtung" role="radiogroup" aria-labelledby="scan-richtung-titel">
							<button type="button" role="radio" aria-checked={e_richtung === 'aus'} class:wahl={e_richtung === 'aus'} onclick={() => (e_richtung_gewaehlt = 'aus')}>Entnehmen</button>
							<button type="button" role="radio" aria-checked={e_richtung === 'ein'} class:wahl={e_richtung === 'ein'} onclick={() => (e_richtung_gewaehlt = 'ein')}>Einräumen</button>
						</div>
					</div>
				{/if}
			</div>
			{#if p.inhaltImCode}
				<p class="blatt-fussnote">Im Code stehen {menge_zeigen(p.inhaltImCode.menge, p.inhaltImCode.einheit)}. In g oder kg (ml oder l) bucht jeder Scan, was auf seinem Etikett steht.</p>
			{/if}
			{#if e_fehler}
				<p class="blatt-fussnote blatt-fehler" role="alert">{e_fehler}</p>
			{:else}
				<p class="blatt-fussnote">
					{#if e_kamera}
						{#if e_richtung === 'ein' && e_kamera.richtung === 'aus' && !e_vorrat_da && e_richtung_gewaehlt === null}
							Davon ist nichts im Vorrat, deshalb räumt Styr diesen Scan ein.
						{:else if e_richtung === 'aus' && !e_vorrat_da}
							Davon ist nichts im Vorrat. Styr merkt sich nur den Code.
						{:else}
							Styr merkt sich den Code und {e_richtung === 'ein' ? 'räumt' : 'entnimmt'} gleich einen Scan{e_richtung === 'ein' ? ' ein' : ''}.
						{/if}
					{:else}
						Was beim Einräumen gescannt wurde, bucht Styr nach. Entnahmen werden nur zugeordnet.
					{/if}
				</p>
			{/if}
		</form>

		<div class="blatt-karte" style="margin-top: var(--raum-5)">
			{#if e_kamera}
				<button type="button" class="blatt-zeile blatt-knopfzeile" onclick={() => eingangsblatt.weg(kamera_spaeter)}>Später zuordnen</button>
			{:else}
				<button type="button" class="blatt-zeile blatt-knopfzeile blatt-rot" onclick={() => eingangsblatt.weg(() => e_verwerfen?.requestSubmit())}>Verwerfen</button>
			{/if}
		</div>
		<form
			method="POST"
			action="?/eingang_verwerfen"
			hidden
			bind:this={e_verwerfen}
			use:enhance={geloescht_melden(
				(n) => (n === 1 ? 'Ein Scan verworfen' : `${n} Scans verworfen`),
				'Der Eingang',
				'eingang_wiederherstellen',
				() => (e_blatt = null)
			)}
		>
			<input type="hidden" name="produkt" value={p.id} />
		</form>
	{/if}
</Formblatt>

<!-- --- Blatt: mit der Waage wiegen (2026-12-18) --- -->
<Formblatt offen={wiegen !== null} titel={w_gezeigt.wert?.zeile.name ?? ''} klein onschliessen={wiegen_zu} onweg={w_gezeigt.leeren}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={wiegen_zu}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" disabled={w_netto === null} onclick={uebernehmen}>Übernehmen</button>
	{/snippet}

	{#if w_gezeigt.wert}
		{@const z = w_gezeigt.wert.zeile}
		{@const g = blick.sicht?.gewicht}
		{@const schwankt = !!w_gezeigt.wert.auftrag && !w_ende && blick.sicht?.verbunden !== 0 && !g?.ueberlast && !g?.stabil}
		<div class="wiegen" use:statusmeldung data-stumm={schwankt ? '' : undefined}>
			{#if w_ende}
				<p class="wiegen-text">Die Waage wartet nicht mehr.</p>
			{:else if w_gezeigt.wert.auftrag && blick.sicht && blick.sicht.verbunden === 0}
				<p class="wiegen-text">Keine Waage verbunden.</p>
			{:else if w_gezeigt.wert.auftrag && g?.ueberlast}
				<p class="wiegen-text">Zu schwer für die Waage.</p>
			{:else}
				<p class="wiegen-zahl" class:unruhig={!!w_gezeigt.wert.auftrag && !g?.stabil}>
					{w_netto === null ? '– g' : gramm_zeigen(w_netto)}
				</p>
			{/if}
			<p class="wiegen-bisher">bisher {menge_zeigen(z.menge, z.einheit)}</p>
		</div>
		{#if w_ende}
			<div class="blatt-karte">
				<button type="button" class="blatt-zeile blatt-knopfzeile wiegen-zeile" onclick={() => wiegen_starten(z)}>Noch einmal</button>
			</div>
		{:else}
			<div class="blatt-karte">
				<label class="blatt-zeile">
					<span>Leergewicht</span>
					<input
						class="blatt-feld"
						type="text"
						inputmode="decimal"
						placeholder="0 g"
						bind:value={w_leer}
						onchange={leergewicht_senden}
					/>
				</label>
			</div>
		{/if}
		{#if w_fehler}
			<p class="blatt-fussnote blatt-fehler" role="alert">{w_fehler}</p>
		{:else if !w_ende}
			<p class="blatt-fussnote">Das Gewicht ohne Leergewicht wird der neue Bestand.</p>
		{/if}
	{/if}
</Formblatt>

<!-- --- Blatt: wohin mit dem Gewicht von der Waage (2026-12-18) --- -->
<Formblatt offen={w_waehlen} titel={w_angebot ? gramm_zeigen(w_angebot.g) : 'Waage'} klein onschliessen={() => (w_waehlen = false)}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={() => (w_waehlen = false)}>Abbrechen</button>
	{/snippet}
	<div class="blatt-karte">
		{#each aufbereitet.filter(wiegbar) as e (e.id)}
			<button type="button" class="blatt-zeile blatt-knopfzeile wahl-zeile" onclick={() => angebot_waehlen(e)}>
				<span>{e.name}</span>
				<span class="wiegen-wahl-menge">{menge_zeigen(e.menge, e.einheit)}</span>
			</button>
		{:else}
			<p class="blatt-zeile">Nichts im Vorrat in g oder kg.</p>
		{/each}
	</div>
	<div class="blatt-karte" style="margin-top: var(--raum-5)">
		<button
			type="button"
			class="blatt-zeile blatt-knopfzeile blatt-rot"
			onclick={() => {
				w_waehlen = false;
				if (w_angebot) void waage_senden('waage_angebot_verwerfen', { angebot: w_angebot.id }, 'die Waage');
			}}
		>
			Verwerfen
		</button>
	</div>
</Formblatt>

<style>
	/* --- Mit der Waage wiegen (2026-12-18) ---
	   Eine große Zahl, darunter der bisherige Bestand; keine Fläche. */
	.wiegen {
		text-align: center;
		padding: var(--raum-4) 0 var(--raum-5);
	}
	.wiegen-zahl {
		margin: 0;
		font-size: 3.5rem;
		font-weight: 600;
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
		color: var(--text);
		transition: color 0.2s;
	}
	.wiegen-zahl.unruhig {
		color: var(--text-zweit);
	}
	.wiegen-text {
		margin: 0;
		font-size: var(--titel-3);
		color: var(--text-zweit);
		line-height: 1.6;
	}
	.wiegen-bisher {
		margin: var(--raum-1) 0 0;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}
	.wiegen-zeile {
		justify-content: space-between;
		color: var(--akzent);
	}
	.wiegen-zeile :global(svg) {
		color: var(--text-dritt);
	}
	.wahl-zeile {
		justify-content: space-between;
	}
	.wiegen-wahl-menge {
		color: var(--text-zweit);
	}

	/* --- Name im Blatt „Vorrat ändern“ (2026-12-06) --- */
	.name-wert {
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
		color: var(--text-zweit);
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* --- Scanstation und Eingang (2026-12-06) --- */
	.scan-richtung-zeile {
		flex-wrap: wrap;
		gap: var(--raum-2);
	}
	/* Form und Gleiten in app.css (`.segmente`). In der Akzentfarbe, weil man sie
	   beim Scannen im Augenwinkel sehen soll. */
	.scan-richtung {
		flex: 1 1 12rem;
	}
	.scan-richtung::before {
		background: var(--akzent);
	}
	.scan-richtung button.wahl {
		color: var(--text-auf-akzent);
	}
	.kamera-fuss {
		margin-top: var(--raum-5);
		text-align: center;
	}
	.kamera-fuss a {
		color: var(--akzent);
		text-decoration: none;
	}
	.kopfknopf-rund {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		color: var(--akzent);
		-webkit-tap-highlight-color: transparent;
		border: none;
		background: none;
		padding: 0;
		cursor: pointer;
	}
	.eingang-titel {
		margin: 0;
		padding: 2px var(--raum-4) var(--raum-2);
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--schwere-warnung);
	}
	.eingang-zeile {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		width: 100%;
		min-height: var(--zeile);
		padding: 0 var(--raum-4);
		--trenner-links: calc(var(--raum-4) + 40px + var(--raum-3));
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.zuordnen-wort {
		color: var(--akzent);
		font-size: var(--unterzeile);
		font-weight: 600;
	}
	.eingang-kopf {
		margin-top: 0;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-4) var(--raum-2);
		margin: 0 0 var(--raum-3);
	}
	.chip {
		min-width: 36px;
		padding: 0 var(--raum-3);
		border-radius: var(--radius-rund);
		border: 1px solid var(--linie-stark);
		background: var(--flaeche);
		color: var(--text);
		font-size: var(--unterzeile);
		cursor: pointer;
	}
	.chip.wahl {
		border: 1.5px solid var(--akzent);
		color: var(--akzent);
		background: var(--akzent-leise);
		font-weight: 600;
	}
	/* Packungen im Blatt (styr-intern #84) */
	.packung {
		gap: var(--raum-2);
		text-align: left;
	}
	.packung-was {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.packung-was > :first-child {
		white-space: nowrap;
	}
	.packung-los,
	.packung-frist {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}
	.packung-datum {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		text-align: right;
	}
	.packung-frist.bald {
		color: var(--schwere-warnung);
	}
	.packung-frist.ueber {
		color: var(--schwere-kritisch);
		font-weight: 600;
	}
	.packung-nachtragen {
		color: var(--akzent);
	}
	.packung :global(svg) {
		color: var(--text-dritt);
		flex: none;
	}
	/* „Verbrauchsdatum“ und „Mindestens haltbar“ sind lang. */
	.segmente button {
		padding: 0 var(--raum-2);
		font-size: var(--fussnote);
	}

	.blatt-ueberschrift {
		margin: var(--raum-5) 0 0;
		padding: 2px var(--raum-4) var(--raum-2);
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text-zweit);
	}
	/* Produktfotos (2026-12-06) */
	.eingang-kopf.mit-foto {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
	}
	.eingang-kopf.mit-foto .blatt-fussnote {
		margin: 0;
		padding: 0;
	}
	/* Die Linie beginnt beim Namen, nicht unter dem Foto. */
	.code-zeile:has(> :global(.foto-rahmen)) {
		--trenner-links: calc(var(--raum-4) + 36px + var(--raum-4));
	}
	.code-zeile {
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		width: 100%;
		cursor: pointer;
	}
	.code-text {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.code-nr,
	.code-menge {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	/* --- Suche (2026-12-07), wie bei den Rezepten --- */
	.suchfeld {
		margin-bottom: var(--raum-5);
	}

	.keine-treffer {
		text-align: center;
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		padding: var(--raum-4) 0 var(--raum-3);
	}

	/* Was man tun kann, wenn es das nicht gibt: zwei Zeilen in einer
	   Gruppe, Text in der Akzentfarbe wie Knopfzeilen in iOS. */
	.treffer-aktionen {
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
		margin-bottom: var(--raum-5);
	}

	.treffer-zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-3);
		width: 100%;
		min-height: var(--zeile);
		padding: var(--raum-2) var(--raum-4);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.treffer-zeile:active {
		background: var(--flaeche-gedrueckt);
	}

	.treffer-zeile :global(svg) {
		color: var(--text-dritt);
	}

	.hauscode-zeile {
		justify-content: space-between;
		color: var(--akzent);
	}

	.blatt-fussnote a {
		color: var(--akzent);
		text-decoration: none;
	}

	/* „Ohne Code eintragen“ im Scan-Blatt (2026-12-07). */
	.ohne-code-karte {
		margin-top: var(--raum-5);
	}

	.ohne-code-zeile {
		justify-content: space-between;
		color: var(--akzent);
	}

	.ohne-code-zeile :global(svg) {
		color: var(--text-dritt);
	}

	/* --- Gruppen --- */
	section {
		margin-bottom: var(--raum-5);
	}

	h2 {
		margin: 0;
		font-size: var(--kopfzeile);
	}

	/* Die Überschrift ist der Knopf: ganze Breite, genug Höhe zum
	   Treffen, sieht aber aus wie bisher. */
	.ortkopf {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		width: 100%;
		padding: 2px var(--raum-4) var(--raum-2);
		background: none;
		border: none;
		cursor: pointer;
		font-size: inherit;
		font-weight: 600;
		line-height: 1.3;
		color: var(--text);
		text-align: left;
		-webkit-touch-callout: none;
		-webkit-user-select: none;
		user-select: none;
	}

	/* Die erste Vorratszeile beginnt direkt darunter. */
	.ortkopf::after {
		top: auto;
		bottom: 0;
		translate: -50% 0;
	}

	.ortname {
		overflow-wrap: anywhere;
	}

	.zusammenfassung {
		flex: 1;
		min-width: 0;
		font-size: var(--unterzeile);
		font-weight: 400;
		color: var(--text-zweit);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.zusammenfassung .warnung {
		color: var(--schwere-warnung);
	}

	.pfeil {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 12px;
		height: 12px;
		margin-left: auto;
		color: var(--akzent);
		transition: transform 0.2s ease;
	}

	.pfeil.zu {
		transform: rotate(-90deg);
	}

	@media (prefers-reduced-motion: reduce) {
		.pfeil {
			transition: none;
		}
	}

	/* Zugeklappt rücken die Orte zusammen – eine Übersicht in einem Blick. */
	section:has(.zeilen[hidden]) {
		margin-bottom: var(--raum-3);
	}

	.zeilen {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}

	/* --- Braucht Nachschub (2026-12-13) ---
	   Ein Raster über alle Zeilen: Die Mengen stehen untereinander, egal
	   ob daneben „+“ oder „auf der Liste“ steht. */
	/* Die Überschrift ist lang: Wo „2 Sachen auf die Liste“ nicht daneben
	   passt (schmale iPhones, größere Schrift), reicht „2 auf die Liste“. */
	@container (max-width: 19.2rem) {
		.sachen {
			display: none;
		}
	}
	@container (max-width: 19.8rem) {
		.sachen.lang {
			display: none;
		}
	}

	.nachschub {
		display: grid;
		grid-template-columns: minmax(0, 1fr) fit-content(40%);
		column-gap: var(--raum-3);
	}

	.nachschub li {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: subgrid;
		align-items: center;
		padding: 0 var(--raum-4);
		min-height: var(--zeile);
	}

	.was {
		display: flex;
		flex-wrap: wrap;
		min-width: 0;
		align-items: center;
		gap: 0 var(--raum-3);
	}

	.nachschub .text {
		padding: var(--raum-2) 0;
	}

	.nachschub .menge {
		padding-block: var(--raum-2);
		margin-left: auto;
		text-align: right;
		overflow-wrap: anywhere;
	}

	.nachschub form {
		justify-self: end;
	}

	.grund {
		display: block;
		margin-top: 2px;
		font-size: var(--fussnote);
		color: var(--schwere-warnung);
	}

	.grund.dringend {
		color: var(--schwere-kritisch);
	}

	.steht-drauf {
		justify-self: end;
		font-size: var(--fussnote);
		color: var(--text-zweit);
		overflow-wrap: anywhere;
	}

	/* Der Knopf ragt in den Rand, das Zeichen steht bündig. */
	.dazu {
		font-size: min(1em, 24px);
		display: grid;
		place-items: center end;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		padding: 0 var(--raum-4) 0 0;
		margin-right: calc(var(--raum-4) * -1);
		border: none;
		background: none;
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.dazu:active {
		opacity: 0.5;
	}

	.zeile {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--raum-3);
		min-height: var(--zeile);
		padding: 0 var(--raum-4);
	}

	/* Der Name ist ein Knopf (öffnet das Blatt), sieht aber aus wie Text. */
	.text {
		flex: 1 1 4em;
		overflow-wrap: anywhere;
		min-width: 0;
		align-self: stretch;
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding: var(--raum-3) 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.balken,
	.haltbar {
		display: block;
	}

	.titel {
		display: flex;
		align-items: baseline;
		gap: var(--raum-2);
		flex-wrap: wrap;
	}

	.name {
		font-size: var(--koerper);
	}

	.marke {
		/* Die Marke rückt als Ganzes unter den Namen. */
		max-width: 100%;
		font-size: var(--bildunterschrift);
		font-weight: 600;
		padding: 2px var(--raum-2);
		border-radius: var(--radius-rund);
	}

	.marke.knapp {
		color: var(--schwere-warnung);
		background: var(--schwere-warnung-leise);
	}

	.marke.leer {
		color: var(--schwere-kritisch);
		background: var(--schwere-kritisch-leise);
	}

	.marke.liste {
		color: var(--text-zweit);
		background: var(--ruhend);
		font-weight: 500;
	}

	/* --- Der Füllstand --- */
	.balken {
		height: 5px;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		overflow: hidden;
		margin-top: 7px;
		max-width: 11rem;
	}

	/* Ein <span>: ohne display: block wirken Breite und Höhe nicht, der
	   Balken blieb immer leer (styr-intern #20). */
	.fuellung {
		display: block;
		height: 100%;
		border-radius: var(--radius-rund);
		transition: width 0.25s ease;
	}

	.fuellung.gut {
		background: var(--schwere-behoben-flaeche);
	}

	.fuellung.knapp {
		background: var(--schwere-warnung-flaeche);
	}

	.fuellung.leer {
		background: var(--schwere-kritisch-flaeche);
	}

	.haltbar {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		margin-top: 5px;
	}

	/* Die Frist rückt möglichst als Ganzes unter den Ort. */
	.frist {
		display: inline-block;
		max-width: 100%;
	}

	.haltbar .bald {
		color: var(--schwere-warnung);
	}

	.haltbar .ueber {
		color: var(--schwere-kritisch);
		font-weight: 500;
	}

	/* --- Menge und Stepper --- */
	.steuerung {
		min-width: 0;
		margin-left: auto;
		min-height: var(--zeile);
		display: flex;
		align-items: center;
		gap: var(--raum-3);
	}

	/* Der gleich breite Stepper richtet die Mengen rechts aus. */
	.steuerung .menge {
		min-width: 0;
		overflow-wrap: anywhere;
		text-align: right;
		font-size: var(--koerper);
		color: var(--text);
	}

	/* Ein Stück wie UIStepper: graue Kapsel, zwei Hälften, Trennstrich. */
	.stepper {
		flex: none;
		display: flex;
		align-items: center;
		height: 32px;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		overflow: hidden;
	}

	.stepper button {
		display: grid;
		place-items: center;
		width: 44px;
		height: 32px;
		border: none;
		background: none;
		color: var(--text);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.stepper button:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	.stepper button:active:not(:disabled) {
		background: color-mix(in srgb, var(--text) 12%, transparent);
	}

	.stepper .trenner {
		width: 1px;
		height: 18px;
		background: var(--linie-stark);
	}

	/* --- Leerer Zustand ---
	   Eigener Name: "leer" ist auch der Zustand von Marke und Füllstand,
	   und dieser Block blies die Marke "Alle" zum Ei auf. */
	.leerzustand {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		padding: var(--raum-6) 0 var(--raum-7);
		color: var(--text-dritt);
	}

	.leer-titel {
		font-size: var(--titel-3);
		font-weight: 600;
		color: var(--text);
		margin-top: var(--raum-2);
	}

	.leer-text {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		max-width: 26rem;
	}
</style>
