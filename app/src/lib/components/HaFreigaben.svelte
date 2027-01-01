<script lang="ts">
	import { untrack } from 'svelte';
	import { BEREICHE, STANDARD, type Freigaben } from '#lib/ha_freigaben';
	import Schalter from './Schalter.svelte';

	let { anfang = STANDARD, wahl = $bindable<Freigaben>() }: { anfang?: Freigaben; wahl?: Freigaben } = $props();
	const lesen = { liste: 'Einkaufsliste lesen', vorrat: 'Vorrat und Scans lesen', essen: 'Essensplan und Rezepte lesen' };
	const schreiben = { liste: 'Einkaufsliste ändern', vorrat: 'Vorrat buchen und zurücknehmen', essen: 'Essensplan ändern' };
	const intern = $state(untrack(() => ({ ...STANDARD, ...anfang })));
	const werte = $derived(wahl ?? intern);
</script>

<div class="freigaben">
	<p>Home Assistant sieht die Zahlen aus „Heute“. Wähle weitere Freigaben bei Bedarf.</p>
	{#each BEREICHE as k (k)}
		<Schalter name={k} text={lesen[k]} bind:checked={werte[k]} />
		{#if werte[k]}
			<Schalter name={`${k}_aendern`} text={schreiben[k]} bind:checked={werte[`${k}_aendern`]} />
		{/if}
	{/each}
	<Schalter name="kochen" text="Kochschritte und Timer lesen" bind:checked={werte.kochen} />
</div>

<style>
	.freigaben { text-align: left; }
	p { margin: var(--raum-3) var(--raum-4); font-size: var(--unterzeile); color: var(--text-zweit); }
	.freigaben :global(label + label) { border-top: 1px solid var(--linie); }
</style>
