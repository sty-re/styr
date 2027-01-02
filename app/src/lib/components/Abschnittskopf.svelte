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
		align-items: baseline;
		justify-content: space-between;
		/* Bei großer Schrift rückt die Aktion unter die Überschrift. Der
		   Abstand steckt im Innenrand des Knopfs, am iPhone zählt jeder Punkt. */
		flex-wrap: wrap;
		padding: 2px var(--raum-4) var(--raum-2);
		container-type: inline-size;
	}

	.abschnittskopf > :global(form) {
		display: flex;
		margin-left: auto;
	}

	h2 {
		margin: 0;
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text);
	}

	.abschnittskopf :global(button) {
		/* 44 px zu treffen, im Fluss aber nur so hoch wie die Schrift: Der Kopf ist so hoch wie jeder andere. */
		min-height: var(--treffflaeche);
		margin: -11px calc(var(--raum-2) * -1) -11px 0;
		padding: var(--raum-1) var(--raum-2);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: var(--unterzeile);
		font-weight: 600;
		overflow-wrap: anywhere;
		cursor: pointer;
	}
</style>
