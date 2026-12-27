<script lang="ts">
	/**
	 * Eine große Zahl mit Minus und Plus, für Menge, Zeit, Hitze und
	 * Anteil. Die Zahl lässt sich auch antippen und schreiben, „1/2“,
	 * „1 1/2“ und „1,5“ gehen alle. Bei „3-4“ gilt die größere.
	 */
	import type { Snippet } from 'svelte';
	import { zahl_tippen } from '#lib/eingabe';
	import { zahl_zeigen } from '#lib/menge';
	import { ganz_markieren } from '#lib/nach_dem_tipp';
	import Symbol from '../Symbol.svelte';

	let {
		wert,
		beschriftung,
		weiter,
		onwert,
		ganz = false,
		blass = false,
		children
	}: {
		wert: number | null;
		/** Was die Vorlesestimme zum Feld sagt: „Menge Tomaten in g“. */
		beschriftung: string;
		/** Der nächste Wert für Plus (1) und Minus (-1). null: keine Angabe mehr. */
		weiter: (wert: number | null, richtung: 1 | -1) => number | null;
		onwert: (wert: number | null) => void;
		ganz?: boolean;
		/** Noch in Bewegung, etwa auf der Waage. */
		blass?: boolean;
		/** Die Einheit, unter der Zahl. */
		children?: Snippet;
	} = $props();

	let getippt = $state<string | null>(null);
	const text = $derived(getippt ?? (wert === null ? '' : zahl_zeigen(wert)));

	function tippen(t: string) {
		getippt = t;
		const n = t.trim() === '' ? null : zahl_tippen(t);
		if (t.trim() !== '' && n === null) return;
		onwert(n !== null && ganz ? Math.round(n) : n);
	}
	function schieben(richtung: 1 | -1) {
		getippt = null;
		onwert(weiter(wert, richtung));
	}
</script>

<div class="zahlfeld">
	<button type="button" onclick={() => schieben(-1)} disabled={wert === null} aria-label="Weniger"><Symbol name="minus" groesse="1.7rem" /></button>
	<div class="mitte">
		<!-- Das Maß hält das Feld genau so breit wie die Zahl. -->
		<span class="feld" class:lang={text.length > 4} class:blass>
			<span class="mass" aria-hidden="true">{text || '–'}</span>
			<input
				value={text}
				placeholder="–"
				inputmode={ganz ? 'numeric' : 'decimal'}
				enterkeyhint="done"
				autocomplete="off"
				maxlength="8"
				aria-label={beschriftung}
				onfocus={ganz_markieren}
				oninput={(e) => tippen(e.currentTarget.value)}
				onblur={() => (getippt = null)}
				onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
			/>
		</span>
		{@render children?.()}
	</div>
	<button type="button" onclick={() => schieben(1)} aria-label="Mehr"><Symbol name="plus" groesse="1.7rem" /></button>
</div>

<style>
	.zahlfeld {
		display: grid;
		grid-template-columns: 64px 1fr 64px;
		align-items: center;
		padding: var(--raum-2) 0 var(--raum-4);
	}

	button {
		display: grid;
		place-items: center;
		height: 72px;
		border: none;
		border-radius: var(--radius-rund);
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
		opacity: 0.5;
		cursor: default;
	}

	.mitte {
		display: flex;
		flex-direction: column;
		align-items: center;
		min-width: 0;
	}

	.feld {
		position: relative;
		display: inline-block;
		min-width: 1.2em;
		max-width: 100%;
		font-family: var(--schrift-menge);
		font-size: 4.4rem;
		font-weight: 700;
		line-height: 1.1;
		letter-spacing: -0.03em;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.feld.lang {
		font-size: 3.2rem;
		line-height: 1.51;
	}

	.blass {
		opacity: 0.55;
	}

	.mass {
		visibility: hidden;
		white-space: pre;
		padding: 0 0.06em;
	}

	input {
		position: absolute;
		inset: 0;
		width: 100%;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-align: center;
		outline: none;
	}

	input::placeholder {
		color: var(--text-dritt);
	}

	input:focus-visible {
		border-radius: var(--radius);
		box-shadow: 0 3px 0 var(--akzent);
	}
</style>
