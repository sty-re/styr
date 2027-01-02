<script lang="ts">
	/**
	 * Zwei Apps lernen sich kennen: beide Symbole, dazwischen drei Punkte, darunter die Zahl, die auf beiden Bildschirmen steht. Dasselbe
	 * Blatt für die, die klopft (Anklopfen.svelte), und für die, bei der es klopft (Klopft.svelte), in Pleje, Styr und Vink. Sind sie
	 * verbunden, rücken die Symbole zusammen und bekommen einen Haken.
	 */
	import type { Snippet } from 'svelte';
	import Symbol from './Symbol.svelte';
	import { hinaus, hinein, schliessbar } from '#lib/dialog';
	import type { App } from '#lib/nachbar';
	import { pfad } from '#lib/pfad';

	let {
		offen,
		von,
		bei,
		titel,
		zahl = null,
		satz,
		klopft = false,
		fertig = false,
		children,
		onschliessen,
		onweg
	}: {
		offen: boolean;
		/** Wer klopft, steht links. */
		von: App;
		bei: App;
		titel: string;
		zahl?: string | null;
		satz: string;
		/** Es ist noch offen: Das linke Symbol stupst, und die Punkte laufen. */
		klopft?: boolean;
		fertig?: boolean;
		children: Snippet;
		onschliessen: () => void;
		/** Ist hinausgefahren und zu. */
		onweg?: () => void;
	} = $props();
	const kennung = $props.id();

	let dialog: HTMLDialogElement | undefined = $state();
	let blatt: HTMLDivElement | undefined = $state();
	let kopf: HTMLHeadingElement | undefined = $state();

	$effect(() => {
		if (!dialog || !blatt) return;
		if (offen) {
			const war_zu = !dialog.open || dialog.classList.contains('schliesst');
			hinein(dialog, blatt);
			document.documentElement.classList.add('blatt-offen');
			// Sonst finge VoiceOver bei „Abbrechen“ an.
			if (war_zu) kopf?.focus({ preventScroll: true });
		} else if (dialog.open) void hinaus(dialog, blatt);
	});

	/** Schon auf dem Weg hinaus: Escape schließt nicht noch einmal. */
	const weg = () => {
		if (offen) onschliessen();
	};
	function zu() {
		if (dialog?.open) return;
		if (offen) onschliessen();
		// Erst jetzt: Machte es schon davor Platz, nähme dieses Ereignis das nächste Blatt mit weg.
		onweg?.();
	}

	/* Wechselt, worum es geht, bleibt das Blatt stehen. Wer nicht hinsieht, hört es. */
	let ansage = $state('');
	let gesagt = '';
	$effect(() => {
		const jetzt = `${titel}. ${satz}`;
		if (offen && gesagt && gesagt !== jetzt) ansage = jetzt;
		gesagt = offen ? jetzt : '';
	});
	/* Gesagt ist gesagt: Beim Wischen durch das Blatt käme der Satz sonst ein zweites Mal. */
	$effect(() => {
		if (!ansage) return;
		const uhr = setTimeout(() => (ansage = ''), 3000);
		return () => clearTimeout(uhr);
	});
</script>

