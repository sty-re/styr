<script lang="ts">
	import Editor from '#lib/components/editor/Editor.svelte';
	import { page } from '$app/state';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const id = $derived(page.params.id!);
</script>

<svelte:head><title>{data.stand.dokument.titel || 'Neues Rezept'} bearbeiten – Styr</title></svelte:head>

{#key id}
	<Editor {id} wer={data.benutzer?.id ?? ''} {...data} />
{/key}
