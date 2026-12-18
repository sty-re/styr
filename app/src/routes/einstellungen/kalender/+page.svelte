<script lang="ts">
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import ZurueckLeiste from '#lib/components/ZurueckLeiste.svelte';
	import { verlauf } from '#lib/verlauf.svelte';
	import Inhalt from './Inhalt.svelte';
	import type { PageData } from './$types';

	/* Der Inhalt steht in Inhalt.svelte – dasselbe zeigt das Einstellungsblatt (2026-12-04). */
	let { data }: { data: PageData } = $props();

	/* Erreichbar aus Einstellungen und aus Mitteilungen: zurück, woher man kam. */
	const zurueck = $derived(
		verlauf.vorige?.startsWith('/einstellungen/mitteilungen')
			? { text: 'Mitteilungen', href: '/einstellungen/mitteilungen' }
			: { text: 'Einstellungen', href: '/einstellungen' }
	);
</script>

<svelte:head><title>Kalender-Abo – Styr</title></svelte:head>

<Seite>
	<ZurueckLeiste {zurueck} />
	<Seitenkopf titel="Kalender-Abo" />
	<Inhalt {data} />
</Seite>
