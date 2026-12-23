<script lang="ts">
	/**
	 * Bestätigung für `styr anmelden` (lib/server/cli_anmeldung.ts). Der Code
	 * steht groß da, weil er mit dem im Terminal verglichen werden soll: Wer
	 * diesen Link von jemand anderem bekommt, gibt ihm sonst sein Konto.
	 */
	import { enhance } from '$app/forms';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { BEREICHE, type ApiBereich } from '#lib/schluesselbereiche';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import Feld from '#lib/components/Feld.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const fertig = $derived(form && 'fertig' in form ? form.fertig : null);
	const fehler = $derived(form && 'fehler' in form ? form.fehler : data.fehler);
	// svelte-ignore state_referenced_locally
	let bereich = $state<ApiBereich>(data.anfrage?.bereich ?? 'alles');
	let sendet = $state(false);
	const id = $props.id();
</script>

{#if fertig === 'verbunden'}
	<Anmeldeseite titel="Verbunden" text="Weiter geht es im Terminal." symbol="haken" />
{:else if fertig === 'abgelehnt'}
	<Anmeldeseite titel="Abgelehnt" text="Das Terminal bekommt keinen Zugang." />
{:else if data.anfrage}
	<Anmeldeseite titel="Terminal verbinden?" text="Bestätige nur, wenn dieser Code in deinem Terminal steht.">
		<p class="code">{data.code}</p>
		<form
			method="POST"
			action="?/bestaetigen"
			use:enhance={() => {
				sendet = true;
				return async ({ result, update }) => {
					sendet = false;
					if (result.type === 'error' && am_netz(result.error)) return keine_verbindung();
					await update({ reset: false, invalidateAll: false });
				};
			}}
		>
			<input type="hidden" name="code" value={data.code} />
			<Feld label="Name" name="name" wert={data.anfrage.name} maxlength={60} autocomplete="off" required />
			<div class="auswahl">
				<label for="{id}-bereich">Zugriff</label>
				<select id="{id}-bereich" name="bereich" bind:value={bereich}>
					{#each BEREICHE as b (b.schluessel)}
						<option value={b.schluessel}>{b.name}</option>
					{/each}
				</select>
			</div>
			<p class="klein">Anfrage von {data.anfrage.adresse}</p>
			{#if fehler}<p class="meldung" role="alert">{fehler}</p>{/if}
			<button type="submit" class="haupt" disabled={sendet}>Als {data.benutzer?.anzeigename} verbinden</button>
			<button type="submit" class="neben" formaction="?/ablehnen" formnovalidate disabled={sendet}>Ablehnen</button>
		</form>
	</Anmeldeseite>
{:else}
	<Anmeldeseite titel="Terminal verbinden">
		<form method="GET" action={pfad('/verbinden')} data-sveltekit-reload>
			<Feld
				label="Code aus dem Terminal"
				name="code"
				{fehler}
				placeholder="ABCDE-FGH23"
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				required
			/>
			<button type="submit" class="haupt">Weiter</button>
		</form>
	</Anmeldeseite>
{/if}

<style>
	.code {
		font-family: ui-monospace, monospace;
		font-size: var(--titel-1);
		font-weight: 600;
		letter-spacing: 0.08em;
		color: var(--text);
		margin: 0 0 var(--raum-3);
	}

	.auswahl {
		display: flex;
		flex-direction: column;
		gap: 6px;
		text-align: left;
	}

	label {
		font-size: var(--unterzeile);
		font-weight: 500;
		color: var(--text-zweit);
		padding: 0 var(--raum-1);
	}

	/* Wie das Eingabefeld in Feld.svelte. */
	select {
		width: 100%;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-3);
		border: 1px solid var(--linie-stark);
		border-radius: var(--radius);
		background: var(--flaeche-hoch);
		color: var(--text);
		font: inherit;
		font-size: var(--koerper);
	}
</style>
