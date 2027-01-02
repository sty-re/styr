<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	/**
	 * Portionen mit Minus und Plus, für Editor, Rezeptseite und Essensplan.
	 * Krumme Zahlen („5,8“ nach einer Zutat gerechnet) gehen mit dem
	 * nächsten Tipp auf eine ganze.
	 */
	import { zahl_zeigen } from '#lib/menge';
	import Symbol from '../Symbol.svelte';

	let { wert, onwert, mit_wort = false }: { wert: number; onwert: (wert: number) => void; mit_wort?: boolean } = $props();

	const gezeigt = $derived(zahl_zeigen(Math.round(wert * 10) / 10));
	const wort = $derived(gezeigt === '1' ? 'Portion' : 'Portionen');
</script>

<span class="portionen" role="group" aria-label="Portionen">
	<button type="button" onclick={() => onwert(Math.max(1, Math.ceil(wert) - 1))} disabled={wert <= 1} aria-label="Weniger Portionen"><Symbol name="minus" groesse="1.2em" /></button>
	<span class="zahl" use:statusmeldung={'aenderung'}>{gezeigt}{#if mit_wort}{' '}<span class="wort">{wort}</span>{:else}<span class="nur-vorlesen">{' '}{wort}</span>{/if}</span>
	<button type="button" onclick={() => onwert(Math.min(99, Math.floor(wert) + 1))} disabled={wert >= 99} aria-label="Mehr Portionen"><Symbol name="plus" groesse="1.2em" /></button>
</span>

<style>
	.portionen {
		display: inline-flex;
		align-items: center;
		margin-right: calc(-1 * var(--raum-3));
	}

	button {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--akzent);
		cursor: pointer;
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
	}

	button:active {
		opacity: 0.5;
	}

	button:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	.zahl {
		min-width: 1.6em;
		font-family: var(--schrift-menge);
		font-weight: 650;
		font-variant-numeric: tabular-nums;
		text-align: center;
		white-space: nowrap;
	}

	.wort {
		font-family: var(--schrift);
		font-weight: 400;
	}
</style>
