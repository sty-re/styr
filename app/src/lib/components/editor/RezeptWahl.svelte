<script lang="ts">
	/** „Anderes Rezept“: welches hier eingesetzt wird. */
	import { falten } from '#lib/eingabe';
	import { pfad } from '#lib/pfad';
	import Blatt from '../Blatt.svelte';
	import Symbol from '../Symbol.svelte';

	export type Rezeptkurz = { id: string; titel: string; portionen: number; entwurf: boolean; hatBild: boolean };

	let {
		offen,
		rezepte,
		onwahl,
		onschliessen
	}: { offen: boolean; rezepte: readonly Rezeptkurz[]; onwahl: (id: string) => void; onschliessen: () => void } = $props();

	let suche = $state('');
	const treffer = $derived(rezepte.filter((r) => falten(r.titel).includes(falten(suche.trim()))));
</script>

<Blatt {offen} titel="Anderes Rezept" {onschliessen} onweg={() => (suche = '')}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>
	{/snippet}
	{#if rezepte.length >= 6}
		<label class="suche">
			<Symbol name="suche" groesse="1.15em" />
			<input type="search" bind:value={suche} placeholder="Suchen" aria-label="Rezepte durchsuchen" autocomplete="off" enterkeyhint="search" />
		</label>
	{/if}
	{#if rezepte.length === 0}
		<p class="leer">Es gibt noch kein anderes Rezept.</p>
	{:else if treffer.length === 0}
		<p class="leer">Kein Rezept mit „{suche.trim()}“.</p>
	{/if}
	<ul class="ed-zeilen">
		{#each treffer as r (r.id)}
			<li>
				<button type="button" class="ed-zeile rezept" onclick={() => onwahl(r.id)}>
					<span class="wer">
						{#if r.hatBild}<img src={pfad(`/rezepte/${r.id}/bild`)} alt="" loading="lazy" />{:else}<span class="ohne" aria-hidden="true"><Symbol name="rezepte" groesse="1.2em" /></span>{/if}
						<span>{r.titel || 'Ohne Titel'}</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
</Blatt>

<style>
	.suche {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		min-height: 44px;
		margin-bottom: var(--raum-3);
		padding: 0 var(--raum-4);
		border-radius: var(--radius-rund);
		background: var(--linse);
		color: var(--text-zweit);
	}

	.suche input {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		outline: none;
		color: var(--text);
		font: inherit;
	}

	li:first-child .rezept {
		border-top: none;
	}

	.wer {
		display: flex;
		align-items: center;
		gap: var(--raum-4);
	}

	img,
	.ohne {
		flex: none;
		width: 48px;
		height: 48px;
		border-radius: var(--radius-klein);
		object-fit: cover;
		background: var(--ruhend);
	}

	.ohne {
		display: grid;
		place-items: center;
		color: var(--text-zweit);
	}

	.leer {
		padding: var(--raum-5) 0;
		color: var(--text-zweit);
	}
</style>
