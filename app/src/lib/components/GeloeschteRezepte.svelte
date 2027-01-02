<script lang="ts">
	/**
	 * Jemand hat ein Rezept gelöscht, an dem auf diesem Gerät noch
	 * Änderungen lagen (lib/rezept_leitung.ts, `verwaiste()`). Seinen Editor
	 * gibt es nicht mehr, also steht die Frage in der Übersicht.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { keine_verbindung } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { behalten, nachholen, verwaiste, verwerfen, type Angebot } from '#lib/rezept_leitung';
	import Aktionsblatt from './Aktionsblatt.svelte';

	let { rezepte }: { /** Die Ids aller Rezepte, die es gibt, auch der Entwürfe. */ rezepte: readonly string[] } = $props();

	const wer = $derived(page.data.benutzer?.id as string | undefined);
	let liegt = $state.raw<Angebot[]>([]);
	let wegwerfen = $state<Angebot | null>(null);
	let arbeitet = $state(false);

	const nachsehen = async () => {
		if (wer) liegt = await verwaiste(wer, new Set(rezepte));
	};
	onMount(() => {
		// Erst geht hoch, was von selbst geht. Danach steht fest, was übrig ist.
		if (wer) void nachholen(wer, (text, art) => art || hinweis_zeigen({ text }, 5000)).then(nachsehen);
	});

	const INZWISCHEN = 'Daran ging es inzwischen in einem anderen Tab weiter.';
	async function nehmen(a: Angebot) {
		arbeitet = true;
		const e = await behalten(a);
		arbeitet = false;
		if (e === 'da') return goto(pfad(`/rezepte/${a.rezept}/bearbeiten`));
		if (e === 'netz') keine_verbindung();
		else hinweis_zeigen({ text: INZWISCHEN });
		await nachsehen();
	}
	async function weg() {
		const a = wegwerfen!;
		wegwerfen = null;
		if (!(await verwerfen(a))) hinweis_zeigen({ text: INZWISCHEN });
		await nachsehen();
	}
</script>

{#each liegt as a (a.id)}
	<div class="liegt">
		<p>{a.titel ? `„${a.titel}“` : 'Ein Rezept ohne Namen'} wurde gelöscht. Deine Änderungen als neues Rezept behalten?</p>
		<button type="button" disabled={arbeitet} onclick={() => nehmen(a)}>Behalten</button>
		<button type="button" class="rot" disabled={arbeitet} onclick={() => (wegwerfen = a)}>Verwerfen</button>
	</div>
{/each}
<Aktionsblatt
	offen={wegwerfen !== null}
	nachricht="Deine Änderungen verwerfen? Das lässt sich nicht zurücknehmen."
	aktionen={[{ text: 'Verwerfen', zerstoerend: true, tun: weg }]}
	onabbrechen={() => (wegwerfen = null)}
/>

<style>
	.liegt {
		display: flex;
		flex-wrap: wrap;
		column-gap: var(--raum-5);
		margin-bottom: var(--raum-5);
		border-bottom: 0.5px solid var(--linie-stark);
	}

	p {
		flex: 1 0 100%;
	}

	button {
		min-height: 48px;
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.rot {
		color: var(--schwere-kritisch);
	}

	button:active,
	button:disabled {
		opacity: 0.5;
	}
</style>
