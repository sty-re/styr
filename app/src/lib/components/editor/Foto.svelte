<script lang="ts">
	/**
	 * Ein Foto mit dem Kameraknopf darauf. Es steht sofort da und lädt im
	 * Hintergrund hoch; scheitert das, steht „Noch einmal“ darauf.
	 */
	import type { Lokalfoto } from '#lib/rezept_editor.svelte';
	import Symbol from '../Symbol.svelte';
	import Fotowahl from './Fotowahl.svelte';

	let {
		adresse,
		lokal,
		beschreibung,
		onfoto,
		onweg,
		onnochmal
	}: {
		/** Wo es beim Server liegt. */
		adresse: string;
		lokal: Lokalfoto | null;
		beschreibung: string;
		onfoto: (daten: Blob) => void;
		onweg: () => void;
		onnochmal: () => void;
	} = $props();

	let wahl: Fotowahl | undefined = $state();
</script>

<div class="foto">
	<img src={lokal?.url ?? adresse} alt={beschreibung} draggable="false" />
	{#if lokal?.zustand === 'fehler'}
		<button type="button" class="nochmal" onclick={onnochmal}><Symbol name="wiederholen" groesse="1.2em" />Noch einmal</button>
	{/if}
	<button type="button" class="kamera" aria-label="Foto ändern" onclick={(e) => wahl?.oeffnen(e.currentTarget)}>
		<Symbol name="foto" groesse="1.6rem" />
	</button>
</div>
<Fotowahl bind:this={wahl} {onfoto} {onweg} />

<style>
	.foto {
		position: relative;
	}

	img {
		display: block;
		width: 100%;
		height: var(--fotohoehe, clamp(11rem, 30vh, 18rem));
		object-fit: cover;
		border-radius: var(--radius);
		background: var(--ruhend);
	}

	button {
		position: absolute;
		border: none;
		background: var(--flaeche);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	button:active {
		opacity: 0.8;
	}

	.kamera {
		right: var(--raum-3);
		bottom: var(--raum-3);
		display: grid;
		place-items: center;
		width: 52px;
		height: 52px;
		border-radius: 50%;
	}

	.nochmal {
		left: var(--raum-3);
		bottom: var(--raum-3);
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
		min-height: 52px;
		padding: 0 var(--raum-4);
		border-radius: var(--radius-rund);
		font: inherit;
		font-weight: 600;
		color: var(--schwere-kritisch);
	}
</style>
