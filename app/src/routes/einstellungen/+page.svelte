<script lang="ts">
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import EinstellungenInhalt from '#lib/components/EinstellungenInhalt.svelte';
	import type { PageData } from './$types';

	/*
	 * Gewöhnlich öffnen sich die Einstellungen als Blatt vom Avatar aus
	 * (2026-12-04, EinstellungenBlatt.svelte). Die Seite bleibt für
	 * Lesezeichen, ohne JavaScript und als Rückweg aus einer Unterseite.
	 */
	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Einstellungen – Styr</title></svelte:head>

<Seite>
	<Seitenkopf titel="Einstellungen" />
	<EinstellungenInhalt daten={data} />
</Seite>
