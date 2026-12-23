<script lang="ts">
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import ZurueckLeiste from '#lib/components/ZurueckLeiste.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>{data.titel} bearbeiten – Styr</title></svelte:head>

<Seite>
	<ZurueckLeiste zurueck={{ text: 'Rezept', href: `/rezepte/${data.id}` }} />
	<Seitenkopf titel={data.titel} />
</Seite>
