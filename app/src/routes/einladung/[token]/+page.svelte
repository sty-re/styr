<script lang="ts">
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Kontoformular from '#lib/components/Kontoformular.svelte';
	import { pfad } from '#lib/pfad';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

{#if data.meldung}
	<Anmeldeseite titel="Einladung gilt nicht" text={data.meldung}>
		<a class="neben" href={pfad('/anmelden')} data-sveltekit-reload>Zur Anmeldung</a>
	</Anmeldeseite>
{:else if data.angemeldet}
	<Anmeldeseite
		titel="Einladung zu Styr"
		text="Du bist schon als {data.angemeldet} angemeldet. Ist die Einladung für dich selbst, melde dich erst ab und öffne den Link noch einmal. Sonst gib ihn weiter."
	>
		<a class="neben" href={pfad('/')}>Zu Styr</a>
	</Anmeldeseite>
{:else if data.in_ha}
	<Anmeldeseite titel="Einladung zu Styr" text="Du bist in Home Assistant angemeldet, mehr braucht es nicht.">
		<a class="haupt" href={pfad('/')} data-sveltekit-reload>Annehmen</a>
	</Anmeldeseite>
{:else}
	<Anmeldeseite
		titel="Einladung zu Styr"
		text={data.lokal
			? 'Leg dein Konto an. Mit Benutzername und Passwort meldest du dich danach an.'
			: data.oidc
				? `Melde dich mit ${data.oidc.name} an, um die Einladung anzunehmen.`
				: 'Öffne Styr über die Seitenleiste von Home Assistant, um Zugang zu erhalten.'}
	>
		{#if data.lokal}
			<Kontoformular {form} />
		{/if}
		{#if data.oidc}
			<a class={data.lokal ? 'neben' : 'haupt'} href={pfad(data.oidc.weg)} data-sveltekit-reload>
				Mit {data.oidc.name} annehmen
			</a>
		{/if}
	</Anmeldeseite>
{/if}
