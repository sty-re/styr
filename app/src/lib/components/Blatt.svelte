<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import Formblatt from './Formblatt.svelte';
	let props: ComponentProps<typeof Formblatt> = $props();
</script>

<Formblatt {...props} />
