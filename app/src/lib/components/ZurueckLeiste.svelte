<script lang="ts">
	import Symbol from './Symbol.svelte';
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { verlauf } from '#lib/verlauf.svelte';
	import { titelzustand } from '#lib/titel.svelte';
	import { zurueck_per_knopf } from '#lib/uebergang';
	import { pfad } from '#lib/pfad';

	/**
	 * Werkzeugleiste einer Unterseite (2026-12-04, Paket B): links
	 * zurück, rechts Aktionen. Keine Plakette; die gehört zu den Bereichen.
	 *
	 * „‹ Rezepte“ und die Aktionen stehen als Text im Akzent, nur die
	 * Hauptaktion (`.fett`) ist gefüllt. Am iPhone waren es vom 10. bis
	 * 14.12.2026 Glasknöpfe, die sich nicht bewährt haben.
	 * toolbars.md: höchstens drei Gruppen, Zurück am führenden Rand.
	 * color.md: „To emphasize primary actions, apply color to the
	 * background rather than to symbols or text.“
	 *
	 * Kam man von der Übersicht, geht es per history.back() zurück –
	 * dann steht die Liste an derselben Stelle. Sonst ist es ein Link.
	 */
	let { zurueck, rechts }: { zurueck: { text: string; href: string }; rechts?: Snippet } = $props();

	/*
	 * Seit 2026-12-05 klebt die Leiste oben (lib/titel.svelte.ts). Sobald
	 * Inhalt darunter durchläuft, bekommt sie den unscharfen Grund, und
	 * wenn der große Titel verschwunden ist, steht er klein in der Mitte.
	 */
	onMount(() => {
		titelzustand.hat_leiste = true;
		return () => (titelzustand.hat_leiste = false);
	});

	/*
	 * Der kleine Titel steht mittig, solange er zwischen die Knöpfe passt.
	 * Sonst füllt er die Lücke zwischen links und rechts und wird dort
	 * gekürzt, statt in „‹ Einstellungen“ zu laufen (aus der Torterei).
	 */
	const ABSTAND = 8;
	let leiste: HTMLElement | undefined = $state();
	let links_el: HTMLElement | undefined = $state();
	let rechts_el: HTMLElement | undefined = $state();
	let klein: HTMLElement | undefined = $state();
	let luecke: { l: number; r: number } | null = $state(null);
	function anordnen() {
		if (!leiste || !links_el || !rechts_el || !klein) return;
		const l = links_el.offsetWidth;
		const r = rechts_el.offsetWidth;
		const frei_mittig = leiste.clientWidth - 2 * (Math.max(l, r) + ABSTAND);
		luecke = klein.scrollWidth <= frei_mittig ? null : { l: l + ABSTAND, r: r + ABSTAND };
	}
	onMount(() => {
		const beobachter = new ResizeObserver(anordnen);
		for (const el of [leiste!, links_el!, rechts_el!]) beobachter.observe(el);
		return () => beobachter.disconnect();
	});
	$effect(() => {
		void titelzustand.titel;
		luecke = null;
		const bild = requestAnimationFrame(anordnen);
		return () => cancelAnimationFrame(bild);
	});

	function tippen(e: MouseEvent) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
		e.preventDefault();
		zurueck_per_knopf(zurueck.href);
		const vorige = verlauf.vorige?.split('?')[0];
		if (vorige === zurueck.href) {
			history.back();
		}
		else void goto(pfad(zurueck.href));
	}
</script>

