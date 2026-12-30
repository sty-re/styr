<script lang="ts">
	/**
	 * Neues Passwort über einen Link aus Einstellungen › Personen (styr-intern #93).
	 * Das versteckte Feld mit dem Benutzernamen ist für Passwortmanager:
	 * So speichert der Schlüsselbund das neue Passwort beim richtigen Konto.
	 */
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { befristen, gescheitert, uebernehmen } from '#lib/netz';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Feld from '#lib/components/Feld.svelte';
	import { endpunkt_hier } from '#lib/push';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
	let endpunkt = $state('');
	onMount(async () => (endpunkt = await endpunkt_hier()));

	const zeit = new Intl.DateTimeFormat('de-DE', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
	const text = $derived(
		data.person && data.bis
			? `${data.von ? `${data.von} hat diesen Link erzeugt. Er` : 'Der Link'} gilt einmal und bis ${zeit.format(new Date(data.bis))} Uhr. Danach bist du auf allen anderen Geräten abgemeldet und bekommst dort keine Mitteilungen mehr.`
			: ''
	);
</script>

{#if data.meldung || !data.person}
	<Anmeldeseite titel="Link gilt nicht" text={data.meldung}>
		<a class="neben" href="/anmelden" data-sveltekit-reload>Zur Anmeldung</a>
	</Anmeldeseite>
{:else}
	<Anmeldeseite titel="Neues Passwort für {data.person.anzeigename}" {text}>
		{#if data.angemeldet}
			<p class="klein">Auf diesem Gerät ist gerade {data.angemeldet} angemeldet. Mit dem neuen Passwort meldet Styr hier {data.person.anzeigename} an.</p>
		{/if}
		<form
			method="POST"
			use:enhance={(hinaus) => {
				sendet = true;
				befristen(hinaus);
				return async (eingang) => {
					sendet = false;
					if (gescheitert(eingang.result, 'das Passwort', 'ist noch nicht gesetzt')) return;
					await uebernehmen(eingang, { reset: false });
				};
			}}
		>
			<input type="text" name="benutzername" value={data.person.benutzername} autocomplete="username" hidden readonly />
			<input type="hidden" name="endpunkt" value={endpunkt} />
			<Feld
				label="Neues Passwort"
				name="passwort"
				type="password"
				autocomplete="new-password"
				minlength={10}
				hinweis="Mindestens 10 Zeichen."
				fehler={form?.fehler ?? null}
				required
			/>
			<button type="submit" class="haupt" disabled={sendet}>Passwort setzen</button>
		</form>
	</Anmeldeseite>
{/if}
