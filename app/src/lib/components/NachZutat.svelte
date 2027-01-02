<script lang="ts">
	/**
	 * „Nach einer Zutat rechnen“ (2026-12-23): Man hat noch 730 g Mehl und
	 * will wissen, was sonst dazugehört. Eine Menge ändern, die übrigen
	 * ziehen gleich mit. Das Rezept selbst bleibt, wie es ist.
	 */
	import { untrack } from 'svelte';
	import { menge_lesen } from '#lib/eingabe';
	import { einheit_fuer, zahl_zeigen } from '#lib/menge';
	import { ganz_markieren } from '#lib/nach_dem_tipp';
	import { faktor_nach_zutat, menge_umrechnen } from '#lib/portionen';
	import Formblatt from './Formblatt.svelte';

	type Zutat = { id: string; bezeichnung: string; menge: number | null; einheit: string | null; skaliert: boolean };
	let {
		offen,
		zutaten,
		im_rezept,
		portionen,
		onwahl,
		onschliessen
	}: { offen: boolean; /** Mit den Mengen, wie sie im Rezept stehen. */ zutaten: readonly Zutat[]; im_rezept: number; /** Für so viele ist gerade gerechnet. */ portionen: number; onwahl: (portionen: number) => void; onschliessen: () => void } = $props();

	let faktor = $state(1);
	/** Die Zeile, in der gerade getippt wird, mit ihrem Text. */
	let getippt = $state<{ id: string; text: string } | null>(null);
	$effect(() => {
		if (!offen) return;
		faktor = untrack(() => portionen / im_rezept);
		getippt = null;
	});

	const zeilen = $derived(zutaten.filter((z) => z.menge !== null && z.menge > 0 && z.skaliert));
	const menge = (z: Zutat) => menge_umrechnen(z.menge!, z.einheit, faktor);
	const neu = $derived(Math.round(im_rezept * faktor * 1000) / 1000);
	const geht = $derived(neu !== portionen && neu >= 0.1 && neu <= 99);

	function tippen(z: Zutat, text: string) {
		getippt = { id: z.id, text };
		faktor = faktor_nach_zutat(menge_lesen(text.trim()) ?? 0, z.menge) ?? faktor;
	}
</script>

<Formblatt fragt {offen} titel="{zahl_zeigen(Math.round(neu * 10) / 10)} {neu === 1 ? 'Portion' : 'Portionen'}" klein {onschliessen}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" disabled={!geht} onclick={() => onwahl(neu)}>Rechnen</button>
	{/snippet}
	<ul>
		{#each zeilen as z (z.id)}
			{@const text = getippt?.id === z.id ? getippt.text : zahl_zeigen(menge(z))}
			<li>
				<label>
					<span class="name">{z.bezeichnung}</span>
					<input
						value={text}
						inputmode="decimal"
						enterkeyhint="done"
						autocomplete="off"
						maxlength="8"
						aria-label="{z.bezeichnung}{z.einheit ? ` in ${z.einheit}` : ''}"
						onfocus={ganz_markieren}
						oninput={(e) => tippen(z, e.currentTarget.value)}
						onblur={() => (getippt = null)}
						onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
					/>
					<span class="einheit">{z.einheit && z.einheit !== 'Stück' ? einheit_fuer(menge(z), z.einheit) : ''}</span>
				</label>
			</li>
		{/each}
	</ul>
</Formblatt>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li + li {
		border-top: 0.5px solid var(--linie-stark);
	}

	label {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 5.5rem 4.6rem;
		align-items: baseline;
		gap: var(--raum-2);
		min-height: 54px;
		padding: var(--raum-2) 0;
		font-size: 1.2rem;
		cursor: text;
	}

	.name {
		overflow-wrap: anywhere;
	}

	input {
		width: 100%;
		min-height: 38px;
		padding: 0;
		border: none;
		background: none;
		outline: none;
		color: var(--akzent);
		font: inherit;
		font-family: var(--schrift-menge);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}

	input:focus-visible {
		border-radius: 0;
		box-shadow: 0 2px 0 var(--akzent);
	}

	.einheit {
		color: var(--text-zweit);
		font-size: var(--hinweis);
	}
</style>