<dialog bind:this={dialog} use:schliessbar={weg} aria-labelledby={kennung} data-klopfen onclose={zu}>
	<div class="blatt" bind:this={blatt}>
		<div class="paar" class:klopft={klopft && !fertig} class:fertig aria-hidden="true">
			<img class="links" src={pfad(`/apps/${von}.svg`)} alt="" width="68" height="68" />
			<span class="punkte"><i></i><i></i><i></i></span>
			<img class="rechts" src={pfad(`/apps/${bei}.svg`)} alt="" width="68" height="68" />
			<span class="haken"><Symbol name="haken" groesse="16px" /></span>
		</div>
		<h2 id={kennung} bind:this={kopf} tabindex="-1">{titel}</h2>
		{#if zahl}<p class="zahl"><span class="nur-vorlesen">Zahl </span>{zahl}</p>{/if}
		<p class="satz">{satz}</p>
		{@render children()}
		<p class="nur-vorlesen" role="status">{ansage}</p>
	</div>
</dialog>

<style>
	dialog {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		overflow: hidden;
	}

	dialog::backdrop {
		background: rgb(0 0 0 / 0.4);
	}

	/* Schwebt am iPhone wie die kleinen Blätter (Blatt.svelte), aber deckend. */
	.blatt {
		position: absolute;
		right: max(var(--raum-2), env(safe-area-inset-right));
		bottom: max(var(--raum-2), env(safe-area-inset-bottom));
		left: max(var(--raum-2), env(safe-area-inset-left));
		max-height: calc(100% - max(10px, env(safe-area-inset-top)) - max(var(--raum-2), env(safe-area-inset-bottom)));
		overflow-y: auto;
		padding: var(--raum-6) var(--raum-4) var(--raum-4);
		border-radius: var(--radius-gross);
		background: var(--flaeche-tief);
		text-align: center;
	}

	@media (prefers-color-scheme: dark) {
		.blatt {
			background: var(--flaeche);
		}
	}

	h2 {
		margin: var(--raum-5) 0 0;
		font-size: var(--titel-2);
		line-height: 1.25;
		outline: none;
		text-wrap: balance;
	}

	.zahl {
		margin: var(--raum-3) 0 0;
		font: 700 3.4em/1 var(--schrift-menge);
		letter-spacing: 0.04em;
		font-variant-numeric: tabular-nums;
	}

	.satz {
		margin: var(--raum-2) auto 0;
		max-width: 22em;
		color: var(--text-zweit);
		text-wrap: balance;
		overflow-wrap: anywhere;
	}

	.paar {
		position: relative;
		display: flex;
		justify-content: center;
		align-items: center;
	}

	.paar img {
		display: block;
		border-radius: 23%;
		transition: transform 0.6s cubic-bezier(0.34, 1.3, 0.5, 1);
	}

	.punkte {
		width: 68px;
		display: flex;
		justify-content: center;
		gap: 8px;
		transition: opacity 0.2s;
	}

	.punkte i {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--text-zweit);
		opacity: 0.35;
	}

	.haken {
		position: absolute;
		left: 50%;
		bottom: -9px;
		width: 30px;
		height: 30px;
		margin-left: -15px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--erledigt);
		color: #fff;
		box-shadow: 0 0 0 3px var(--flaeche-tief);
		transform: scale(0);
		transition: transform 0.4s 0.38s cubic-bezier(0.34, 1.5, 0.5, 1);
	}

	@media (prefers-color-scheme: dark) {
		.haken {
			box-shadow: 0 0 0 3px var(--flaeche);
		}
	}

	.fertig .links {
		transform: translateX(30px);
	}
	.fertig .rechts {
		transform: translateX(-30px);
	}
	.fertig .punkte {
		opacity: 0;
	}
	.fertig .haken {
		transform: none;
	}

	/* Die Knöpfe darin, für beide Seiten gleich. */
	.blatt > :global(:is(.erlauben, .leise)) {
		display: block;
		width: 100%;
		padding: var(--raum-2) var(--raum-4);
		border: 0;
		border-radius: var(--radius-rund);
		font: inherit;
		font-size: var(--koerper);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.blatt > :global(.erlauben) {
		min-height: var(--zeile);
		margin-top: var(--raum-4);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
	}

	.blatt > :global(.leise) {
		min-height: var(--treffflaeche);
		margin-top: var(--raum-2);
		background: none;
		color: var(--akzent);
	}

	.blatt > :global(ul) {
		margin: var(--raum-4) 0 0;
		padding: 0;
		list-style: none;
		text-align: left;
		border-radius: var(--radius);
		background: var(--flaeche);
	}

	@media (prefers-color-scheme: dark) {
		.blatt > :global(ul) {
			background: var(--flaeche-hoch);
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog[open] .blatt {
			animation: herauf 0.32s cubic-bezier(0.2, 0.9, 0.3, 1);
		}
		dialog[open]::backdrop {
			animation: abdunkeln 0.24s ease-out;
		}
		dialog:global(.schliesst) .blatt {
			animation: hinunter 0.26s cubic-bezier(0.4, 0, 0.7, 0.6) forwards;
		}
		dialog:global(.schliesst)::backdrop {
			animation: aufhellen 0.26s ease-in forwards;
		}

		.klopft .links {
			animation: stups 1.5s infinite;
		}
		.klopft .punkte i {
			animation: lauf 1.5s infinite both;
		}
		.klopft .punkte i:nth-child(2) {
			animation-delay: 0.16s;
		}
		.klopft .punkte i:nth-child(3) {
			animation-delay: 0.32s;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.paar img,
		.punkte,
		.haken {
			transition: none;
		}
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.blatt {
			/* Dieselbe Mitte wie die anderen Blätter. */
			left: calc(50% + var(--seitenleiste-platz, 0px) / 2);
			right: auto;
			bottom: auto;
			top: 50%;
			width: 27em;
			max-height: calc(100% - 80px);
			transform: translate(-50%, -50%);
		}

		@media (prefers-reduced-motion: no-preference) {
			dialog[open] .blatt {
				animation: auftauchen 0.24s ease-out;
			}
			dialog:global(.schliesst) .blatt {
				animation: abtauchen 0.18s ease-in forwards;
			}
			dialog:global(.schliesst)::backdrop {
				animation-duration: 0.18s;
			}
		}
	}

	@keyframes herauf {
		from {
			transform: translateY(calc(100% + 24px));
		}
	}

	@keyframes hinunter {
		to {
			transform: translateY(calc(100% + 24px));
		}
	}

	@keyframes auftauchen {
		from {
			opacity: 0;
			transform: translate(-50%, -46%);
		}
	}

	@keyframes abtauchen {
		to {
			opacity: 0;
			transform: translate(-50%, -47%);
		}
	}

	@keyframes abdunkeln {
		from {
			opacity: 0;
		}
	}

	@keyframes aufhellen {
		to {
			opacity: 0;
		}
	}

	@keyframes stups {
		0%,
		30%,
		100% {
			transform: none;
		}
		8%,
		22% {
			transform: translateX(6px);
		}
		15% {
			transform: translateX(1px);
		}
	}

	@keyframes lauf {
		0%,
		55%,
		100% {
			opacity: 0.35;
			transform: none;
		}
		25% {
			opacity: 1;
			transform: scale(1.35);
		}
	}

	.blatt > :global(.erlauben[aria-disabled='true']) {
		background: var(--ruhend);
		color: var(--text-zweit);
		cursor: default;
	}
</style>
