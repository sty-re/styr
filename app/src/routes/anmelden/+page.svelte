<script lang="ts">
	/**
	 * Anmelden mit Benutzername und Passwort (lokale Konten). Ist OIDC
	 * eingerichtet, steht darunter der Knopf dafür. Gibt es nur OIDC,
	 * kommt niemand hierher: Der Server leitet gleich weiter. In der
	 * Seitenleiste von Home Assistant landet hier nur, wessen Konto dort
	 * keinen Zugang hat.
	 */
	import { enhance } from '$app/forms';
	import { kein_zugang } from '#lib/ha_app';
	import { befristen, gescheitert, uebernehmen } from '#lib/netz';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Feld from '#lib/components/Feld.svelte';
	import { pfad } from '#lib/pfad';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
	const zu = $derived(data.imIngress ? kein_zugang(data) : null);
</script>

{#if data.nurIngress}
	<Anmeldeseite
		titel={zu?.titel ?? 'Anmelden'}
		text={zu?.text ?? 'Öffne Styr über die Seitenleiste von Home Assistant. Direkte Anmeldung mit Passwort oder SSO ist für diese Instanz ausgeschaltet.'}
	/>
{:else}
	<Anmeldeseite titel={zu?.titel ?? 'Anmelden'} text={zu?.text}>
		{#if data.lokal}
			<form
				method="POST"
				use:enhance={(hinaus) => {
					sendet = true;
					befristen(hinaus);
					return async (eingang) => {
						sendet = false;
						if (gescheitert(eingang.result)) return;
						await uebernehmen(eingang, { reset: false });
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
					<p class="klein">Vergessen? Jemand anders kann dir unter Einstellungen › Personen einen Link zum neuen Passwort erzeugen. Sonst hilft die <a href="https://docs.sty.re/erstes-konto/#niemand-kommt-mehr-hinein" target="_blank" rel="noopener noreferrer external">Anleitung</a>.</p>
				{/if}
				<button type="submit" class="haupt" disabled={sendet}>Anmelden</button>
			</form>
		{/if}
		{#if data.oidc}
			<a class="neben" href={pfad(data.oidc.weg)} data-sveltekit-reload>Mit {data.oidc.name} anmelden</a>
		{/if}
	</Anmeldeseite>
{/if}
