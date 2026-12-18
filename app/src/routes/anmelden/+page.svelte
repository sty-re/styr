<script lang="ts">
	/**
	 * Anmelden mit Benutzername und Passwort (lokale Konten). Ist OIDC
	 * eingerichtet, steht darunter der Knopf dafür. Gibt es nur OIDC,
	 * kommt niemand hierher: Der Server leitet gleich weiter.
	 */
	import { enhance } from '$app/forms';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Feld from '#lib/components/Feld.svelte';
	import { pfad } from '#lib/pfad';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
</script>

{#if data.nurIngress}
	<Anmeldeseite
		titel="Anmelden"
		text={data.imIngress
			? 'Für dein Home-Assistant-Konto gibt es noch keinen Zugang zu Styr. Bitte in den App-Einstellungen alle Home-Assistant-Konten zulassen oder eine Einladung annehmen.'
			: 'Öffne Styr über die Seitenleiste von Home Assistant. Direkte Anmeldung mit Passwort oder SSO ist für diese Instanz ausgeschaltet.'}
	/>
{:else}
	<Anmeldeseite titel="Anmelden">
		{#if data.lokal}
			<form
				method="POST"
				use:enhance={() => {
					sendet = true;
					return async ({ result, update }) => {
						sendet = false;
						if (result.type === 'error' && am_netz(result.error)) return keine_verbindung();
						await update({ reset: false });
					};
				}}
			>
				<input type="hidden" name="weiter" value={data.weiter} />
				<Feld
					label="Benutzername"
					name="benutzername"
					wert={form?.name ?? ''}
					autocomplete="username"
					autocapitalize="none"
					spellcheck="false"
					required
				/>
				<Feld label="Passwort" name="passwort" type="password" autocomplete="current-password" required />
				{#if form?.fehler}
					<p class="meldung" role="alert">{form.fehler}</p>
				{/if}
				<button type="submit" class="haupt" disabled={sendet}>Anmelden</button>
			</form>
		{/if}
		{#if data.oidc}
			<a class="neben" href={pfad(data.oidc.weg)} data-sveltekit-reload>Mit {data.oidc.name} anmelden</a>
		{/if}
	</Anmeldeseite>
{/if}
