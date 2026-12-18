<script lang="ts">
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import ZurueckLeiste from '#lib/components/ZurueckLeiste.svelte';
	import Inhalt from './Inhalt.svelte';
	import type { PageData } from './$types';

	/* Der Inhalt steht in Inhalt.svelte – dasselbe zeigt das Einstellungsblatt (2026-12-04). */
	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Mitteilungen – Styr</title></svelte:head>

<Seite>
	<ZurueckLeiste zurueck={{ text: 'Einstellungen', href: '/einstellungen' }} />
	<Seitenkopf titel="Mitteilungen" />
	<Inhalt {data} />
</Seite>
