<script lang="ts">
	/**
	 * Überschrift einer Gruppe mit einer Aktion daneben (2026-12-13):
	 * „Noch besorgen · 3 Sachen auf die Liste“ im Essensplan, „Braucht
	 * Nachschub · …“ im Vorrat. Die Aktion ist Text im Akzent, keine
	 * gefüllte Fläche – die gehört Gewähltem und der Hauptaktion.
	 */
	import type { Snippet } from 'svelte';

	let { id, titel, children }: { id: string; titel: string; children?: Snippet } = $props();
</script>

<div class="abschnittskopf">
	<h2 {id}>{titel}</h2>
	{@render children?.()}
</div>

<style>
	.abschnittskopf {
		display: flex;
		align-items: center;
		justify-content: space-between;
		/* Bei großer Schrift rückt die Aktion unter die Überschrift. Der
		   Abstand steckt im Innenrand des Knopfs, am iPhone zählt jeder Punkt. */
		flex-wrap: wrap;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-4);
		container-type: inline-size;
	}

	.abschnittskopf > :global(form) {
		margin-left: auto;
	}

	h2 {
		margin: 0;
		font-size: var(--fussnote);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-zweit);
		white-space: nowrap;
	}

	.abschnittskopf :global(button) {
		min-height: var(--treffflaeche);
		margin-right: calc(var(--raum-2) * -1);
		padding: var(--raum-1) var(--raum-2);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: var(--unterzeile);
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
	}
</style>
