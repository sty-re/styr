<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { enhance } from '$app/forms';
	import HaFreigaben from '#lib/components/HaFreigaben.svelte';
	import Anmeldeseite from '#lib/components/Anmeldeseite.svelte';
	import { pfad } from '#lib/pfad';
	import { nach_safari } from '#lib/nach_safari';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let sendet = $state(false);
	let kopiert = $state('');
	const marketplace = 'https://my.home-assistant.io/redirect/marketplace_repository/?owner=sty-re&repository=styr-homeassistant&category=integration';

	async function kopieren() {
		if (!data.adresse) return;
		try {
			await navigator.clipboard.writeText(data.adresse);
			kopiert = 'Adresse kopiert';
		} catch {
			kopiert = 'Zum Kopieren die Adresse lange drücken und markieren.';
		}
	}
</script>

{#if form?.erlaubt !== undefined}
	<Anmeldeseite titel={form.erlaubt ? 'Zugriff erlaubt' : 'Anfrage abgelehnt'} symbol={form.erlaubt ? 'haken' : 'kreuz'}
		text={form.erlaubt ? 'Kehre zu Home Assistant zurück und bestätige dort, um Styr zu verbinden.' : 'Home Assistant hat keinen Zugriff erhalten.'}>
		<a class="neben" href={pfad('/')}>Zurück zu Styr</a>
	</Anmeldeseite>
{:else if data.anfrage}
	<Anmeldeseite titel="Home Assistant verbinden?" text="Wähle, was Home Assistant lesen und ändern darf.">
		<strong class="zahl">{data.anfrage.zahl}</strong>
		<p>Erlaube den Zugriff nur, wenn du die Einrichtung selbst gestartet hast und Home Assistant dieselbe Zahl zeigt.</p>
		<form method="POST" use:enhance={() => {
			sendet = true;
			return async ({ update }) => {
				try { await update(); } finally { sendet = false; }
			};
		}}>
			<input type="hidden" name="id" value={data.anfrage.id} />
			<input type="hidden" name="zahl" value={data.anfrage.zahl} />
			<HaFreigaben />
			<button class="haupt" name="wahl" value="ja" disabled={sendet}>Erlauben</button>
			<button class="neben" name="wahl" value="nein" disabled={sendet}>Ablehnen</button>
		</form>
		{#if form?.fehler}<p role="alert">{form.fehler}</p>{/if}
	</Anmeldeseite>
{:else}
	<Anmeldeseite titel="Home Assistant verbinden" text="Installiere die Integration für Styr im Marketplace. Deine Daten bleiben hier.">
		<a class="haupt" href={marketplace} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>Im Marketplace öffnen</a>
		{#if data.adresse}
			<p>Gib in Home Assistant die Adresse von Styr ein und lass den API-Schlüssel leer.</p>
			<strong class="adresse">{data.adresse}</strong>
			<button class="neben" type="button" onclick={kopieren}>Adresse kopieren</button>
			{#if kopiert}<p class="klein" use:statusmeldung>{kopiert}</p>{/if}
		{:else}
			<p>Gib in Home Assistant die IP-Adresse deines Servers samt Port ein. Die Adresse dieses Geräts funktioniert nur hier. Lass den API-Schlüssel leer.</p>
		{/if}
		<p>Öffne den Link in Home Assistant oder gib hier die sechsstellige Zahl ein.</p>
		{#if data.mitCode || form?.fehler}<p role="alert">{form?.fehler ?? 'Diese Zahl gilt nicht mehr. Prüfe sie oder beginne in Home Assistant erneut.'}</p>{/if}
		<form method="GET">
			<input aria-label="Zahl aus Home Assistant" name="code" inputmode="numeric" pattern={'[0-9]{6}'} maxlength="6" required placeholder="123456" autocomplete="off" />
			<button class="neben">Zahl prüfen</button>
		</form>
	</Anmeldeseite>
{/if}

<style>
	p { font-size: var(--unterzeile); }
	.zahl { font-size: 2rem; font-variant-numeric: tabular-nums; letter-spacing: 0.1em; }
	.adresse { overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
	input[name="code"] {
		width: 100%; min-height: var(--zeile); border: 1px solid var(--text-dritt);
		border-radius: var(--raum-2); color: var(--text); background: var(--flaeche);
		text-align: center; font: inherit; letter-spacing: 0.12em;
	}
</style>
