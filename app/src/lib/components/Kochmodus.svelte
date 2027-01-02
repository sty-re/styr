<script lang="ts">
	import { schliessbar } from '#lib/dialog';
	import { pfad } from '#lib/pfad';
	/**
	 * Kochmodus (2026-12-04). Mit Mehl an den Fingern will niemand
	 * scrollen, und das Display soll nicht ausgehen.
	 *
	 * - Ganzer Bildschirm über allem (modality.md: eine in sich
	 *   geschlossene Aufgabe), „Fertig“ oben rechts.
	 * - Erst die Zutaten zum Abhaken, dann eine Handlung nach der anderen
	 *   in großer Schrift: Jeder Schritt ist eine Seite, wie bei einem
	 *   geführten Kochgerät. Weiter mit dem großen Knopf unten, mit
	 *   Wischen oder mit den Pfeiltasten.
	 * - Das Display bleibt an (lib/wach.ts), solange der Modus offen ist.
	 *   Gesagt wird das nicht eigens.
	 * - Wo man war und was abgehakt ist, merkt sich der Tab
	 *   (sessionStorage) – ein Blick in eine andere App kostet nichts.
	 * - **Mitkochen** (2026-12-14): Seite, Haken und Timer gelten für alle
	 *   Geräte, die dasselbe Rezept kochen (lib/mitkochen.ts). „Fertig“
	 *   oben verlässt nur dieses Gerät, „Fertig“ nach dem letzten Schritt
	 *   beendet es für alle. Auch die Portionen sind gemeinsam: Kocht
	 *   schon jemand für sechs, lädt die Seite die Mengen für sechs, und
	 *   wer auf der Rezeptseite etwas anderes gewählt hat, wird gefragt.
	 * - **Teil 2** (2026-12-14): Auf mehreren Geräten lässt sich ein Schritt
	 *   übernehmen („Ich mach das“). Hinter allem liegt ein Schein in der
	 *   Farbe des Rezeptfotos; er wird wärmer, je näher ein Timer an null
	 *   kommt. Zum Schluss füllt das Foto den Bildschirm.
	 *
	 * Seit 2026-12-06 (Entwurf „D“) steht auf jeder Seite alles, was
	 * man dafür braucht: das Foto, falls es eins gibt, die Zutaten fett
	 * im Text und darunter mit Menge, die Hitze, und für die Zeit eine
	 * Uhr als Ring in der Mitte. Der Ring ist der Knopf: Tipp startet,
	 * Tipp hält an, Tipp setzt fort; darunter „Zurücksetzen“. Timer von
	 * anderen Seiten stehen oben; ist einer um, klingelt und vibriert
	 * es. Der Ton braucht einmal einen Fingertipp (Browser spielen sonst
	 * nichts ab) – das ist der Tipp auf den Ring selbst.
	 *
	 * Seit 2026-12-23 steht unter dem Schritt, was gerade läuft und was
	 * wann kommt (lib/kochablauf.ts), gerechnet auf die Essenszeit, die man
	 * bei den Zutaten wählt. Beides nur, wenn im Rezept etwas nebeneinander
	 * läuft oder ein Timer an ist. Die Timer stehen dann dort statt oben.
	 *
	 * Gestaltet ist das ohne Kästen und Flächen, alles in einer Spalte
	 * mittig: ein Satz, darunter die Mengen als Zeilen, darunter die
	 * Uhr. Ein einziger gefüllter Knopf („Weiter“). Nichts ist kleiner
	 * als `--k-klein`: Gelesen wird mit einem Schritt Abstand vom Herd.
	 * Die Größen stehen oben im Stil.
	 */
	import { untrack } from 'svelte';
	import { neu_laden } from '#lib/netz';
	import { MediaQuery } from 'svelte/reactivity';
	import { einheit_fuer, zahl_zeigen } from '#lib/menge';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { schritt_anzeige, seite_inhalt, seitenversatz, seitenzahl, zu_wiegen, type EntfaltetesRezept, type EntfalteterSchritt } from '#lib/kochseiten';
	import { Waagenblick, gramm_zeigen } from '#lib/waage.svelte';
	import { farbton_von, type Farbton } from '#lib/bildfarbe';
	import { mitkochen, type Handlung, type Koch, type Kochstand, type KochTimer } from '#lib/mitkochen';
	import { uhr } from '#lib/uhr';
	import { wach_halten } from '#lib/wach';
	import { zutat_teile } from '#lib/schritt_details';
	import { essenszeit_lesen, essenszeit_merken, ist_uhrzeit, naechste_uhrzeit } from '#lib/essenszeit';
	import { hat_nebeneinander, kochablauf } from '#lib/kochablauf';
	import { kurz_text } from '#lib/verben';
	import { zeitplan } from '#lib/zeitplan';
	import Aktionsblatt from './Aktionsblatt.svelte';
	import Plakette from './Plakette.svelte';
	import Symbol from './Symbol.svelte';

	let {
		offen,
		rezept,
		gewaehlt,
		bild = null,
		ich = null,
		waage = false,
		onschliessen,
		onverbrauch
	}: {
		offen: boolean;
		/** Das entfaltete Rezept, für die Portionen, für die gekocht wird (lib/server/rezept_entfalten.ts). */
		rezept: EntfaltetesRezept & { fassung: string };
		/** So viele Portionen stehen auf der Rezeptseite. */
		gewaehlt: number;
		/** Adresse des Rezeptfotos, falls es eins gibt. */
		bild?: string | null;
		/** Wer hier kocht, für die eigene Plakette. */
		ich?: Koch | null;
		/** Ist eine Küchenwaage gekoppelt? Nur dann wird nach ihrem Gewicht gefragt. */
		waage?: boolean;
		onschliessen: () => void;
		/** „Vorrat anpassen“ auf dem Schlussbild; ohne gibt es den Knopf nicht. */
		onverbrauch?: () => void;
	} = $props();

	const rezeptId = $derived(rezept.id);
	const titel = $derived(rezept.titel);
	const zutaten = $derived(rezept.liste);
	const schritte = $derived(rezept.schritte);
	const mit_zutaten = $derived(zutaten.length > 0);

	/** Seite 0 sind die Zutaten (falls es welche gibt), danach die Schritte. Gleich gezählt wie an der Waage (lib/kochseiten.ts). */
	const versatz = $derived(seitenversatz(rezept));
	const seiten = $derived(seitenzahl(rezept));

	let seite = $state(0);
	/** Der Schritt auf dem Schirm, null bei den Zutaten. Ändert jemand das Rezept, bleibt man bei ihm, auch wenn er jetzt woanders steht. */
	let bei: string | null = null;
	let haken = $state<string[]>([]);
	/** Die gemeinsame Sitzung. Der Tab merkt sie sich, damit ein beendetes Kochen nicht wieder auflebt. */
	let sitzung = $state<string | null>(null);
	let dialog: HTMLDialogElement | undefined = $state();

	const ist_zutatenseite = $derived(mit_zutaten && seite === 0);
	const schritt = $derived(schritte[seite - versatz]);
	const letzte = $derived(seite === seiten - 1);
	const inhalt_seite = $derived(seite_inhalt(rezept, seite));
	const details = $derived(inhalt_seite.art === 'schritt' ? inhalt_seite.anzeige : null);

	/* --- Küchenwaage (2026-12-18, docs/waage.md) ----------------------
	   Hat die Seite etwas in g oder kg und zeigt die Waage dieses Rezept,
	   steht ihr Gewicht groß unter den Mengen. Geholt wird nach dem
	   Signal `waage` auf dem Kanal des Mitkochens. */
	const blick = new Waagenblick();
	const wiegen_hier = $derived(waage && zu_wiegen(inhalt_seite).length > 0);
	const waage_gewicht = $derived(
		wiegen_hier && blick.sicht?.kochen?.rezeptId === rezeptId ? (blick.sicht.gewicht ?? null) : null
	);
	$effect(() => {
		if (offen && wiegen_hier) void blick.holen();
	});
	const foto = $derived(!!schritt?.bildId);

	const schluessel = $derived(`styr-kochen-${rezeptId}`);

	function zu_seite(n: number) {
		seite = n;
		bei = schritte[n - versatz]?.id ?? null;
	}
	$effect.pre(() => {
		// Das Rezept wurde neu geladen, vielleicht mit einem Schritt mehr.
		void schritte;
		untrack(() => {
			const i = bei === null ? -1 : schritte.findIndex((s) => s.id === bei);
			seite = i >= 0 ? i + versatz : Math.min(seite, seiten - 1);
		});
	});

	/* --- Merken im Tab ------------------------------------------------ *
	 * Gesichert wird erst, wenn geladen ist: Sonst schriebe das Sichern
	 * beim Öffnen den alten Stand aus dem Speicher der Seite zurück,
	 * bevor er gelesen ist (2026-12-06 gefunden – nach „Fertig“ landete
	 * man beim nächsten Öffnen wieder beim letzten Schritt).            */
	let geladen = $state(false);
	/** So lange nach seinem Ende gehört ein Timer noch zu diesem Kochen, wie auf dem Server. */
	const LANGE_UM_MS = 15 * 60_000;

	function von_vorn() {
		zu_seite(0);
		haken = [];
		timer = [];
		essen = null;
	}

	function laden() {
		try {
			const roh = sessionStorage.getItem(schluessel);
			const g = roh ? JSON.parse(roh) : null;
			const i = schritte.findIndex((s) => s.id === g?.bei);
			zu_seite(i >= 0 ? i + versatz : Math.min(Math.max(0, Number(g?.seite) || 0), seiten - 1));
			haken = Array.isArray(g?.haken) ? g.haken.filter((x: unknown) => typeof x === 'string') : [];
			timer = Array.isArray(g?.timer) ? g.timer.filter((t: unknown) => ist_timer(t) && !(t.ende !== null && t.ende < Date.now() - LANGE_UM_MS)) : [];
			essen = typeof g?.essen === 'number' && Math.abs(g.essen - Date.now()) < 86_400_000 ? g.essen : null;
			sitzung = typeof g?.sitzung === 'string' ? g.sitzung : null;
		} catch {
			von_vorn();
			sitzung = null;
		}
		jetzt = seit = Date.now();
		geladen = true;
	}
	$effect(() => {
		if (!offen || !geladen) return;
		const stand = JSON.stringify({ seite, bei, haken, timer, essen, sitzung });
		try {
			sessionStorage.setItem(schluessel, stand);
		} catch {
			/* privat oder voll – dann eben nicht */
		}
	});

	/* --- Display wach halten ------------------------------------------ *
	 * Auch wenn die Seite mit offenem Kochmodus verlassen wird, mit der
	 * Zurück-Geste etwa: Danach geht das Display wieder aus.            */
	$effect(() => (offen ? wach_halten() : undefined));

	/* --- Öffnen und Schließen ----------------------------------------- */
	$effect(() => {
		if (!dialog) return;
		if (offen && !dialog.open) {
			laden();
			dialog.showModal();
			document.documentElement.classList.add('blatt-offen');
		} else if (!offen && dialog.open) {
			geladen = false;
			dialog.close();
			document.documentElement.classList.remove('blatt-offen');
		}
	});

	/**
	 * `alle`: Das Gericht ist fertig, nicht nur dieses Gerät. Dann kommt das
	 * Schlussbild, auch dort, wo jemand anderes beendet hat.
	 */
	function fertig(alle = false) {
		if (schluss) return;
		verbindung?.verlassen(alle);
		try {
			// Ein Timer, der noch läuft, bleibt – der Ofen weiß nichts von „Fertig“. Ein angehaltener nur, wenn die anderen weiterkochen, wie auf dem Server.
			const offene = timer.filter((t) => !t.fertig && (!alle || t.ende !== null));
			if (offene.length > 0) sessionStorage.setItem(schluessel, JSON.stringify({ seite: 0, haken: [], timer: offene }));
			else sessionStorage.removeItem(schluessel);
		} catch {
			/* egal */
		}
		// Ab hier nichts mehr merken, auch wenn das Schlussbild noch steht.
		geladen = false;
		if (alle && bild) schluss = true;
		else onschliessen();
	}

	/* --- Timer (2026-12-06) ------------------------------------------- *
	 * Gemerkt wird das Ende als Zeitpunkt, nicht die Restzeit: So stimmt
	 * die Uhr auch, wenn der Tab eine Weile im Hintergrund lag.          */
	type Timer = {
		id: string;
		/** Id des Schritts, zu dem er gehört. */
		schritt: string;
		sekunden: number;
		ende: number | null;
		rest: number;
		fertig: boolean;
	};
	let timer = $state<Timer[]>([]);
	let jetzt = $state(Date.now());

	function ist_timer(x: unknown): x is Timer {
		const t = x as Timer;
		return (
			!!t &&
			typeof t.id === 'string' &&
			typeof t.schritt === 'string' &&
			typeof t.sekunden === 'number' &&
			t.sekunden > 0 &&
			typeof t.rest === 'number'
		);
	}

	const rest = (t: Timer) =>
		t.fertig ? 0 : t.ende !== null ? Math.max(0, Math.ceil((t.ende - jetzt) / 1000)) : t.rest;

	let ton: AudioContext | null = null;
	function ton_vorbereiten() {
		try {
			ton ??= new AudioContext();
			if (ton.state === 'suspended') void ton.resume();
		} catch {
			ton = null;
		}
	}

	/** Drei Doppeltöne, dazu Vibration, wo das Gerät es kann. */
	function klingeln() {
		navigator.vibrate?.([300, 150, 300, 150, 300]);
		if (!ton) return;
		const t0 = ton.currentTime + 0.05;
		for (let k = 0; k < 6; k++) {
			const beginn = t0 + k * 0.32;
			const osz = ton.createOscillator();
			const laut = ton.createGain();
			osz.type = 'sine';
			osz.frequency.value = k % 2 ? 1046 : 880;
			laut.gain.setValueAtTime(0.0001, beginn);
			laut.gain.exponentialRampToValueAtTime(0.35, beginn + 0.02);
			laut.gain.exponentialRampToValueAtTime(0.0001, beginn + 0.26);
			osz.connect(laut).connect(ton.destination);
			osz.start(beginn);
			osz.stop(beginn + 0.28);
		}
	}

	/** Mit mehreren Zeiten im Schritt hat er mehrere Uhren. */
	const timer_id = (s: { id: string }, j: number) => `${s.id}-${j}`;

	function timer_starten(s: { id: string }, j: number, sekunden: number) {
		ton_vorbereiten();
		const id = timer_id(s, j);
		timer = [
			...timer.filter((t) => t.id !== id),
			{ id, schritt: s.id, sekunden, ende: Date.now() + sekunden * 1000, rest: sekunden, fertig: false }
		];
		jetzt = Date.now();
		timer_senden(id);
	}

	function timer_pause(t: Timer) {
		ton_vorbereiten();
		if (t.ende !== null) {
			t.rest = rest(t);
			t.ende = null;
		} else {
			t.ende = Date.now() + t.rest * 1000;
		}
		jetzt = Date.now();
		timer_senden(t.id);
	}

	function timer_weg(t: Timer) {
		timer = timer.filter((x) => x.id !== t.id);
		verbindung?.tun({ art: 'timer_weg', id: t.id });
	}

	/** Die Seite, auf der ein Timer steht, gezählt wie in „Schritt 3 von 9“. -1: Den Schritt gibt es nicht mehr. */
	const timer_seite = (t: Timer) => schritte.findIndex((s) => s.id === t.schritt);

	/** Hat ein Timer auf der gezeigten Seite einen Ring? Einer aus dem Terminal oder von einem Assistenten nicht. */
	const im_ring = (t: Timer) =>
		!ist_zutatenseite && !!schritt && (details?.zeiten ?? []).some((_, j) => t.id === timer_id(schritt, j));
	/** Timer, die auf der Seite darunter nicht selbst stehen. */
	const timer_woanders = $derived(timer.filter((t) => !im_ring(t)));
	/** Gibt es zu dem Timer irgendwo einen Ring? Sonst wird er oben bedient. */
	const hat_ring = (t: Timer) => {
		const i = timer_seite(t);
		return i >= 0 && schritt_anzeige(schritte[i], zutaten).zeiten.some((_, j) => t.id === timer_id(schritte[i], j));
	};

	/* --- Was läuft, was kommt (2026-12-23) ---------------------------- */
	const plan = $derived(zeitplan(schritte));
	/** Nur dann gibt es bei den Zutaten „Essen um“. */
	const planbar = $derived(schritte.length > 1 && hat_nebeneinander(plan));
	/** Wann gegessen wird, als Zeitpunkt. null: nicht gewählt. */
	let essen = $state<number | null>(null);
	/** Seit wann dieser Schritt auf dem Schirm steht. */
	let seit = $state(Date.now());
	const ablauf = $derived.by(() => {
		if (ist_zutatenseite || !schritt) return [];
		const zeilen = kochablauf({ schritte, plan, stelle: seite - versatz, seit, essen, timer });
		// Am Telefon braucht die Uhr des Schritts den Platz: nur das Nächste.
		return hat_uhr && !breit.current ? zeilen.slice(0, 1) : zeilen;
	});
	/** Oben bleibt, was unten nicht steht: abgelaufen, angehalten, oder unten war kein Platz. */
	const timer_oben = $derived(timer_woanders.filter((t) => t.fertig || !hat_ring(t) || !ablauf.some((a) => a.schluessel === `timer-${t.id}`)));

	const uhr_format = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
	const um = (t: number) => uhr_format.format(t);
	const kurzname = (id: string) => kurz_text(schritte.find((s) => s.id === id)?.text ?? '');
	const zu_schritt = (id: string) => blaettern(Math.max(0, schritte.findIndex((s) => s.id === id)) + versatz);
	function essen_waehlen(text: string) {
		if (!ist_uhrzeit(text)) return;
		essenszeit_merken(text);
		essen = naechste_uhrzeit(text);
		verbindung?.tun({ art: 'essen', essen_ms: essen - Date.now() });
	}
	const angaben = $derived(
		details ? inhalt_seite.zutaten.length + details.hitze.length : 0
	);
	const hat_angaben = $derived(angaben > 0);
	const hat_uhr = $derived(!!details && details.zeiten.length > 0);

	/* --- Alles auf einen Blick (2026-12-08) --------------------------- *
	 * Beim Kochen soll man nicht scrollen müssen – und wenn doch,
	 * muss man sehen, dass da noch etwas kommt. Zuerst passt der Platz:
	 * Breit (iPad quer, Mac) stehen viele Zutaten in zwei Spalten und
	 * das Foto eines Schritts ohne Uhr rechts neben dem Satz, wie sonst
	 * die Uhr. Reicht es dann noch nicht (lange Zutatenliste, iPhone),
	 * blendet der Rand unten aus und „Mehr“ zeigt hinunter.            */
	const breit = new MediaQuery('min-width: 60rem');
	const foto_daneben = $derived(breit.current && foto && !hat_uhr);
	/** Ab sieben Zutaten zwei Spalten, von oben nach unten gelesen. */
	const zweispaltig = $derived(zutaten.length > 6);
	const zeilen = $derived(zweispaltig ? Math.ceil(zutaten.length / 2) : zutaten.length);

	let inhalt: HTMLDivElement | undefined = $state();
	let mehr_oben = $state(false);
	let mehr_unten = $state(false);

	function messen() {
		if (!inhalt) return;
		const { scrollTop, scrollHeight, clientHeight } = inhalt;
		mehr_oben = scrollTop > 2;
		// Die letzten 16 Punkte sind nur Rand. Mit Tab kommt man nicht weiter als bis zur letzten Zeile.
		mehr_unten = scrollTop + clientHeight < scrollHeight - 18;
	}

	/* Jede Seite beginnt oben. Gemessen wird neu, sobald sich die Größe
	   des Bereichs oder der Seite darin ändert (Drehen, Foto geladen). */
	$effect(() => {
		if (!offen || !inhalt) return;
		void seite;
		const el = inhalt;
		el.scrollTop = 0;
		const beobachter = new ResizeObserver(messen);
		beobachter.observe(el);
		for (const kind of el.children) beobachter.observe(kind);
		// Gleich messen: Der Beobachter meldet sich erst beim nächsten
		// Zeichnen, und das bleibt in einem Tab im Hintergrund aus.
		messen();
		return () => beobachter.disconnect();
	});

	/** „Mehr“: um gut eine halbe Höhe hinunter, damit der Anschluss sichtbar bleibt. */
	function hinunter() {
		if (!inhalt) return;
		const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
		inhalt.scrollBy({ top: inhalt.clientHeight * 0.7, behavior: ruhig ? 'auto' : 'smooth' });
	}

	/** Ein Tipp auf den Ring: starten, anhalten, fortsetzen – und wegräumen, wenn die Zeit um ist. */
	function ring_tipp(j: number, sekunden: number) {
		if (!schritt) return;
		const t = timer.find((x) => x.id === timer_id(schritt, j));
		if (!t) timer_starten(schritt, j, sekunden);
		else if (t.fertig) timer_weg(t);
		else timer_pause(t);
	}

	$effect(() => {
		if (!offen || !timer.some((t) => t.ende !== null && !t.fertig)) return;
		const takt = setInterval(() => {
			jetzt = Date.now();
			let klingelt = false;
			for (const t of timer) {
				if (!t.fertig && t.ende !== null && t.ende <= jetzt) {
					t.fertig = true;
					klingelt = true;
				}
			}
			if (klingelt) klingeln();
		}, 250);
		return () => clearInterval(takt);
	});

	const timer_ort = (t: Timer) => (timer_seite(t) < 0 ? '' : `Schritt ${timer_seite(t) + 1}`);
	/** Zur Seite eines Timers springen. */
	const zu_timer = (t: Timer) => blaettern(Math.max(timer_seite(t), 0) + versatz);

	/* --- Blättern ----------------------------------------------------- */
	function blaettern(nach: number) {
		const neu = Math.min(Math.max(0, nach), seiten - 1);
		if (neu === seite) return;
		zu_seite(neu);
		seit = Date.now();
		verbindung?.tun({ art: 'seite', seite, schritt: bei });
	}
	/** So lange nach dem Blättern gilt ein Tipp auf „Fertig“ noch dem „Weiter“, das eben an derselben Stelle stand. */
	const FERTIG_AB_MS = 600;
	function weiter() {
		if (!letzte) blaettern(seite + 1);
		// Auch wenn jemand die Uhr zurückstellt, soll der Knopf gehen.
		else if (Math.abs(Date.now() - seit) >= FERTIG_AB_MS) fertig(true);
	}
	const zurueck = () => blaettern(seite - 1);

	function taste(e: KeyboardEvent) {
		// In „Essen um“ gehören die Pfeile der Uhrzeit.
		if (schluss || (e.target as Element).closest('input')) return;
		if (e.key === 'ArrowRight' || e.key === 'PageDown') {
			e.preventDefault();
			if (!letzte) weiter();
		} else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
			e.preventDefault();
			zurueck();
		}
	}

	let start_x: number | null = null;
	let start_y = 0;
	function beruehrt(e: TouchEvent) {
		start_x = e.touches.length === 1 ? e.touches[0].clientX : null;
		start_y = e.touches[0]?.clientY ?? 0;
	}
	function losgelassen(e: TouchEvent) {
		if (start_x === null) return;
		const dx = e.changedTouches[0].clientX - start_x;
		const dy = e.changedTouches[0].clientY - start_y;
		start_x = null;
		if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;
		if (dx < 0 && !letzte) weiter();
		else if (dx > 0) zurueck();
	}

	function haken_umschalten(id: string) {
		const an = !haken.includes(id);
		haken = an ? [...haken, id] : haken.filter((h) => h !== id);
		verbindung?.tun({ art: 'haken', id, an });
	}

	/* --- Mitkochen (2026-12-14) --------------------------------------- */
	let verbindung: ReturnType<typeof mitkochen> | null = null;
	let geraete = $state(1);
	let verbunden = $state(true);
	let uebernommen = $state<Record<string, Koch[]>>({});

	const stelle = $derived(schritt?.id ?? '');
	const koeche = $derived(uebernommen[stelle] ?? []);
	const ich_dabei = $derived(koeche.some((k) => k.id === ich?.id));
	/** Allein auf einem Gerät gibt es nichts aufzuteilen. */
	const aufteilen = $derived(!!ich && !!schritt && (geraete > 1 || koeche.length > 0));
	const wer_text = $derived.by(() => {
		const andere = koeche.filter((k) => k.id !== ich?.id).map((k) => k.name);
		if (ich_dabei) return andere.length === 0 ? 'Du machst das' : `Du und ${andere.join(', ')}`;
		if (andere.length === 0) return 'Ich mach das';
		return andere.length === 1 ? `${andere[0]} macht das` : `${andere.slice(0, -1).join(', ')} und ${andere.at(-1)}`;
	});
	function uebernehmen() {
		if (!ich || !stelle) return;
		const an = !ich_dabei;
		const ohne = koeche.filter((k) => k.id !== ich.id);
		uebernommen = { ...uebernommen, [stelle]: an ? [...ohne, ich] : ohne };
		verbindung?.tun({ art: 'nehmen', schritt: stelle, an });
	}

	/* --- Schein und Schlussbild --------------------------------------- */
	let ton_farbe = $state<Farbton | null>(null);
	$effect(() => {
		if (!offen || !bild) return;
		let gilt = true;
		void farbton_von(bild).then((f) => gilt && (ton_farbe = f));
		return () => (gilt = false);
	});
	/** 0 kalt, 1 die Zeit ist um. Es zählt der Timer, der am weitesten ist; Pause wärmt nicht. */
	const glut = $derived(
		Math.max(0, ...timer.map((t) => (t.fertig ? 1 : t.ende !== null ? 1 - rest(t) / t.sekunden : 0)))
	);

	let schluss = $state(false);
	/** `autofocus` greift nicht, solange noch ein Knopf dahinter den Fokus hat. */
	const fokus = (el: HTMLElement) => el.focus({ preventScroll: true });
	const SCHLUSS_MS = 9000;
	$effect(() => {
		if (!schluss) return;
		// Bleibt niemand da, geht es von selbst zu, sonst bliebe das Display an.
		const ende = setTimeout(onschliessen, SCHLUSS_MS);
		return () => clearTimeout(ende);
	});

	const timer_hinaus = (t: Timer): KochTimer => ({
		id: t.id,
		schritt: t.schritt,
		sekunden: t.sekunden,
		laeuft: t.ende !== null,
		rest_ms: t.ende !== null ? Math.max(0, t.ende - Date.now()) : t.rest * 1000
	});
	const meine_schritte = () =>
		Object.entries(uebernommen)
			.filter(([, k]) => k.some((x) => x.id === ich?.id))
			.map(([s]) => s);
	function timer_senden(id: string) {
		const t = timer.find((x) => x.id === id);
		if (t) verbindung?.tun({ art: 'timer', timer: timer_hinaus(t) } satisfies Handlung);
	}

	/* --- Portionen (2026-12-27) ---------------------------------------- *
	 * Gekocht wird für eine Zahl, und beim Kochen steht sie da. Wer auf der
	 * Rezeptseite eine andere gewählt hat, kochte sonst mit halben Mengen,
	 * ohne es zu merken.                                                 */
	const portionenzahl = (n: number) => zahl_zeigen(Math.round(n * 10) / 10);
	const portionen_text = (n: number) => `${portionenzahl(n)} ${n === 1 ? 'Portion' : 'Portionen'}`;
	let frage = $state<{ schon: number; auf: number } | null>(null);
	let gefragt = false;
	function umstellen(portionen: number) {
		frage = null;
		verbindung?.tun({ art: 'portionen', portionen });
	}

	/** Den gemeinsamen Stand übernehmen. */
	function zeigen(s: Kochstand) {
		const nun = Date.now();
		geraete = s.geraete;
		uebernommen = s.uebernommen;
		sitzung = s.sitzung;
		if (!gefragt && s.portionen !== null && portionenzahl(s.portionen) !== portionenzahl(gewaehlt)) frage = { schon: s.portionen, auf: gewaehlt };
		gefragt = true;
		// Mengen und Schritte kommen vom Server. Kochen die anderen für mehr, oder hat jemand das Rezept geändert, gelten die von hier nicht mehr.
		if ((s.portionen !== null && s.portionen !== rezept.portionen) || (s.fassung && s.fassung !== rezept.fassung)) void neu_laden();
		const i = s.schritt ? schritte.findIndex((x) => x.id === s.schritt) : -1;
		const neu = i >= 0 ? i + versatz : Math.min(s.seite, seiten - 1);
		if (neu !== seite) seit = nun;
		zu_seite(neu);
		// Einen Schritt, den es hier noch nicht gibt, bringt das Neuladen.
		bei = s.schritt ?? bei;
		essen = s.essen_ms === null ? null : nun + s.essen_ms;
		haken = s.haken;
		timer = s.timer.map((t) => {
			const eigener = timer.find((x) => x.id === t.id);
			const um = t.laeuft && t.rest_ms <= 0;
			return {
				id: t.id,
				schritt: t.schritt,
				sekunden: t.sekunden,
				ende: t.laeuft ? nun + t.rest_ms : null,
				rest: Math.ceil(t.rest_ms / 1000),
				// Lief er hier noch, lässt der Takt ihn gleich klingeln. Wer erst
				// nach dem Ende dazukommt, sieht nur „Zeit ist um“.
				fertig: um && (eigener ? eigener.fertig : true)
			};
		});
		jetzt = nun;
	}

	$effect(() => {
		if (!offen) return;
		const id = rezeptId;
		const v = untrack(() => {
			geraete = 1;
			verbunden = true;
			uebernommen = {};
			schluss = false;
			frage = null;
			gefragt = false;
			return mitkochen({
				rezeptId: id,
				sitzung,
				lesen: () => ({ portionen: gewaehlt, seite, schritt: bei, haken: $state.snapshot(haken), timer: timer.map(timer_hinaus), essen_ms: essen === null ? null : essen - Date.now(), meine: meine_schritte() }),
				zeigen,
				beendet: (name) => {
					if (!bild) hinweis_zeigen({ text: `${name} hat das Kochen beendet.` });
					fertig(true);
				},
				vorbei: von_vorn,
				verbunden: (ja) => (verbunden = ja),
				waage: () => {
					if (wiegen_hier) void blick.holen();
				}
			});
		});
		verbindung = v;
		return () => {
			v.verlassen(false);
			verbindung = null;
			frage = null;
		};
	});

	/* Wer über „Mitkochen“ kommt, hat den Ring nie angetippt, und ohne
	   Fingertipp spielt der Browser keinen Ton: Jeder Tipp zählt, sobald
	   ein Timer läuft. */
	function tipp() {
		if (timer.some((t) => t.ende !== null && !t.fertig)) ton_vorbereiten();
	}
	$effect(() => {
		const d = dialog;
		if (!offen || !d) return;
		d.addEventListener('click', tipp);
		return () => d.removeEventListener('click', tipp);
	});