<div class="leiste" class:gescrollt={titelzustand.gescrollt} data-titelleiste bind:this={leiste}>
	<span class="leisten-grund"></span>
	<span
		class="klein"
		class:sichtbar={titelzustand.kompakt}
		class:zwischen={luecke !== null}
		style:--l={luecke ? `${luecke.l}px` : null}
		style:--r={luecke ? `${luecke.r}px` : null}
		bind:this={klein}
		aria-hidden="true">{titelzustand.titel}</span
	>
	<a class="zurueck" bind:this={links_el} href={pfad(zurueck.href)} onclick={tippen} aria-label="Zurück zu {zurueck.text}" title={zurueck.text}>
		<span class="winkel"><Symbol name="winkel-links" groesse="1.4em" /></span>
		<span class="wohin" aria-hidden="true">{zurueck.text}</span>
	</a>
	<div class="rechts" bind:this={rechts_el}>{#if rechts}{@render rechts()}{/if}</div>
</div>

<style>
	/*
	 * Klebt oben. Sie beginnt am oberen Rand der Seite, der Innenabstand
	 * der Seite wird zu ihrem eigenen, so steht alles wie vorher. In Ruhe
	 * sind nur die Knöpfe zu sehen; läuft Inhalt darunter, kommt
	 * der Randeffekt (`.leisten-grund`, app.css).
	 */
	.leiste {
		--oben: var(--rand-oben);
		position: sticky;
		top: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-2);
		/* Leisten wachsen kaum mit, der Inhalt darunter schon. */
		font-size: clamp(17px, 1em - 2px, 20px);
		margin: calc(-1 * var(--oben)) 0 var(--raum-1);
		/* Unten etwas Luft, damit die Knöpfe nicht auf der Kante des
		   Randeffekts stehen (deckend: auf der Linie). */
		padding: var(--oben) 0 var(--raum-1);
	}

	.leiste > :not(.leisten-grund) {
		position: relative;
	}

	.leiste .leisten-grund {
		opacity: 0;
		transition: opacity 0.15s ease-out;
	}

	.leiste.gescrollt .leisten-grund {
		opacity: 1;
	}

	.klein {
		position: absolute !important;
		left: 50%;
		bottom: 0;
		max-width: 45%;
		transform: translate(-50%, 4px);
		line-height: var(--treffflaeche);
		font-size: var(--koerper);
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		opacity: 0;
		pointer-events: none;
		transition:
			opacity 0.15s ease-out,
			transform 0.15s ease-out;
	}

	.klein.sichtbar {
		opacity: 1;
		transform: translate(-50%, 0);
	}

	.klein.zwischen {
		left: var(--l);
		right: var(--r);
		max-width: none;
		text-align: center;
		transform: translateY(4px);
	}

	.klein.zwischen.sichtbar {
		transform: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.leiste .leisten-grund,
		.klein {
			transition: none;
		}
	}

	.zurueck {
		display: flex;
		align-items: center;
		gap: 2px;
		flex: 0 1 auto;
		min-width: 0;
		min-height: var(--treffflaeche);
		max-width: 60%;
		/* Der Winkel steht bündig mit dem Text der Seite. */
		margin-left: -8px;
		border-radius: var(--radius-klein);
		color: var(--akzent);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	.zurueck:active {
		opacity: 0.6;
	}

	.winkel {
		display: inline-flex;
	}

	.wohin {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rechts {
		display: flex;
		align-items: center;
		flex: 0 0 auto;
	}

	/* Knöpfe in der Leiste, für alle Unterseiten gleich. */
	.leiste :global(.leistenknopf) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--treffflaeche);
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-2);
		background: none;
		border: none;
		border-radius: var(--radius-rund);
		color: var(--akzent);
		font: inherit;
		font-size: var(--koerper);
		font-weight: 500;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.leiste :global(.leistenknopf:disabled) {
		color: var(--ruhend-inhalt);
		cursor: default;
	}

	.leiste :global(.leistenknopf.fett) {
		position: relative;
		min-height: 34px;
		padding: 0 var(--raum-4);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
	}

	/* Die Kapsel ist 34 px hoch, tippen lässt sie sich auf 44. */
	.leiste :global(.leistenknopf.fett)::after {
		content: '';
		position: absolute;
		inset: -5px 0;
	}

	.leiste :global(.leistenknopf.fett:disabled) {
		background: var(--ruhend);
		color: var(--ruhend-inhalt);
	}

	.leiste :global(.leistenknopf:active:not(:disabled)) {
		opacity: 0.6;
	}
</style>
