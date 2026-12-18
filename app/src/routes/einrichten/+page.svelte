<script lang="ts">
	/** Erster Start: das erste Konto (routes/einrichten/+page.server.ts). */
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Kontoformular from '#lib/components/Kontoformular.svelte';
	import { pfad } from '#lib/pfad';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

{#if data.lokal}
	<Anmeldeseite titel="Styr einrichten" text="Dein Konto ist das erste. Weitere Personen lädst du danach unter Einstellungen › Personen ein.">
		<Kontoformular {form} />
		{#if data.oidc}
			<a class="neben" href={pfad('/anmelden/oidc')} data-sveltekit-reload>Mit {data.oidc.name} einrichten</a>
		{/if}
	</Anmeldeseite>
{:else if data.oidc}
	<Anmeldeseite
		titel="Styr einrichten"
		text="Die erste Anmeldung über {data.oidc.name} legt das erste Konto an. Weitere Personen lädst du danach unter Einstellungen › Personen ein."
	>
		<a class="haupt" href={pfad('/anmelden/oidc')} data-sveltekit-reload>Mit {data.oidc.name} anmelden</a>
	</Anmeldeseite>
{:else}
	<Anmeldeseite
		titel="Styr einrichten"
		text="Öffne Styr über die Seitenleiste von Home Assistant. Beim ersten Öffnen wird dein Konto dort automatisch angelegt."
	/>
{/if}