</script>

<!-- Eine Timer-Mitteilung darf den laufenden Kochmodus mit Wachhaltesperre nicht schließen. -->
<dialog
	data-bleibt
	bind:this={dialog}
	class="kochmodus"
	aria-label="Kochmodus: {titel}"
	use:schliessbar={onschliessen}
	onclose={() => {
		document.documentElement.classList.remove('blatt-offen');
		if (offen && !dialog?.open) onschliessen();
	}}
	onkeydown={taste}
>
	<!-- Die Bühne füllt den Dialog ganz. Ein Klick neben die Spalte trifft
	     so sie und nicht das <dialog>: `schliessbar` hielte ihn sonst für
	     einen Tipp auf den Grund und schlösse den Kochmodus. -->
	<div
		class="buehne"
		style:--ton={ton_farbe?.ton ?? 30}
		style:--saettigung="{ton_farbe?.saettigung ?? 0}%"
	>
		<div class="schein" class:da={!!ton_farbe} aria-hidden="true"></div>
		<div class="schein glut" style:opacity={glut} aria-hidden="true"></div>
		<header>
			<button
				type="button"
				class="kopfknopf"
				onclick={() => blaettern(0)}
				disabled={!mit_zutaten || seite === 0}
				aria-label="Zu den Zutaten"
			>
				{mit_zutaten && seite > 0 ? 'Zutaten' : ''}
			</button>
			<div class="mitte">
				<p class="titel">{titel}</p>
				{#if geraete > 1}
					<p class="gemeinsam" role="status">{verbunden ? `auf ${geraete} Geräten` : 'gerade nur hier'}</p>
				{/if}
			</div>
			<button type="button" class="kopfknopf fett" onclick={() => fertig()}>Fertig</button>
		</header>

		<div class="fortschritt" aria-hidden="true">
			<span style:width="{((seite + 1) / seiten) * 100}%"></span>
		</div>

		{#if timer_oben.length > 0}
			<ul class="timerleiste" aria-label="Timer">
				{#each timer_oben as t (t.id)}
					{@const steht = !t.fertig && t.ende === null}
					<li class="timer" class:um={t.fertig} class:pause={steht}>
						{#if hat_ring(t) || t.fertig}
							<button type="button" class="timer-ziel" disabled={timer_seite(t) < 0} onclick={() => zu_timer(t)}>
								<Symbol name="uhr" groesse="1.4rem" />
								<span class="zeit" role="timer">{t.fertig ? 'Zeit ist um' : uhr(rest(t))}</span>
								<span class="wo">{timer_ort(t)}{steht ? ' · Pause' : ''}</span>
							</button>
						{:else}
							<!-- Kein Ring auf irgendeiner Seite: Anhalten und wegnehmen geht gleich hier. -->
							<button type="button" class="timer-ziel" onclick={() => timer_pause(t)}>
								<Symbol name="uhr" groesse="1.4rem" />
								<span class="zeit" role="timer">{uhr(rest(t))}</span>
								<span class="wo">{[timer_ort(t), steht ? 'fortsetzen' : 'anhalten'].filter(Boolean).join(' ')}</span>
							</button>
							<button type="button" class="timer-ok" onclick={() => timer_weg(t)} aria-label="Timer löschen"><Symbol name="kreuz" groesse="0.8em" /></button>
						{/if}
						{#if t.fertig}
							<button type="button" class="timer-ok" onclick={() => timer_weg(t)} aria-label="Timer schließen">
								OK
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#snippet waage_zahl(g: { g: number; stabil: boolean; ueberlast: boolean })}
			<p class="waage" class:unruhig={!g.stabil} role="status">{g.ueberlast ? 'Zu schwer' : gramm_zeigen(g.g)}</p>
		{/snippet}

		{#snippet schrittfoto(s: EntfalteterSchritt)}
			<img class="foto" src={pfad(`/rezepte/${s.rezeptId}/schrittbild/${s.bildId}`)} alt="Foto zu Schritt {seite - versatz + 1}" />
		{/snippet}

		<div class="rahmen" class:mehr-oben={mehr_oben} class:mehr-unten={mehr_unten}>
			<div
				class="inhalt"
				bind:this={inhalt}
				onscroll={messen}
				ontouchstart={beruehrt}
				ontouchend={losgelassen}
				role="presentation"
			>
				{#if ist_zutatenseite}
					<div class="zutatenseite" class:zweispaltig>
						{#if planbar}
							<div class="essen">
								<span id="koch-essen">Essen um</span>
								{#if essen === null}
									<button type="button" aria-label="Essenszeit wählen" onclick={() => essen_waehlen(essenszeit_lesen())}>wählen</button>
								{:else}
									<input type="time" required aria-labelledby="koch-essen" value={um(essen)} onchange={(e) => essen_waehlen(e.currentTarget.value)} />
								{/if}
							</div>
						{/if}
						<div class="bereitstellen">
							<p class="schrittzahl">Zuerst bereitstellen</p>
							<p class="schrittzahl fuer">Für {portionen_text(rezept.portionen)}</p>
						</div>
						{#if waage_gewicht}{@render waage_zahl(waage_gewicht)}{/if}
						<ul class="zutaten" style:--zeilen={zeilen}>
							{#each zutaten as z, i (z.id)}
								{@const da = haken.includes(z.id)}
								<li class:spaltenkopf={i % zeilen === 0}>
									<button
										type="button"
										class:da
										onclick={() => haken_umschalten(z.id)}
										aria-pressed={da}
									>
										<span class="kaestchen" aria-hidden="true">
											{#if da}
												<Symbol name="haken" groesse="26px" />
											{/if}
										</span>
										<span class="name">{z.bezeichnung}</span>
										{#if z.menge !== null}
											<span class="menge">
												<span class="zahl">{zahl_zeigen(z.menge)}</span>
												{#if z.einheit}<span class="einheit">{einheit_fuer(z.menge, z.einheit)}</span>{/if}
											</span>
										{/if}
									</button>
								</li>
							{/each}
						</ul>
					</div>
				{:else if schritt}
					<!-- Eine Handlung: der Satz, darunter was man dafür greift und
					     einstellt, darunter die Uhr. Alles in einer Spalte mittig. -->
					<div
						class="handlung"
						class:mit-uhr={hat_uhr}
						class:mit-foto={foto_daneben}
						class:viel={hat_uhr && angaben >= 3}
					>
						<div class="worte">
							<!-- Wer es macht, steht neben der Schrittzahl: darunter schöbe es
							     am iPhone die Uhr aus dem Bild. -->
							<div class="kopfzeile">
								<p class="schrittzahl">
									Schritt {seite - versatz + 1} von {schritte.length}{schritt.abschnitt ? ` · ${schritt.abschnitt}` : ''}
								</p>
								{#if aufteilen}
									<button type="button" class="uebernehmen" class:frei={koeche.length === 0} aria-pressed={ich_dabei} onclick={uebernehmen}>
										{#if koeche.length > 0}
											<span class="koeche">
												{#each koeche as k (k.id)}
													<Plakette anzeigename={k.name} farbe={k.farbe} bildUrl={k.bildUrl} groesse={28} />
												{/each}
											</span>
										{/if}
										{wer_text}
										{#if koeche.length > 0 && !ich_dabei}
											<span class="auch"><Symbol name="plus" groesse="1em" /></span>
										{/if}
									</button>
								{/if}
							</div>
							{#if foto && !foto_daneben}
								{@render schrittfoto(schritt)}
							{/if}
							<p class="schritt" aria-live="polite">
								{#each details?.teile ?? [] as t, j (j)}{#if t.zutat}<strong>{t.text}</strong>{:else}{t.text}{/if}{/each}
							</p>

							{#if details && hat_angaben}
								<ul class="angaben" aria-label="Für diesen Schritt">
									{#each inhalt_seite.zutaten as z (z.id)}
										{@const teile = zutat_teile(z)}
										<li>
											{#if teile.zahl}
												<span class="menge">
													<span class="zahl">{teile.zahl}</span>
													{#if teile.einheit}<span class="einheit">{teile.einheit}</span>{/if}
												</span>
											{/if}
											<span class="name">{teile.name}</span>
										</li>
									{/each}
									{#each details.hitze as h, j (j)}
										<li class="hitze">
											{#if h.grad}
												<span class="menge">
													<span class="zahl">{h.grad}</span>
													<span class="einheit">°C</span>
												</span>
												{#if h.art}<span class="name">{h.art}</span>{/if}
											{:else}
												<span class="name">{h.text}</span>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}
							{#if waage_gewicht}{@render waage_zahl(waage_gewicht)}{/if}
						</div>

						{#if foto_daneben}
							{@render schrittfoto(schritt)}
						{/if}

						{#if details && details.zeiten.length > 0}
							<div class="uhren" class:mehrere={details.zeiten.length > 1}>
								{#each details.zeiten as z, j (j)}
									{@const t = timer.find((x) => x.id === timer_id(schritt, j))}
									{@const steht = !!t && !t.fertig && t.ende === null}
									{@const sek = t ? rest(t) : z.sekunden}
									<div class="uhr" class:pause={steht} class:um={!!t?.fertig}>
										<button type="button" class="ring" data-timer-start onclick={() => ring_tipp(j, z.sekunden)}>
											<svg viewBox="0 0 100 100" aria-hidden="true">
												<circle class="spur" cx="50" cy="50" r="47" />
												<circle
													class="rest"
													cx="50"
													cy="50"
													r="47"
													pathLength="100"
													stroke-dasharray="100"
													stroke-dashoffset={t ? 100 - (sek / t.sekunden) * 100 : 0}
												/>
											</svg>
											<span class="ringzeit" class:lang={sek >= 3600} role="timer">{uhr(sek)}</span>
											<span class="ringwort">
												{!t ? 'Starten' : t.fertig ? 'Zeit ist um' : steht ? 'Fortsetzen' : 'Pause'}
											</span>
										</button>
										<!-- Immer da, damit die Seite beim Starten nicht springt. -->
										<button
											type="button"
											class="zuruecksetzen"
											onclick={() => t && timer_weg(t)}
											disabled={!t || t.fertig}
										>
											Zurücksetzen
										</button>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					<div class="handlung">
						<div class="worte">
							<p class="schrittzahl">Zubereitung</p>
							<p class="schritt leer">
								Für dieses Rezept ist noch keine Zubereitung eingetragen. Sie steht auf der Seite des
								Rezepts unten.
							</p>
						</div>
					</div>
				{/if}
			</div>

			<!-- Nur wenn unten noch etwas kommt. Tippen rollt hinunter; Wischen
			     geht wie immer. -->
			{#if mehr_unten}
				<button type="button" class="mehr" onclick={hinunter}>
					<Symbol name="winkel-unten" groesse="1.1em" />
					Mehr
				</button>
			{/if}
		</div>

		{#if ablauf.length > 0}
			<ul class="ablauf" aria-label="Ablauf">
				{#each ablauf as a (a.schluessel)}
					<li class={a.art}>
						{#if a.art === 'essen'}
							<span class="was">Essen</span><span class="um">um {um(a.um)}</span>
						{:else}
							<button type="button" onclick={() => zu_schritt(a.id)}>
								<span class="was">{kurzname(a.id)}</span>
								<span class="um">{a.art === 'laeuft' ? `bis ${um(a.um)}` : `um ${um(a.um)}`}</span>
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<footer>
			<div class="knoepfe">
				<button type="button" class="zurueck" onclick={zurueck} disabled={seite === 0}>Zurück</button>
				<button type="button" class="weiter" onclick={weiter}>
					{letzte ? (geraete > 1 ? 'Fertig für alle' : 'Fertig') : ist_zutatenseite ? 'Los geht’s' : 'Weiter'}
				</button>
			</div>
		</footer>
	</div>

	{#if schluss && bild}
		<div class="schluss">
			<!-- Das ganze Foto schließt; „Vorrat anpassen“ liegt als eigener Knopf darüber. -->
			<button type="button" class="flaeche" onclick={onschliessen} use:fokus aria-label="Guten Appetit! Kochmodus schließen">
				<img src={bild} alt="" onerror={onschliessen} />
			</button>
			<div class="wunsch">
				<span class="gross">Guten Appetit!</span>
				<span>{titel}</span>
				{#if onverbrauch}
					<button type="button" class="anpassen" onclick={onverbrauch}>Vorrat anpassen</button>
				{/if}
			</div>
		</div>
	{/if}
</dialog>

<Aktionsblatt
	offen={frage !== null}
	nachricht="Es wird schon für {portionen_text(frage?.schon ?? 1)} gekocht."
	aktionen={[{ text: `Auf ${portionenzahl(frage?.auf ?? 1)} umstellen`, tun: () => frage && umstellen(frage.auf) }]}
	abbrechen_text="Bei {portionenzahl(frage?.schon ?? 1)} bleiben"
	onabbrechen={() => (frage = null)}
/>

<style>
	.kochmodus {
		/* Die Größen des Kochmodus. Alles in rem, damit sie der Textgröße
		   des Geräts folgen und sich nicht gegenseitig hochschaukeln. */
		--k-klein: clamp(1.2rem, 2.4vh, 1.45rem); /* kleinste Schrift überhaupt */
		--k-knopf: 1.45rem;
		--k-text: clamp(1.7rem, min(1.25rem + 2vw, 5.4vh), 3rem);
		--k-zahl: clamp(2.2rem, min(1.6rem + 2.6vw, 6.6vh), 3.6rem);
		--k-ring: min(15.5rem, 64vw, 30vh);
		--k-treff: 60px;
		--k-spalte: 42rem;

		position: fixed;
		inset: 0;
		width: 100%;
		max-width: none;
		height: 100%;
		max-height: none;
		margin: 0;
		padding: 0;
		border: none;
		background: var(--flaeche-tief);
		color: var(--text);
	}

	.kochmodus[open] {
		display: flex;
	}

	.kochmodus::backdrop {
		background: var(--flaeche-tief);
	}

	.buehne {
		position: relative;
		isolation: isolate;
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
			env(safe-area-inset-left);
	}

	/* Der Schein (2026-12-14): die Farbe des Rezeptfotos von unten, darüber
	   die Glut, deren Deckkraft dem Timer folgt. Vom Foto kommt nur der
	   Farbton, die Helligkeit steht hier fest: So bleibt jede Schrift
	   darauf über 4,5:1 (gerechnet, docs/oberflaeche.md). */
	.schein {
		--schein: hsl(var(--ton) var(--saettigung) 90%);
		position: absolute;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background: radial-gradient(140% 85% at 50% 108%, var(--schein), transparent);
		opacity: 0;
		transition: opacity 1.2s ease;
	}

	.schein.da {
		opacity: 1;
	}

	.glut {
		--schein: hsl(27 100% 84%);
		background: radial-gradient(150% 105% at 50% 108%, var(--schein), transparent);
	}

	/* Auf der Tönung ist das übliche Grau zu schwach. */
	.kochmodus {
		--text-zweit: #515156;
	}

	@media (prefers-color-scheme: dark) {
		.schein {
			--schein: hsl(var(--ton) var(--saettigung) 17%);
		}

		.glut {
			--schein: hsl(18 85% 21%);
		}

		.kochmodus {
			--text-zweit: #b0b0b6;
		}
	}

	@media (prefers-contrast: more) {
		.schein {
			display: none;
		}
	}

	.kopfzeile {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0 var(--raum-3);
		margin-bottom: calc(var(--raum-3) * -1);
	}

	/* 44 px zum Tippen, ohne dass die Zeile höher wird. */
	.kopfzeile .uebernehmen {
		margin: -8px 0;
	}

	.uebernehmen {
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
		min-height: 44px;
		padding: 0 var(--raum-4) 0 var(--raum-2);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--linse);
		color: var(--text);
		font: inherit;
		font-size: var(--koerper);
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.uebernehmen.frei {
		padding: 0 var(--raum-2);
		background: none;
		color: var(--akzent);
		font-weight: 600;
	}

	.uebernehmen:active {
		opacity: 0.6;
	}

	.koeche {
		display: flex;
	}

	.koeche > :global(* + *) {
		margin-left: -8px;
	}

	.auch {
		display: flex;
		color: var(--akzent);
	}

	/* Zum Schluss wächst das Foto vom Knopf aus über den ganzen Bildschirm. */
	.schluss {
		position: absolute;
		inset: 0;
		width: 100%;
		padding: 0;
		border: none;
		background: #000;
		color: #fff;
		animation: aufgehen 1.6s cubic-bezier(0.3, 0, 0.1, 1) both;
	}

	.flaeche {
		position: absolute;
		inset: 0;
		width: 100%;
		padding: 0;
		border: none;
		background: none;
		cursor: pointer;
	}

	.flaeche:focus-visible {
		outline: 3px solid #fff;
		outline-offset: -6px;
	}

	.schluss img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		animation: ankommen 9s ease-out both;
	}

	.wunsch {
		position: absolute;
		inset: auto 0 0;
		display: grid;
		gap: var(--raum-1);
		padding: 8rem var(--seitenrand) calc(env(safe-area-inset-bottom) + var(--raum-8, 2rem));
		background: linear-gradient(transparent, rgb(0 0 0 / 0.72) 55%);
		font-size: var(--k-klein);
		/* Auch ein Tipp auf die Schrift schließt. */
		pointer-events: none;
	}

	/* Auf dem Foto in beiden Erscheinungen hell, sonst verschwindet er. */
	.anpassen {
		justify-self: start;
		min-height: var(--k-treff);
		margin-top: var(--raum-4);
		padding: 0 var(--raum-5);
		border: none;
		border-radius: var(--radius-rund);
		background: rgb(255 255 255 / 0.92);
		color: #1c1c1e;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		pointer-events: auto;
	}

	.anpassen:active {
		background: rgb(255 255 255 / 0.75);
	}

	.anpassen:focus-visible {
		outline: 3px solid #fff;
		outline-offset: 3px;
	}

	.gross {
		font-size: var(--k-zahl);
		font-weight: 700;
		line-height: 1.1;
	}

	@keyframes aufgehen {
		from {
			clip-path: circle(0 at 60% 94%);
		}
		to {
			clip-path: circle(150% at 60% 94%);
		}
	}

	@keyframes ankommen {
		from {
			scale: 1.12;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.schein {
			transition: none;
		}

		.schluss,
		.schluss img {
			animation: none;
		}
	}

	/* Knöpfe ohne Fläche: nur Schrift in der Akzentfarbe. Der eine
	   gefüllte Knopf je Seite ist „Weiter“. Die Kopfknöpfe stehen
	   weiter unten für sich. */
	.zurueck,
	.zuruecksetzen,
	.mehr,
	.timer button {
		min-height: var(--k-treff);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: var(--k-knopf);
		font-weight: 600;
		cursor: pointer;
	}

	header {
		display: grid;
		grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
		align-items: center;
		gap: var(--raum-2);
		padding: var(--raum-2) var(--seitenrand);
	}

	.mitte {
		min-width: 0;
		text-align: center;
	}

	.gemeinsam {
		font-size: var(--hinweis);
		color: var(--text-zweit);
		white-space: nowrap;
	}

	.titel {
		font-size: var(--k-klein);
		font-weight: 600;
		text-align: center;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Text im Akzent wie die Knöpfe der übrigen Unterseiten
	   (ZurueckLeiste.svelte), gefüllt ist allein „Weiter“ unten
	   (buttons.md: eine hervorgehobene Aktion je Ansicht). Vom 10. bis
	   14.12.2026 waren es am iPhone Glaskapseln, die sich nicht bewährt haben.
	   Die Schrift steht bündig mit dem Rand, tippen geht weiter außen. */
	.kopfknopf {
		min-height: 52px;
		padding: 0 var(--raum-2);
		margin: 0 calc(-1 * var(--raum-2));
		justify-self: start;
		border: none;
		border-radius: var(--radius-rund);
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: var(--k-klein);
		font-weight: 500;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.kopfknopf:active {
		opacity: 0.6;
	}

	.kopfknopf.fett {
		font-weight: 600;
		justify-self: end;
	}

	.kopfknopf:disabled {
		visibility: hidden;
	}

	/* iPad und Mac (2026-12-13): flache Kapsel wie „Abbrechen“ im Kopf
	   der Blätter. */
	@media (min-width: 768px) {
		.kopfknopf {
			margin: 0;
			padding: 0 var(--raum-5);
			background: var(--linse);
			color: var(--text);
		}
	}

	/* Ein durchgehender Balken: Mit einer Seite je Satz wären einzelne
	   Striche bei langen Rezepten nur noch Punkte. */
	.fortschritt {
		height: 4px;
		margin: 0 var(--seitenrand) var(--raum-2);
		border-radius: 2px;
		background: var(--linie);
		overflow: hidden;
	}

	.fortschritt span {
		display: block;
		height: 100%;
		border-radius: 2px;
		background: var(--akzent);
		transition: width 0.25s ease;
	}

	/* Der Rahmen hält „Mehr“ fest an der Unterkante, während der Inhalt
	   darunter rollt. */
	.rahmen {
		position: relative;
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	/* Kein <main>: Das Ziehen zum Aktualisieren verschiebt jedes main. */
	.inhalt {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		/* Wer mit Tab weitergeht, soll das Nächste ganz sehen, nicht unter „Mehr“. */
		scroll-padding: 3rem 0 8rem;
		display: flex;
		flex-direction: column;
		padding: var(--raum-3) var(--seitenrand) var(--raum-4);
		/* Die Uhr richtet sich nach dem Platz zwischen Kopf und Knöpfen
		   (cqh), nicht nach dem ganzen Bildschirm. */
		container-type: size;
	}

	/* Geht es weiter, blendet der Rand dorthin aus (scroll-views.md:
	   "displaying partial content at the edge of a view indicates that
	   there's more content in that direction"). Unten ist der Streifen
	   höher: Unter „Mehr“ ist er ganz frei, darüber blendet er aus. */
	.mehr-unten .inhalt {
		mask-image: linear-gradient(to bottom, #000 calc(100% - 8rem), transparent calc(100% - 3.75rem));
	}

	.mehr-oben .inhalt {
		mask-image: linear-gradient(to bottom, transparent, #000 3rem);
	}

	.mehr-oben.mehr-unten .inhalt {
		mask-image: linear-gradient(
			to bottom,
			transparent,
			#000 3rem,
			#000 calc(100% - 8rem),
			transparent calc(100% - 3.75rem)
		);
	}

	.mehr {
		position: absolute;
		bottom: var(--raum-1);
		left: 50%;
		translate: -50% 0;
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
		padding: 0 var(--raum-5);
	}

	/* --- Eine Handlung -------------------------------------------------- *
	 * Eine Spalte, mittig auf dem Bildschirm, auch am Mac: Satz, Mengen,
	 * Uhr. `margin: auto` statt `justify-content`, damit eine zu lange
	 * Seite oben beginnt und rollt, statt oben abgeschnitten zu sein.    */
	.handlung {
		width: 100%;
		max-width: var(--k-spalte);
		margin: auto;
	}

	.handlung,
	.worte {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--raum-6);
		text-align: center;
	}

	.schrittzahl {
		font-size: var(--k-klein);
		font-weight: 600;
		color: var(--text-zweit);
	}

	.worte > .schrittzahl {
		margin-bottom: calc(var(--raum-3) * -1);
	}

	/* Groß genug, um es mit einem Schritt Abstand vom Herd zu lesen. */
	.schritt {
		font-size: var(--k-text);
		line-height: 1.3;
		font-weight: 500;
		text-wrap: balance;
	}

	.schritt strong {
		font-weight: 700;
	}

	.schritt.leer {
		color: var(--text-zweit);
	}

	.foto {
		display: block;
		width: 100%;
		max-width: 26rem;
		max-height: 30vh;
		max-height: min(30vh, 34cqh); /* nach dem Platz zwischen Kopf und Knöpfen */
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
		background: var(--ruhend);
	}

	/* Das Gewicht auf der Waage: die eine große Zahl der Seite, in der
	   Akzentfarbe, damit sie sich von den Mengen darüber abhebt. Blass,
	   solange die Waage sich noch bewegt. */
	.waage {
		margin: var(--raum-4) 0 0;
		text-align: center;
		font-family: var(--schrift-menge);
		font-size: calc(var(--k-zahl) * 1.5);
		font-weight: 700;
		line-height: 1;
		font-variant-numeric: tabular-nums;
		color: var(--akzent);
		transition: opacity 0.2s;
	}
	.waage.unruhig {
		opacity: 0.55;
	}

	/* Was man für den Satz greift und einstellt: je Zeile eine Zahl. */
	.angaben {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--raum-3);
	}

	.angaben li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: center;
		gap: 0 0.6rem;
	}

	.angaben .menge,
	.zutaten .menge {
		display: inline-flex;
		align-items: baseline;
		gap: 0.2em;
		white-space: nowrap;
		font-family: var(--schrift-menge);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.angaben .menge {
		font-size: var(--k-zahl);
		line-height: 1.05;
	}

	.angaben .einheit {
		font-size: 0.6em;
		font-weight: 600;
	}

	.angaben .name {
		font-size: clamp(1.5rem, 3.2vh, 1.9rem);
		color: var(--text-zweit);
	}

	.angaben .hitze,
	.angaben .hitze .name {
		color: var(--akzent);
	}

	/* „mittlere Hitze“ hat keine Zahl: Dann trägt das Wort die Zeile. */
	.angaben .hitze .name:only-child {
		font-size: 1.7rem;
		font-weight: 700;
	}

	/* --- Die Uhr -------------------------------------------------------- *
	 * Ein Ring, der abläuft, die Zeit darin. Der Ring ist der Knopf.     */
	.uhren {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--raum-4) var(--raum-5);
	}

	.uhren.mehrere {
		--k-ring: min(11.5rem, 42vw, 30vh);
	}

	@supports (width: 1cqh) {
		.uhren {
			--k-ring: clamp(8.5rem, min(64cqw, 40cqh), 15.5rem);
		}

		.viel .uhren {
			--k-ring: clamp(8.5rem, min(64cqw, 30cqh), 15.5rem);
		}

		.uhren.mehrere {
			--k-ring: clamp(8rem, min(42cqw, 32cqh), 11.5rem);
		}
	}

	/* Viele Angaben und dazu eine Uhr: Auf dem iPhone reicht die Höhe
	   nicht für eine Zeile je Zutat. Dann fließen sie nebeneinander. */
	@media (max-width: 59.99rem) {
		.viel,
		.viel .worte {
			gap: var(--raum-5);
		}

		.viel .angaben {
			flex-direction: row;
			flex-wrap: wrap;
			justify-content: center;
			gap: var(--raum-1) var(--raum-5);
		}

		.viel .angaben .menge {
			font-size: 2rem;
		}

		.viel .angaben .name,
		.viel .angaben .hitze .name:only-child {
			font-size: 1.4rem;
		}

		/* Foto und Uhr untereinander: Das Foto gibt der Uhr Höhe ab. */
		.mit-uhr .foto {
			max-height: min(30vh, 26cqh);
		}
	}

	.uhr {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.ring {
		position: relative;
		container-type: inline-size;
		width: var(--k-ring);
		aspect-ratio: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.ring:active {
		opacity: 0.7;
	}

	.ring svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		transform: rotate(-90deg);
	}

	.ring circle {
		fill: none;
		stroke-width: 3;
	}

	.ring .spur {
		stroke: var(--linie);
	}

	.ring .rest {
		stroke: var(--akzent);
		stroke-linecap: round;
		transition: stroke-dashoffset 0.25s linear;
	}

	.ringzeit {
		font-family: var(--schrift-menge);
		font-size: 3.4rem; /* Rückfall ohne Container-Einheiten */
		font-size: 25cqi;
		font-weight: 700;
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
	}

	.ringzeit.lang {
		font-size: 2.4rem;
		font-size: 17cqi;
	}

	.ringwort {
		font-size: var(--k-klein);
		font-size: max(var(--k-klein), 8cqi);
		font-weight: 600;
		color: var(--akzent);
	}

	.uhr.pause .ringzeit {
		color: var(--text-zweit);
	}

	.uhr.pause .rest {
		stroke: var(--text-zweit);
	}

	.uhr.um .ring {
		animation: pochen 1s ease-in-out infinite;
	}

	.uhr.um .spur {
		stroke: var(--akzent);
	}

	.zuruecksetzen {
		padding: 0 var(--raum-4);
		font-size: var(--k-klein);
	}

	.zuruecksetzen:disabled {
		visibility: hidden;
	}

	/* Timer von anderen Seiten: über jedem Schritt, damit keiner
	   vergessen wird. Ein Tipp springt hin. */
	.timerleiste {
		list-style: none;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0 var(--raum-6);
		margin: 0;
		padding: 0 var(--seitenrand);
	}

	.timer {
		display: flex;
		color: var(--akzent);
	}

	.timer button {
		color: inherit;
	}

	.timer.pause {
		color: var(--text-zweit);
	}

	.timer.um {
		animation: pochen 1s ease-in-out infinite;
	}

	@keyframes pochen {
		50% {
			opacity: 0.45;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.timer.um,
		.uhr.um .ring {
			animation: none;
		}

		.ring .rest,
		.fortschritt span {
			transition: none;
		}
	}

	.timer-ziel {
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
		padding: 0;
	}

	.timer .zeit {
		font-family: var(--schrift-menge);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.timer .wo {
		font-size: var(--k-klein);
		font-weight: 400;
	}

	.timer-ok {
		padding: 0 var(--raum-4);
		font-weight: 700;
	}

	/* --- Zutaten zum Abhaken ------------------------------------------ *
	 * Schlichte Zeilen auf dem Grund, nur von Haarlinien getrennt.       */
	.zutatenseite {
		width: 100%;
		max-width: var(--k-spalte);
		margin: 0 auto;
	}

	/* In einer Zeile, damit für die Zahl keine Zutat aus dem Bild rutscht. */
	.bereitstellen {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		column-gap: var(--raum-3);
		margin-bottom: var(--raum-2);
	}

	.fuer {
		font-weight: 400;
	}

	.zutaten {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.zutaten li + li button {
		border-top: 0.5px solid var(--linie);
	}

	.zutaten button {
		display: flex;
		align-items: center;
		gap: var(--raum-4);
		width: 100%;
		min-height: 68px;
		padding: var(--raum-3) 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		font-size: 1.45rem;
		text-align: left;
		cursor: pointer;
	}

	.zutaten button:active {
		opacity: 0.6;
	}

	.kaestchen {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: var(--radius-rund);
		border: 2px solid var(--linie-stark);
	}

	.da .kaestchen {
		background: var(--akzent);
		border-color: var(--akzent);
		color: var(--text-auf-akzent);
	}

	.zutaten .name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.da .name {
		color: var(--text-zweit);
		text-decoration: line-through;
	}

	.zutaten .zahl {
		font-size: 1.75rem;
	}

	.zutaten .einheit {
		font-size: var(--k-klein);
		font-weight: 400;
		color: var(--text-zweit);
	}

	.da .menge {
		color: var(--text-zweit);
	}

	/* --- Was läuft, was kommt ----------------------------------------- *
	 * Zeilen zwischen Schritt und Knöpfen, immer zu sehen.                */
	.ablauf {
		list-style: none;
		width: 100%;
		max-width: calc(var(--k-spalte) + 2 * var(--seitenrand));
		margin: 0 auto;
		padding: 0 var(--seitenrand);
	}

	.ablauf li,
	.ablauf button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		width: 100%;
		min-height: 48px;
		font-size: var(--k-klein);
	}

	.ablauf li {
		border-top: 0.5px solid var(--linie-stark);
	}

	.ablauf button {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.ablauf .was {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ablauf .um {
		flex: none;
		font-family: var(--schrift-menge);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.ablauf .laeuft .um {
		color: var(--akzent);
	}

	.essen {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--raum-4);
		margin-bottom: var(--raum-4);
		font-size: 1.45rem;
	}

	.essen button {
		min-height: 52px;
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}

	.essen input {
		min-height: 52px;
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font-family: var(--schrift-menge);
		font-size: 1.9rem;
		font-weight: 700;
		text-align: right;
	}

	.essen input::-webkit-calendar-picker-indicator {
		display: none;
	}

	footer {
		padding: var(--raum-2) var(--seitenrand) var(--raum-4);
		max-width: calc(var(--k-spalte) + 2 * var(--seitenrand));
		width: 100%;
		margin: 0 auto;
	}

	.knoepfe {
		display: flex;
		gap: var(--raum-3);
	}

	.knoepfe button {
		min-height: 72px;
	}

	.zurueck {
		flex: 1;
	}

	/* Auf der ersten Seite gibt es kein Zurück: „Los geht’s“ nimmt die Breite. */
	.zurueck:disabled {
		display: none;
	}

	.weiter {
		flex: 2;
		border: none;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font: inherit;
		font-size: var(--k-knopf);
		font-weight: 700;
		cursor: pointer;
	}

	.knoepfe button:active:not(:disabled) {
		opacity: 0.8;
	}

	/* Breit (iPad quer, Mac): Für Satz, Mengen und Uhr untereinander ist
	   der Bildschirm zu flach. Hat die Seite eine Uhr, steht sie rechts
	   neben dem Satz, sonst das Foto, falls es eins gibt (2026-12-08).
	   Ohne beides bleibt es bei der einen Spalte. */
	@media (min-width: 60rem) {
		.handlung.mit-uhr,
		.handlung.mit-foto {
			flex-direction: row;
			justify-content: center;
			gap: var(--raum-7);
			max-width: 70rem;
		}

		.mit-uhr .worte,
		.mit-foto .worte {
			flex: 1 1 0;
			min-width: 0;
			max-width: 40rem;
			align-items: flex-start;
			text-align: left;
		}

		.mit-uhr .angaben li,
		.mit-foto .angaben li {
			justify-content: flex-start;
		}

		.mit-foto > .foto {
			flex: 0 1 28rem;
			width: 28rem;
			max-width: none;
			max-height: 80cqh;
		}

		/* Viele Zutaten: zwei Spalten, von oben nach unten gelesen. Die
		   Zeilen gehen über beide Spalten, die Haarlinien liegen auf einer
		   Höhe. Die erste Zeile jeder Spalte hat keine. */
		.zutatenseite.zweispaltig {
			max-width: 70rem;
		}

		.zweispaltig .zutaten {
			display: grid;
			grid-auto-flow: column;
			grid-template-columns: 1fr 1fr;
			grid-template-rows: repeat(var(--zeilen), auto);
			column-gap: var(--raum-7);
		}

		.zweispaltig .spaltenkopf button {
			border-top: none;
		}

		.mit-uhr .uhren {
			--k-ring: min(19rem, 30vw, 50vh);
			flex: 0 0 auto;
			flex-direction: column;
		}

		.mit-uhr .uhren.mehrere {
			--k-ring: min(12rem, 26vh);
		}

		@supports (width: 1cqh) {
			.mit-uhr .uhren {
				--k-ring: clamp(9rem, min(30cqw, 66cqh), 21rem);
			}

			.mit-uhr .uhren.mehrere {
				--k-ring: clamp(8rem, 32cqh, 13rem);
			}
		}
	}
</style>
