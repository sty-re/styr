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
	 *    zurück, lädt sie still nach.
	 *
	 * Beides nie, solange ein Dialog offen ist oder ein Feld den Fokus
	 * hat: Dort steht vielleicht eine angefangene Eingabe.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { neu_laden as daten_laden } from '#lib/netz';
	import { bereiche } from '#lib/navigation';
	import { ohne_basis } from '#lib/pfad';

	/** Ab dieser Zugstrecke (px, schon gedämpft) löst Loslassen aus. */
	const SCHWELLE = 70;
	/** Wie weit der Kringel höchstens mitwandert. */
	const MAX = 110;
	/** So lange im Hintergrund, dann beim Zurückkommen nachladen. */
	const PAUSE_MS = 60_000;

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

	/* Das Einstellungsblatt ist kein `<dialog>`, sondern ein
	   `div role="dialog"` – es zählt genauso (styr-intern #39). */
	const beschaeftigt = () =>
		document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') !== null ||
		document.activeElement instanceof HTMLInputElement ||
		document.activeElement instanceof HTMLTextAreaElement;

	/**
	 * Liegt der Finger in einem eigenen Scrollbereich, der nicht oben
	 * steht (Rezeptspalte ab 1100 px)? Dann scrollt das Ziehen ihn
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
		const start = Date.now();
		try {
			await daten_laden();
		} finally {
			// Mindestens kurz sichtbar, sonst wirkt es, als passierte nichts.
			const rest = 450 - (Date.now() - start);
			if (rest > 0) await new Promise((r) => setTimeout(r, rest));
			laedt = false;
			zug = 0;
		}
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

		let weg_seit: number | null = null;
		const sichtbarkeit = () => {
			if (document.visibilityState === 'hidden') weg_seit = Date.now();
			else if (weg_seit !== null) {
				const lange = Date.now() - weg_seit > PAUSE_MS;
				weg_seit = null;
				// Still: ohne Netz kein Hinweis beim blossen Zurückkommen.
				if (lange && !beschaeftigt() && navigator.onLine !== false) void daten_laden();
			}
		};

		window.addEventListener('touchstart', beginn, { passive: true });
		window.addEventListener('touchmove', bewegung, { passive: false });
		window.addEventListener('touchend', ende);
		window.addEventListener('touchcancel', ende);
		document.addEventListener('visibilitychange', sichtbarkeit);
		return () => {
			window.removeEventListener('touchstart', beginn);
			window.removeEventListener('touchmove', bewegung);
			window.removeEventListener('touchend', ende);
			window.removeEventListener('touchcancel', ende);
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

	const sichtbar = $derived(laedt || zug > 4);
	const versatz = $derived(laedt ? SCHWELLE : zug);
	/** Wie viele der zwölf Striche schon da sind, solange gezogen wird. */
	const striche = $derived(laedt ? 12 : Math.min(12, Math.round((zug / SCHWELLE) * 12)));
</script>

{#if sichtbar}
	<div
		class="aktualisieren"
		class:laedt
		style:transform="translate(-50%, {versatz / 2 - 18}px)"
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
		<span class="nur-vorlesen">{laedt ? 'Wird aktualisiert' : ''}</span>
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

	/* Mittig über dem Inhalt, nicht über der Seitenleiste. */
	@media (min-width: 768px) {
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
