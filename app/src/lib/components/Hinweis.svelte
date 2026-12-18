<script lang="ts">
	/** Der Hinweis aus lib/hinweis.svelte.ts, am iPhone über der Tab-Leiste. */
	import { fly } from 'svelte/transition';
	import { hinweis, hinweis_weg } from '#lib/hinweis.svelte';

	const ruhig =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	async function rueckgaengig() {
		const r = hinweis.aktuell?.rueckgaengig;
		hinweis_weg();
		await r?.();
	}

	/*
	 * Blatt, Aktionsblatt und Kochmodus liegen als `showModal()` in der
	 * obersten Ebene. Der Hinweis lag darunter: Meldete eine Aktion im
	 * Blatt nur über ihn („Keine Verbindung …“), sah man nichts (Issue
	 * styr-intern #41). Als Popover liegt er selbst in der obersten Ebene, und jeder
	 * neue Hinweis holt ihn dort nach vorn – über ein Blatt, das nach ihm
	 * aufging.
	 */
	let platz: HTMLDivElement | undefined = $state();
	$effect(() => {
		if (!platz || !hinweis.aktuell || typeof platz.showPopover !== 'function') return;
		if (platz.matches(':popover-open')) platz.hidePopover();
		platz.showPopover();
	});
</script>

<div class="platz" aria-live="polite" popover="manual" bind:this={platz}>
	{#if hinweis.aktuell}
		<div
			class="hinweis"
			role="status"
			transition:fly={{ y: ruhig ? 0 : 24, duration: ruhig ? 0 : 200 }}
		>
			<span>{hinweis.aktuell.text}</span>
			{#if hinweis.aktuell.rueckgaengig}
				<button type="button" onclick={rueckgaengig}>Rückgängig</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.platz {
		position: fixed;
		inset: auto 0 calc(var(--raum-5) + env(safe-area-inset-bottom)) 0;
		/* Was der Browser einem Popover mitgibt, gilt hier nicht. */
		width: auto;
		height: auto;
		margin: 0;
		border: 0;
		background: transparent;
		color: inherit;
		overflow: visible;
		z-index: 30;
		display: flex;
		justify-content: center;
		pointer-events: none;
		padding: 0 var(--raum-4);
	}

	@media (max-width: 767px) {
		.platz {
			/* Über der Tab-Kapsel (2026-12-10, app.css). */
			bottom: calc(var(--kapsel-unten) + var(--kapsel-hoehe) + var(--raum-3));
		}
	}

	/* Am iPad und Mac unten mittig, rechts neben der Seitenleiste
	   (routes/+layout.svelte). */
	@media (min-width: 768px) {
		.platz {
			left: var(--seitenleiste-platz, 0px);
		}
	}

	/* Immer dunkel, in beiden Erscheinungen – wie die Hinweise von iOS.
	   Die Rückgängig-Farbe ist das helle Petrol, 7,7:1 auf #2c2c2e. */
	.hinweis {
		pointer-events: auto;
		display: flex;
		align-items: center;
		gap: var(--raum-4);
		max-width: 30rem;
		padding: var(--raum-2) var(--raum-2) var(--raum-2) var(--raum-4);
		border-radius: var(--radius-gross);
		background: #2c2c2e;
		color: #fff;
		font-size: var(--unterzeile);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
	}

	.hinweis span {
		flex: 1;
	}

	button {
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-2);
		background: none;
		border: none;
		color: #6ccfdd;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
</style>
