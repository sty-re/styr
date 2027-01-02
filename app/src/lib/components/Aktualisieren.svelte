<script lang="ts">
	/**
	 * Aktualisieren (2026-12-04, aus der Torterei). Die App vom
	 * Home-Bildschirm hat keinen Neu-laden-Knopf: Hakte jemand im Laden ab,
	 * sah man es zu Hause erst nach einem Neustart der App.
	 *
	 * 1. Ziehen zum Aktualisieren auf den fünf Bereichen, wie in Mail:
	 *    oben herunterziehen, Kringel, loslassen. Nur mit dem Finger
	 *    (iPhone, iPad); am Mac gibt es Cmd-R.
	 * 2. Kommt die App nach mehr als einer Minute aus dem Hintergrund
	 *    zurück, lädt sie still nach, sobald Styr antwortet.
	 * 3. Kommt eine Seite nach dem Tipp nicht gleich, dreht sich derselbe
	 *    Kringel, bis sie da ist (2026-12-27).
	 *
	 * Beides nie, solange ein Dialog offen ist oder ein Feld den Fokus
	 * hat: Dort steht vielleicht eine angefangene Eingabe.
	 */
	import { onMount } from 'svelte';
	import { navigating, page } from '$app/state';
	import { aufgewacht } from '#lib/nachlesen';
	import { keine_verbindung, neu_laden as daten_laden } from '#lib/netz';
	import { bereiche } from '#lib/navigation';
	import { ohne_basis } from '#lib/pfad';

	/** Ab dieser Zugstrecke (px, schon gedämpft) löst Loslassen aus. */
	const SCHWELLE = 70;
	/** Wie weit der Kringel höchstens mitwandert. */
	const MAX = 110;
	/** So lange im Hintergrund, dann beim Zurückkommen nachladen. */
	const PAUSE_MS = 60_000;
	/** Länger dreht sich der Kringel nicht. Hängt der Abruf, ließe sich sonst auch nicht noch einmal ziehen. */
	const HOECHSTENS_MS = 12_000;
	/** So lange darf eine Seite brauchen, bevor sich etwas dreht. */
	const WARTET_AB_MS = 800;

	// Nicht an der Scanstation (2026-12-06): Dort hängt ein Gerät an der
	// Wand, ein versehentliches Ziehen soll nichts neu laden.
	const erlaubt = $derived.by(() => {
		const p = ohne_basis(page.url.pathname);
		// Auch nicht im Rezepteditor: Er rollt in sich und holt selbst nach.
		return bereiche.some((b) => p.startsWith(b.pfad)) && !p.startsWith('/vorrat/station') && !/^\/rezepte\/[^/]+\/bearbeiten/.test(p);
	});

	let zug = $state(0);
	let laedt = $state(false);
	/** Solange der Finger zieht, folgt der Inhalt ohne Übergang. */
	let zug_aktiv = $state(false);

	let wartet = $state(false);
	$effect(() => {
		if (!navigating.to) return;
		const uhr = setTimeout(() => (wartet = true), WARTET_AB_MS);
		return () => {
			clearTimeout(uhr);
			wartet = false;
		};
	});

	/* Das Einstellungsblatt ist kein `<dialog>`, sondern ein
	   `div role="dialog"` – es zählt genauso (styr-intern #39). */
	const beschaeftigt = () =>
		document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') !== null ||
		document.activeElement instanceof HTMLInputElement ||
		document.activeElement instanceof HTMLTextAreaElement;

	/**
	 * Liegt der Finger in einem eigenen Scrollbereich, der nicht oben
	 * steht (Rezeptspalte ab 1100 × 500 px)? Dann scrollt das Ziehen ihn
	 * zurück, statt die Seite neu zu laden (styr-intern #39).
	 */
	function innen_gescrollt(ziel: EventTarget | null): boolean {
		for (let el = ziel instanceof Element ? ziel : null; el && el !== document.body; el = el.parentElement) {
			if (el.scrollTop > 0 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return true;
		}
		return false;
	}

	async function neu_laden() {
		if (laedt) return;
		laedt = true;
		const warten = (ms: number) => new Promise<false>((r) => setTimeout(() => r(false), ms));
		// Mindestens kurz sichtbar, sonst wirkt es, als passierte nichts.
		const [da] = await Promise.all([Promise.race([daten_laden(), warten(HOECHSTENS_MS)]), warten(450)]);
		laedt = false;
		zug = 0;
		// Wer zieht, will es wissen. Von selbst sagt Styr dazu nichts.
		if (!da) keine_verbindung();
	}

	onMount(() => {
		let start_y: number | null = null;
		let start_x = 0;

		const beginn = (e: TouchEvent) => {
			if (
				!erlaubt ||
				laedt ||
				beschaeftigt() ||
				window.scrollY > 0 ||
				e.touches.length !== 1 ||
				innen_gescrollt(e.target)
			)
				return;
			start_y = e.touches[0].clientY;
			start_x = e.touches[0].clientX;
			zug_aktiv = true;
		};
		const bewegung = (e: TouchEvent) => {
			if (start_y === null) return;
			const roh = e.touches[0].clientY - start_y;
			const quer = Math.abs(e.touches[0].clientX - start_x);
			// Waagerecht ist Wischen auf einer Zeile, nicht Ziehen.
			if (roh <= 0 || window.scrollY > 0 || quer > roh || innen_gescrollt(e.target)) {
				zug = 0;
				return;
			}
			// Gedämpft wie bei iOS: je weiter, desto zäher.
			zug = Math.min(MAX, roh * 0.5);
			if (e.cancelable) e.preventDefault();
		};
		const ende = () => {
			if (start_y === null) return;
			start_y = null;
			zug_aktiv = false;
			if (zug >= SCHWELLE) void neu_laden();
			else zug = 0;
		};
		/** Das System hat den Finger übernommen, etwa für die Mitteilungen: Das war kein Loslassen. */
		const abbruch = () => {
			start_y = null;
			zug_aktiv = false;
			zug = 0;
		};

		let weg_seit: number | null = null;
		const sichtbarkeit = () => {
			if (document.visibilityState === 'hidden') weg_seit = Date.now();
			else if (weg_seit !== null) {
				const lange = Date.now() - weg_seit > PAUSE_MS;
				weg_seit = null;
				// Still: ohne Netz kein Hinweis beim blossen Zurückkommen.
				if (lange && !beschaeftigt()) void aufgewacht();
			}
		};

		window.addEventListener('touchstart', beginn, { passive: true });
		window.addEventListener('touchmove', bewegung, { passive: false });
		window.addEventListener('touchend', ende);
		window.addEventListener('touchcancel', abbruch);
		document.addEventListener('visibilitychange', sichtbarkeit);
		return () => {
			window.removeEventListener('touchstart', beginn);
			window.removeEventListener('touchmove', bewegung);
			window.removeEventListener('touchend', ende);
			window.removeEventListener('touchcancel', abbruch);
			document.removeEventListener('visibilitychange', sichtbarkeit);
		};
	});

	/* Der Inhalt rutscht mit nach unten, der Kringel steht in der Lücke.
	   main bekommt die Verschiebung nur während des Ziehens: eine
	   Transformation würde sonst feste Elemente darin mitnehmen. */
	$effect(() => {
		const px = laedt ? SCHWELLE : zug;
		const html = document.documentElement;
		if (px > 0) html.style.setProperty('--aktualisieren-zug', `${px}px`);
		else html.style.removeProperty('--aktualisieren-zug');
		html.classList.toggle('aktualisieren-gezogen', px > 0);
		html.classList.toggle('aktualisieren-federt', !zug_aktiv);
	});

	const sichtbar = $derived(laedt || wartet || zug > 4);
	const versatz = $derived(laedt ? SCHWELLE : zug);
	/** Wartet nur eine Seite, rückt der Inhalt nicht nach unten, und oben läge der Kringel auf dem Titel. Dann dreht er sich unten, wo der Finger war und gleich auch der Hinweis stünde. */
	const unten = $derived(wartet && !laedt && zug === 0);
	/** Wie viele der zwölf Striche schon da sind, solange gezogen wird. */
	const striche = $derived(laedt || wartet ? 12 : Math.min(12, Math.round((zug / SCHWELLE) * 12)));
</script>

{#if sichtbar}
	<div
		class="aktualisieren"
		class:laedt={laedt || wartet}
		class:unten
		style:transform="translate(-50%, {unten ? 0 : versatz / 2 - 18}px)"
		role="status"
		aria-live="polite"
	>
		<svg viewBox="0 0 28 28" aria-hidden="true">
			{#each { length: 12 } as _, i (i)}
				<rect
					x="12.75"
					y="2.5"
					width="2.5"
					height="7"
					rx="1.25"
					transform="rotate({i * 30} 14 14)"
					opacity={i < striche ? 0.25 + (i / 12) * 0.75 : 0}
				/>
			{/each}
		</svg>
		<span class="nur-vorlesen">{laedt ? 'Wird aktualisiert' : wartet ? 'Lädt' : ''}</span>
	</div>
{/if}

<style>
	:global(html.aktualisieren-gezogen main) {
		transform: translateY(var(--aktualisieren-zug, 0px));
	}

	:global(html.aktualisieren-federt main) {
		transition: transform 0.25s ease;
	}

	.aktualisieren {
		position: fixed;
		top: calc(env(safe-area-inset-top) + 8px);
		left: 50%;
		z-index: 20;
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--flaeche);
		box-shadow: 0 1px 6px rgb(0 0 0 / 0.15);
		color: var(--text-zweit);
		pointer-events: none;
	}

	/* Dieselbe Stelle wie der Hinweis (Hinweis.svelte). */
	.unten {
		top: auto;
		bottom: calc(var(--raum-5) + env(safe-area-inset-bottom));
	}

	@media (width < 768px), (height < 500px) {
		.unten {
			bottom: calc(var(--kapsel-unten) + var(--kapsel-hoehe) + var(--raum-3));
		}
	}

	/* Mittig über dem Inhalt, nicht über der Seitenleiste. */
	@media (min-width: 768px) and (min-height: 500px) {
		.aktualisieren {
			left: calc(50% + var(--seitenleiste-platz, 0px) / 2);
		}
	}

	svg {
		width: 22px;
		height: 22px;
		fill: currentColor;
	}

	/* Beim Laden dreht sich der Kringel in zwölf Schritten wie bei iOS. */
	.laedt svg {
		animation: drehen 0.9s steps(12) infinite;
	}

	@keyframes drehen {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.laedt svg {
			animation-duration: 2.4s;
		}
	}
</style>
